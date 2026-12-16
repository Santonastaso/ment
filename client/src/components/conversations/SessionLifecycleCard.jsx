import { ChevronRight } from 'lucide-react';
import { meetingLink } from '../../lib/ics.js';
import { Button, buttonVariants } from '../ui/button.jsx';
import { Field } from '../ui/field.jsx';
import IcsDownloadButton from '../IcsDownloadButton.jsx';
import TimeSlotSelect from '../TimeSlotSelect.jsx';
import { conversationStatusLabel, localDateTime } from '../../lib/conversations.ts';
import { formatDayTime, cn } from '../../lib/utils.js';

export default function SessionLifecycleCard({ session, stage, canSchedule, onReview, calendarReturn, onCalendarCreated, onReflect, onEdit, onSchedule, onRespondTime, busy, scheduleOpen, scheduledAt, setScheduledAt, saveSchedule, cancelSchedule, savingSchedule, t, lang }) {
  if (stage === 'reflect') {
    return (
      <button type="button" className="conversation-lifecycle-card is-reflect" data-testid="meeting-next-step"
        aria-haspopup="dialog" disabled={busy} onClick={onReflect}>
        {t('conversations.journey.reflectTitle')}
        <ChevronRight size={18} aria-hidden="true" />
      </button>
    );
  }
  const editing = scheduleOpen && canSchedule;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const time = session.scheduled_at ? formatDayTime(session.scheduled_at, lang) : '';
  const duration = session.duration_minutes || 60;
  const join = ['meeting_set', 'in_progress', 'time_waiting', 'time_proposed'].includes(stage)
    && session.scheduled_at ? meetingLink(session.meeting_url) : '';
  const proposedTimeIsFuture = !!session.scheduled_at && new Date(session.scheduled_at).getTime() > Date.now();
  const proposalExpired = !!session.proposed_time_at && new Date(session.proposed_time_at).getTime() <= Date.now();
  const titles = {
    request_received: t('conversations.journey.requestReceivedTitle'),
    request_sent: t('conversations.journey.requestSentTitle'),
    agree_time: t('conversations.journey.agreeTimeTitle'),
    time_proposed: t('conversations.journey.timeProposedTitle', { date: formatDayTime(session.proposed_time_at, lang) }),
    time_waiting: t('conversations.journey.timeWaitingTitle'),
    meeting_set: t('conversations.journey.meetingSetTitle', { date: time }),
    in_progress: t('components.ics.inProgress'),
  };
  const descriptions = {
    in_progress: [time, duration + ' min', zone].join(' · '),
    meeting_set: `${duration} min · ${zone}`,
    request_sent: proposedTimeIsFuture
      ? t('conversations.journey.requestSentWithTime', { date: time })
      : t('conversations.journey.requestSentBody'),
    agree_time: proposalExpired ? t('conversations.journey.timeWaitingExpired') : t('conversations.journey.agreeTimeBody'),
    time_proposed: proposalExpired ? t('conversations.journey.timeExpired')
      : session.scheduled_at ? t('conversations.journey.timeProposedChange', { date: time }) : t('conversations.journey.timeProposedNew'),
    time_waiting: t('conversations.journey.timeWaitingBody', { date: formatDayTime(session.proposed_time_at, lang) }),
  };

  return (
    <section className={cn('conversation-lifecycle-card', `is-${stage}`)} aria-label={t('conversations.statusLabel')} aria-live="polite" data-testid="meeting-next-step">
      <div className="conversation-lifecycle-details">
        <div className="conversation-lifecycle-copy">
          <strong>{titles[stage] || conversationStatusLabel(session, t)}</strong>
          {descriptions[stage] && <span>{descriptions[stage]}</span>}
          {time && (stage === 'time_waiting' || (stage === 'time_proposed' && proposalExpired)) &&
            <span>{t('conversations.confirmedTime', { date: time })}</span>}
        </div>
        {!editing && (join || stage !== 'in_progress') && <div className="conversation-lifecycle-actions">
          {join && <a className={buttonVariants({ size: 'sm' })} href={join} target="_blank" rel="noreferrer">{t('components.ics.join')}</a>}
          {stage === 'request_received' && <Button type="button" size="sm" disabled={busy} onClick={onReview}>{t('conversations.reviewRequest')}</Button>}
          {stage === 'request_sent' && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onEdit}>{t('conversations.editRequest')}</Button>}
          {stage === 'agree_time' && <Button type="button" size="sm" disabled={busy} onClick={onSchedule}>{t('conversations.journey.setTime')}</Button>}
          {stage === 'time_proposed' && <>
            {proposalExpired
              ? <Button type="button" size="sm" disabled={busy} onClick={onSchedule}>{t('conversations.journey.proposeTime')}</Button>
              : <Button type="button" size="sm" disabled={busy || !session.proposal_revision} onClick={() => onRespondTime(true, session)}>{t('conversations.journey.acceptProposedTime')}</Button>}
            <Button type="button" variant="outline" size="sm" disabled={busy || !session.proposal_revision} onClick={() => onRespondTime(false, session)}>{t('conversations.journey.declineProposedTime')}</Button>
          </>}
          {stage === 'time_waiting' && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onSchedule}>{t('conversations.journey.changeProposal')}</Button>}
          {stage === 'meeting_set' && <><IcsDownloadButton key={session.scheduled_at} session={session} defaultOpen={calendarReturn} onCreated={onCalendarCreated} /><Button type="button" variant="outline" size="sm" disabled={busy} onClick={onSchedule}>{t('conversations.reschedule')}</Button></>}
        </div>}
        {editing && <div className="conversation-lifecycle-scheduler" aria-label={t('conversations.journey.setTime')}>
          <p>{t('conversations.journey.scheduleBody')} · {zone}</p>
          <div className="conversation-lifecycle-scheduler-fields">
            <Field label={t('conversations.newTime')} type="date" value={scheduledAt.slice(0, 10)} min={localDateTime(new Date(Date.now() + 3600000)).slice(0, 10)} onChange={event => setScheduledAt(event.target.value ? `${event.target.value}T${scheduledAt.slice(11, 16) || '14:00'}` : '')} />
            <TimeSlotSelect label={t('components.sessionRequest.time')} value={scheduledAt} min={localDateTime(new Date(Date.now() + 3600000))} onChange={setScheduledAt} />
          </div>
          <div className="conversation-lifecycle-scheduler-actions"><Button type="button" size="sm" onClick={saveSchedule} disabled={!scheduledAt || savingSchedule}>{t(savingSchedule ? 'components.meeting.saving' : 'conversations.journey.proposeTime')}</Button><Button type="button" size="sm" variant="ghost" disabled={savingSchedule} onClick={cancelSchedule}>{t('common.cancel')}</Button></div>
        </div>}
      </div>
    </section>
  );
}
