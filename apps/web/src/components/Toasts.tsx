import { createPortal } from 'react-dom';
import { useApp } from '../store';

export default function Toasts() {
  const toasts = useApp((s) => s.toasts);
  const dismiss = useApp((s) => s.dismissToast);

  return createPortal(
    <div className="toasts" aria-live="polite">
      {toasts.map((toast) => (
        <button
          key={toast.id}
          type="button"
          className={`toast toast-${toast.kind}`}
          onClick={() => dismiss(toast.id)}
        >
          <span className="toast-dot" />
          <span>{toast.text}</span>
        </button>
      ))}
    </div>,
    document.body
  );
}
