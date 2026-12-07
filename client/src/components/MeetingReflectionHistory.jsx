import { useEffect, useState } from 'react';
import api from '../api/index.js';
import { useT } from '../i18n/index.jsx';
import { formatDay } from '../lib/utils.js';
import { sessionPath } from '../lib/conversationLinks.mjs';
import { ButtonLink } from './ui/button.jsx';

export default function MeetingReflectionHistory() {
  const { t, lang } = useT();
  const [sessions, setSessions] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    api.get('/sessions').then(({ data }) => {
      if (active) setSessions((data || []).filter(session => session.viewer_completed)
        .sort((a, b) => new Date(b.scheduled_at || b.created_at) - new Date(a.scheduled_at || a.created_at)));
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, []);

  if (error) return <p role="alert" className="text-sm text-destructive">{t('profile.reflection.meetingError')}</p>;
  if (!sessions) return <p role="status" className="text-sm text-muted-foreground">{t('components.reflection.loading')}</p>;
  if (!sessions.length) return <p className="text-sm text-muted-foreground">{t('profile.reflection.meetingEmpty')}</p>;

  return <div className="grid gap-3">
    {sessions.map(session => {
      const note = session.isMentor ? session.mentor_reflection : session.reflection;
      const peer = session.isMentor ? session.mentee : session.mentor;
      return <article key={session.id} className="rounded-[var(--item-radius)] border border-[var(--border-subtle)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">{peer?.name || t('profile.reflection.meetingPeer')}</h3>
            <p className="mt-1 text-xs text-muted-foreground">{formatDay(session.scheduled_at || session.created_at, lang)}</p>
          </div>
          <ButtonLink size="sm" variant="outline" to={sessionPath(session)}>{t('profile.reflection.openMeeting')}</ButtonLink>
        </div>
        <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-secondary-foreground">{note || t('profile.reflection.meetingNoNote')}</p>
      </article>;
    })}
  </div>;
}
