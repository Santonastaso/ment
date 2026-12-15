import { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { useT } from '../../i18n/index.jsx';
import { formatChatClock } from '../../lib/utils.js';
import { ActionMenu } from '../ui/action-menu.jsx';
import { Button } from '../ui/button.jsx';
import { Dialog, DialogContent, DialogTitle, DialogFooter } from '../ui/dialog.jsx';

function EditMessage({ original, onSave, onClose }) {
  const { t } = useT();
  const [text, setText] = useState(original.body);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const body = text.trim();
  const canSave = !saving && body && body !== original.body.trim();

  async function save(event) {
    event.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError('');
    try {
      await onSave(original, body);
      onClose();
    } catch (err) {
      setError(t(err.response?.status === 409 ? 'conversations.editConflict' : 'conversations.error'));
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !saving) onClose(); }}>
      <DialogContent showCloseButton={false}>
        <DialogTitle>{t('conversations.editMessage')}</DialogTitle>
        <form onSubmit={save} className="grid gap-4">
          <textarea className="input min-h-28 text-base" aria-label={t('conversations.editMessage')}
            maxLength={6000} value={text} disabled={saving} onChange={event => setText(event.target.value)} />
          {error && <p role="alert" className="text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={saving} onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={!canSave}>{t('common.save')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function ChatMessage({ message, mine, group, unsending, onUnsend, onEdit }) {
  const { t } = useT();
  const [original, setOriginal] = useState(null);
  const content = <>
    {group && !mine && <strong>{message.sender_name}</strong>}
    <span className={message.unsent_at ? 'message-body italic text-muted-foreground' : 'message-body'}>
      {message.unsent_at ? t('conversations.messageUnsent') : message.body}
    </span>
    <time dateTime={message.created_at}>
      {!message.unsent_at && message.revision > 0 && t('conversations.edited') + ' '}
      {formatChatClock(message.created_at)}
    </time>
  </>;

  if (!mine || message.unsent_at || (message.kind && message.kind !== 'message')) {
    return <div className={`conversation-message ${mine ? 'is-mine' : 'is-theirs'}`}>{content}</div>;
  }
  return <>
    <ActionMenu triggerClassName="conversation-message is-mine" items={[
      { icon: Pencil, label: t('conversations.edit'), disabled: unsending, onSelect: () => setOriginal(message) },
      { icon: Trash2, label: t('conversations.unsend'), destructive: true, disabled: unsending, onSelect: () => onUnsend(message) },
    ]}>
      <span className="sr-only">{t('conversations.messageActions')} </span>
      {content}
    </ActionMenu>
    {original && <EditMessage original={original} onSave={onEdit} onClose={() => setOriginal(null)} />}
  </>;
}
