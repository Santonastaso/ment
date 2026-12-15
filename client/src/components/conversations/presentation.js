import { CircleCheck, CircleX, Info } from 'lucide-react';
import { sessionJourney, conversationStatusLabel, requestText } from '../../lib/conversations.ts';
import { formatDayTime } from '../../lib/utils.js';

export function initials(name = '') {
  return name.split(' ').map((part) => part[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || '?';
}

export function otherPerson(session, viewerId) {
  return session.mentor_id === viewerId ? session.mentee : session.mentor;
}

// Short enough to sit inline beside the name.
export function stateLabel(session, state, t, lang) {
  const stage = sessionJourney(session);
  if (stage === 'request_received') return t('conversations.journey.requestReceivedShort');
  if (stage === 'request_sent') return t('conversations.journey.requestSentShort');
  if (stage === 'agree_time') return t('conversations.journey.agreeTimeShort');
  if (stage === 'time_proposed') return t('conversations.journey.timeProposedShort');
  if (stage === 'time_waiting') return t('conversations.journey.timeWaitingShort');
  if (stage === 'in_progress') return t('components.ics.inProgress');
  if (stage === 'reflect') return t('conversations.state.markComplete');
  if (stage === 'waiting_for_other_reflection') return t('conversations.journey.waitingReflectionShort');
  if (stage === 'complete') return t('conversations.journey.completeShort');
  if (state === 'needs') {
    return t('conversations.filter.needsYou');
  }
  if (state === 'waiting') return t('conversations.state.awaitingReply');
  if (state === 'scheduled') return formatDayTime(session.scheduled_at, lang);
  return conversationStatusLabel(session, t);
}

export function timelineEvent(message, t) {
  if (message.body === 'Request withdrawn.' || message.body === 'Meeting cancelled.') {
    return { title: t('conversations.status.cancelled'), icon: CircleX };
  }
  if (message.body === 'Request declined.') return { title: t('conversations.status.declined'), icon: CircleX };
  if (message.body === 'Request accepted.') return { title: t('conversations.status.scheduled'), icon: CircleCheck };
  if (message.body === 'Request details updated.') return { title: t('conversations.action.requestUpdated'), icon: Info };
  if (message.body === 'Session completed.') return { title: t('conversations.status.completed'), icon: CircleCheck };
  return { title: message.body, icon: Info };
}

export function sessionPreview(session, t) {
  const source = !session.latest_message
    ? requestText(session.title, t('conversations.requestTitle'))
    : session.latest_message_kind === 'system'
      ? timelineEvent({ body: session.latest_message }, t).title
      : session.latest_message;
  const singleLine = String(source || '').replace(/\s+/g, ' ').trim();
  return singleLine.length > 84 ? `${singleLine.slice(0, 81).trimEnd()}…` : singleLine;
}
