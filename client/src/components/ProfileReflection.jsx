import { formatDay } from '../lib/utils.js';
import { focusSuggestions } from '../lib/reflection.mjs';
import React, { useEffect, useId, useRef, useState } from 'react';
import api from '../api/index.js';
import { useT } from '../i18n/index.jsx';
import { Button } from './ui/button.jsx';
import { Textarea } from './ui/textarea.jsx';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog.jsx';
import { Info, X } from 'lucide-react';
import { useModalA11y } from '../lib/useModalA11y.js';
import Portal from './ui/portal.jsx';

// Draft ownership stays in Profile so changing tabs does not discard an answer.
// `open`/`onOpenChange` let Profile keep the dialog state across profile tabs.
export default function ProfileReflection({ history = false, draft, onDraftChange, onSkillsApplied, open: openProp, onOpenChange, returnFocus, aiOff = false }) {
  const { t, lang } = useT();
  const fieldId = useId();
  const [openInternal, setOpenInternal] = useState(false);
  const controlled = typeof openProp === 'boolean';
  const open = controlled ? openProp : openInternal;
  const setOpen = controlled ? (onOpenChange || (() => {})) : setOpenInternal;
  const [entries, setEntries] = useState([]);
  const [checkInDue, setCheckInDue] = useState(false);
  const [lastEntryDays, setLastEntryDays] = useState(null);
  const [loading, setLoading] = useState(history);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const lock = useRef(false);
  const triggerRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    api.get('/reflections').then(res => {
      if (!cancelled) {
        setEntries(res.data.entries || []);
        setCheckInDue(!!res.data.dueForCheckIn);
        setLastEntryDays(res.data.lastEntryDays);
      }
    }).catch(() => {
      if (!cancelled) setError(t('components.reflection.errorLoad'));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [reload, t]);

  async function submit(event) {
    event.preventDefault();
    if (lock.current) return;
    if (!draft.support_needed.trim() && !draft.managed_well.trim()) {
      setError(t('components.reflection.errorAnswerOne'));
      return;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const res = await api.post('/reflections', draft);
      setEntries(prev => [res.data, ...prev.filter(entry => entry.id !== res.data.id)]);
      setCheckInDue(false);
      onDraftChange({ support_needed: '', managed_well: '' });
      setOpen(false);
    } catch {
      setError(t('components.reflection.errorSave'));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function apply(entry, gaps, strengths) {
    if (lock.current || entry.applied) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await api.post(`/reflections/${entry.id}/apply`, { gaps, strengths });
      setEntries(prev => prev.map(item => item.id === entry.id ? { ...item, applied: true } : item));
      try { await onSkillsApplied?.(); }
      catch { setError(t('components.reflection.refreshError')); }
    } catch {
      setError(t('components.reflection.errorApply'));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function reclassify(entry) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(`/reflections/${entry.id}/reclassify`);
      setEntries(prev => prev.map(item => item.id === entry.id ? { ...item, ...data } : item));
    } catch {
      setError(t('components.reflection.errorReclassifyFailed'));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {!history && !controlled && <Button ref={triggerRef} type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>{t('components.reflection.startCheckIn')}</Button>}
      {(!history || controlled) && (
        <Dialog open={open} onOpenChange={next => { if (!busy) { setOpen(next); setError(''); } }}>
          <DialogContent size="standard" showCloseButton={!busy} finalFocus={returnFocus || triggerRef}>
            <DialogHeader>
              <DialogTitle>{t('components.reflection.weeklyCheckIn')}</DialogTitle>
              <DialogDescription>{t('components.reflection.formDescription')}</DialogDescription>
            </DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          {['support_needed', 'managed_well'].map(key => (
            <div key={key} className="space-y-2">
              <label htmlFor={fieldId + key} className="block text-sm font-semibold leading-5">{t(key === 'support_needed' ? 'components.reflection.promptSupportNeeded' : 'components.reflection.promptManagedWell')}</label>
              <Textarea id={fieldId + key} autoFocus={key === 'support_needed'} rows={3} className="resize-y" disabled={busy}
                value={draft[key]} onChange={event => onDraftChange({ ...draft, [key]: event.target.value })}
                placeholder={t(key === 'support_needed' ? 'components.reflection.supportPlaceholder' : 'components.reflection.managedWellPlaceholder')} />
            </div>
          ))}
          {/* AI Act Art. 50: said where the answers are written, not only in the page intro. */}
          <p className="border-t border-[var(--border-subtle)] pt-3 text-xs leading-5 text-muted-foreground" data-testid="reflection-ai-note">{t(aiOff ? 'components.reflection.aiOff' : 'components.reflection.aiNote')}</p>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--border-subtle)] pt-4">
            <Button type="button" variant="ghost" disabled={busy} onClick={() => { setOpen(false); setError(''); }}>{t('components.reflection.cancel')}</Button>
            <Button type="submit" disabled={busy}>{t(busy ? 'components.reflection.saving' : 'components.reflection.save')}</Button>
          </div>
        </form>
          </DialogContent>
        </Dialog>
      )}
      {error && (history || !open) && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {history && error && <Button variant="outline" onClick={() => setReload(n => n + 1)}>{t('explorer.retry')}</Button>}
      {history && loading && <p role="status" className="text-sm">{t('components.reflection.loading')}</p>}
      {!history && !loading && !error && checkInDue && <p className="text-sm text-muted-foreground">{t('components.reflection.dueTitle')}</p>}
      {history && !loading && !error && checkInDue && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--control-surface)] p-4"><div><p className="text-sm font-medium">{t('components.reflection.dueTitle')}</p><p className="text-xs text-muted-foreground">{t(lastEntryDays === null ? 'components.reflection.dueBodyFirst' : 'components.reflection.dueBodyDays', { days: lastEntryDays })}</p></div><Button ref={returnFocus} size="sm" onClick={() => setOpen(true)}>{t('components.reflection.startCheckIn')}</Button></div>}
      {history && !loading && !error && entries.length === 0 && <p className="text-sm text-muted-foreground">{t('components.reflection.empty')}</p>}
      {history && entries.map(entry => (
        <ReflectionReview key={entry.id} entry={entry} busy={busy} onApply={apply} onReclassify={reclassify} lang={lang} />
      ))}
      {!history && <ContinuationIntent />}
    </div>
  );
}

function ContinuationIntent() {
  const { t } = useT();
  const [saving, setSaving] = useState(false);
  const [answer, setAnswer] = useState('');
  const [hasCompletedExchange, setHasCompletedExchange] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.get('/sessions').then(({ data }) => {
      if (!cancelled) setHasCompletedExchange(Array.isArray(data) && data.some(session => session.status === 'completed'));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  async function save(nextAnswer) {
    setSaving(true);
    try {
      await api.post('/continuation-intent', { cohort_term: 'Next term', answer: nextAnswer });
      setAnswer(nextAnswer);
    } finally {
      setSaving(false);
    }
  }

  // Question left, answers right — it reads as its own question rather than a
  // step of the check-in. The disclaimer drops to fine print underneath.
  if (!hasCompletedExchange) return null;

  return (
    <section className="mt-1 border-t border-[var(--border-subtle)] pt-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-sm font-medium">{t('profile.reflection.continueTitle')}</p>
        <div className="flex flex-wrap gap-2">
          {['yes', 'unsure', 'no'].map((value) => (
            <Button
              key={value}
              type="button"
              size="sm"
              variant={answer === value ? 'secondary' : 'outline'}
              disabled={saving}
              onClick={() => save(value)}
            >
              {t(`profile.reflection.continue.${value}`)}
            </Button>
          ))}
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{t('profile.reflection.continueHelp')}</p>
    </section>
  );
}

function ReflectionReview({ entry, busy, onApply, onReclassify, lang }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [review, setReview] = useState(false);
  // Older check-ins stored up to five skills a side. They are kept as they
  // are; only the first ones are shown and selected, the rest wait behind
  // "show more" and are added only if the user ticks them.
  const focusedGaps = focusSuggestions(entry.extracted_gaps);
  const focusedStrengths = focusSuggestions(entry.extracted_strengths);
  const [expanded, setExpanded] = useState(false);
  const [dismissed, setDismissed] = useState(() => [...focusedGaps.more.map(skill => 'gap:' + skill), ...focusedStrengths.more.map(skill => 'strength:' + skill)]);
  const dialogRef = useModalA11y(open);
  const heldBack = focusedGaps.more.length + focusedStrengths.more.length;
  const suggestedGaps = expanded ? [...focusedGaps.shown, ...focusedGaps.more] : focusedGaps.shown;
  const suggestedStrengths = expanded ? [...focusedStrengths.shown, ...focusedStrengths.more] : focusedStrengths.shown;
  const gaps = suggestedGaps.filter(skill => !dismissed.includes('gap:' + skill));
  const strengths = suggestedStrengths.filter(skill => !dismissed.includes('strength:' + skill));
  const date = new Date(entry.created_at);
  const count = gaps.length + strengths.length;
  const dateLabel = Number.isNaN(date.getTime()) ? t('components.reflection.timeAgoRecently') : formatDay(date, lang);
  const summary = entry.support_needed || entry.managed_well || t('components.reflection.noSignals');

  useEffect(() => {
    if (!open) return undefined;
    const close = event => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [open]);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className="flex w-full items-center gap-4 rounded-[var(--item-radius)] px-4 py-2.5 text-left hover:bg-[var(--control-surface)]">
        <span className="w-24 shrink-0 text-xs text-muted-foreground">{dateLabel}</span>
        <span className="min-w-0 flex-1 truncate text-sm text-foreground">{summary}</span>
        <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
          {entry.applied ? t('components.reflection.appliedToSkills') : count > 0 ? t('components.reflection.reviewSuggestions') : null}
          <span className="grid size-8 place-items-center rounded-full bg-[var(--control-surface)]"><Info className="size-4" aria-hidden="true" /></span>
        </span>
      </button>

      {open && (
        <Portal>
        <div className="app-modal-overlay bg-black/20" onMouseDown={event => { if (event.target === event.currentTarget) setOpen(false); }}>
          <article ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={`reflection-${entry.id}`} className="app-modal-panel flex w-full max-w-[640px] flex-col overflow-hidden rounded-[var(--dialog-radius)] bg-card shadow-[var(--shadow-overlay)]">
            <header className="flex items-center justify-between gap-3 px-5 pb-2 pt-5">
              <div>
                <h2 id={`reflection-${entry.id}`} className="text-base font-medium">{t('components.reflection.weeklyCheckIn')}</h2>
                <p className="text-xs text-muted-foreground">{dateLabel}</p>
              </div>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t('components.session.close')} onClick={() => setOpen(false)}><X /></Button>
            </header>
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {entry.support_needed && <div><p className="label-meta">{t('components.reflection.neededSupport')}</p><p className="whitespace-pre-wrap text-sm">{entry.support_needed}</p></div>}
              {entry.managed_well && <div><p className="label-meta">{t('components.reflection.managedWellLabel')}</p><p className="whitespace-pre-wrap text-sm">{entry.managed_well}</p></div>}
              {entry.classifier_source?.startsWith('demo') && <p className="text-xs text-muted-foreground">{t('components.reflection.demoLabel')}</p>}
              {entry.applied ? <p role="status" className="text-sm">{t('components.reflection.appliedToSkills')}</p> : review ? (
                <div className="space-y-3 rounded-xl bg-[var(--surface)] p-3">
                  {[['gap', suggestedGaps, 'profile.manageSkills.wantsToLearn'], ['strength', suggestedStrengths, 'profile.manageSkills.canTeach']].filter(([, skills]) => skills.length > 0).map(([kind, skills, label]) => (
                    <div key={kind}>
                      <h3 className="text-sm font-semibold">{t(label)}</h3>
                      {skills.map(skill => <label key={skill} className="mt-1 flex items-center gap-2 text-sm"><input type="checkbox" disabled={busy} checked={!dismissed.includes(kind + ':' + skill)} onChange={event => setDismissed(previous => event.target.checked ? previous.filter(item => item !== kind + ':' + skill) : [...previous, kind + ':' + skill])} />{skill}</label>)}
                    </div>
                  ))}
                  {heldBack > 0 && !expanded && <div>
                    <p className="text-xs text-muted-foreground">{t('components.reflection.legacyNote')}</p>
                    <button type="button" className="quiet-link -ml-2 mt-1" data-testid="reflection-show-more" onClick={() => setExpanded(true)}>{t('components.reflection.showMore', { count: heldBack })}</button>
                  </div>}
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => setReview(false)}>{t('components.reflection.cancel')}</Button>
                    <Button size="sm" disabled={busy || !count} onClick={() => onApply(entry, gaps, strengths)}>{t('components.reflection.applyToLandscape', { count })}</Button>
                  </div>
                </div>
              ) : count > 0 ? (
                <Button type="button" size="sm" variant="outline" onClick={() => setReview(true)}>{t('components.reflection.reviewSuggestions')}</Button>
              ) : <div className="flex items-center justify-between gap-3"><p className="text-sm text-muted-foreground">{t('components.reflection.noSignals')}</p>{!entry.applied && (!entry.classifier_source || entry.classifier_source === 'unclassified') && <Button size="sm" variant="outline" disabled={busy} onClick={() => onReclassify(entry)}>{t(busy ? 'components.reflection.reclassifying' : 'components.reflection.reclassify')}</Button>}</div>}
            </div>
            <footer className="flex justify-end px-5 pb-5"><Button type="button" size="sm" onClick={() => setOpen(false)}>{t('components.popup.done')}</Button></footer>
          </article>
        </div>
        </Portal>
      )}
    </>
  );
}
