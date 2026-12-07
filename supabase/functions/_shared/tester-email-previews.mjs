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
  const roles = previewScenarios[scenario];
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
