import React, { useId, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import EscoSuggestInput from './EscoSuggestInput.jsx';
import { Button } from './ui/button.jsx';
import { useT } from '../i18n/index.jsx';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog.jsx';

// Tagged-input for plain skill strings. Each entry is just a string in the
// `value` array. ESCO autocomplete is suggestive: the user can still confirm
// a custom skill by pressing Enter without picking a suggestion.
// Profile uses compact tiles; onboarding keeps the row list. Both open the
// same removal dialog.
export default function SkillTagInput({ value = [], onChange, placeholder, lang, ariaLabel, tileLayout = false }) {
  const { t } = useT();
  const [input, setInput] = useState('');
  const [openIdx, setOpenIdx] = useState(null);
  const inputRef = useRef(null);
  const inputId = useId();
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function commit(next) {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try { await onChange(next); return true; }
    catch { setError(t('profile.toast.skillSaveError')); return false; }
    finally { busyRef.current = false; setBusy(false); }
  }
  const effectivePlaceholder = placeholder || t('components.skillTag.placeholder');

  // Keep common labels from fragmenting one person's skill landscape.
  const canonicalSkill = (raw) => {
    const normalized = raw.trim().toLowerCase();
    if (['communication', 'effective communication', 'communicating'].includes(normalized)) return 'communication';
    if (['mentoring', 'mentorship'].includes(normalized)) return 'mentoring';
    return normalized;
  };

  async function addSkill(raw) {
    const skill = (raw || '').trim();
    if (!skill) return;
    if (value.some((v) => canonicalSkill(v) === canonicalSkill(skill))) return;
    if (await commit([...value, skill])) setInput('');
  }

  async function removeSkill(idx) {
    if (!await commit(value.filter((_, i) => i !== idx))) return;
    setOpenIdx(null);
  }

  return (
    <div>
      {error && <p role="alert" className="mb-2 text-sm text-destructive">{error}</p>}
      <fieldset disabled={busy} className="min-w-0">
      {value.length > 0 && (
        <div className={tileLayout ? 'profile-skill-grid' : 'grid gap-0.5'}>
          {value.map((skill, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setOpenIdx(i)}
              aria-haspopup="dialog"
              title={tileLayout ? t('components.skillTag.remove', { skill }) : undefined}
              className={tileLayout ? 'profile-skill-tile is-learning' : 'flex w-full items-center justify-between gap-3 rounded-full px-3 py-2 text-left hover:bg-[var(--control-surface)]'}
            >
              <span className={tileLayout ? 'min-w-0 text-sm font-medium text-foreground' : 'min-w-0 truncate text-sm font-medium text-foreground'}>{skill}</span>
              {!tileLayout && <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}

      <label htmlFor={inputId} className={tileLayout ? 'sr-only' : 'mt-3 mb-2 block text-sm font-semibold'}>{ariaLabel || t('components.skillTag.ariaAdd')}</label>
      <div className={tileLayout ? 'mt-4 flex items-start gap-2' : 'flex items-start gap-2'}>
        <EscoSuggestInput
          value={input}
          onChange={setInput}
          inputRef={inputRef}
          inputId={inputId}
          onCommitEsco={(item) => addSkill(item.label)}
          onCommitCustom={(text) => addSkill(text)}
          placeholder={effectivePlaceholder}
          inputClassName="input w-full px-4 py-2 text-sm focus-visible:ring-2 focus-visible:ring-ring"
          lang={lang}
          ariaLabel={ariaLabel || t('components.skillTag.ariaAdd')}
        />
        <Button type="button" variant="outline" disabled={!input.trim() || busy} onMouseDown={e => e.preventDefault()} onClick={() => addSkill(input)}>{t('components.skillTag.add')}</Button>
      </div>
      </fieldset>

      <Dialog open={openIdx !== null} onOpenChange={open => { if (!open) setOpenIdx(null); }}>
        {openIdx !== null && <DialogContent size="standard">
          <DialogHeader><DialogTitle>{value[openIdx]}</DialogTitle></DialogHeader>
          <DialogFooter>
            <Button type="button" variant="danger" onClick={() => removeSkill(openIdx)}>{t('components.skillTag.removeShort')}</Button>
            <Button type="button" onClick={() => setOpenIdx(null)}>{t('components.popup.done')}</Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>
    </div>
  );
}
