import { createPortal } from 'react-dom';
import { Check, Info, TriangleAlert, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { ARGlassPanel } from './glass/ARGlass';

/** Global toast — a small floating glass capsule, portalled above every layer. */
export function Toast() {
  const toast = useAppStore((s) => s.toast);
  const dismissToast = useAppStore((s) => s.dismissToast);
  if (!toast) return null;
  const Icon = toast.tone === 'success' ? Check : toast.tone === 'warning' ? TriangleAlert : Info;
  return createPortal(
    <div className="toast-layer" aria-live="polite" aria-atomic="true">
      <ARGlassPanel
        key={toast.id}
        kind="pill"
        layer={170}
        radius={999}
        mode="none"
        className={`toast toast--${toast.tone ?? 'default'}`}
        look={{ frost: 1.08, reflection: 1.06, thickness: 1.04, shadow: 1.15, tint: 0.1, smoke: 0.06, dim: 0.08, bloom: 0.4 }}
        role="status"
      >
        <span className="toast__icon" aria-hidden="true"><Icon size={15} strokeWidth={2.2} /></span>
        <span className="toast__text">{toast.message}</span>
        <button type="button" className="toast__close" aria-label="Dismiss notification" onClick={() => dismissToast(toast.id)}>
          <X size={14} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </ARGlassPanel>
    </div>,
    document.body,
  );
}
