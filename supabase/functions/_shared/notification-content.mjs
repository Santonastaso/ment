// Meetings are shown in Paris time (CET, or CEST in summer), the programme's home time zone.
export function formatMeetingTime(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short',
  }).formatToParts(date).map(part => [part.type, part.value]));
  return `${parts.weekday} ${parts.day} ${parts.month} ${parts.year} at ${parts.hour}:${parts.minute} ${parts.timeZoneName}`;
}

const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

// Keep the readable plain-text fallback and make the action, settings, and
// privacy links clickable in HTML. Escape all copy before inserting it.
export function notificationEmail(subject, paragraphs, action, link, origin) {
  const settingsLink = `${origin}/profile?tab=availability`;
  const privacyLink = `${origin}/privacy`;
  const footer = `You're receiving this because you have a MENT account. Manage email settings: ${settingsLink}\nPrivacy notice: ${privacyLink}`;
  const body = paragraphs.map(paragraph =>
    `<p style="margin:0 0 16px;font-size:16px;line-height:1.6">${escapeHtml(paragraph)}</p>`
  ).join('');
  return {
    subject,
    text: ['Hello,', ...paragraphs, `${action}: ${link}`, 'The Ment team', '—', footer].join('\n\n'),
    html: `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><style>
:root { color-scheme: light dark; }
@media (max-width: 480px) {
  .notification-card { padding: 20px 16px !important; }
}
@media (prefers-color-scheme: dark) {
  .notification-body { background-color: #17191a !important; color: #f6f7f5 !important; }
  .notification-card { background-color: #1f2321 !important; border-color: #424c46 !important; }
  .notification-cta { background-color: #e1ece4 !important; color: #202521 !important; }
  .notification-footer { color: #bac7be !important; }
  .notification-footer a { color: #b6dec3 !important; }
}
</style></head>
<body class="notification-body" style="margin:0;padding:24px 12px;background:#f6f7f5;color:#202521;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:520px;margin:0 auto">
    <div style="padding:0 0 20px;font-size:18px;font-weight:700;letter-spacing:.08em">MENT</div>
    <main class="notification-card" style="background:#fff;border:1px solid #e6e9e4;border-radius:16px;padding:32px;overflow-wrap:break-word;word-wrap:break-word">
      <h1 style="margin:0 0 24px;font-size:24px;line-height:1.3;font-weight:600">${escapeHtml(subject)}</h1>
      <p style="margin:0 0 16px;font-size:16px;line-height:1.6">Hello,</p>
      ${body}
      <p style="margin:28px 0"><a class="notification-cta" href="${escapeHtml(link)}" style="display:inline-block;background:#202521;color:#fff;text-decoration:none;font-size:15px;font-weight:600;padding:14px 20px;border-radius:9px">${escapeHtml(action)}</a></p>
      <p style="margin:24px 0 0;font-size:15px;line-height:1.6">The Ment team</p>
    </main>
    <footer class="notification-footer" style="padding:20px 4px;color:#5d655f;font-size:12px;line-height:1.6">
      You’re receiving this because you have a MENT account.<br>
      <a href="${escapeHtml(settingsLink)}" style="color:#364f40">Email settings</a> · <a href="${escapeHtml(privacyLink)}" style="color:#364f40">Privacy notice</a>
    </footer>
  </div>
</body></html>`,
  };
}

const email = notificationEmail;

