import { errorMessage } from '../lib/errors.mjs';
import React, { useState } from 'react';
import { Check, Pencil } from 'lucide-react';
import api from '../api/index.js';
import { useT } from '../i18n/index.jsx';
import { canCompleteMeeting, meetingFeedback } from '../lib/conversations.mjs';
import RatingPicker from './RatingPicker.jsx';
import { Button } from './ui/button.jsx';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from './ui/dialog.jsx';

export default function MeetingFeedback({ session, onSaved, compact = false, actionClassName = '', actionLabel, onClose }) {
  const { t } = useT();
  const savedReflection = (session.isMentor ? session.mentor_reflection : session.reflection) || '';
  const savedRating = (session.isMentor ? session.mentor_rating : session.mentee_rating) ?? null;
  const [open, setOpen] = useState(Boolean(onClose));
  const [reflection, setReflection] = useState(savedReflection);
  const [rating, setRating] = useState(savedRating);
  const [benefit, setBenefit] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const completed = !!session.viewer_completed;
  if (!completed && !canCompleteMeeting(session)) return null;

  function close() {
    setOpen(false);
    onClose?.();
  }

  function edit() {
    setReflection(savedReflection);
    setRating(savedRating);
    setBenefit(null);
    setError('');
    setOpen(true);
  }

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await api.put(`/sessions/${session.id}`, meetingFeedback(session, reflection, rating));
      // The student's answer to "did it help?" feeds the school's impact figure; optional.
      if (!session.isMentor && benefit) await api.post(`/sessions/${session.id}/benefit`, { answer: benefit });
      await onSaved();
      close();
    } catch (err) {
      setError(errorMessage(err, t, t('conversations.error')));
    } finally { setSaving(false); }
  }

  const buttonLabel = actionLabel || t(completed ? 'components.meeting.edit' : 'components.session.markCompleted');

  return <>
    {!onClose && <Button size={compact ? 'icon-sm' : 'sm'} variant={compact ? 'ghost' : 'outline'} className={[compact ? 'conversation-icon-action' : '', actionClassName].filter(Boolean).join(' ')} onClick={edit} aria-label={compact ? buttonLabel : undefined} title={compact ? buttonLabel : undefined}>
      {compact && (completed ? <Pencil aria-hidden="true" /> : <Check aria-hidden="true" />)}
      {!compact && buttonLabel}
    </Button>}
    <Dialog open={open} onOpenChange={value => { if (!value && !saving) close(); }}>
      <DialogContent>
        <DialogTitle>{t(completed ? 'components.meeting.yourReflectionPrivate' : 'components.session.markCompleted')}</DialogTitle>
        <DialogDescription>{t(session.isMentor ? 'components.meeting.reflectionPromptMentor' : 'components.meeting.reflectionPromptMentee')}</DialogDescription>
        <form onSubmit={save} className="space-y-4">
          <label className="grid gap-2">
            <span>{t('components.meeting.yourReflectionPrivate')}</span>
            <textarea className="input min-h-24" maxLength={4000} value={reflection} onChange={event => setReflection(event.target.value)} disabled={saving} />
          </label>
          <div className="grid gap-2"><span>{t('components.meeting.yourRatingPrivate')}</span><RatingPicker value={rating} onChange={setRating} disabled={saving} /></div>
          {!session.isMentor && (
            <fieldset className="grid gap-2" data-testid="meeting-benefit">
              <legend className="mb-1">{t('components.meeting.benefitQuestion')}</legend>
              <div className="flex flex-wrap gap-2">
                {['yes', 'somewhat', 'no'].map(answer => (
                  <Button key={answer} type="button" size="sm" variant={benefit === answer ? 'default' : 'outline'} aria-pressed={benefit === answer}
                    disabled={saving} onClick={() => setBenefit(current => (current === answer ? null : answer))}>
                    {t(`components.meeting.benefit.${answer}`)}
                  </Button>
                ))}
              </div>
              <span className="text-xs text-muted-foreground">{t('components.meeting.benefitHelp')}</span>
            </fieldset>
          )}
          {error && <p role="alert" className="text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={saving} onClick={close}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={saving}>{t(saving ? 'components.meeting.saving' : 'common.save')}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}
