import { useEffect, useRef } from 'react';
import { Trash2 } from 'lucide-react';
import { useT } from '../../i18n/index.jsx';
import { formatChatClock } from '../../lib/utils.js';
import { ActionMenu } from '../ui/action-menu.jsx';

export default function ChatMessage({ message, mine, group, unsending, onUnsend }) {
  const { t } = useT();
  const trigger = useRef(null);
  const press = useRef(null);
  const actionable = mine && !message.unsent_at;

  function cancelPress() {
    clearTimeout(press.current?.timer);
    press.current?.cleanup?.abort();
    press.current = null;
  }

  useEffect(() => cancelPress, [actionable, message.id]);

  function release() {
    // A completed hold still needs its touchend listener after pointerup.
    if (!press.current?.cleanup) cancelPress();
  }

  function hold(event) {
    cancelPress();
    if (event.pointerType !== 'touch' || !event.isPrimary || event.target.closest('button')) return;
    const bubble = event.currentTarget;
    press.current = {
      x: event.clientX, y: event.clientY,
      timer: setTimeout(() => {
        // Prevent the compatibility click on the menu backdrop when the finger lifts.
        const cleanup = new AbortController();
        press.current.cleanup = cleanup;
        bubble.addEventListener('touchend', end => {
          end.preventDefault();
          press.current = null;
        }, {
          passive: false, once: true, signal: cleanup.signal,
        });
        trigger.current?.click();
      }, 500),
    };
  }

  return (
    <div className={`conversation-message ${mine ? 'is-mine' : 'is-theirs'}`}
      onPointerDown={actionable ? hold : undefined}
      onPointerMove={event => {
        const start = press.current;
        if (start && !start.cleanup && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) cancelPress();
      }}
      onPointerUp={release} onPointerCancel={cancelPress} onPointerLeave={release}
      onDoubleClick={event => {
        if (actionable && !event.target.closest('button')) trigger.current?.click();
      }}>
      {group && !mine && <strong>{message.sender_name}</strong>}
      <p className={message.unsent_at ? 'italic text-muted-foreground' : undefined}>
        {message.unsent_at ? t('conversations.messageUnsent') : message.body}
      </p>
      <time dateTime={message.created_at}>{formatChatClock(message.created_at)}</time>
      {actionable && <ActionMenu iconOnly label={t('conversations.messageActions')}
        triggerRef={trigger} triggerClassName="message-actions" triggerSize="icon-lg" triggerVariant="ghost"
        items={[{ icon: Trash2, label: t('conversations.unsend'), destructive: true,
          disabled: unsending, onSelect: () => onUnsend(message) }]} />}
    </div>
  );
}
