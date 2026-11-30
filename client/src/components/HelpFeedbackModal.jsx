import React, { useEffect, useRef, useState } from 'react';
import { errorMessage } from '../lib/errors.mjs';
import api from '../api/index.js';
import { useT } from '../i18n/index.jsx';
import { Button } from './ui/button.jsx';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog.jsx';

const CATEGORIES = [
  { value: 'general', labelKey: 'components.help.categoryGeneral' },
  { value: 'bug', labelKey: 'components.help.categoryBug' },
  { value: 'idea', labelKey: 'components.help.categoryIdea' },
  { value: 'question', labelKey: 'components.help.categoryQuestion' },
];

// Small dialog opened from the profile dropdown. Lets any signed-in user
// send a short note to the team. Submissions land in `feedback_messages`
// and are reviewable by org/platform admins under Admin → Feedback.
export default function HelpFeedbackModal({ onClose }) {
  const { t } = useT();
  const [category, setCategory] = useState('general');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sentAt, setSentAt] = useState(null);
  const inFlight = useRef(false);

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape' && !busy) onClose?.(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  async function submit() {
    if (busy || inFlight.current) return;
    const text = (message || '').trim();
    if (!text) {
      setError(t('components.help.errorEmpty'));
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      await api.post('/feedback', { category, message: text });
      setSentAt(Date.now());
      setMessage('');
    } catch (e) {
      setError(errorMessage(e, t, t('components.help.errorSend')));
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose?.(); }}>
      <DialogContent size="standard" showCloseButton={!busy} className="flex max-h-[min(680px,calc(100dvh-2rem))] flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>{t('components.help.title')}</DialogTitle>
          <DialogDescription>{t('components.help.subtitle')}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
          {sentAt ? (
            <div className="rounded-[var(--item-radius)] border border-[var(--border)] bg-muted/40 p-4 text-sm text-foreground">
              <p className="font-medium">{t('components.help.thanksTitle')}</p>
              <p className="mt-1">{t('components.help.thanksBody')}</p>
            </div>
          ) : null}

          <div>
            <label className="block text-xs font-medium uppercase tracking-wide text-muted-foreground mb-1.5">
              {t('components.help.whatAbout')}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {CATEGORIES.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => setCategory(c.value)}
                  disabled={busy}
                  className={[
                    'rounded-[var(--control-radius)] border px-3 py-2 text-left text-sm transition-colors duration-150',
                    category === c.value
                      ? 'border-foreground bg-muted text-foreground'
                      : 'border-[var(--border)] bg-card text-foreground hover:bg-muted/60',
                  ].join(' ')}
                >
                  {t(c.labelKey)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="help-message" className="block text-xs font-medium uppercase tracking-wide text-muted-foreground mb-1.5">
              {t('components.help.yourMessage')}
            </label>
            <textarea
              id="help-message"
              rows={5}
              maxLength={2000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              disabled={busy}
              placeholder={t('components.help.placeholder')}
              data-testid="help-message-input"
              className="input"
            />
            <p className="mt-1 text-caption text-muted-foreground">{message.length}/2000</p>
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>

        <DialogFooter>
          <Button
            type="button"
            onClick={onClose}
            disabled={busy}
            variant="ghost"
            size="sm"
          >
            {sentAt ? t('components.help.close') : t('components.help.cancel')}
          </Button>
          <Button
            type="button"
            onClick={submit}
            disabled={busy || !message.trim()}
            data-testid="help-submit-button"
            size="sm"
          >
            {busy ? t('components.help.sending') : sentAt ? t('components.help.sendAnother') : t('components.help.send')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
