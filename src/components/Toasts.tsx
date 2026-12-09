import { X } from 'lucide-react';
import { doUndo } from '../actions.ts';
import { dismissToast, toasts } from '../store/toasts.ts';
import { t } from '../lib/i18n.ts';

export function Toasts() {
  const items = toasts.use((s) => s.items);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((item) => (
        <div key={item.id} className={`toast ${item.tone}`} data-testid="toast">
          <span className="msg">{item.message}</span>
          {item.action && (
            <button
              className="btn secondary sm"
              onClick={() => {
                dismissToast(item.id);
                item.action!.run();
              }}
            >
              {item.action.label}
            </button>
          )}
          {item.undo && (
            <button
              className="btn secondary sm"
              onClick={() => {
                dismissToast(item.id);
                doUndo();
              }}
            >
              {t('Undo')}
            </button>
          )}
          <button
            className="btn icon sm"
            onClick={() => dismissToast(item.id)}
            aria-label={t('Dismiss')}
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
