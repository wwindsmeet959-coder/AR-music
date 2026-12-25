import type { ButtonHTMLAttributes } from 'react';
import { useGlass } from '../../glass/useGlass';

export interface ARGlassToggleProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  size?: 'sm' | 'md';
  glassId?: string;
}

/** ARGlassToggle — a refractive glass capsule with a solid, weighted puck. */
export function ARGlassToggle({ checked, onChange, label, size = 'md', className = '', disabled, glassId, onClick, ...rest }: ARGlassToggleProps) {
  const glass = useGlass<HTMLButtonElement>({
    kind: 'pill',
    radius: 999,
    layer: 36,
    interactive: !disabled,
    mode: disabled ? 'none' : 'button',
    dragStrength: 0.18,
    active: checked,
    activeGlow: 0.82,
    look: { frost: 1.05, shadow: 0.48, thickness: 0.92, tint: 0.04 },
    id: glassId,
  });
  const h = glass.handlers;
  return (
    <button
      {...rest}
      ref={glass.ref}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`ar-toggle ar-toggle--${size} ${checked ? 'is-on' : ''} ${className}`}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) onChange(!checked);
      }}
      onPointerEnter={h.onPointerEnter}
      onPointerMove={h.onPointerMove}
      onPointerDown={h.onPointerDown}
      onPointerUp={h.onPointerUp}
      onPointerCancel={h.onPointerCancel}
      onPointerLeave={h.onPointerLeave}
      onLostPointerCapture={h.onLostPointerCapture}
    >
      <span className="ar-toggle__tint" aria-hidden="true" />
      <span className="ar-toggle__knob" aria-hidden="true" />
    </button>
  );
}
