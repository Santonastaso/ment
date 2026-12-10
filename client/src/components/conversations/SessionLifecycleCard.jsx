import { Button } from '../ui/button.jsx';
import { Field } from '../ui/field.jsx';
import IcsDownloadButton from '../IcsDownloadButton.jsx';
import MeetingFeedback from '../MeetingFeedback.jsx';
import TimeSlotSelect from '../TimeSlotSelect.jsx';
import { conversationStatusLabel, localDateTime, sessionJourney } from '../../lib/conversations.mjs';
import { formatDayTime, cn } from '../../lib/utils.js';

export default function SessionLifecycleCard({ session, olderReflection, earlierReflectionSession, onAccept, onEdit, onSchedule, onRespondTime, onSaved, busy, scheduleOpen, scheduledAt, setScheduledAt, saveSchedule, cancelSchedule, savingSchedule, t, lang }) {
  const stage = sessionJourney(session);
  const time = session.scheduled_at ? formatDayTime(session.scheduled_at, lang) : '';
  const proposedTimeIsFuture = !!session.scheduled_at && new Date(session.scheduled_at).getTime() > Date.now();
  const proposalExpired = !!session.proposed_time_at && new Date(session.proposed_time_at).getTime() <= Date.now();
  const titles = {
    request_received: t('conversations.journey.requestReceivedTitle'),
    request_sent: t('conversations.journey.requestSentTitle'),
    agree_time: t('conversations.journey.agreeTimeTitle'),
    time_proposed: t('conversations.journey.timeProposedTitle', { date: formatDayTime(session.proposed_time_at, lang) }),
    time_waiting: t('conversations.journey.timeWaitingTitle'),
    meeting_set: t('conversations.journey.meetingSetTitle', { date: time }),
    reflect: t(olderReflection ? 'conversations.journey.earlierReflectionTitle' : 'conversations.journey.reflectTitle'),
  };
  const descriptions = {
    request_received: proposedTimeIsFuture
      ? t('conversations.journey.requestReceivedWithTime', { date: time })
      : t('conversations.journey.requestReceivedBody'),
    request_sent: proposedTimeIsFuture
      ? t('conversations.journey.requestSentWithTime', { date: time })
      : t('conversations.journey.requestSentBody'),
    agree_time: t('conversations.journey.agreeTimeBody'),
    time_proposed: proposalExpired ? t('conversations.journey.timeExpired')
      : session.scheduled_at ? t('conversations.journey.timeProposedChange', { date: time }) : t('conversations.journey.timeProposedNew'),
    time_waiting: proposalExpired ? t('conversations.journey.timeWaitingExpired')
      : t('conversations.journey.timeWaitingBody', { date: formatDayTime(session.proposed_time_at, lang) }),
    reflect: t('conversations.journey.reflectBody'),
  };

  return (
    <section className={cn('conversation-lifecycle-card', `is-${stage}`)} aria-label={t('conversations.statusLabel')} aria-live="polite" data-testid="meeting-next-step">
      <div className="conversation-lifecycle-details">
        <div className="conversation-lifecycle-copy">
          <strong>{titles[stage] || conversationStatusLabel(session, t)}</strong>
          {descriptions[stage] && <span>{descriptions[stage]}</span>}
        </div>
        <div className="conversation-lifecycle-actions">
          {stage === 'request_received' && <Button type="button" size="sm" disabled={busy} onClick={onAccept}>{t(proposedTimeIsFuture ? 'conversations.journey.acceptTime' : 'conversations.accept')}</Button>}
          {stage === 'request_sent' && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onEdit}>{t('conversations.editRequest')}</Button>}
          {stage === 'agree_time' && <Button type="button" size="sm" disabled={busy} onClick={onSchedule}>{t('conversations.journey.setTime')}</Button>}
          {stage === 'time_proposed' && <><Button type="button" size="sm" disabled={busy || proposalExpired} onClick={() => onRespondTime(true)}>{t('conversations.journey.acceptProposedTime')}</Button><Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onRespondTime(false)}>{t('conversations.journey.declineProposedTime')}</Button></>}
          {stage === 'time_waiting' && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onSchedule}>{t('conversations.journey.changeProposal')}</Button>}
          {stage === 'meeting_set' && <><IcsDownloadButton sessionId={session.id} session={session} meetingUrl={session.meeting_url} label={t('components.ics.addToCalendar')} /><Button type="button" variant="outline" size="sm" disabled={busy} onClick={onSchedule}>{t('conversations.reschedule')}</Button></>}
          {stage === 'reflect' && <MeetingFeedback session={session} onSaved={onSaved} actionLabel={t('components.meeting.reflectNow')} actionClassName="conversation-reflection-button" />}
          {earlierReflectionSession && <MeetingFeedback session={earlierReflectionSession} onSaved={onSaved} actionLabel={t('conversations.journey.earlierReflectionTitle')} actionClassName="conversation-reflection-button" />}
        </div>
        {scheduleOpen && ['agree_time', 'meeting_set', 'time_proposed', 'time_waiting'].includes(stage) && <div className="conversation-lifecycle-scheduler" aria-label={t('conversations.journey.setTime')}>
          <p>{t('conversations.journey.scheduleBody')}</p>
          <div className="conversation-lifecycle-scheduler-fields">
            <Field label={t('conversations.newTime')} type="date" value={scheduledAt.slice(0, 10)} min={localDateTime(new Date(Date.now() + 3600000)).slice(0, 10)} onChange={event => setScheduledAt(`${event.target.value}T${scheduledAt.slice(11, 16) || '14:00'}`)} />
            <TimeSlotSelect label={t('components.sessionRequest.time')} value={scheduledAt} min={localDateTime(new Date(Date.now() + 3600000))} onChange={setScheduledAt} />
          </div>
          <div className="conversation-lifecycle-scheduler-actions"><Button type="button" size="sm" onClick={saveSchedule} disabled={!scheduledAt || savingSchedule}>{t(savingSchedule ? 'components.meeting.saving' : 'conversations.journey.proposeTime')}</Button><Button type="button" size="sm" variant="ghost" disabled={savingSchedule} onClick={cancelSchedule}>{t('common.cancel')}</Button></div>
        </div>}
      </div>
    </section>
  );
}
