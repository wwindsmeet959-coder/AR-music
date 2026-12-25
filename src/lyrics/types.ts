/** Shared lyric view-model + style catalogue (used by the store, settings and lyric screen). */

export type LyricStyle = 'karaoke' | 'apple' | 'holo' | 'classic' | 'minimal';

export interface LyricStyleInfo {
  id: LyricStyle;
  label: string;
  blurb: string;
  /** Short descriptor shown on the style chip inside the lyric screen. */
  tag: string;
}

export const LYRIC_STYLES: LyricStyleInfo[] = [
  {
    id: 'karaoke',
    label: 'Karaoke',
    blurb: 'Word-by-word fill sweeps across each line in sync with the song.',
    tag: 'Word fill',
  },
  {
    id: 'apple',
    label: 'Apple',
    blurb: 'Bold focus line blooms and sharpens while neighbours soften away.',
    tag: 'Soft focus',
  },
  {
    id: 'holo',
    label: 'Holo',
    blurb: 'Iridescent chrome gradient with a travelling glass shimmer on the active words.',
    tag: 'Iridescent',
  },
  {
    id: 'classic',
    label: 'Classic',
    blurb: 'Editorial serif lyric sheet with a warm ink highlight — quiet and refined.',
    tag: 'Editorial',
  },
  {
    id: 'minimal',
    label: 'Minimal',
    blurb: 'Monospaced centre column with a single accent marker on the current line.',
    tag: 'Mono',
  },
];

export function isLyricStyle(value: unknown): value is LyricStyle {
  return typeof value === 'string' && LYRIC_STYLES.some((s) => s.id === value);
}
