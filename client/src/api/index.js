// Backwards-compatible API shim. Routes legacy `api.get/post/put/delete(...)`
// calls to Supabase: direct PostgREST queries, RPCs, or Edge Functions.
//
// This is a translation layer kept tight on purpose. New code should call
// `supabase` directly from `client/src/lib/supabase.js`.

import { supabase } from '../lib/supabase.js';
import { ApiError } from '../lib/apiError.mjs';
import { clampDirectoryLimit } from '../lib/directory.mjs';
import { browserLanguage } from '../lib/esco.js';
import { getLang } from '../i18n/index.jsx';
import { CONSENT_VERSIONS } from '../lib/consent.js';
import { firstPersonize } from '../lib/utils.js';

function ok(data, status = 200) {
  return { data, status };
}

async function edgeFunctionError(error, data, fallback) {
  let payload = data;
  const response = error?.context;
  if (!payload && response?.json) {
    try {
      payload = await response.clone().json();
    } catch {
      // Preserve the SDK error when the function returns a non-JSON response.
    }
  }
  return new ApiError(
    payload?.error || error?.message || fallback,
    response?.status || error?.status || 502,
  );
}

export async function invokeUserFunction(name, body) {
  let result = await supabase.functions.invoke(name, { body });
  if (result.error?.context?.status === 401 || result.data?.error === 'invalid_token') {
    const { error } = await supabase.auth.refreshSession();
    if (error) throw new ApiError('auth_required', 401);
    result = await supabase.functions.invoke(name, { body });
  }
  return result;
}

// Calls a function that can report progress: each NDJSON line before the last
// goes to onProgress, the last carries the result. Any trouble with streaming
// (an older function, no session, a network hiccup) falls back to a plain call.
export async function invokeWithProgress(name, body, onProgress) {
  const { data: auth } = await supabase.auth.getSession();
  const token = auth?.session?.access_token;
  if (!token || typeof TextDecoder === 'undefined') return invokeUserFunction(name, body);
  let response;
  try {
    response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${name}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
      body: JSON.stringify(body),
    });
  } catch {
    return invokeUserFunction(name, body);
  }
  if (response.status === 401 || !response.body || !(response.headers.get('content-type') || '').includes('ndjson')) {
    if (response.status === 401) return invokeUserFunction(name, body);
    const data = await response.json().catch(() => null);
    return response.ok ? { data, error: null } : { data, error: { status: response.status, message: data?.error } };
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffered = '';
  let result = null;
  const take = (line) => {
    if (!line.trim()) return;
    let event;
    try { event = JSON.parse(line); } catch { return; }
    if (event.type === 'result') result = event;
    else if (event.type === 'progress') { try { onProgress(event); } catch { /* progress is decoration */ } }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffered += decoder.decode(value, { stream: true });
    const lines = buffered.split('\n');
    buffered = lines.pop();
    lines.forEach(take);
  }
  take(buffered);
  if (!result) return { data: null, error: { status: 502, message: 'ai_request_failed' } };
  return result.status >= 400
    ? { data: result.data, error: { status: result.status, message: result.data?.error } }
    : { data: result.data, error: null };
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

async function getViewerId() {
  const { data } = await supabase.auth.getSession();
  const id = data?.session?.user?.id;
  if (!id) throw new ApiError('auth_required', 401);
  return id;
}

async function getViewer() {
  return { id: await getViewerId() };
}

// ============================================================
// Legacy field shaping
// ============================================================

function shapeProfile(row, viewerId) {
  if (!row) return null;
  const isSelf = row.id === viewerId;
  return {
    ...row,
    current_role: row.job_title, // legacy alias
    must_change_password: isSelf ? row.must_change_password : undefined,
  };
}

function shapeCareer(rows) {
  // Sort reverse-chronologically by (start_year, start_month) so the latest
  // role is always first regardless of insertion order. Null months treated
  // as 0 so they fall behind dated entries within the same year. Null years
  // get pushed to the bottom of the list.
  const list = (rows || []).map((c) => ({ ...c, role: c.role_title }));
  list.sort((a, b) => {
    const ay = a.start_year ?? -Infinity;
    const by = b.start_year ?? -Infinity;
    if (by !== ay) return by - ay;
    const am = a.start_month ?? 0;
    const bm = b.start_month ?? 0;
    if (bm !== am) return bm - am;
    // Tie-break by end_year descending so an ongoing role wins over a
    // completed one with the same start.
    const aey = a.end_year ?? Infinity;
    const bey = b.end_year ?? Infinity;
    return bey - aey;
  });
  return list;
}

function shapeUser(u) {
  if (!u) return null;
  return { ...u, current_role: u.job_title ?? u.current_role };
}

// ============================================================
// Reflection classification with retry + refetch
// ============================================================

// Classify a reflection_logs row. Invokes the edge function up to
// `invocations` times with backoff, then refetches the row and returns it.
// Always resolves (never throws): if every invocation fails we still refetch
// so callers see the row in its current state and can surface a re-classify
// affordance.
//
// `budgetMs` caps the total wall-clock spent blocking the caller. The retry
// loop exits early once the budget is consumed; the caller can decide
// whether to surface success or schedule another async retry.
async function classifyReflectionWithRetry(reflectionLogId, opts = {}) {
  const invocations = Math.max(1, opts.invocations ?? 3);
  const budgetMs = Math.max(0, opts.budgetMs ?? 12000);
  const backoff = [200, 600, 1500];
  const start = Date.now();

  const lang = browserLanguage();
  for (let i = 0; i < invocations; i++) {
    try {
      await supabase.functions.invoke('reflection-classify', {
        body: { reflection_log_id: reflectionLogId, lang },
      });
    } catch {
      // invoke errors fall through to the refetch — the edge function may
      // still have written the row (or another tab kicked the classifier).
    }

    // After the call (success or failure), read the row back. If
    // classifier_source is populated we are done.
    const { data: row } = await supabase
      .from('reflection_logs')
      .select('*')
      .eq('id', reflectionLogId)
      .maybeSingle();

    if (!row) return null; // row deleted while we were retrying
    const cs = (row.classifier_source || '').trim().toLowerCase();
    // 'unclassified' is the explicit "edge function ran but nothing matched"
    // sentinel — keep retrying, ESCO might come back with hits next round.
    if (cs && cs !== 'unclassified') return row;

    if (i >= invocations - 1) return row;
    if (Date.now() - start >= budgetMs) return row;

    await new Promise((r) => setTimeout(r, backoff[Math.min(i, backoff.length - 1)]));
  }
  return null;
}

// ============================================================
// Profile composition for /users/me and /users/:id
// ============================================================

async function fetchAuthEmail(userId) {
  // We can't read auth.users directly from the client; cache email via supabase.auth.user() if it's the viewer.
  const { data } = await supabase.auth.getSession();
  if (data?.session?.user?.id === userId) return data.session.user.email || '';
  return '';
}

async function loadProfile(userId, viewerId) {
  const isSelf = userId === viewerId;
  if (!isSelf) {
    const [{ data, error }, relationships] = await Promise.all([
      supabase.rpc('peer_profile', { p_user_id: userId }),
      loadSessionRelationships(),
    ]);
    if (error) throw new ApiError(error.message, 404);
    if (data?.error === 'rate_limited') throw new ApiError('rate_limited', 429);
    if (!data) throw new ApiError('User not found', 404);
    const relationship = relationships.get(userId);
    return { ...data, relationship_status: relationship?.status, session_id: relationship?.session_id, session_token: relationship?.session_token };
  }

  // After 0012 we no longer have direct SELECT on the full profiles row from
  // an authenticated session. Owner reads go through my_profile() (security
  // definer) so the sensitive columns (shadow_role_response) come through.
  const { data: row, error } = await supabase.rpc('my_profile');
  if (error) throw new ApiError(error.message);
  if (!row) throw new ApiError('User not found', 404);

  const [skillsRes, careerRes, progressRes, expertiseRes] = await Promise.all([
    supabase.from('skills').select('id, user_id, skill, type, example_project').eq('user_id', userId),
    supabase.from('career_history').select('*').eq('user_id', userId).order('start_year', { ascending: false }),
    supabase.rpc('skill_progress_for', { p_user_id: userId }),
    supabase.rpc('expertise_signature_for', { p_user_id: userId }),
  ]);
  const profileReadError = [skillsRes, careerRes, progressRes, expertiseRes].find(result => result.error)?.error;
  if (profileReadError) throw new ApiError(profileReadError.message);

  const allSkills = (skillsRes.data || []).map((s) => ({ ...s }));
  const skills = isSelf ? allSkills : allSkills.filter((s) => s.type !== 'wants_to_learn');
  const allProgress = progressRes.data || [];
  const skillProgress = isSelf ? allProgress : allProgress.filter((s) => s.type !== 'wants_to_learn');

  const career = shapeCareer(careerRes.data);
  const expertiseSignature = (expertiseRes.data || []).map((r) => r.skill);

  const email = await fetchAuthEmail(userId);

  const payload = shapeProfile(
    {
      ...row,
      email,
      skills,
      career,
      skillProgress,
      expertiseSignature,
    },
    viewerId
  );

  if (!isSelf) {
    delete payload.shadow_role_response;
    delete payload.must_change_password;
  }
  if (!isSelf && row.deactivated_at) {
    payload.name = '[Former colleague]';
  }
  return payload;
}

// ============================================================
// Sessions
// ============================================================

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
  if (mentor?.deactivated_at) mentor.name = '[Former colleague]';
  if (mentee?.deactivated_at) mentee.name = '[Former colleague]';

  // legacy: viewer's own email visible on mentor/mentee for ICS
  if (mentor?.id === viewerId || mentee?.id === viewerId) {
    const { data } = await supabase.auth.getSession();
    const myEmail = data?.session?.user?.email || '';
    if (mentor?.id === viewerId) mentor.email = myEmail;
    if (mentee?.id === viewerId) mentee.email = myEmail;
  }

  let topics = [];
  if (Array.isArray(session.topics)) topics = session.topics;
  else if (session.topics) {
    try {
      const parsed = JSON.parse(session.topics);
      if (Array.isArray(parsed)) topics = parsed;
    } catch { /* noop */ }
  }

  const scheduled = session.scheduled_at ? new Date(session.scheduled_at) : null;
  const myCompleted = isMentor ? session.mentor_completed_at : session.mentee_completed_at;
  const needs_my_completion = !!((isMentor || isMentee) && scheduled && scheduled < new Date() && !myCompleted);
  // True once the viewer has submitted their own reflection/completion, even
  // if the counterpart hasn't yet (so status is still 'scheduled'). Used to
  // move the session out of the viewer's active lists into Past meetings.
  const viewer_completed = !!((isMentor || isMentee) && myCompleted);

  return {
    ...session,
    mentor,
    mentee,
    isMentor,
    isMentee,
    topics,
    needs_my_completion,
    viewer_completed,
    reflection: isMentee ? session.reflection : undefined,
    mentor_reflection: isMentor ? session.mentor_reflection : undefined,
    mentee_rating: isMentee ? session.mentee_rating : undefined,
    mentor_rating: isMentor ? session.mentor_rating : undefined,
    pre_session_question: isMentor ? session.pre_session_question : undefined,
  };
}