export function messageFor(topic, payload, origin, routeToken) {
  const sessionId = Number(payload.session_id);
  const sessionLink = typeof routeToken === 'string' && /^[A-Za-z0-9_-]{16}$/.test(routeToken)
    ? `${origin}/c/${routeToken}` : `${origin}/conversations`;
  if (topic === 'reflection_reminder') return email(
    'Two minutes to look back on your week',
    ["Take two minutes to note what went well this week and what you'd like to learn next. Your reflections are private to you."],
    'Write a reflection', `${origin}/profile`, origin,
  );
  if (topic === 'group_join_request_received') return email(
    'A new request to join your MENT group',
    [`Someone has asked to join ${String(payload.group_name || 'your group')}. Review the request in MENT when you can.`],
    'Review the request', `${origin}/groups`, origin,
  );
  if (!Number.isSafeInteger(sessionId) || sessionId <= 0) return null;
  if (topic === 'session_request_received') return email(
    'Someone would like your advice on MENT',
    [
      "A member of your community has sent you a request on MENT. They'd value your experience, and a short conversation can make a real difference.",
      'Take a look and reply when you can. Requests stay open for 7 days.',
    ],
    'View the request', sessionLink, origin,
  );
  if (topic === 'session_request_accepted') return email(
    'Good news: your request was accepted',
    ["Your request was accepted. The conversation is open on MENT, so you can share what you'd like to discuss and agree on a time."],
    'Open the conversation', sessionLink, origin,
  );
  if (topic === 'session_request_declined') return email(
    'Your MENT request was declined',
    ['The person you contacted cannot take this request. You can find someone else to speak with on MENT.'],
    'Explore members', `${origin}/explorer`, origin,
  );
  if (topic === 'session_request_withdrawn') return email(
    'A MENT request was withdrawn',
    ['The requester withdrew their request. There is nothing you need to do.'],
    'Open the conversation', sessionLink, origin,
  );
  if (topic === 'session_meeting_cancelled') {
    const time = typeof payload.scheduled_at === 'string' ? new Date(payload.scheduled_at) : null;
    const when = time && !Number.isNaN(time.getTime()) ? ` scheduled for ${formatMeetingTime(time)}` : '';
    return email(
      'Your MENT meeting was cancelled',
      [`The other person cancelled your meeting${when}. You can review the conversation in MENT.`],
      'Open the conversation', sessionLink, origin,
    );
  }
  if (topic === 'session_meeting_time_confirmed' || topic === 'session_meeting_rescheduled') {
    const time = typeof payload.scheduled_at === 'string' ? new Date(payload.scheduled_at) : null;
    if (!time || Number.isNaN(time.getTime())) return null;
    return email(
      topic === 'session_meeting_time_confirmed' ? 'Your MENT meeting time is set' : 'Your MENT meeting time changed',
      [`Your meeting is now scheduled for ${formatMeetingTime(time)}.`],
      'Open the conversation', sessionLink, origin,
    );
  }
  if (topic === 'session_meeting_time_proposed') {
    const time = typeof payload.proposed_time_at === 'string' ? new Date(payload.proposed_time_at) : null;
    if (!time || Number.isNaN(time.getTime())) return null;
    return email('Confirm a proposed MENT meeting time',
      [`The other person proposed ${formatMeetingTime(time)}. Confirm or decline it in your conversation. The calendar changes only after you confirm.`],
      'Review the time', sessionLink, origin);
  }
  if (topic === 'session_meeting_time_declined') return email(
    'Your proposed MENT meeting time was declined',
    ['The other person declined your proposed time. You can suggest another in the conversation.'],
    'Open the conversation', sessionLink, origin,
  );
  if (topic === 'session_message_received') return email(
    'You have a new message on MENT',
    ['You have a new message waiting in one of your MENT conversations.'],
    'Read the message', sessionLink, origin,
  );
  if (topic === 'session_message_unread_reminder_24h') return email(
    'Reminder: you have an unread message on MENT',
    ['A message in one of your MENT conversations is still waiting for you.'],
    'Read the message', sessionLink, origin,
  );
  if (topic === 'session_message_unread_reminder_48h') return email(
    'Final reminder: you have an unread message on MENT',
    ['A message in one of your MENT conversations is still waiting for you.'],
    'Read the message', sessionLink, origin,
  );
  if (topic === 'meeting_reminder') {
    const time = typeof payload.scheduled_at === 'string' ? new Date(payload.scheduled_at) : null;
    if (!time || Number.isNaN(time.getTime())) return null;
    return email(
      'Reminder: your MENT meeting is coming up',
      [
        `A quick reminder that your meeting is scheduled for ${formatMeetingTime(time)}.`,
        'A tip: note down one or two questions beforehand. It helps make the most of the time.',
      ],
      'Open the conversation', sessionLink, origin,
    );
  }
  return null;
}

