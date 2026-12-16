import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useT } from '../../i18n/index.jsx';
import { formatDayTime } from '../../lib/utils.js';
import { avatarTint } from '../../lib/avatarTint.js';
import { sessionPath } from '../../lib/conversationLinks.mjs';
import { nextConversation } from '../../lib/conversations.ts';
import { initials, stateLabel } from '../conversations/presentation.js';

export default function NextConversation({ threads, viewerId }) {
  const { lang, t } = useT();
  const next = nextConversation(threads);
  if (!next) return null;
  const { session, stage } = next;
  const peer = session.mentor_id === viewerId ? session.mentee : session.mentor;
  const label = stage === 'meeting_set'
    ? t('conversations.journey.meetingSetTitle', { date: formatDayTime(session.scheduled_at, lang) })
    : stateLabel({ current: session, stage }, t, lang);
  const name = peer?.name || t('components.match.unknown');
  return <Link className="home-next" data-stage={stage} to={sessionPath(session)}>
    <span className="discovery-avatar" aria-hidden="true" style={{ backgroundColor: avatarTint(name) }}>{initials(name)}</span>
    <span className="home-next-copy">
      <strong>{name}</strong>
      <span>{label}</span>
    </span>
    <span className="home-next-action">{t('profile.btn.openChat')}<ChevronRight aria-hidden="true" /></span>
  </Link>;
}
