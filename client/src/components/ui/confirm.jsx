import { useRef, useState } from 'react';
import { Button } from './button.jsx';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './dialog.jsx';
import { useT } from '../../i18n/index.jsx';

/**
 * The app's own "are you sure?", in place of the browser's confirm box.
 * const [confirm, confirmDialog] = useConfirm(); render {confirmDialog};
 * `await confirm(message)` resolves true or false.
 */
export function useConfirm() {
  const { t } = useT();
  const [ask, setAsk] = useState(null);
  const cancelButton = useRef(null);
  const answer = value => { ask?.resolve(value); setAsk(null); };
  const confirm = message => new Promise(resolve => setAsk({
    ...(typeof message === 'string' ? { title: message } : message),
    resolve,
  }));
  const dialog = (
    <Dialog open={!!ask} onOpenChange={open => { if (!open) answer(false); }}>
      <DialogContent className="app-confirmation" showCloseButton={false} initialFocus={cancelButton}>
        <DialogTitle>{ask?.title}</DialogTitle>
        {ask?.description && <DialogDescription>{ask.description}</DialogDescription>}
        <div className="confirmation-actions">
          <Button type="button" variant="danger" className="confirmation-commit" onClick={() => answer(true)}>{ask?.confirmLabel || t('common.confirm')}</Button>
          <Button ref={cancelButton} type="button" variant="ghost" className="confirmation-cancel" onClick={() => answer(false)}>{ask?.cancelLabel || t('common.cancel')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
  return [confirm, dialog];
}
