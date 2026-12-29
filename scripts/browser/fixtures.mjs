import { test as base, expect } from '@playwright/test';

const user = { id: 'viewer', name: 'Viewer Student', email: 'student@example.test', role: 'student', onboarding_complete: true };
const peer = { id: 'peer', name: 'Peer Mentor', department: 'Finance', job_title: 'Financial Analyst', skills: ['Financial modelling'] };

// Only the network boundary is replaced. Router, auth gates, layout and screens are real.
// Failures are thrown as the app's own ApiError, so a test sees what production sees:
//   failNext / failPut / failGet = path   uncertain (500), nothing saved
//   failAfterCommit = path                uncertain (500), but the write went through
//   refuseNext = { path, code }           refused (400), nothing saved
function fixtureApi(state, ApiError) {
  // Aggregated fixture data mirrors the privacy-safe RPC contract: there are
  // no person nodes or person-level edges, and every released cell is >= 5.
  function sampleKnowledgeGraph() {
    // Programmes and skills, as the 0095 function returns them: no people, and
    // every count at five or more. The pooled group comes without a name.
    const programs = ['MiM', 'MSc in Finance', 'SMIB', 'Global BBA', 'MBA', null];
    const programNodes = programs.map((label, index) => ({ id: `g:${index}`, kind: 'program', label, count: 12 - index }));
    const skills = ['Financial modelling', 'Valuation', 'Brand strategy', 'SQL', 'Python', 'Negotiation', 'Public speaking', 'Supply chain']
      .map((label, i) => ({ id: `s:${i}`, kind: 'skill', label, teachers: 8, learners: 7 }));
    const edges = [];
    programNodes.forEach((program, index) => {
      edges.push({ source: program.id, target: 's:1', type: index % 2 ? 'wants_to_learn' : 'can_teach', count: 6 });
      edges.push({ source: program.id, target: `s:${index}`, type: 'can_teach', count: 6 });
      if (index > 0) edges.push({ source: 'g:0', target: program.id, type: 'session', count: 8 });
    });
    // Skills offered together: modelling with valuation (strongest), and a chain.
    [['s:0', 's:1', 11], ['s:1', 's:6', 6], ['s:3', 's:4', 9], ['s:4', 's:0', 5], ['s:2', 's:6', 7], ['s:5', 's:6', 5]]
      .forEach(([source, target, count]) => edges.push({ source, target, type: 'skill_link', count }));
    return { nodes: [...programNodes, ...skills], edges, meta: { organizations: [{ id: 'org', name: 'ESSEC' }], languages: ['en', 'fr'] } };
  }

  const dropped = () => new ApiError('TypeError: Failed to fetch', 500);
  const payload = session => {
    const latest = state.messages[`/sessions/${session.id}/messages`]?.at(-1);
    const isMentor = session.mentor_id === state.user.id;
    const isMentee = session.mentee_id === state.user.id;
    return { ...session, isMentor: session.mentor_id === state.user.id, isMentee: session.mentee_id === state.user.id,
      viewer_completed: session.mentor_completed_at || session.mentee_completed_at
        ? Boolean(isMentor ? session.mentor_completed_at : isMentee ? session.mentee_completed_at : false)
        : session.viewer_completed,
      latest_message: latest?.body || null, latest_message_kind: latest?.kind || null };
  };
  const call = async (method, path, body, opts = {}) => {
    state.calls.push({ method, path, body });
    if (method === 'get' && state.holdLoads?.some(held => held.endsWith('*') ? path.startsWith(held.slice(0, -1)) : path === held)) {
      state.heldLoadStartedAt.push(Date.now());
      await new Promise(resolve => state.pendingLoads.push(resolve));
    }
    if (state.refuseNext?.path === path) { const { code } = state.refuseNext; state.refuseNext = null; throw new ApiError(code, 400); }
    if (method === 'post' && state.failNext === path) { state.failNext = null; throw dropped(); }
    if (method === 'put' && state.holdPut === path) {
      await new Promise(resolve => { state.resumePut = resolve; });
    }
    if (method === 'put' && state.failPut === path) { state.failPut = null; throw dropped(); }
    if (path === '/users/me/career' && method === 'post') {
      const row = { ...body, id: 8 };
      state.profile.career.push(row);
      return row;
    }
    if (state.feedback && path.startsWith('/admin/feedback')) {
      if (state.feedbackOffline) throw dropped();
      if (method === 'put') {
        const id = Number(path.split('/').at(-1));
        if (state.holdFeedback === id) await new Promise(resolve => { state.resumeFeedback = resolve; });
        return Object.assign(state.feedback.find(row => row.id === id), body);
      }
      const status = new URLSearchParams(path.split('?')[1]).get('status');
      return state.feedback.filter(row => !status || row.status === status);
    }
    if (method === 'get') {
      if (state.failGet === path) throw dropped();
      if (path === '/users/me') return state.profile || { ...state.user, skills: [], career: [] };
      if (path === '/users/me/terms-review') return { accepted: !state.needsLegalReview || (state.consents || []).some(row => row.purpose === 'terms_privacy' && row.text_version === '2026-11-14'), text_version: '2026-11-14' };
      if (path === '/users/me/skill-evidence') return [];
      if (path === '/users/me/capacity') return state.capacity || {};
      if (path === '/users/me/export') return { format: 'ment-export-1', profile: state.user, consents: state.consents || [] };
      if (path === '/reflections') return { entries: state.reflections || [], dueForCheckIn: !!state.reflectionDue, lastEntryDays: state.reflectionDue ? 4 : null };
      if (path === '/sessions') return state.sessions.filter(session => {
        const peerId = session.mentor_id === state.user.id ? session.mentee_id : session.mentor_id;
        return !(state.hiddenPeerIds?.[state.user.id] || []).includes(peerId);
      }).map(payload);
      if (/^\/groups\/\d+\/requests$/.test(path)) return state.groupRequests?.[path.split('/')[2]] || [];
      if (path === '/groups') return state.groups.map(group => ({ ...group, latest_message: state.messages[`/groups/${group.id}/messages`]?.at(-1)?.body || null }));
      if (path.startsWith('/directory?')) {
        if (state.strictDirectoryEmpty && new URLSearchParams(path.split('?')[1]).has('q')) return { people: [], total: 0, facets: { languages: ['fr', 'it'] } };
        // With a crowd configured, the fixture pages like the real directory.
        if (!state.directoryCrowd) return { people: [state.peer], total: state.directoryTotal ?? 1, facets: { languages: ['fr', 'it'] } };
        const query = new URLSearchParams(path.split('?')[1]);
        const limit = Math.min(Number(query.get('limit')), state.directoryCap ?? 100);
        const offset = Number(query.get('offset'));
        const people = Array.from({ length: state.directoryCrowd }, (_, index) => ({ ...state.peer, id: `crowd-${index + 1}`, name: `Person ${String(index + 1).padStart(3, '0')}` }));
        return { people: people.slice(offset, offset + limit), total: people.length, ...(state.directoryCap ? {} : { limit }), facets: { languages: ['fr', 'it'] } };
      }
      // A saved conversation and a peer profile, for the view-profile round trip.
      // threadDraft adds an invite drafted for the peer; threadSession is the request the search produced, if any.
      if (path === '/discovery/threads/thread') return { id: 'thread', session_id: state.threadSession ?? null, turns: [
        { role: 'user', content: 'Financial modelling' },
        { role: 'assistant', kind: 'matches', framed: true, content: 'I found someone who could be a great fit.', search_request: 'Financial modelling',
          matches: [{ ...state.peer, expertise: ['Financial modelling'], reasons: ['Teaches financial modelling.'] }] },
        ...(state.threadDraft ? [{ role: 'assistant', kind: 'draft', content: 'Hi Peer, a drafted invite.', search_request: 'Financial modelling',
          person: { ...state.peer, expertise: ['Financial modelling'], reasons: [] } }] : []),
      ] };
      if (path === `/users/${state.peer.id}`) return { ...state.peer, skills: [], career: [] };
      if (path.startsWith('/discovery/threads')) return state.savedSearches || [];
      if (path.startsWith('/skills/suggest')) return [];
      if (/^\/(sessions|groups)\/\d+\/messages/.test(path)) {
        const [messagePath] = path.split('?');
        const sessionId = Number(messagePath.split('/')[2]);
        const selected = messagePath.startsWith('/sessions/') && state.sessions.find(session => session.id === sessionId);
        const peerId = selected && (selected.mentor_id === state.user.id ? selected.mentee_id : selected.mentor_id);
        const rows = selected ? state.sessions
          .filter(session => (session.mentor_id === state.user.id ? session.mentee_id : session.mentor_id) === peerId)
          .flatMap(session => (state.messages[`/sessions/${session.id}/messages`] || []).map(message => ({ ...message, session_id: session.id })))
          .sort((a, b) => new Date(a.created_at) - new Date(b.created_at) || a.id - b.id)
          : state.messages[messagePath] || [];
        if (state.pageMessages) {
          const before = Number(path.split('?before=')[1]) || Infinity;
          const visible = rows.filter(row => row.id < before);
          return { messages: visible.slice(-50), hasMore: visible.length > 50 };
        }
        return { messages: rows, hasMore: false };
      }
    }
    if (method === 'post') {
      if (/^\/groups\/\d+\/requests$/.test(path)) {
        const id = path.split('/')[2];
        const requests = state.groupRequests?.[id] || [];
        const group = state.groups.find(row => String(row.id) === id);
        const remaining = requests.filter(row => row.user_id !== body.user_id);
        state.groupRequests[id] = remaining;
        group.pending_count = remaining.length;
        if (body.accept) group.member_count += 1;
        state.unread.groupRequests = Math.max(0, (state.unread.groupRequests || 0) - 1);
        return { ok: true };
      }
      if (path === '/users/me/delete') { state.erased = true; return { erased: true }; }
      if (path === '/users/me/consents/cv/withdraw') {
        state.consents = (state.consents || []).map(row => row.purpose === 'ai_profile_import' && !row.withdrawn_at
          ? { ...row, withdrawn_at: new Date().toISOString() } : row);
        return { withdrawn: state.consents.filter(row => row.purpose === 'ai_profile_import').length };
      }
      if (path === '/users/me/consents') {
        const row = { purpose: body.purpose, text_version: body.purpose === 'terms_privacy' ? '2026-11-14' : 'fixture', accepted_at: new Date().toISOString() };
        state.consents = [...(state.consents || []), row];
        return row;
      }
      if (path === '/reflections') {
        const entry = { ...body, id: 1, created_at: new Date().toISOString(), extracted_gaps: [], extracted_strengths: [] };
        state.reflections = [entry];
        return entry;
      }
      if (path.endsWith('/read')) {
        const [, kind, id] = path.split('/');
        delete state.unread[kind === 'groups' ? 'groupMessages' : 'sessionMessages'][id];
        return {};
      }
      if (path.endsWith('/archive')) {
        const session = state.sessions.find(item => item.id === Number(path.split('/')[2]));
        const peerId = session.mentor_id === state.user.id ? session.mentee_id : session.mentor_id;
        state.sessions.filter(item => (item.mentor_id === state.user.id ? item.mentee_id : item.mentor_id) === peerId)
          .forEach(item => { item.conversation_archived = !!body.archived; });
        return { id: session.id, archived: !!body.archived };
      }
      if (path.endsWith('/acknowledge')) { state.sessions.find(s => s.id === Number(path.split('/')[2])).mentee_acknowledged_at = new Date().toISOString(); return {}; }
      if (path === '/profile/ingest') {
        if (state.requireFreshAuth && !state.authReady) throw new Error('auth_required');
        return { draft_id: 1, classifier_source: 'test', proposed: state.ingestProposed || {
        job_title: 'Analyst', department: 'Engineering', bio: 'Built useful systems.', career_history: [], can_teach: [], wants_to_learn: [],
        } };
      }
      if (path === '/users/me/skills/batch') {
        // skillSave = { delay, fail }: a slow save, and one that ends in a dropped connection.
        if (state.skillSave?.delay) await new Promise(resolve => setTimeout(resolve, state.skillSave.delay));
        if (state.skillSave?.fail) throw dropped();
        const current = state.profile || { ...state.user, skills: [], career: [] };
        state.profile = { ...current, skills: [...(current.skills || []).filter(skill => skill.type !== body.type),
          ...body.skills.map((skill, index) => ({ id: skill.id || 100 + index, skill: skill.skill, type: body.type, example_project: skill.example_project || '' }))] };
        return null;
      }
      if (path === '/users/me/onboarding') {
        state.profile = { ...state.user, ...body, skills: [
          ...(body.can_teach || []).map(skill => ({ ...skill, type: 'can_teach' })),
          ...(body.wants_to_learn || []).map(skill => ({ skill, type: 'wants_to_learn' })),
        ], career: body.career || [], onboarding_complete: true };
        return { ...state.profile };
      }
      if (path === '/discovery/matches') {
        const recovered = state.savedMatchReplies?.[body.client_turn_id];
        if (recovered) return recovered;
        if (state.loseNextMatchReplyAfterSave) {
          state.loseNextMatchReplyAfterSave = false;
          state.savedMatchReplies = { [body.client_turn_id]: {
            thread_id: body.thread_id || 'thread', matches: [{ ...state.peer, expertise: ['Financial modelling'] }],
            resolved_request: body.query,
          }};
          throw dropped();
        }
        if (state.calls.filter(c => c.path === path).length === 1) return { thread_id: 'thread', matches: [], clarification: 'Which finance skill would you like help with?',
          suggestions: [{ label: 'Financial modelling', message: 'Financial modelling' }] };
        // Live progress, as the real function streams it; holdMatches keeps the
        // search running so a test can look at it.
        for (const event of [{ stage: 'reading' }, { stage: 'searching' }, { stage: 'candidates', count: 12 }, { stage: 'ranking' },
          { stage: 'considering', people: [{ first: 'Peer', reason: 'Teaches financial modelling.' }] }]) opts.onProgress?.(event);
        if (state.holdMatches) await new Promise(resolve => { state.releaseMatches = resolve; });
        return { thread_id: 'thread', resolved_request: 'Financial modelling', matches: [{ ...state.peer, expertise: ['Financial modelling'], reasons: ['Teaches financial modelling.'] }] };
      }
      if (path === '/discovery/draft') return { thread_id: 'thread', draft: body?.motivation
        ? `Hi Peer, ${body.motivation} Could we talk about financial modelling?` : 'Hi Peer, I would appreciate your advice on financial modelling.' };
      if (path === '/sessions') {
        // As the database does: the same identifier returns the request it
        // already made, and refuses to stand for different content.
        const same = (a, b) => ['mentor_id', 'title', 'message', 'pre_session_question', 'follow_up_intent'].every(key => a[key] === b[key]);
        let row = state.sessions.find(session => session.idempotency_key && session.idempotency_key === body.idempotency_key);
        if (row && !same(row, body)) throw new ApiError('idempotency_conflict', 400);
        // A search carries one request: another one sent with the same search is refused.
        if (body.thread_id && state.threadSession != null && state.threadSession !== row?.id) throw new ApiError('thread_already_linked', 400);
        if (!row) {
          const id = Math.max(2, ...state.sessions.map(session => session.id)) + 1;
          row = { ...body, outbound_message: body.message, id, status: 'pending', mentor: state.peer, mentee: state.user, mentee_id: state.user.id, request_expires_at: new Date(Date.now() + 7 * 86400000).toISOString(), conversation_archived: false };
          state.sessions.push(row);
          state.messages[`/sessions/${id}/messages`] = [{ id: 1, sender_id: state.user.id, kind: 'request', body: body.message, created_at: new Date().toISOString() }];
        }
        // As the server does: the search is linked in the same step that makes the request.
        if (body.thread_id) state.threadSession = row.id;
        if (state.failAfterCommit === path) { state.failAfterCommit = null; throw dropped(); }
        return payload(row);
      }
      if (path === '/groups') { const row = { ...body, id: 2, joined: true, is_owner: true, member_count: 1 }; state.groups.push(row); state.groupMembers[row.id] = [{ user_id: state.user.id, role: 'owner' }]; return row; }
      if (/^\/(sessions|groups)\/\d+\/messages$/.test(path)) {
        const send = () => {
          const existing = body.client_id && (state.messages[path] || []).find(row => row.client_id === body.client_id);
          if (existing) return existing;
          const row = { id: ++state.nextMessageId, sender_id: state.user.id, body: body.body, client_id: body.client_id, created_at: new Date().toISOString() };
          state.messages[path] = [...(state.messages[path] || []), row];
          sessionStorage.setItem('ment.fixture.messages', JSON.stringify(state.messages));
          return row;
        };
        if (state.failAfterCommit === path) {
          state.failAfterCommit = null;
          send();
          throw dropped();
        }
        return state.delaySends ? new Promise(resolve => state.pending.push(() => resolve(send()))) : send();
      }
    }
    if (method === 'put') {
      if (path === '/admin/retention') { state.retention = { ...body }; return state.retention; }
      if (path.startsWith('/admin/users/')) { state.adminUserUpdates = [...(state.adminUserUpdates || []), { id: path.split('/')[3], ...body }]; return { ok: true }; }
      if (path === '/users/me') {
        state.user = { ...state.user, ...body };
        if (state.profile) state.profile = { ...state.profile, ...body };
        if (state.capacity && body.weekly_meeting_limit !== undefined) state.capacity.weekly_limit = body.weekly_meeting_limit;
        if (state.capacity && body.monthly_meeting_limit !== undefined) state.capacity.monthly_limit = body.monthly_meeting_limit;
        return { ...state.user };
      }
      if (path.startsWith('/discovery/threads')) return {};
      if (/^\/sessions\/\d+$/.test(path)) {
        const session = state.sessions.find(s => s.id === Number(path.split('/')[2]));
        if (body.edit_request) {
          if (session.status !== 'pending' || session.mentee_id !== state.user.id) throw new ApiError('request_not_editable', 400);
          session.title = body.title;
          session.pre_session_question = body.pre_session_question;
        } else if (body.status === 'completed') {
          const completedAt = new Date().toISOString();
          Object.assign(session, body, { [session.mentor_id === state.user.id ? 'mentor_completed_at' : 'mentee_completed_at']: completedAt });
          session.status = session.mentor_completed_at && session.mentee_completed_at ? 'completed' : 'scheduled';
          delete session.viewer_completed;
        } else if (body.scheduled_at) {
          session.proposed_time_at = body.scheduled_at;
          session.proposed_time_by = state.user.id;
          session.proposal_revision = crypto.randomUUID();
        } else if (body.respond_time !== undefined) {
          if (!body.proposal_revision || body.proposal_revision !== session.proposal_revision) throw new ApiError('proposal_changed', 409);
          if (body.respond_time) session.scheduled_at = session.proposed_time_at;
          session.proposal_revision = null;
          session.proposed_time_at = null;
          session.proposed_time_by = null;
        } else Object.assign(session, body);
        if (body.status === 'cancelled' || body.status === 'declined') {
          const messagePath = `${path}/messages`;
          state.messages[messagePath] = [...(state.messages[messagePath] || []), {
            id: ++state.nextMessageId, sender_id: state.user.id, kind: 'system',
            body: body.status === 'cancelled' ? 'Request withdrawn.' : 'Request declined.', created_at: new Date().toISOString(),
          }];
        }
        return payload(session);
      }
    }
    if (method === 'delete' && /^\/sessions\/\d+\/delete$/.test(path)) {
      const session = state.sessions.find(item => item.id === Number(path.split('/')[2]));
      if (!session || ![session.mentor_id, session.mentee_id].includes(state.user.id)) throw new ApiError('not_found', 404);
      const peerId = session.mentor_id === state.user.id ? session.mentee_id : session.mentor_id;
      state.hiddenPeerIds ||= {};
      state.hiddenPeerIds[state.user.id] = [...new Set([...(state.hiddenPeerIds[state.user.id] || []), peerId])];
      return { id: session.id, deleted: true };
    }
    if (method === 'delete' && path.startsWith('/users/me/career/')) {
      state.profile.career = state.profile.career.filter(entry => entry.id !== Number(path.split('/').at(-1)));
      return {};
    }
    if (['delete', 'put'].includes(method) && /^\/(sessions|groups)\/\d+\/messages\/\d+$/.test(path)) {
      const pos = path.lastIndexOf('/');
      const row = (state.messages[path.slice(0, pos)] || []).find(item => item.id === Number(path.slice(pos + 1)) && item.sender_id === state.user.id && (!item.kind || item.kind === 'message'));
      if (!row) throw new ApiError('not_found', 404);
      if (method === 'put') {
        if (row.unsent_at || (row.revision || 0) !== body.revision) throw new ApiError('message_unavailable', 409);
        Object.assign(row, { body: body.body, revision: body.revision + 1 });
      } else if (!row.unsent_at) Object.assign(row, { body: 'Message deleted.', unsent_at: new Date().toISOString() });
      sessionStorage.setItem('ment.fixture.messages', JSON.stringify(state.messages));
      return row;
    }
    // A small organisation for the admin screens, read only.
    if (method === 'get' && path.startsWith('/admin/')) {
      const [route] = path.split('?');
      const admin = {
        '/admin/users': { users: [
          { id: 'peer', name: 'Peer Mentor', email: 'peer@example.test', role: 'alumnus', department: 'Finance', sessions: 3 },
          { id: 'viewer', name: 'Viewer Student', email: 'student@example.test', role: 'student', department: 'Finance', sessions: 2 },
          { id: 'left', name: 'Former Member', email: 'left@example.test', role: 'student', department: 'Marketing', sessions: 0, deactivated_at: '2026-09-01T00:00:00Z' },
        ], total: 3 },
        '/admin/audit': { entries: [{ id: 1, action: 'profile.update', actor: 'Peer Mentor', target_type: 'profile', target_id: 'peer', created_at: '2026-10-01T09:00:00Z', metadata: {} }], total: 1 },
        '/admin/feedback': [{ id: 1, category: 'bug', status: 'open', message: 'The calendar invite opened twice.', user: { name: 'Viewer Student' }, created_at: '2026-10-02T10:00:00Z', delivery: 'sent' }],
        '/admin/request-settings': { weekly: 3, pending: 2, cooldown: 7 },
        '/admin/retention': state.retention || { conversation_days: null, search_days: null, reflection_days: null, audit_log_days: null, deactivated_account_days: null },
        '/admin/privacy-status': { peerVisibleFields: ['name', 'department', 'skills'], hiddenFields: ['email'], minTeamDashboardSize: 5 },
        '/admin/directory-access-health': { period_hours: 24, directory_requests: 18, rate_limit_blocks: 1, active_temporary_restrictions: 0 },
        '/admin/kpis': { metrics: {
          alumniEngagementRate: { value: 42, numerator: 27, denominator: 64, available: true },
          connectionCoverageRate: { value: 23, numerator: 41, denominator: 180, available: true },
          meaningfulConnections: { value: 41, numerator: 41, available: true },
          intentToContinueRate: { value: 80, numerator: 8, denominator: 10, available: true },
        } },
        '/admin/scorecard': { new_connections_30d: 9, cross_field_share: 38, cross_field_pairs: 7, benefit_rate: 72, benefit_answers: 25, capacity_used: 31, median_reply_hours: 19.5 },
        '/admin/ai-runs': [],
        '/admin/knowledge-graph': sampleKnowledgeGraph(),
        '/admin/programme': {
          headline: { students: 180, students_new: 12, alumni_available: 64, alumni_new: null, meetings: 52, meetings_new: 9, acceptance_rate: 33, requests: 52 },
          funnel: [{ step: 'invited', count: 320 }, { step: 'joined', count: 289 }, { step: 'profile', count: 236 }, { step: 'talking', count: 70 }, { step: 'met', count: 41 }],
          recruit: [{ skill: 'Python', wanted: 18, offered: null }, { skill: 'Venture capital', wanted: 11, offered: 6 }],
        },
        '/admin/fields-of-study': {
          students: 180, alumni: 109,
          fields: [{ field: 'MiM', members: 12, active: true }, { field: 'MSc in Finance', members: 6, active: false }, { field: null, members: 7, active: true }],
          skills: [
            { skill: 'Valuation', offered: ['MiM'], wanted: ['MSc in Finance', null], sessions: ['MiM'] },
            { skill: 'Brand strategy', offered: ['MSc in Finance'], wanted: [], sessions: [] },
          ],
        },
        '/admin/owner-stats': { organizations: [
          { organizationId: '10000000-0000-0000-0000-000000000001', organizationName: 'ESSEC' },
          { organizationId: '10000000-0000-0000-0000-000000000002', organizationName: 'Test School' },
        ] },
      };
      if (route in admin) return admin[route];
    }
    throw new Error(`Unmocked API: ${method} ${path}`);
  };
  return Object.fromEntries(['get', 'post', 'put', 'delete'].map(method => [method, async (path, body, opts) => ({ data: structuredClone(await call(method, path, body, opts)) })]));
}