// ============================================================
// Directory browse (Wave 6): paginated, redacted, no scores.
// Powers both Explorer modes — keyword search (chat-style) and
// faceted browsing (directory-style).
// ============================================================

async function listDirectory(params = {}) {
  const rpcArgs = {
    p_limit: clampDirectoryLimit(params.limit),
    p_offset: Math.max(Number(params.offset) || 0, 0),
    p_persona: params.persona || null,
    p_program: params.program || null,
    p_cohort_year: params.cohortYear ? Number(params.cohortYear) : null,
    p_location: params.location || null,
    p_working_language: params.language || null,
    p_query: params.q && params.q.trim() ? params.q.trim() : null,
    p_sort: params.sort === 'name' ? 'name' : 'relevance',
  };
  const [{ data, error }, relationships] = await Promise.all([
    supabase.rpc('directory_browse', rpcArgs),
    loadSessionRelationships(),
  ]);
  if (error) throw new ApiError(error.message);
  if (data?.error === 'rate_limited') throw new ApiError('rate_limited', 429);
  const sourcePeople = data?.people || [];
  const people = sourcePeople
    .filter((person) => person.mentorship_available !== false)
    .map((person) => {
      const relationship = relationships.get(person.id);
      return { ...person, relationship_status: relationship?.status, session_id: relationship?.session_id, session_token: relationship?.session_token };
    });
  return {
    total: Math.max(0, (data?.total ?? 0) - (sourcePeople.length - people.length)),
    // The limit the database applied; absent until it knows about 100-row pages.
    limit: data?.limit ?? null,
    people,
    facets: data?.facets || { programs: [], locations: [], languages: [], cohortYears: [] },
  };
}

async function loadSessionRelationships() {
  const { data, error } = await supabase.rpc('my_session_relationships');
  if (error) throw new ApiError(error.message);
  return new Map((data || []).map((row) => [row.person_id, row]));
}

// ============================================================
// Storage helpers (file uploads)
// ============================================================

