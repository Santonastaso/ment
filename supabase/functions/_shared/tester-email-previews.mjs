import { messageFor } from './notification-content.mjs';

// These are the emails the two participants receive across a meeting journey.
// A preview has no session token or member-written content.
export const previewScenarios = {
  request: [['recipient', 'session_request_received']],
  accepted: [['requester', 'session_request_accepted']],
  declined: [['requester', 'session_request_declined']],
  withdrawn: [['recipient', 'session_request_withdrawn']],
  scheduled: [['requester', 'session_meeting_time_confirmed'], ['recipient', 'session_meeting_time_confirmed']],
  rescheduled: [['requester', 'session_meeting_rescheduled'], ['recipient', 'session_meeting_rescheduled']],
  cancelled: [['requester', 'session_meeting_cancelled'], ['recipient', 'session_meeting_cancelled']],
  message: [['requester', 'session_message_received'], ['recipient', 'session_message_received']],
  reminder: [['requester', 'meeting_reminder'], ['recipient', 'meeting_reminder']],
};

export function testerEmailPreviews(scenario, origin, now = Date.now()) {
  const roles = Object.hasOwn(previewScenarios, scenario) ? previewScenarios[scenario] : null;
  if (!roles) return null;
  const payload = { session_id: 1, scheduled_at: new Date(now + 24 * 60 * 60 * 1000).toISOString() };
  return roles.map(([role, topic]) => {
    const content = messageFor(topic, payload, origin);
    return {
      role,
      topic,
      subject: `[TEST · ${role}] ${content.subject}`,
      text: `Test preview for the ${role}. No real meeting was changed.\n\n${content.text}`,
      html: content.html.replace('<main ', `<p style="font-size:13px;font-weight:600">Test preview for the ${role}. No real meeting was changed.</p><main `),
    };
  });
}

// Persona labels and recipients are derived from fixed values. Test input (chat,
// reflection and request text) never leaves the browser or enters these emails.
export function personaEmailPreviews(event, origin, now = Date.now()) {
  if (!['A', 'B'].includes(event.requester) || !['A', 'B'].includes(event.actor)) return null;
  if (!Object.hasOwn(previewScenarios, event.scenario)) return null;
  const recipient = event.requester === 'A' ? 'B' : 'A';
  if (['accepted', 'declined'].includes(event.scenario) && event.actor !== recipient) return null;
  if (['request', 'withdrawn'].includes(event.scenario) && event.actor !== event.requester) return null;
  const hasTime = ['scheduled', 'rescheduled', 'reminder'].includes(event.scenario);
  const time = hasTime && typeof event.scheduledAt === 'string' ? Date.parse(event.scheduledAt) : NaN;
  if (hasTime && !Number.isFinite(time)) return null;
  const payload = { session_id: 1, scheduled_at: new Date(hasTime ? time : now + 86400000).toISOString() };
  return previewScenarios[event.scenario].flatMap(([role, topic]) => {
    const persona = role === 'requester' ? event.requester : recipient;
    if (event.scenario === 'message' && persona === event.actor) return [];
    const label = `_${persona} · ${role}`;
    const note = `Test notification for ${label}. No real meeting was changed.`;
    const content = messageFor(topic, payload, origin);
    const inbox = `${origin}/conversations`;
    const panel = `${origin}/#tester-personas`;
    return [{
      persona,
      subject: `[TEST · ${label}] ${content.subject}`,
      text: `${note}\n\n${content.text.replaceAll(inbox, panel)}`,
      html: content.html.replaceAll(inbox, panel).replace('<main ', `<p style="font-size:13px;font-weight:600">${note}</p><main `),
    }];
  });
}
