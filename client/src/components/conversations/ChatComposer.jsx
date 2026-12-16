import { useState } from 'react';
import { Popover } from '@base-ui/react/popover';
import { ArrowUp, LoaderCircle, Smile } from 'lucide-react';
import { useT } from '../../i18n/index.jsx';
import { Button } from '../ui/button.jsx';

const emojis = ['👍', '🙌', '😊', '🎉', '🙏', '❤️'];
const limit = 6000;

export default function ChatComposer({ inputRef, draft, onChange, onSend, sending }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [[start, end], setSelection] = useState([0, 0]);

  function toggleEmoji(next) {
    if (next) {
      const field = inputRef.current;
      setSelection([field.selectionStart, field.selectionEnd]);
    }
    setOpen(next);
  }

  function insert(emoji) {
    const field = inputRef.current;
    onChange(draft.slice(0, start) + emoji + draft.slice(end));
    setOpen(false);
    requestAnimationFrame(() => {
      if (field.isConnected) field.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  }

  function submitOnEnter(event) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    event.currentTarget.form.requestSubmit();
  }

  const remaining = limit - draft.length;
  return (
    <form className="conversation-composer" onSubmit={onSend} aria-busy={sending}>
      <Popover.Root open={open} onOpenChange={toggleEmoji}>
        <Popover.Trigger render={<Button type="button" size="icon-lg" variant="ghost"
          className="composer-emoji" aria-label={t('conversations.addEmoji')} />}>
          <Smile aria-hidden="true" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner side="top" align="start" sideOffset={8} collisionPadding={10} className="z-50">
            <Popover.Popup className="composer-emojis" aria-label={t('conversations.addEmoji')} finalFocus={inputRef}>
              {emojis.map(emoji => <button type="button" key={emoji} disabled={emoji.length > remaining + end - start}
                onClick={() => insert(emoji)}>{emoji}</button>)}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      <textarea data-control-radius-exempt ref={inputRef} rows={1} value={draft} enterKeyHint="send"
        data-gramm="false" onChange={event => onChange(event.target.value)} onKeyDown={submitOnEnter}
        placeholder={t('conversations.messagePlaceholder')} maxLength={limit} aria-label={t('conversations.messagePlaceholder')} />
      {remaining <= 100 && <output className="composer-limit">{remaining}</output>}
      <Button type="submit" size="icon-lg" className="send-spark"
        onPointerDown={event => { if (document.activeElement === inputRef.current) event.preventDefault(); }}
        disabled={!draft.trim() || sending} aria-label={t('conversations.send')}>
        {sending ? <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" /> : <ArrowUp aria-hidden="true" />}
      </Button>
      <span className="sr-only" role="status">{sending ? t('components.sessionRequest.sending') : ''}</span>
    </form>
  );
}
