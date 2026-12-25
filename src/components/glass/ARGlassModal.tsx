import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { ARGlassPanel } from './ARGlass';
import { ARGlassIconButton } from './ARGlass';
import { ARGlassScrim } from './ARGlassScrim';

export interface ARGlassModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  eyebrow?: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  bodyClassName?: string;
  /** Disable closing on scrim tap (e.g. during a destructive confirm). */
  dismissOnScrim?: boolean;
}

/** ARGlassModal — portal-rendered dialog whose surface is drawn by GlassEngine. */
export function ARGlassModal({
  open,
  onClose,
  title,
  eyebrow,
  description,
  children,
  footer,
  size = 'md',
  className = '',
  bodyClassName = '',
  dismissOnScrim = true,
}: ARGlassModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocus.current = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => {
      const target = panelRef.current?.querySelector<HTMLElement>('[data-autofocus]') ?? panelRef.current;
      target?.focus?.({ preventScroll: true });
    }, 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
      if (e.key === 'Tab' && panelRef.current) {
        const nodes = panelRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (nodes.length === 0) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || active === panelRef.current)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      clearTimeout(t);
      document.removeEventListener('keydown', onKey, true);
      previousFocus.current?.focus?.({ preventScroll: true });
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className="modal-layer">
      <ARGlassScrim
        id={`scrim-${titleId.replace(/[^a-zA-Z0-9_-]/g, '')}`}
        layer={90}
        variant="modal"
        className="modal-scrim"
        onPointerDown={(e) => {
          if (dismissOnScrim && e.target === e.currentTarget) onClose();
        }}
      />
      <div className="modal-positioner">
        <ARGlassPanel
          ref={panelRef}
          kind="modal"
          layer={110}
          radius={34}
          mode="card"
          dragStrength={0.07}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby={title ? titleId : undefined}
          look={{ dim: 0.22, shadow: 1.35, frost: 1.12, tint: 0.09, thickness: 1.15 }}
          className={`ar-modal ar-modal--${size} ${className}`}
        >
          {(title || eyebrow) && (
            <header className="ar-modal__header">
              <div className="ar-modal__heading">
                {eyebrow && <div className="eyebrow">{eyebrow}</div>}
                {title && <h2 id={titleId} className="ar-modal__title">{title}</h2>}
                {description && <p className="ar-modal__desc">{description}</p>}
              </div>
              <ARGlassIconButton label="Close dialog" size="sm" layer={118} onClick={onClose} className="ar-modal__close">
                <X size={18} strokeWidth={2} aria-hidden="true" />
              </ARGlassIconButton>
            </header>
          )}
          <div className={`ar-modal__body ${bodyClassName}`}>{children}</div>
          {footer && <footer className="ar-modal__footer">{footer}</footer>}
        </ARGlassPanel>
      </div>
    </div>,
    document.body,
  );
}
