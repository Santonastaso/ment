import { useEffect, useState } from 'react';
import { meetingEnd } from './conversations.mjs';

// One timer per screen, including threads outside the current filter.
export function useMeetingClock(sessions) {
  const [revision, tick] = useState(0);
  useEffect(() => {
    const now = Date.now();
    let next = Infinity;
    for (const session of sessions) {
      for (const boundary of [Date.parse(session.request_expires_at), Date.parse(session.proposed_time_at),
        Date.parse(session.scheduled_at) - 3600000, Date.parse(session.scheduled_at), meetingEnd(session)]) {
        if (boundary > now && boundary < next) next = boundary;
      }
    }
    if (!Number.isFinite(next)) return;
    const wake = () => tick(n => n + 1);
    const timer = setTimeout(wake, Math.min(next - now + 10, 2147483647));
    window.addEventListener('focus', wake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', wake);
    };
  }, [sessions, revision]);
  return revision;
}
