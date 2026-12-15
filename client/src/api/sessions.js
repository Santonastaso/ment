import { ApiError } from '../lib/apiError.mjs';

function shapeUser(u) {
  if (!u) return null;
  return { ...u, name: u.deactivated_at ? '[Former colleague]' : u.name, current_role: u.job_title ?? u.current_role };
}

// Scope the cache to one request. A redacted null peer must stay null,
// without a second profile lookup when several meetings share that peer.
export function createSessionReader(supabase) {
  async function loadInbox(viewerId) {
    const { data, error } = await supabase.rpc('my_inbox');
    if (error) throw new ApiError(error.message);
    const cache = new Map(Object.entries(data.peers).map(([id, peer]) =>
      [`${viewerId}:${id}`, shapeUser(peer)]));
    return Promise.all(data.sessions.map(session => enrichSession(session, viewerId, cache)));
  }

  async function fetchSessionUser(userId, viewerId, cache) {
    const cacheKey = `${viewerId}:${userId}`;
    if (cache.has(cacheKey)) return cache.get(cacheKey);
    const request = (async () => {
      if (userId !== viewerId) {
        const { data } = await supabase.rpc('peer_profile', { p_user_id: userId });
        return data ? shapeUser(data) : null;
      }
      const { data } = await supabase
        .from('profiles')
        .select('id, name, department, seniority, job_title, deactivated_at')
        .eq('id', userId)
        .single();
      if (!data) return null;
      return shapeUser(data);
    })();
    cache.set(cacheKey, request);
    return request;
  }

  async function enrichSession(session, viewerId, cache = new Map()) {
    const isMentor = session.mentor_id === viewerId;
    const isMentee = session.mentee_id === viewerId;
    const [mentor, mentee] = await Promise.all([
      fetchSessionUser(session.mentor_id, viewerId, cache),
      fetchSessionUser(session.mentee_id, viewerId, cache),
    ]);

    let topics = [];
    if (Array.isArray(session.topics)) topics = session.topics;
    else if (session.topics) {
      try {
        const parsed = JSON.parse(session.topics);
        if (Array.isArray(parsed)) topics = parsed;
      } catch { /* noop */ }
    }

    const myCompleted = isMentor ? session.mentor_completed_at : session.mentee_completed_at;
    const viewer_completed = !!((isMentor || isMentee) && myCompleted);

    return {
      ...session,
      mentor,
      mentee,
      isMentor,
      isMentee,
      topics,
      viewer_completed,
      reflection: isMentee ? session.reflection : undefined,
      mentor_reflection: isMentor ? session.mentor_reflection : undefined,
      mentee_rating: isMentee ? session.mentee_rating : undefined,
      mentor_rating: isMentor ? session.mentor_rating : undefined,
      pre_session_question: isMentor ? session.pre_session_question : undefined,
    };
  }

  return { enrichSession, loadInbox };
}
