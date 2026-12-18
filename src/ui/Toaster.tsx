import { useToasts } from '../state/toast';
import { Icon } from './Icon';

export function Toaster() {
  const toasts = useToasts((s) => s.toasts);
  const dismiss = useToasts((s) => s.dismiss);
  return (
    <div className="toaster" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} data-testid="toast">
          <span className="toast-icon"><Icon name={t.kind === 'ok' ? 'check' : t.kind === 'error' ? 'info' : 'sparkle'} size={18} /></span>
          <div className="toast-body">
            <b>{t.title}</b>
            {t.text && <span>{t.text}</span>}
          </div>
          {t.action && (
            <button className="btn accent toast-act" onClick={() => { t.action!.run(); dismiss(t.id); }}>{t.action.label}</button>
          )}
          <button className="toast-x" aria-label="Dismiss" onClick={() => dismiss(t.id)}>×</button>
        </div>
      ))}
    </div>
  );
}
