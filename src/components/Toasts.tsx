import { X } from 'lucide-react';
import { doUndo } from '../actions.ts';
import { dismissToast, toasts } from '../store/toasts.ts';

export function Toasts() {
  const items = toasts.use((s) => s.items);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`} data-testid="toast">
          <span className="msg">{t.message}</span>
          {t.action && (
            <button
              className="btn secondary sm"
              onClick={() => {
                dismissToast(t.id);
                t.action!.run();
              }}
            >
              {t.action.label}
            </button>
          )}
          {t.undo && (
            <button
              className="btn secondary sm"
              onClick={() => {
                dismissToast(t.id);
                doUndo();
              }}
            >
              Undo
            </button>
          )}
          <button className="btn icon sm" onClick={() => dismissToast(t.id)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
