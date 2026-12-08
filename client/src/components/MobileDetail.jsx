import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog.jsx';

export function MobileDetail({ open, onOpenChange, title, children, finalFocus }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent mobilePage finalFocus={finalFocus}>
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
