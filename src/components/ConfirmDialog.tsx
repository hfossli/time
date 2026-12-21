import { History, KeyRound, LockOpen, Pencil, Trash2 } from 'lucide-react';
import { answerConfirm, confirmStore } from '../store/confirm.ts';
import { Modal } from './Modal.tsx';

export function ConfirmDialog() {
  const request = confirmStore.use((s) => s.request);
  if (!request) return null;
  return (
    <Modal onClose={() => answerConfirm(false)} narrow label={request.title}>
      <div className="confirm">
        <div className="confirm-icon">
          {request.icon === 'restore' ? (
            <History size={18} />
          ) : request.icon === 'edit' ? (
            <Pencil size={18} />
          ) : request.icon === 'remove' ? (
            <Trash2 size={18} />
          ) : request.icon === 'passkey' ? (
            <KeyRound size={18} />
          ) : (
            <LockOpen size={18} />
          )}
        </div>
        <h2>{request.title}</h2>
        <p>{request.message}</p>
      </div>
      <div className="dialog-foot">
        <span className="spacer" />
        <button className="btn" onClick={() => answerConfirm(false)}>
          {request.cancelLabel ?? 'Cancel'}
        </button>
        <button className="btn primary" autoFocus onClick={() => answerConfirm(true)}>
          {request.confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
