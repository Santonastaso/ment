// In-browser .ics generator (RFC 5545). Replaces the server-side route.

function toIcsDate(input) {
  return new Date(input).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
}

function escapeIcsText(str) {
  return (str || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n?|\n/g, '\\n');
}

function foldLine(line) {
  const encoder = new TextEncoder();
  const parts = [];
  let current = '';
  for (const char of line) {
    const limit = parts.length === 0 ? 75 : 74;
    if (current && encoder.encode(current + char).length > limit) {
      parts.push(current);
      current = '';
    }
    current += char;
  }
  if (current || parts.length === 0) parts.push(current);
  return parts.join('\r\n ');
}

export function meetingLink(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : '';
  } catch { return ''; }
}

export function buildSessionIcs(session, mentor, mentee, options = {}) {
  if (!session?.scheduled_at) throw new Error('session_has_no_scheduled_at');
  const now = toIcsDate(new Date().toISOString());
  const start = toIcsDate(session.scheduled_at);
  const end = toIcsDate(new Date(new Date(session.scheduled_at).getTime() + (session.duration_minutes || 60) * 60_000));

  const description = escapeIcsText(
    `Mentoring session: ${session.title}\n` +
    `Mentor: ${mentor?.name || 'Ment'}\n` +
    `Mentee: ${mentee?.name || 'Ment'}` +
    (session.pre_session_question ? `\n\nFocus question: ${session.pre_session_question}` : '')
  );

  const link = meetingLink(session.meeting_url);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MENT//MicroMentoring//EN',
    'CALSCALE:GREGORIAN',
    // Personal imports must not send an invitation or impersonate the organizer.
    'BEGIN:VEVENT',
    `UID:session-${session.id}@ment`,
    `DTSTAMP:${now}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${escapeIcsText(options.summary || session.title || 'Ment conversation')}`,
    `DESCRIPTION:${description}`,
    ...(link ? [`LOCATION:${escapeIcsText(link)}`, `URL:${link}`] : []),
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

export function downloadIcs(filename, content) {
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 100);
}