export const test = base.extend({
  page: async ({ page, baseURL }, use) => {
    const errors = [];
    const externalRequests = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(({ user, peer }) => {
      localStorage.setItem('ment.lang', 'en');
      window.fixture = {
        user: sessionStorage.getItem('ment.fixture.auth') !== null
          ? JSON.parse(sessionStorage.getItem('ment.fixture.auth')) : user,
        persistAuth: sessionStorage.getItem('ment.fixture.persistAuth') === '1',
        pendingNotificationEmail: sessionStorage.getItem('ment.fixture.pendingNotificationEmail'),
        failGet: sessionStorage.getItem('ment.fixture.failGet'),
        calendarCalls: [], calendar: JSON.parse(sessionStorage.getItem('ment.fixture.calendar') || 'null'),
        peer, calls: [], pending: [], pendingLoads: [], holdLoads: [], heldLoadStartedAt: [], nextMessageId: 10, profile: null, messages: JSON.parse(sessionStorage.getItem('ment.fixture.messages') || '{}'),
        unread: { sessions: 0, groups: 1, sessionMessages: {}, groupMessages: { 1: 2 } },
        groups: [{ id: 1, name: 'Test Group', description: 'A group for testing', joined: true, is_owner: true, member_count: 3 }],
        groupMembers: { 1: [
          { user_id: user.id, role: 'owner' },
          { user_id: peer.id, role: 'member' },
          { user_id: 'another-peer', role: 'member' },
        ] },
        groupProfiles: { [peer.id]: peer, 'another-peer': { id: 'another-peer', name: 'Another Member' } },
        sessions: JSON.parse(sessionStorage.getItem('ment.fixture.sessions') || 'null') || [1, 2].map(id => ({ id, status: 'scheduled', scheduled_at: '2026-01-01T12:00:00Z', title: `Meeting ${id}`, mentor_id: `peer-${id}`, mentee_id: user.id, mentor: { id: `peer-${id}`, name: `Peer ${id}` }, mentee: user, conversation_archived: false })),
      };
    }, { user, peer });
    let reactImport;
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin === 'https://fonts.googleapis.com') return route.fulfill({ contentType: 'text/css', body: '' });
      // The public skills taxonomy: one known suggestion, so choosing it can be tested.
      if (url.origin === 'https://ec.europa.eu') {
        const results = (url.searchParams.get('text') || '').startsWith('lead') ? [{ title: 'leadership', uri: 'esco:leadership', preferredLabel: { en: 'leadership' } }] : [];
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ _embedded: { results } }) });
      }
      if (url.origin !== baseURL) { externalRequests.push(url.origin); return route.abort(); }
      if (url.pathname === '/src/main.jsx') {
        const response = await route.fetch();
        const source = await response.text();
        reactImport = source.match(/from\s+"([^"]*\/react\.js[^"\n]*)"/)[1];
        return route.fulfill({ response, body: source });
      }
      if (url.pathname === '/src/context/AuthContext.jsx') return route.fulfill({ contentType: 'text/javascript', body: `
        import React from '${reactImport}';
        const Context = React.createContext(null);
        export function AuthProvider({children}) {
          const [user, setUser] = React.useState(window.fixture.user);
          const [unreadCounts, setUnread] = React.useState(window.fixture.unread);
          const updateUser = next => {
            window.fixture.user = next;
            if (window.fixture.persistAuth) sessionStorage.setItem('ment.fixture.auth', JSON.stringify(next));
            setUser(next);
          };
          window.fixture.setUser = updateUser;
          const value = { user, session: user ? {user: {email:user.email}} : null, loading:false, pendingAcceptanceCount:0, unreadCounts,
            updateUser: partial => updateUser({ ...window.fixture.user, ...partial }), logout:async()=>{if(window.fixture.failLogout)throw new Error('offline');updateUser(null)}, signOut:async()=>updateUser(null),
            refreshProfile:async()=>{if(window.fixture.requireFreshAuth&&!window.fixture.authReady)throw new Error('stale_session')},
            signIn:async(email,password)=>{
              const invited = window.fixture.invitedUser;
              if (!invited || email !== invited.email || password !== window.fixture.tempPassword) throw new Error('Invalid credentials');
              window.fixture.authReady=true;
              updateUser(invited);
            },
            refreshUnreadCounts:async()=>setUnread(structuredClone(window.fixture.unread)),
            refreshGroupRequests:async()=>setUnread(current=>({...current, groupRequests:window.fixture.unread.groupRequests || 0})) };
          return React.createElement(Context.Provider, {value}, children);
        }
        export const useAuth = () => React.useContext(Context);
      ` });
      if (url.pathname === '/src/lib/supabase.js') return route.fulfill({ contentType: 'text/javascript', body: `
        const listeners = [];
        window.fixture.emit = (table, row) => listeners.filter(l => l.filter.table === table).forEach(l => l.callback({new:row}));
        export const supabase = {functions:{invoke:async(name,{body})=>{
          if(name==='request-notification-email-change') {
            window.fixture.pendingNotificationEmail=body.email;
            sessionStorage.setItem('ment.fixture.pendingNotificationEmail',body.email);
            return {data:{verification_sent:true},error:null};
          }
          if(name==='send-tester-email-previews') {
            window.fixture.emailPreviewRequests=[...(window.fixture.emailPreviewRequests||[]),body.scenario];
            if(body.deliveryId) window.fixture.personaEmails=[...(window.fixture.personaEmails||[]),body];
            if(body.deliveryId && window.fixture.failNextPersonaEmail) {
              window.fixture.failNextPersonaEmail=false;
              return {data:null,error:new Error('Fixture email failure')};
            }
            return {data:{sent:['scheduled','rescheduled','cancelled','message','reminder'].includes(body.scenario) && !(body.actor && body.scenario==='message')?2:1,email:'tester@essec.edu'},error:null};
          }
          if(name==='admin-create-user') {
            if(body.action==='capabilities') {
              if(window.fixture.adminCapabilitiesUnavailable) return {
                data:null,error:{context:{json:async()=>({error:'storage_path_required'})}},
              };
              return {data:{create_org_admin:true},error:null};
            }
            window.fixture.adminProvisionCalls=[...(window.fixture.adminProvisionCalls||[]),body];
            return {data:{email:body.email,created:true,temp_password:'temporary-test-password',scope:body.action==='create_org_admin'?'org':'none'},error:null};
          }
          if(name!=='complete-password-change') throw new Error('Unexpected function: '+name);
          window.fixture.changedPassword=body.password;
          window.fixture.authReady=false;
          return {data:{ok:true},error:null};
        }},auth:{
          signInWithPassword:async({email,password})=>{
            if(window.fixture.failReauth||email!==window.fixture.invitedUser?.email||password!==window.fixture.changedPassword)return {error:new Error('Invalid credentials')};
            window.fixture.authReady=true;
            window.fixture.reauthenticated=true;
            window.fixture.setUser({...window.fixture.user,must_change_password:false});
            return {error:null};
          },
          resetPasswordForEmail:async(email,options)=>{window.fixture.resetRequest={email,options};return {error:null}},
          setSession:async()=>{window.fixture.setUser({...window.fixture.user,id:'viewer',email:'student@example.test'});return {error:null}},
          updateUser:async()=>({error:null}),
        },channel:()=>{
          const own=[]; return {on(event,filter,callback){const l={filter,callback};own.push(l);listeners.push(l);return this},subscribe(){return this},own};
        }, removeChannel:channel=>channel.own.forEach(l=>listeners.splice(listeners.indexOf(l),1)),
        from:table=>({select:()=>({eq:async(_column,id)=>({data:table==='group_members'?(window.fixture.groupMembers[id]||[]):[],error:null})})}),
        rpc:async(name,args)=>{
          const state=window.fixture;
          if(name==='confirm_notification_email') {
            if(!state.pendingNotificationEmail||args.p_token!=='a'.repeat(64))return {data:false,error:null};
            state.user.notification_email=state.pendingNotificationEmail;
            if(state.profile)state.profile.notification_email=state.pendingNotificationEmail;
            state.pendingNotificationEmail=null;
            sessionStorage.removeItem('ment.fixture.pendingNotificationEmail');
            return {data:true,error:null};
          }
          if(name==='clear_notification_email') {
            state.user.notification_email=null;
            if(state.profile)state.profile.notification_email=null;
            state.pendingNotificationEmail=null;
            sessionStorage.removeItem('ment.fixture.pendingNotificationEmail');
            return {data:true,error:null};
          }
          if(name==='chat_group_roster') return {data:(state.groupMembers[args.p_group_id]||[]).map(m=>({
            ...m,name:m.user_id===state.user.id?state.user.name:state.groupProfiles[m.user_id]?.name
          })),error:null};
          if(name==='group_member_directory') {
            const members=state.groupMembers[args.p_group_id]||[];
            const query=args.p_query?.toLowerCase();
            return {data:{
              members:members.map(m=>({id:m.user_id,name:m.user_id===state.user.id?state.user.name:state.groupProfiles[m.user_id]?.name||'Member',is_owner:m.role==='owner',is_admin:m.role==='admin'})),
              can_manage_admins:members.some(m=>m.user_id===state.user.id&&m.role==='owner'),
              candidates:query?.length>=2?Object.values(state.groupProfiles).filter(p=>p.name.toLowerCase().includes(query)&&!members.some(m=>m.user_id===p.id)).map(p=>({id:p.id,name:p.name})):[],
            },error:null};
          }
          if(name==='manage_group_member') {
            const members=state.groupMembers[args.p_group_id];
            state.groupMembers[args.p_group_id]=args.p_add?[...members,{user_id:args.p_user_id,role:'member'}]:members.filter(m=>m.user_id!==args.p_user_id);
            return {data:null,error:null};
          }
          return {data:name==='peer_profile'?state.groupProfiles[args.p_user_id]:{name:'Peer'},error:null};
        }};
      ` });
      if (url.pathname === '/src/api/index.js') return route.fulfill({ contentType: 'text/javascript', body: `
        import { ApiError } from '/src/lib/apiError.mjs';
        export default (${fixtureApi.toString()})(window.fixture, ApiError);
        export const invokeUserFunction=async(name,body)=>{
          if(name==='calendar-provider' && window.fixture.calendar){
            window.fixture.calendarCalls.push(body.action);
            return window.fixture.calendar[body.action];
          }
          return {data:{providers:[],connections:[]}};
        };
      ` });
      await route.continue();
    });
    await use(page);
    expect(externalRequests, 'No test may reach a live service').toEqual([]);
    expect(errors, 'No uncaught browser errors').toEqual([]);
  },
});
export { expect };