export function isDeliverableEmail(value, blockedDomains = []) {
  if (typeof value !== 'string') return false;
  const email = value.trim().toLowerCase();
  const at = email.lastIndexOf('@');
  if (at <= 0 || at === email.length - 1) return false;
  const domain = email.slice(at + 1);
  const blocked = new Set(blockedDomains.map(item => String(item).trim().toLowerCase()).filter(Boolean));
  return !blocked.has(domain) &&
    !domain.endsWith('.invalid') &&
    !domain.endsWith('.test') &&
    !domain.endsWith('.example');
}

export function isDeliverable(
  row,
  session,
  now = Date.now(),
  message = /** @type {Record<string, any> | null} */ (null),
) {
  const payload = row.payload || {};
  const maxAge = row.topic === 'reflection_reminder' ? 7
    : row.topic === 'session_message_unread_reminder_48h' ? 3 : 2;
  const createdAt = new Date(row.created_at).getTime();
  if (!Number.isFinite(createdAt) || createdAt > now || now - createdAt > maxAge * 86400000) return false;
  if (row.topic === 'reflection_reminder') return true;
  if (row.topic === 'group_join_request_received') {
    return session === null && Boolean(payload.group_id) && Boolean(payload.requester_id);
  }
  if (!session) return false;
  if (row.topic === 'session_request_received') {
    return session.status === 'pending' && session.mentor_id === row.user_id;
  }
  if (row.topic === 'session_request_accepted') {
    return session.status === 'scheduled' && session.mentee_id === row.user_id;
  }
  if (['session_meeting_time_proposed', 'session_meeting_time_declined'].includes(row.topic)) {
    const actor = payload.actor_id;
    if (actor !== session.mentor_id && actor !== session.mentee_id) return false;
    if (row.user_id !== (actor === session.mentor_id ? session.mentee_id : session.mentor_id)) return false;
    if (session.status !== 'scheduled') return false;
    if (row.topic === 'session_meeting_time_declined') return session.proposed_time_at == null;
    return session.proposed_time_by === actor
      && new Date(session.proposed_time_at).getTime() > now
      && (!session.scheduled_at || new Date(session.scheduled_at).getTime() > now)
      && new Date(payload.proposed_time_at).getTime() === new Date(session.proposed_time_at).getTime();
  }
  if (['session_request_declined', 'session_request_withdrawn',
    'session_meeting_cancelled', 'session_meeting_time_confirmed',
    'session_meeting_rescheduled'].includes(row.topic)) {
    const actor = payload.actor_id;
    if (actor !== session.mentor_id && actor !== session.mentee_id) return false;
    if (row.user_id !== (actor === session.mentor_id ? session.mentee_id : session.mentor_id)) return false;
    if (row.topic === 'session_request_declined') return session.status === 'declined' && actor === session.mentor_id;
    if (row.topic === 'session_request_withdrawn') return session.status === 'cancelled' && actor === session.mentee_id;
    if (row.topic === 'session_meeting_cancelled') return session.status === 'cancelled';
    const scheduled = new Date(payload.scheduled_at).getTime();
    return session.status === 'scheduled' && Number.isFinite(scheduled) &&
      scheduled === new Date(session.scheduled_at).getTime();
  }
  if (['session_message_received', 'session_message_unread_reminder_24h', 'session_message_unread_reminder_48h'].includes(row.topic)) {
    const messageId = Number(payload.message_id);
    return Number.isSafeInteger(messageId) && messageId > 0 &&
      session && message && message.id === messageId &&
      message.session_id === Number(payload.session_id) &&
      message.kind === 'message' && !message.unsent_at && message.sender_id !== row.user_id &&
      (row.user_id === session.mentor_id || row.user_id === session.mentee_id) &&
      (!message.last_read_at || new Date(message.last_read_at).getTime() < new Date(message.created_at).getTime());
  }
  if (row.topic === 'meeting_reminder') {
    return session.status === 'scheduled' &&
      (row.user_id === session.mentor_id || row.user_id === session.mentee_id) &&
      new Date(session.scheduled_at).getTime() === new Date(payload.scheduled_at).getTime() &&
      new Date(session.scheduled_at).getTime() > now;
  }
  return false;
}
