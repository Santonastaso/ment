import { ApiError } from '../lib/apiError.mjs';

function sessionCommand(body) {
  if (body.edit_request) return ['edit_pending_session_request', {
    p_title: body.title, p_question: body.pre_session_question,
  }];
  if (body.status === 'scheduled') return ['accept_session', { p_scheduled_at: body.scheduled_at || null }];
  if (body.status === 'cancelled' || body.status === 'declined') return ['cancel_session', { p_status: body.status }];
  if (body.respond_time !== undefined) return ['respond_session_time', {
    p_accept: body.respond_time, p_proposal_revision: body.proposal_revision,
  }];
  if (body.scheduled_at !== undefined) return ['reschedule_session', { p_scheduled_at: body.scheduled_at }];

  // The database selects the caller's role and saves all answers atomically.
  if (!('reflection' in body || 'mentor_reflection' in body)) throw new ApiError('invalid_feedback', 400);
  return ['save_meeting_feedback', {
    p_reflection: body.mentor_reflection ?? body.reflection ?? null,
    p_rating: body.mentor_rating ?? body.mentee_rating ?? null,
    p_benefit: body.benefit ?? null,
  }];
}

export async function updateSession(id, body, supabase, invokeUserFunction) {
  const [command, args] = sessionCommand(body);
  const { data: session, error } = await supabase.rpc(command, { p_session_id: id, ...args });
  if (error) throw new ApiError(error.message);

  // Only retry calendar delivery. The session change already committed.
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
  return { session, calendarSyncWarning };
}
