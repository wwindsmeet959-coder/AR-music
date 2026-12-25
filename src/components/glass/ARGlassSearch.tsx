import { useId, useState, type ChangeEvent, type KeyboardEvent, type RefObject } from 'react';
import { Search, X } from 'lucide-react';
import { useGlass } from '../../glass/useGlass';

export interface ARGlassSearchProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  size?: 'md' | 'lg';
  autoFocus?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  onFocus?: () => void;
  onBlur?: () => void;
  onSubmit?: (value: string) => void;
  onEscape?: () => void;
  shortcutHint?: string;
  className?: string;
  glassId?: string;
  maxLength?: number;
}

/** ARGlassSearch — a focus-reactive liquid glass search field. */
export function ARGlassSearch({
  value,
  onChange,
  placeholder = 'Search songs, artists, albums…',
  ariaLabel = 'Search music',
  size = 'md',
  autoFocus,
  inputRef,
  onFocus,
  onBlur,
  onSubmit,
  onEscape,
  shortcutHint,
  className = '',
  glassId,
  maxLength = 80,
}: ARGlassSearchProps) {
  const [focused, setFocused] = useState(false);
  const inputId = useId();
  const glass = useGlass<HTMLDivElement>({
    kind: 'pill',
    radius: 999,
    layer: 22,
    interactive: true,
    mode: 'none',
    active: focused,
    activeGlow: 0.95,
    look: { frost: 0.95, shadow: 0.72, thickness: 1.02, tint: 0.03, reflection: 1.05 },
    id: glassId,
  });
  const h = glass.handlers;

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onSubmit?.(value);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (value) onChange('');
      onEscape?.();
      inputRef?.current?.blur();
    }
  };

  return (
    <div
      ref={glass.ref}
      className={`ar-search ar-search--${size} ${focused ? 'is-focused' : ''} ${className}`}
      onPointerEnter={h.onPointerEnter}
      onPointerMove={h.onPointerMove}
      onPointerDown={h.onPointerDown}
      onPointerUp={h.onPointerUp}
      onPointerCancel={h.onPointerCancel}
      onPointerLeave={h.onPointerLeave}
      onLostPointerCapture={h.onLostPointerCapture}
    >
      <Search className="ar-search__icon" size={size === 'lg' ? 22 : 18} strokeWidth={1.9} aria-hidden="true" />
      <label htmlFor={inputId} className="sr-only">
        {ariaLabel}
      </label>
      <input
        id={inputId}
        ref={inputRef}
        className="ar-search__input"
        type="search"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        placeholder={placeholder}
        value={value}
        maxLength={maxLength}
        autoFocus={autoFocus}
        onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
        onFocus={() => {
          setFocused(true);
          onFocus?.();
        }}
        onBlur={() => {
          setFocused(false);
          onBlur?.();
        }}
        onKeyDown={handleKeyDown}
      />
      {value ? (
        <button
          type="button"
          className="ar-search__clear"
          aria-label="Clear search"
          onClick={() => {
            onChange('');
            inputRef?.current?.focus();
          }}
        >
          <X size={14} strokeWidth={2.4} aria-hidden="true" />
        </button>
      ) : shortcutHint ? (
        <kbd className="ar-search__kbd" aria-hidden="true">{shortcutHint}</kbd>
      ) : null}
    </div>
  );
}