async function uploadToStorage(bucket, prefix, file) {
  const filename = `${Date.now()}-${(file.name || 'upload').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const path = prefix ? `${prefix}/${filename}` : filename;
  const type = bucket === 'profile-uploads' ? ({ pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', txt: 'text/plain' })[filename.split('.').at(-1).toLowerCase()] : file.type;
  const upload = () => supabase.storage.from(bucket).upload(path, file, { upsert: false, contentType: type || undefined });
  let { error } = await upload();
  if (error && (String(error.statusCode) === '401' || /invalid token|invalid jwt|jwt expired/i.test(error.message || ''))) {
    const { error: refreshError } = await supabase.auth.refreshSession();
    if (refreshError) throw new ApiError('auth_required', 401);
    ({ error } = await upload());
  }
  if (error) throw new ApiError(error.message);
  return path;
}

// ============================================================
// Router: api.get/post/put/delete(url, body, options)
// ============================================================

async function get(url) {
  const viewer = await getViewer();

  if (url === '/discovery/threads/latest') {
    const { data, error } = await supabase
      .from('discovery_threads')
      .select('id,title,intent,turns,selected_person_id,session_id,archived,created_at,updated_at')
      .eq('user_id', viewer.id)
      .eq('archived', false)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new ApiError(error.message);
    return ok(data || null);
  }

  if (url === '/discovery/threads' || url.startsWith('/discovery/threads?')) {
    const params = new URLSearchParams(url.split('?')[1] || '');
    const limit = Math.min(30, Math.max(1, Math.floor(Number(params.get('limit')) || 10)));
    const cursor = params.get('cursor');
    let boundary = null;
    if (cursor) {
      try { boundary = JSON.parse(cursor); } catch { throw new ApiError('invalid_history_cursor', 400); }
      // Validate before interpolating the composite PostgREST filter. Keep the
      // original timestamp precision: rounding to milliseconds can skip rows.
      if (!boundary || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(boundary.created_at)
        || !Number.isFinite(Date.parse(boundary.created_at))
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(boundary.id)) {
        throw new ApiError('invalid_history_cursor', 400);
      }
    }
    // Creation time is immutable; reopening a search changes updated_at.
    // The ID breaks ties, so deletions and updates cannot shift later pages.
    let query = supabase.from('discovery_threads')
      .select('id,title,turns,selected_person_id,session_id,archived,created_at,updated_at')
      .eq('user_id', viewer.id)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false });
    if (boundary) query = query.or(`created_at.lt.${boundary.created_at},and(created_at.eq.${boundary.created_at},id.lt.${boundary.id})`);
    const { data, error } = await query.limit(limit + 1);
    if (error) throw new ApiError(error.message);
    const rows = (data || []).slice(0, limit);
    const last = rows.at(-1);
    return { ...ok(rows), nextCursor: data?.length > limit && last
      ? JSON.stringify({ created_at: last.created_at, id: last.id }) : null };
  }

  if (/^\/discovery\/threads\/[0-9a-f-]+$/i.test(url)) {
    const id = url.split('/')[3];
    const { data, error } = await supabase.from('discovery_threads')
      .select('id,title,intent,turns,selected_person_id,session_id,archived,created_at,updated_at')
      .eq('id', id).eq('user_id', viewer.id).single();
    if (error) throw new ApiError(error.message);
    return ok(data);
  }

  if (url === '/users/me') {
    return ok(await loadProfile(viewer.id, viewer.id));
  }
  if (url === '/users/me/monthly-count') {
    const { data, error } = await supabase.rpc('my_monthly_completed_count');
    if (error) throw new ApiError(error.message);
    return ok({ completed: data ?? 0 });
  }
  if (url === '/users/me/capacity') {
    const { data, error } = await supabase.rpc('my_meeting_capacity');
    if (error) throw new ApiError(error.message);
    return ok(data);
  }
  if (url === '/users/me/terms-review') {
    const { data, error } = await supabase.from('consent_records')
      .select('text_version,accepted_at').eq('user_id', viewer.id)
      .eq('purpose', 'terms_privacy').eq('text_version', CONSENT_VERSIONS.terms_privacy)
      .order('accepted_at', { ascending: false }).limit(1).maybeSingle();
    if (error) throw new ApiError(error.message);
    return ok({ accepted: Boolean(data), text_version: CONSENT_VERSIONS.terms_privacy, accepted_at: data?.accepted_at || null });
  }

  if (url === '/users/me/export') {
    const { data, error } = await supabase.rpc('export_my_data');
    if (error) throw new ApiError(error.message);
    return ok(data);
  }
  if (url === '/users/me/skill-evidence') {
    const { data, error } = await supabase.rpc('my_skill_evidence');
    if (error) throw new ApiError(error.message);
    return ok(data || []);
  }
  if (url === '/users/me/unavailable-periods') {
    const { data, error } = await supabase
      .from('mentorship_unavailable_periods')
      .select('id, start_date, end_date, note')
      .eq('user_id', viewer.id)
      .order('start_date', { ascending: true });
    if (error) throw new ApiError(error.message);
    return ok(data || []);
  }
  if (url.startsWith('/users/')) {
    const id = url.slice('/users/'.length);
    return ok(await loadProfile(id, viewer.id));
  }

  if (url.startsWith('/directory')) {
    const params = new URLSearchParams(url.split('?')[1] || '');
    return ok(await listDirectory({
      limit: params.get('limit'),
      offset: params.get('offset'),
      persona: params.get('persona'),
      program: params.get('program'),
      cohortYear: params.get('cohort'),
      location: params.get('location'),
      language: params.getAll('language').join(','),
      q: params.get('q'),
      sort: params.get('sort'),
    }));
  }

  if (url === '/groups') {
    const { data, error } = await supabase.rpc('my_groups');
    if (error) throw new ApiError(error.message);
    return ok(Array.isArray(data) ? data : []);
  }
  if (/^\/groups\/\d+\/messages(?:\?.*)?$/.test(url)) {
    const [path, query] = url.split('?');
    const id = Number(path.split('/')[2]);
    const before = new URLSearchParams(query || '').get('before');
    const { data, error } = await supabase.rpc('my_group_messages', {
      p_group_id: id, p_limit: 50, p_before: before ? Number(before) : null,
    });
    if (error) throw new ApiError(error.message, 403);
    return ok(data || { messages: [], hasMore: false });
  }
  if (/^\/groups\/\d+\/requests$/.test(url)) {
    const { data, error } = await supabase.rpc('pending_group_requests', { p_group_id: Number(url.split('/')[2]) });
    if (error) throw new ApiError(error.message);
    return ok(data || []);
  }

  if (url === '/sessions') {
    const { data, error } = await supabase.rpc('my_sessions');
    if (error) throw new ApiError(error.message);
    const cache = new Map();
    const enriched = await Promise.all((data || []).map((s) => enrichSession(s, viewer.id, cache)));
    return ok(enriched);
  }
  if (/^\/sessions\/\d+\/messages(?:\?.*)?$/.test(url)) {
    const [path, query] = url.split('?');
    const id = Number(path.split('/')[2]);
    const before = new URLSearchParams(query || '').get('before');
    const { data, error } = await supabase.rpc('my_session_messages', { p_session_id: id, p_before: before ? Number(before) : null });
    if (error) throw new ApiError(error.message, 404);
    return ok(data || { messages: [], hasMore: false });
  }

  if (url === '/sessions/pending-acceptances') {
    const { data, error } = await supabase.rpc('pending_acceptances');
    if (error) throw new ApiError(error.message);
    const cache = new Map();
    const enriched = await Promise.all((data || []).map((s) => enrichSession(s, viewer.id, cache)));
    return ok(enriched);
  }
  if (url.startsWith('/sessions/') && !url.endsWith('/ics')) {
    const id = Number(url.slice('/sessions/'.length));
    const { data, error } = await supabase.rpc('my_session', { p_session_id: id });
    if (error) throw new ApiError(error.message, 404);
    return ok(await enrichSession(data, viewer.id));
  }

  if (url === '/reflections') {
    const { data: rows, error } = await supabase
      .from('reflection_logs')
      .select('*')
      .eq('user_id', viewer.id)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw new ApiError(error.message);

    const last = rows?.[0];
    const lastDays = last
      ? Math.floor((Date.now() - new Date(last.created_at).getTime()) / 86_400_000)
      : null;
    const { data: profile } = await supabase
      .from('profiles')
      .select('pending_checkin')
      .eq('id', viewer.id)
      .single();
    const pendingFromAdmin = !!profile?.pending_checkin;
    // Weekly means a week, as the email reminder already assumes.
    const dueFromTime = lastDays === null || lastDays >= 7;

    return ok({
      entries: (rows || []).map((r) => ({
        id: r.id,
        support_needed: r.support_needed,
        managed_well: r.managed_well,
        extracted_gaps: Array.isArray(r.extracted_gaps) ? r.extracted_gaps : [],
        extracted_strengths: Array.isArray(r.extracted_strengths) ? r.extracted_strengths : [],
        esco_uris: r.esco_uris || {},
        classifier_source: r.classifier_source,
        applied: !!r.applied,
        created_at: r.created_at,
      })),
      dueForCheckIn: pendingFromAdmin || dueFromTime,
      pendingFromAdmin,
      lastEntryDays: lastDays,
    });
  }

  if (url === '/admin/scorecard') {
    const { data, error } = await supabase.rpc('admin_scorecard');
    if (error) throw new ApiError(error.message);
    return ok(data);
  }
  if (url === '/admin/programme') {
    const { data, error } = await supabase.rpc('admin_programme_overview');
    if (error) throw new ApiError(error.message);
    return ok(data);
  }
  if (url === '/admin/fields-of-study') {
    const { data, error } = await supabase.rpc('admin_fields_of_study', { p_skill_limit: 12 });
    if (error) throw new ApiError(error.message);
    return ok(data);
  }
  if (url === '/admin/stats') {
    const { data, error } = await supabase.rpc('admin_stats');
    if (error) throw new ApiError(error.message);
    return ok(data);
  }
  if (url === '/admin/kpis' || url.startsWith('/admin/kpis?')) {
    const params = new URLSearchParams(url.split('?')[1] || '');
    const org = params.get('org');
    const { data, error } = await supabase.rpc('admin_pm_kpis', { p_org: org || null });
    if (error) throw new ApiError(error.message);
    return ok(data);
  }
  if (url === '/admin/directory-access-health') {
    const { data, error } = await supabase.rpc('directory_access_health');
    if (error) throw new ApiError(error.message);
    return ok(data);
  }
  if (url === '/admin/ai-runs' || url.startsWith('/admin/ai-runs?')) {
    const params = new URLSearchParams(url.split('?')[1] || '');
    const limit = Math.min(200, Math.max(1, Number(params.get('limit')) || 100));
    const { data, error } = await supabase.from('ai_runs')
      .select('feature,model,status,latency_ms,prompt_version,error_code,created_at')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw new ApiError(error.message);
    return ok(data || []);
  }
  if (url === '/admin/retention') {
    const { data, error } = await supabase.rpc('admin_retention_settings');
    if (error) throw new ApiError(error.message);
    return ok(data);
  }
  if (url === '/admin/request-settings') {
    const { data, error } = await supabase.rpc('pm_request_settings', {
      p_weekly: null, p_pending: null, p_cooldown: null,
    });
    if (error) throw new ApiError(error.message);
    return ok(data);
  }
  if (url === '/admin/owner-stats') {
    const { data, error } = await supabase.rpc('platform_owner_stats');
    if (error) throw new ApiError(error.message);
    return ok(data);
  }
  if (url === '/admin/privacy-status') {
    const { data, error } = await supabase.rpc('privacy_status');
    if (error) throw new ApiError(error.message);
    return ok(data);
  }
  if (url === '/admin/knowledge-graph' || url.startsWith('/admin/knowledge-graph?')) {
    const params = new URLSearchParams(url.split('?')[1] || '');
    const org = params.get('org');
    const language = params.get('language');
    const { data, error } = await supabase.rpc('knowledge_graph', {
      p_org: org || null,
      p_language: language || null,
    });
    if (error) throw new ApiError(error.message);
    return ok(data);
  }
  if (url === '/admin/access-requests' || url.startsWith('/admin/access-requests?')) {
    const params = new URLSearchParams(url.split('?')[1] || '');
    const limit = Number(params.get('limit') || 100);
    const { data, error } = await supabase.rpc('platform_access_requests', { p_limit: limit });
    if (error) throw new ApiError(error.message);
    return ok(data);
  }
  if (url === '/admin/feedback' || url.startsWith('/admin/feedback?')) {
    const params = new URLSearchParams(url.split('?')[1] || '');
    const status = params.get('status') || null;
    const { data, error } = await supabase.rpc('list_feedback', { p_status: status });
    if (error) throw new ApiError(error.message);
    const ids = (data || []).map((item) => item.id);
    const { data: deliveries } = ids.length
      ? await supabase.from('feedback_delivery').select('feedback_id,status,created_at,sent_at,last_error').in('feedback_id', ids)
      : { data: [] };
    const byFeedback = new Map((deliveries || []).map((item) => [item.feedback_id, item]));
    return ok((data || []).map((item) => ({ ...item, delivery: byFeedback.get(item.id) || { status: 'demo' } })));
  }
  if (url.startsWith('/admin/users')) {
    const params = new URLSearchParams(url.split('?')[1] || '');
    const limit = Number(params.get('limit') || 100);
    const offset = Number(params.get('offset') || 0);
    const { data, error } = await supabase.rpc('admin_users', { p_limit: limit, p_offset: offset });
    if (error) throw new ApiError(error.message);
    return ok(data);
  }
  if (url === '/admin/audit' || url.startsWith('/admin/audit?')) {
    const params = new URLSearchParams(url.split('?')[1] || '');
    const limit = Number(params.get('limit') || 100);
    const { data, error } = await supabase.rpc('admin_audit', { p_limit: limit });
    if (error) throw new ApiError(error.message);
    return ok(data);
  }
  if (url === '/admin/audit/export') {
    const { data, error } = await supabase.rpc('admin_audit', { p_limit: 10000 });
    if (error) throw new ApiError(error.message);
    const csvEscape = (v) => {
      const s = String(v ?? '');
      return /[,"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = 'id,created_at,actor_email,action,target_type,target_id,ip,metadata_json\n';
    const body = (data?.entries || []).map((r) => [
      r.id, r.created_at, r.actor?.email ?? '', r.action,
      r.target_type, r.target_id ?? '', r.ip ?? '', JSON.stringify(r.metadata || {}),
    ].map(csvEscape).join(',')).join('\n');
    return ok(new Blob([header + body], { type: 'text/csv' }));
  }
  if (url === '/admin/template') {
    const csv =
      'name,email,department,current_role,program,cohort_year,persona,tenure_years,location,linkedin_url,linkedin_headline,external_source,external_id,manager_email,can_teach,wants_to_learn\n' +
      'Jane Smith,jane.smith@university.edu,MSc Management,Research Assistant,MSc Management,2024,student,3,London,https://www.linkedin.com/in/jane-smith,Research Assistant at ESSEC,essec,ESSEC-001,sarah.lead@university.edu,"React,TypeScript","system design,leadership"\n' +
      'John Doe,john.doe@university.edu,MBA,Consultant,MBA,2019,alumnus,1,New York,https://www.linkedin.com/in/john-doe,Consultant and ESSEC alumnus,essec,ESSEC-002,frank.wu@university.edu,"Excel","financial modeling,Python"\n';
    return ok(new Blob([csv], { type: 'text/csv' }));
  }

  throw new ApiError(`Unhandled GET ${url}`, 404);
}

async function post(url, body = {}, opts = {}) {
  if (url === '/access-requests') {
    const honeypot = (body.website || body.url || body.company_website || body.honeypot || '').toString().trim();
    if (honeypot) throw new ApiError('invalid_submission', 400);

    const name = (body.name || '').toString().trim();
    const email = (body.email || body.work_email || '').toString().trim().toLowerCase();
    const company = (body.company || '').toString().trim();
    const companySize = (body.company_size || body.companySize || '').toString().trim();
    const role = (body.role || '').toString().trim();
    const note = (body.note || '').toString().trim();

    if (!name || !email || !company || !companySize || !role) {
      throw new ApiError('required_fields_missing', 400);
    }
    if (!EMAIL_RE.test(email)) throw new ApiError('invalid_email', 400);
    if (note.length > 2000) throw new ApiError('note_too_long', 400);

    const { error } = await supabase.functions.invoke('request-access', {
      body: { name, email, company, company_size: companySize, role, note },
    });
    if (error?.message?.includes('request_already_open')) throw new ApiError('request_already_open', 409);
    if (error) throw new ApiError(error.message, 400);
    return ok({ ok: true }, 201);
  }

  const viewer = await getViewer();

  if (url === '/discovery/feedback') {
    if (!body.thread_id || typeof body.helpful !== 'boolean') throw new ApiError('invalid_discovery_feedback', 400);
    const { data, error } = await supabase.from('discovery_feedback').upsert({
      user_id: viewer.id,
      thread_id: body.thread_id,
      profile_id: body.profile_id || null,
      helpful: body.helpful,
      reason: String(body.reason || '').trim().slice(0, 500) || null,
    }, { onConflict: 'user_id,thread_id' }).select('id,helpful').single();
    if (error) throw new ApiError(error.message);
    return ok(data, 201);
  }

  if (url === '/discovery/matches' || url === '/discovery/draft') {
    // A local build can point at a test copy of the function; production
    // leaves this unset and calls the real one.
    const name = import.meta.env.VITE_DISCOVERY_FUNCTION || 'discovery-assistant';
    const payload = { ...body, lang: body.lang || getLang(), action: url.endsWith('/draft') ? 'draft' : 'chat' };
    const { data, error } = opts.onProgress
      ? await invokeWithProgress(name, payload, opts.onProgress)
      : await invokeUserFunction(name, payload);
    if (error || data?.error) throw await edgeFunctionError(error, data, 'ai_request_failed');
    return ok(data);
  }

  if (url === '/users/me/consents') {
    const { data, error } = await supabase.rpc('record_consent', {
      p_purpose: body.purpose,
      p_text_version: CONSENT_VERSIONS[body.purpose],
      p_locale: getLang(),
    });
    if (error) throw new ApiError(error.message);
    return ok(data, 201);
  }

  if (url === '/users/me/consents/cv/withdraw') {
    const { data, error } = await invokeUserFunction('withdraw-cv-consent', {});
    if (error || data?.error) throw await edgeFunctionError(error, data, 'cv_withdrawal_unavailable');
    if (data?.cleanup_complete !== true) throw new ApiError('cv_upload_cleanup_pending', 503);
    return ok(data);
  }

  if (url === '/users/me/skills') {
    const { skill, type, example_project } = body;
    const example = type === 'can_teach' ? (example_project || '').toString().trim() : '';
    const { data, error } = await supabase
      .from('skills')
      .insert({ user_id: viewer.id, skill: skill.trim(), type, example_project: example })
      .select()
      .single();
    if (error) throw new ApiError(error.message);
    return ok(data, 201);
  }

  if (url === '/users/me/unavailable-periods') {
    if (!body.start_date || !body.end_date) throw new ApiError('start_date and end_date are required', 400);
    if (body.end_date < body.start_date) throw new ApiError('end_date must be on or after start_date', 400);
    const { data, error } = await supabase
      .from('mentorship_unavailable_periods')
      .insert({
        user_id: viewer.id,
        start_date: body.start_date,
        end_date: body.end_date,
        note: (body.note || '').toString().trim() || null,
      })
      .select('id, start_date, end_date, note')
      .single();
    if (error) throw new ApiError(error.message);
    return ok(data, 201);
  }

  if (url === '/users/me/career') {
    const payload = {
      user_id: viewer.id,
      role_title: body.role,
      department: body.department,
      company: body.company || '',
      description: firstPersonize(body.description || ''),
      start_year: body.start_year ?? null,
      start_month: body.start_month ?? null,
      end_year: body.end_year ?? null,
      end_month: body.end_month ?? null,
    };
    const { data, error } = await supabase.from('career_history').insert(payload).select().single();
    if (error) throw new ApiError(error.message);
    return ok({ ...data, role: data.role_title }, 201);
  }

  if (url === '/users/me/onboarding') {
    const { error } = await supabase.rpc('save_onboarding', {
      p_name: body.name ?? null,
      p_department: body.department,
      p_seniority: body.seniority ?? null,
      p_job_title: body.current_role || body.job_title || '',
      p_bio: body.bio || '',
      p_shadow_role_response: body.shadow_role_response ?? null,
      p_tenure_years: parseInt(body.tenure_years || 0, 10),
      p_location: body.location || '',
      p_career: (body.career || []).map((c) => ({
        role_title: c.role,
        department: c.department,
        company: c.company || '',
        description: firstPersonize(c.description || ''),
        start_year: c.start_year ?? null,
        start_month: c.start_month ?? null,
        end_year: c.end_year ?? null,
        end_month: c.end_month ?? null,
      })),
      p_can_teach: (body.can_teach || []).map((s) => typeof s === 'string' ? { skill: s } : {
        skill: s.skill,
        example_project: s.example_project || '',
      }),
      p_wants_to_learn: body.wants_to_learn || [],
      p_program: body.program || '',
      p_cohort_year: body.cohort_year ? parseInt(body.cohort_year, 10) : null,
      p_persona: body.persona || null,
      p_linkedin_url: body.linkedin_url || null,
      p_linkedin_headline: body.linkedin_headline || null,
    });
    if (error) throw new ApiError(error.message);
    return ok({
      id: viewer.id,
      name: body.name,
      department: body.department,
      job_title: body.current_role || body.job_title || '',
      current_role: body.current_role || body.job_title || '',
      location: body.location || '',
      bio: body.bio || '',
      program: body.program || '',
      ...(body.cohort_year ? { cohort_year: Number(body.cohort_year) } : {}),
      ...(body.persona ? { role: body.persona } : {}),
      onboarding_complete: true,
    });
  }

  if (url === '/sessions') {
    const { data, error } = await supabase.rpc('request_conversation', {
      p_mentor_id: body.mentor_id,
      p_title: body.title,
      p_message: body.message?.trim() || '',
      p_scheduled_at: body.scheduled_at || null,
      p_duration_minutes: body.duration_minutes || 60,
      p_pre_session_question: body.pre_session_question || '',
      p_topics: body.topics ?? null,
      p_idempotency_key: body.idempotency_key || crypto.randomUUID(),
      p_follow_up_intent: body.follow_up_intent || 'one_off',
      // The saved search this request comes from; the server links the two in the same transaction.
      ...(body.thread_id ? { p_thread_id: body.thread_id } : {}),
    });
    if (error) throw new ApiError(error.message, error.code === 'P0001' || error.code === '23514' ? 400 : 500);
    return ok(await enrichSession(data, viewer.id), 201);
  }

  if (/^\/sessions\/\d+\/messages$/.test(url)) {
    const id = Number(url.split('/')[2]);
    const { data, error } = await supabase.rpc('send_session_message', {
      p_session_id: id,
      p_body: body.body,
      p_client_id: body.client_id,
    });
    if (error) throw new ApiError(error.message);
    return ok(data, 201);
  }

  if (url === '/users/me/skills/batch') {
    const { error } = await supabase.rpc('save_my_skills', {
      p_type: body.type,
      p_skills: body.skills,
    });
    if (error) throw new ApiError(error.message);
    return ok(null);
  }

  if (/^\/sessions\/\d+\/read$/.test(url)) {
    const id = Number(url.split('/')[2]);
    const { error } = await supabase.rpc('mark_session_read', { p_session_id: id });
    if (error) throw new ApiError(error.message, 404);
    return ok({ id, read: true });
  }

  if (/^\/sessions\/\d+\/archive$/.test(url)) {
    const id = Number(url.split('/')[2]);
    const { error } = await supabase.rpc('set_peer_conversation_archived', {
      p_session_id: id,
      p_archived: Boolean(body.archived),
    });
    if (error) throw new ApiError(error.message, 404);
    return ok({ id, archived: Boolean(body.archived) });
  }

  if (/^\/sessions\/\d+\/acknowledge$/.test(url)) {
    const id = Number(url.split('/')[2]);
    const { error } = await supabase.rpc('acknowledge_session', { p_session_id: id });
    if (error) throw new ApiError(error.message);
    return ok({ id, acknowledged: true });
  }

  if (url === '/connections') {
    const { data, error } = await supabase.rpc('upsert_connection', {
      p_addressee_id: body.addressee_id,
      p_status: body.status || 'pending',
    });
    if (error) throw new ApiError(error.message);
    return ok(data, 201);
  }

  if (url === '/groups') {
    const { data, error } = await supabase.rpc('create_group', {
      p_name: body.name || '',
      p_description: body.description || '',
    });
    if (error) throw new ApiError(error.message);
    return ok(data, 201);
  }

  if (/^\/groups\/\d+\/join$/.test(url)) {
    const id = Number(url.split('/')[2]);
    const { error } = await supabase.rpc('request_group_join', { p_group_id: id, p_reason: body.reason });
    if (error) throw new ApiError(error.message);
    return ok({ ok: true });
  }
  if (/^\/groups\/\d+\/requests$/.test(url)) {
    const { error } = await supabase.rpc('review_group_join', { p_group_id: Number(url.split('/')[2]), p_user_id: body.user_id, p_accept: body.accept });
    if (error) throw new ApiError(error.message);
    return ok({ ok: true });
  }

  if (/^\/groups\/\d+\/messages$/.test(url)) {
    const id = Number(url.split('/')[2]);
    const { data, error } = await supabase.rpc('send_group_message', { p_group_id: id, p_body: body.body, p_client_id: body.client_id });
    if (error) throw new ApiError(error.message, 403);
    return ok(data, 201);
  }
  if (/^\/groups\/\d+\/read$/.test(url)) {
    const id = Number(url.split('/')[2]);
    const { error } = await supabase.rpc('mark_group_read', { p_group_id: id });
    if (error) throw new ApiError(error.message, 403);
    return ok({ id, read: true });
  }

  if (url === '/feedback') {
    const { data, error } = await supabase.rpc('submit_feedback', {
      p_category: body.category || 'general',
      p_message: body.message || '',
    });
    if (error) throw new ApiError(error.message);
    return ok(data, 201);
  }

  if (url === '/reflections') {
    const { data: row, error } = await supabase
      .from('reflection_logs')
      .insert({
        user_id: viewer.id,
        support_needed: (body.support_needed || '').trim(),
        managed_well: (body.managed_well || '').trim(),
      })
      .select()
      .single();
    if (error) throw new ApiError(error.message);
    // Acknowledge the admin nudge
    await supabase.rpc('acknowledge_checkin');
    // Block on classification but cap the wait so the Save button never
    // hangs for tens of seconds when the edge function is slow. The
    // dashboard reloads on submit and the Re-run classification button
    // covers the case where the row comes back unclassified.
    const classified = await classifyReflectionWithRetry(row.id, { invocations: 1, budgetMs: 2500 });
    return ok({ ...(classified || row), applied: false }, 201);
  }

  if (/^\/reflections\/\d+\/reclassify$/.test(url)) {
    const id = Number(url.split('/')[2]);
    const result = await classifyReflectionWithRetry(id, { invocations: 3, budgetMs: 15000 });
    if (!result) throw new ApiError('reclassify_failed', 502);
    const cs = (result.classifier_source || '').trim().toLowerCase();
    if (!cs || cs === 'unclassified') {
      // We refetched the row but the classifier still couldn't tag it.
      // Surface a 502 rather than a false-success so the UI keeps prompting
      // the user to retry.
      const err = new ApiError('reclassify_unclassified', 502);
      err.payload = result;
      throw err;
    }
    return ok(result);
  }

  if (/^\/reflections\/\d+\/apply$/.test(url)) {
    const id = Number(url.split('/')[2]);
    const { data, error } = await supabase.rpc('apply_reflection', {
      p_reflection_id: id,
      p_gaps: body.gaps ?? null,
      p_strengths: body.strengths ?? null,
    });
    if (error) throw new ApiError(error.message);
    return ok(data);
  }

  if (url === '/profile/ingest') {
    if (!(body instanceof FormData)) throw new ApiError('expected_form_data', 400);
    const file = body.get('file');
    const kind = 'cv';
    if (!file) throw new ApiError('no_file', 400);
    const path = await uploadToStorage('profile-uploads', viewer.id, file);
    const { data, error } = await invokeUserFunction('profile-ingest', { storage_path: path, kind, lang: browserLanguage() });
    if (error || data?.error) {
      await supabase.storage.from('profile-uploads').remove([path]);
      throw await edgeFunctionError(error, data, 'profile_ingest_failed');
    }
    return ok(data);
  }

  if (/^\/profile\/ingest\/\d+\/accept$/.test(url)) {
    const id = Number(url.split('/')[3]);
    const { error } = await supabase
      .from('profile_drafts')
      .update({ accepted_json: body.accepted_json || body.accepted, accepted_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', viewer.id);
    if (error) throw new ApiError(error.message);
    return ok({ ok: true });
  }

  if (url.startsWith('/admin/upload')) {
    if (!(body instanceof FormData)) throw new ApiError('expected_form_data', 400);
    const file = body.get('file');
    const params = new URLSearchParams(url.split('?')[1] || '');
    const mode = params.get('mode') || 'insert';
    if (!file) throw new ApiError('no_file', 400);
    const path = await uploadToStorage('imports', `${viewer.id}/imports`, file);
    const { data, error } = await supabase.functions.invoke('admin-create-user', {
      body: { storage_path: path, mode },
    });
    if (error) throw new ApiError(error.message);
    return ok(data);
  }

  if (url === '/admin/rematch') {
    const { data, error } = await supabase.rpc('admin_start_rematch');
    if (error) throw new ApiError(error.message);
    return ok({ matchesGenerated: 0, queued: data ?? 0, message: `Matching queued for ${data ?? 0} profiles.` });
  }

  if (/^\/sessions\/\d+\/outcomes$/.test(url)) {
    const sessionId = Number(url.split('/')[2]);
    const idempotencyKey = body.idempotency_key || crypto.randomUUID();
    const { data, error } = await supabase.rpc('pm_record_outcome', {
      p_session_id: sessionId,
      p_kind: body.kind,
      p_idempotency_key: idempotencyKey,
      p_occurred_at: null,
    });
    if (error) throw new ApiError(error.message);
    return ok(data, 201);
  }

  if (/^\/sessions\/\d+\/benefit$/.test(url)) {
    const { data, error } = await supabase.rpc('record_meeting_benefit', { p_session_id: Number(url.split('/')[2]), p_answer: body.answer });
    if (error) throw new ApiError(error.message);
    return ok(data);
  }

  if (url === '/continuation-intent') {
    const { data, error } = await supabase.rpc('pm_record_continuation_intent', {
      p_cohort_term: body.cohort_term || 'Next term',
      p_answer: body.answer,
    });
    if (error) throw new ApiError(error.message);
    return ok(data, 201);
  }

  if (url === '/admin/outreach-targets') {
    const { data, error } = await supabase.rpc('pm_upsert_outreach_target', {
      p_profile_id: body.profile_id,
      p_email: body.email || '',
      p_persona: body.persona,
      p_cohort_term: body.cohort_term || 'All',
    });
    if (error) throw new ApiError(error.message);
    return ok(data, 201);
  }

  if (url === '/admin/broadcast-checkin') {
    const { data, error } = await supabase.rpc('admin_broadcast_checkin');
    if (error) throw new ApiError(error.message);
    return ok({
      recipients: data,
      sentAt: new Date().toISOString(),
      message: `Check-in nudge queued for ${data} employees.`,
    });
  }

  if (url === '/admin/organizations') {
    const name = (body.name || '').toString().trim();
    const type = body.type === 'inter' ? 'inter' : 'intra';
    const { data, error } = await supabase.rpc('platform_create_organization', { p_name: name, p_type: type });
    if (error) throw new ApiError(error.message);
    return ok(data, 201);
  }

  if (/^\/admin\/users\/[^/]+\/erase$/.test(url)) {
    const { data, error } = await invokeUserFunction('delete-account', { user_id: url.split('/')[3] });
    if (error || data?.error) throw await edgeFunctionError(error, data, 'erase_failed');
    return ok(data);
  }

  if (url === '/users/me/delete') {
    const { data, error } = await invokeUserFunction('delete-account', { confirm: 'DELETE' });
    if (error || data?.error) throw await edgeFunctionError(error, data, 'erase_failed');
    return ok(data);
  }

  if (/^\/admin\/users\/[^/]+\/reset-password$/.test(url)) {
    const id = url.split('/')[3];
    const { data, error } = await supabase.functions.invoke('admin-reset-password', { body: { user_id: id } });
    if (error) throw new ApiError(error.message);
    return ok(data);
  }

  throw new ApiError(`Unhandled POST ${url}`, 404);
}

async function put(url, body = {}) {
  const viewer = await getViewer();

  if (/^\/discovery\/threads\/[^/]+$/.test(url)) {
    const id = url.split('/')[3];
    const changes = {};
    if (typeof body.archived === 'boolean') changes.archived = body.archived;
    if (body.intent === 'one_off' || body.intent === 'ongoing') changes.intent = body.intent;
    if (body.selected_person_id === null || typeof body.selected_person_id === 'string') {
      changes.selected_person_id = body.selected_person_id;
    }
    changes.updated_at = new Date().toISOString();
    const { data, error } = await supabase.from('discovery_threads')
      .update(changes)
      .eq('id', id)
      .eq('user_id', viewer.id)
      .select('id,title,intent,turns,selected_person_id,session_id,archived,created_at,updated_at')
      .single();
    if (error) throw new ApiError(error.message);
    return ok(data);
  }

  if (url === '/users/me') {
    const allowed = [
      // `name` is deliberately absent — users cannot change their own name
      // (enforced DB-side by guard_profile_writes since 0024).
      'department', 'seniority', 'bio',
      'tenure_years', 'location',
      // School fields — program + "class of" year.
      // `program` is assigned by the school and deliberately not writable here.
      'cohort_year', 'linkedin_url', 'linkedin_headline',
      'reflection_email_reminders',
      // Personal availability — drives whether the user shows up as a
      // mentor candidate.
      'mentorship_paused', 'mentorship_unavailable_until', 'mentorship_note',
      'weekly_meeting_limit', 'monthly_meeting_limit',
      // Optional monthly goal — feeds the soft nudge on the dashboard.
      'monthly_session_goal',
      // Keeps the member's data away from the AI (GDPR Art. 21).
      'ai_opt_out',
    ];
    const update = {};
    for (const k of allowed) if (Object.prototype.hasOwnProperty.call(body, k)) {
      if (k === 'cohort_year') {
        update[k] = body[k] === '' || body[k] == null ? null : Number(body[k]);
        if (update[k] !== null && !Number.isInteger(update[k])) throw new ApiError('invalid_cohort_year', 400);
      } else update[k] = body[k];
    }
    if (Object.prototype.hasOwnProperty.call(body, 'current_role')) update.job_title = body.current_role;
    const { error } = await supabase.from('profiles').update(update).eq('id', viewer.id);
    if (error) throw new ApiError(error.message);
    return ok(await loadProfile(viewer.id, viewer.id));
  }

  if (/^\/users\/me\/skills\/\d+$/.test(url)) {
    const id = Number(url.split('/')[4]);
    const { data, error } = await supabase
      .from('skills')
      .update({ example_project: body.example_project || '' })
      .eq('id', id)
      .eq('user_id', viewer.id)
      .select()
      .single();
    if (error) throw new ApiError(error.message);
    return ok(data);
  }

  if (/^\/users\/me\/career\/\d+$/.test(url)) {
    const id = Number(url.split('/')[4]);
    const update = {};
    if (Object.prototype.hasOwnProperty.call(body, 'role')) update.role_title = body.role;
    for (const k of ['department','company','description','start_year','start_month','end_year','end_month']) {
      if (Object.prototype.hasOwnProperty.call(body, k)) update[k] = body[k];
    }
    if (Object.prototype.hasOwnProperty.call(update, 'description')) {
      update.description = firstPersonize(update.description || '');
    }
    const { data, error } = await supabase
      .from('career_history')
      .update(update)
      .eq('id', id)
      .eq('user_id', viewer.id)
      .select()
      .single();
    if (error) throw new ApiError(error.message);
    return ok({ ...data, role: data.role_title });
  }

  if (/^\/sessions\/\d+$/.test(url)) {
    const id = Number(url.split('/')[2]);
    let session;
    if (body.edit_request) {
      const { data, error } = await supabase.rpc('edit_pending_session_request', {
        p_session_id: id, p_title: body.title, p_question: body.pre_session_question,
      });
      if (error) throw new ApiError(error.message);
      session = data;
    } else if (body.status === 'scheduled') {
      const { data, error } = await supabase.rpc('accept_session', {
        p_session_id: id, p_scheduled_at: body.scheduled_at || null,
      });
      if (error) throw new ApiError(error.message);
      session = data;
    } else if (body.status === 'completed') {
      // Per-role completion: send the matching reflection/rating to the RPC
      const role = (await supabase.rpc('my_session', { p_session_id: id })).data;
      const isMentor = role?.mentor_id === viewer.id;
      const refl = isMentor ? body.mentor_reflection : body.reflection;
      const rating = isMentor ? body.mentor_rating : body.mentee_rating;
      const { data, error } = await supabase.rpc('complete_session', {
        p_session_id: id,
        p_reflection: refl ?? null,
        p_rating: rating ?? null,
      });
      if (error) throw new ApiError(error.message);
      session = data;
    } else if (body.status === 'cancelled' || body.status === 'declined') {
      const { data, error } = await supabase.rpc('cancel_session', {
        p_session_id: id, p_status: body.status,
      });
      if (error) throw new ApiError(error.message);
      session = data;
    } else if (body.respond_time !== undefined) {
      const { data, error } = await supabase.rpc('respond_session_time', {
        p_session_id: id, p_accept: body.respond_time, p_proposal_revision: body.proposal_revision,
      });
      if (error) throw new ApiError(error.message);
      session = data;
    } else if (body.scheduled_at !== undefined) {
      const { data, error } = await supabase.rpc('reschedule_session', {
        p_session_id: id, p_scheduled_at: body.scheduled_at,
      });
      if (error) throw new ApiError(error.message);
      session = data;
    } else {
      // Field-only update (reflection text, rating after-the-fact) — routed
      // through a security-definer RPC that enforces participant-only,
      // role-scoped writes. The RPC figures out the caller's role, so we
      // collapse the mentor/mentee variants into a single reflection +
      // rating pair.
      const refl = Object.prototype.hasOwnProperty.call(body, 'mentor_reflection')
        ? body.mentor_reflection
        : (Object.prototype.hasOwnProperty.call(body, 'reflection') ? body.reflection : null);
      const rating = Object.prototype.hasOwnProperty.call(body, 'mentor_rating')
        ? body.mentor_rating
        : (Object.prototype.hasOwnProperty.call(body, 'mentee_rating') ? body.mentee_rating : null);
      const { data, error } = await supabase.rpc('update_session_feedback', {
        p_session_id: id,
        p_reflection: refl ?? null,
        p_rating: rating ?? null,
      });
      if (error) throw new ApiError(error.message);
      session = data;
    }
    let calendarSyncWarning = false;
    const syncCalendar = body.respond_time === true
      || body.status === 'scheduled'
      || (body.status === 'cancelled' && Boolean(session.scheduled_at));
    if (syncCalendar) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const { data, error } = await invokeUserFunction('calendar-provider', { action: 'sync_session_events', session_id: id });
          calendarSyncWarning = Boolean(error || data?.error);
        } catch { calendarSyncWarning = true; }
        if (!calendarSyncWarning) break;
      }
    }
    return ok({ ...await enrichSession(session, viewer.id), calendarSyncWarning });
  }

  if (/^\/admin\/access-requests\/\d+$/.test(url)) {
    const id = Number(url.split('/')[3]);
    const { data, error } = await supabase.rpc('platform_update_access_request', {
      p_id: id,
      p_status: body.status,
    });
    if (error) throw new ApiError(error.message);
    return ok(data);
  }

  if (url === '/admin/org-privacy') {
    const payload = {
      p_type: body.type ?? null,
      p_min_team_dashboard_size: body.min_team_dashboard_size ?? null,
    };
    const { data, error } = await supabase.rpc('set_org_privacy', payload);
    if (error) throw new ApiError(error.message);
    return ok(data);
  }

  if (url === '/admin/retention') {
    const { data, error } = await supabase.rpc('admin_set_retention_settings', { p_settings: body });
    if (error) throw new ApiError(error.message);
    return ok(data);
  }
  if (url === '/admin/request-settings') {
    const { data, error } = await supabase.rpc('pm_request_settings', {
      p_weekly: body.weekly ?? null,
      p_pending: body.pending ?? null,
      p_cooldown: body.cooldown ?? null,
    });
    if (error) throw new ApiError(error.message);
    return ok(data);
  }

  // Org-scoped admin asks platform owners to flip intra<->inter.
  // The platform admins see the resulting request in the existing feedback
  // queue and act on it via set_org_privacy.
  if (url === '/admin/org-privacy/request') {
    const { data, error } = await supabase.rpc('request_org_tier_change', {
      p_requested_type: body.type,
      p_note: body.note ?? '',
    });
    if (error) throw new ApiError(error.message);
    return ok(data);
  }

  if (/^\/admin\/feedback\/\d+$/.test(url)) {
    const id = Number(url.split('/')[3]);
    const { data, error } = await supabase.rpc('update_feedback_status', {
      p_id: id,
      p_status: body.status,
    });
    if (error) throw new ApiError(error.message);
    return ok(data);
  }

  if (/^\/admin\/users\/[^/]+$/.test(url)) {
    const id = url.split('/')[3];
    if (Object.prototype.hasOwnProperty.call(body, 'manager_email')) {
      const { error } = await supabase.rpc('admin_set_manager', {
        p_user_id: id, p_manager_email: body.manager_email,
      });
      if (error) throw new ApiError(error.message);
    }
    if (Object.prototype.hasOwnProperty.call(body, 'role')) {
      const { error } = await supabase.rpc('admin_set_role', {
        p_user_id: id, p_role: body.role,
      });
      if (error) throw new ApiError(error.message);
    }
    if (body.deactivate === true) {
      const { error } = await supabase.rpc('admin_deactivate', { p_user_id: id });
      if (error) throw new ApiError(error.message);
    }
    return ok({ ok: true });
  }

  throw new ApiError(`Unhandled PUT ${url}`, 404);
}

async function del(url) {
  const viewer = await getViewer();

  const message = url.match(/^\/(sessions|groups)\/(\d+)\/messages\/(\d+)$/);
  if (message) {
    const { data, error } = await supabase.rpc(message[1] === 'sessions' ? 'unsend_session_message' : 'unsend_group_message', {
      p_thread_id: Number(message[2]), p_message_id: Number(message[3]),
    });
    if (error) throw new ApiError(error.message, error.message === 'not_found' ? 404 : 500);
    return ok(data);
  }

  if (/^\/sessions\/\d+\/delete$/.test(url)) {
    const id = Number(url.split('/')[2]);
    const { error } = await supabase.rpc('delete_peer_conversation', { p_session_id: id });
    if (error) throw new ApiError(error.message, 404);
    return ok({ id, deleted: true });
  }

  if (/^\/discovery\/threads\/[0-9a-f-]+$/i.test(url)) {
    const id = url.split('/')[3];
    const { error } = await supabase.from('discovery_threads').delete()
      .eq('id', id).eq('user_id', viewer.id);
    if (error) throw new ApiError(error.message);
    return ok({ ok: true });
  }

  if (/^\/users\/me\/skills\/\d+$/.test(url)) {
    const id = Number(url.split('/')[4]);
    const { error } = await supabase.from('skills').delete().eq('id', id).eq('user_id', viewer.id);
    if (error) throw new ApiError(error.message);
    return ok({ ok: true });
  }
  if (/^\/users\/me\/career\/\d+$/.test(url)) {
    const id = Number(url.split('/')[4]);
    const { error } = await supabase.from('career_history').delete().eq('id', id).eq('user_id', viewer.id);
    if (error) throw new ApiError(error.message);
    return ok({ ok: true });
  }
  if (/^\/reflections\/\d+$/.test(url)) {
    const id = Number(url.split('/')[2]);
    const { error } = await supabase.from('reflection_logs').delete().eq('id', id).eq('user_id', viewer.id);
    if (error) throw new ApiError(error.message);
    return ok({ ok: true });
  }
  if (/^\/users\/me\/unavailable-periods\/\d+$/.test(url)) {
    const id = Number(url.split('/')[4]);
    const { error } = await supabase.from('mentorship_unavailable_periods').delete().eq('id', id).eq('user_id', viewer.id);
    if (error) throw new ApiError(error.message);
    return ok({ ok: true });
  }
  if (/^\/groups\/\d+\/membership$/.test(url)) {
    const id = Number(url.split('/')[2]);
    const { error } = await supabase.rpc('leave_group', { p_group_id: id });
    if (error) throw new ApiError(error.message);
    return ok({ ok: true });
  }
  if (/^\/groups\/\d+\/join$/.test(url)) {
    const { error } = await supabase.rpc('withdraw_group_join', { p_group_id: Number(url.split('/')[2]) });
    if (error) throw new ApiError(error.message);
    return ok({ ok: true });
  }
  throw new ApiError(`Unhandled DELETE ${url}`, 404);
}

const api = {
  get: (url, opts) => get(url, opts),
  post: (url, body, opts) => post(url, body, opts),
  put: (url, body, opts) => put(url, body, opts),
  delete: (url, opts) => del(url, opts),
};

export default api;
