import type { BackdropVariant, EngineParams } from './types';
import type { Palette } from '../data/types';

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

const STATEMENTS: Record<BackdropVariant, string[]> = {
  home: ['SOUND', 'IN MOTION'],
  search: ['FIND YOUR', 'FREQUENCY'],
  library: ['EVERY', 'LISTEN'],
  profile: ['LISTEN', 'CLOSER'],
  player: ['IN THE', 'PRESENT'],
};

const MICRO: Record<BackdropVariant, string> = {
  home: 'DISCOVER / 01',
  search: 'SEARCH / 02',
  library: 'COLLECT / 03',
  profile: 'IDENTITY / 04',
  player: 'NOW PLAYING / LIVE',
};

/**
 * Paints the physical environment behind the glass. This is intentionally an
 * editorial, gallery-white composition: large type, precise rings, paper-white
 * light and soft album-coloured light wells. Seeing these forms bend through
 * the glass is what makes the optical engine legible.
 */
export class BackdropPainter {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly W = 1600;
  private readonly H = 1000;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.W;
    this.canvas.height = this.H;
    const ctx = this.canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
  }

  paint(params: EngineParams): HTMLCanvasElement {
    const { theme, palette: p, variant } = params;
    const ctx = this.ctx;
    const W = this.W;
    const H = this.H;
    const light = theme === 'light';
    const ink = light ? '#121316' : '#f2f2ee';

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // ----- paper-white / graphite base -----
    const base = ctx.createLinearGradient(0, 0, W, H);
    if (light) {
      base.addColorStop(0, '#fcfcfa');
      base.addColorStop(0.45, '#f7f7f5');
      base.addColorStop(1, '#f1f1ee');
    } else {
      base.addColorStop(0, '#0c0d10');
      base.addColorStop(0.5, '#090a0c');
      base.addColorStop(1, '#0e1013');
    }
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, W, H);

    // ----- soft light wells tinted by the current record -----
    this.blob(W * 0.74, H * 0.25, 500, p.glow, light ? 0.62 : 0.2);
    this.blob(W * 0.80, H * 0.30, 390, p.accent, light ? 0.42 : 0.26);
    this.blob(W * 0.16, H * 0.82, 520, p.deep, light ? 0.30 : 0.18);
    this.blob(W * 0.42, H * 0.06, 430, p.base, light ? 0.62 : 0.12);
    this.blob(W * 0.95, H * 0.76, 360, p.accent, light ? 0.22 : 0.15);
    this.blob(W * 0.42, H * 0.54, 420, '#ffffff', light ? 0.72 : 0.03);

    // ----- ambient album light (lyric screen) -----
    // A heavily diffused cover photo sits in the room behind the glass, then a
    // paper veil pulls it back toward the white studio so optics stay legible.
    const cover = params.ambientCover;
    if (cover && cover.naturalWidth > 0 && cover.naturalHeight > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(0, 0, W, H, 1);
      ctx.clip();
      ctx.globalAlpha = light ? 0.56 : 0.46;
      ctx.filter = 'blur(54px) saturate(1.18)';
      const scale = Math.max(W / cover.naturalWidth, H / cover.naturalHeight) * 1.24;
      const dw = cover.naturalWidth * scale;
      const dh = cover.naturalHeight * scale;
      ctx.drawImage(cover, (W - dw) / 2, (H - dh) / 2, dw, dh);
      ctx.restore();
      ctx.save();
      ctx.fillStyle = light ? 'rgba(250,249,246,0.44)' : 'rgba(9,10,12,0.34)';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    // ----- architectural rings -----
    ctx.save();
    const ringX = W * 0.735;
    const ringY = H * 0.46;
    const ringSizes = [150, 232, 318, 408, 505, 610];
    ringSizes.forEach((r, i) => {
      ctx.beginPath();
      ctx.arc(ringX, ringY, r, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(ink, (light ? 0.075 : 0.13) * (1 - i * 0.1));
      ctx.lineWidth = i === 0 ? 2 : 1.2;
      ctx.stroke();
    });
    // partial heavy arcs, like a lens diagram
    ctx.beginPath();
    ctx.arc(ringX, ringY, 318, -0.95, 0.35);
    ctx.strokeStyle = rgba(p.accent, light ? 0.52 : 0.42);
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ringX, ringY, 232, 2.2, 3.75);
    ctx.strokeStyle = rgba(ink, light ? 0.42 : 0.55);
    ctx.lineWidth = 3;
    ctx.stroke();
    // a small glass bead on the ring
    this.bead(ringX + 318 * Math.cos(0.35), ringY + 318 * Math.sin(0.35), 13, p, light);
    ctx.restore();

    // dotted field, upper right
    ctx.save();
    ctx.fillStyle = rgba(ink, light ? 0.22 : 0.3);
    for (let y = 0; y < 9; y++) {
      for (let x = 0; x < 15; x++) {
        ctx.beginPath();
        ctx.arc(W * 0.60 + x * 20, H * 0.065 + y * 20, 1.35, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // dotted field, lower left
    for (let y = 0; y < 6; y++) {
      for (let x = 0; x < 12; x++) {
        ctx.beginPath();
        ctx.arc(W * 0.035 + x * 22, H * 0.86 + y * 22, 1.35, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // fine rules & registration marks
    ctx.save();
    ctx.strokeStyle = rgba(ink, light ? 0.12 : 0.2);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, H * 0.725);
    ctx.lineTo(W, H * 0.68);
    ctx.moveTo(0, H * 0.742);
    ctx.lineTo(W, H * 0.698);
    ctx.moveTo(W * 0.045, 0);
    ctx.lineTo(W * 0.045, H);
    ctx.moveTo(W * 0.965, 0);
    ctx.lineTo(W * 0.965, H);
    ctx.stroke();
    this.cross(W * 0.045, H * 0.18, 11, ink, light ? 0.42 : 0.6);
    this.cross(W * 0.965, H * 0.82, 11, ink, light ? 0.42 : 0.6);
    this.cross(W * 0.82, H * 0.08, 8, ink, light ? 0.3 : 0.5);
    ctx.restore();

    // ----- oversized editorial statement -----
    const lines = STATEMENTS[variant];
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    const fontSize = lines.length > 2 ? 170 : variant === 'home' ? 244 : 218;
    ctx.font = `800 ${fontSize}px "Inter Variable", "Inter", system-ui, sans-serif`;
    ctx.letterSpacing = '-10px';
    const fillAlpha = light ? 0.058 : 0.075;
    ctx.fillStyle = rgba(ink, fillAlpha);
    const startY = variant === 'home' ? H * 0.55 : H * 0.49;
    lines.forEach((line, i) => {
      const y = startY + i * (fontSize * 0.86);
      if (variant === 'home') {
        ctx.textAlign = 'left';
        ctx.fillText(line, W * 0.27, y);
      } else {
        ctx.textAlign = 'left';
        ctx.fillText(line, W * 0.20, y);
      }
    });
    ctx.restore();

    // outlined echo of the final line for depth
    ctx.save();
    ctx.font = `700 ${variant === 'home' ? 238 : 208}px "Inter Variable", "Inter", system-ui, sans-serif`;
    ctx.letterSpacing = '-9px';
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = rgba(ink, light ? 0.09 : 0.14);
    ctx.textAlign = 'left';
    const last = lines[lines.length - 1];
    ctx.strokeText(last, W * 0.285, H * 0.95 + 12);
    ctx.restore();

    // vertical side caption
    ctx.save();
    ctx.translate(W - 26, H * 0.50);
    ctx.rotate(Math.PI / 2);
    ctx.font = '500 12px "JetBrains Mono Variable", ui-monospace, monospace';
    ctx.fillStyle = rgba(ink, light ? 0.42 : 0.55);
    ctx.textAlign = 'center';
    ctx.letterSpacing = '5px';
    ctx.fillText('AR MUSIC — LIQUID SOUND SYSTEM — 2026', 0, 0);
    ctx.restore();

    // small technical captions
    ctx.save();
    ctx.font = '500 12px "JetBrains Mono Variable", ui-monospace, monospace';
    ctx.fillStyle = rgba(ink, light ? 0.45 : 0.6);
    ctx.letterSpacing = '4px';
    ctx.fillText(MICRO[variant], 54, 58);
    ctx.textAlign = 'right';
    ctx.fillText('OPTICAL ENVIRONMENT / WHITE ROOM', W - 54, H - 42);
    ctx.restore();

    if (variant === 'player') {
      // concentric sound-wave arcs behind the full player
      ctx.save();
      ctx.strokeStyle = rgba(ink, light ? 0.12 : 0.2);
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 7; i++) {
        ctx.beginPath();
        ctx.arc(W * 0.50, H * 0.52, 360 + i * 54, Math.PI * 0.15, Math.PI * 0.85);
        ctx.stroke();
      }
      ctx.restore();
    }

    // transparent floating lens over the composition
    this.glassDisc(W * 0.875, H * 0.72, 118, p, light);
    this.glassDisc(W * 0.085, H * 0.31, 72, p, light);
    this.glassDisc(W * 0.60, H * 0.14, 38, p, light);

    // palette chip strip, bottom right — adds crisp colour behind cards
    ctx.save();
    const chips = [p.ink, p.accent, p.deep, p.glow, p.paper];
    chips.forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.roundRect(W - 310 + i * 48, H - 78, 36, 12, 6);
      ctx.fill();
      ctx.strokeStyle = rgba(ink, light ? 0.18 : 0.25);
      ctx.lineWidth = 1;
      ctx.stroke();
    });
    ctx.restore();

    return this.canvas;
  }

  private blob(x: number, y: number, r: number, color: string, alpha: number) {
    const ctx = this.ctx;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(color, alpha));
    g.addColorStop(0.42, rgba(color, alpha * 0.55));
    g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  private cross(x: number, y: number, s: number, color: string, alpha: number) {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = rgba(color, alpha);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x - s, y);
    ctx.lineTo(x + s, y);
    ctx.moveTo(x, y - s);
    ctx.lineTo(x, y + s);
    ctx.stroke();
    ctx.restore();
  }

  private bead(x: number, y: number, r: number, p: Palette, light: boolean) {
    const ctx = this.ctx;
    ctx.save();
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r);
    g.addColorStop(0, light ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.55)');
    g.addColorStop(0.55, rgba(p.accent, 0.6));
    g.addColorStop(1, rgba(p.ink, 0.55));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private glassDisc(x: number, y: number, r: number, p: Palette, light: boolean) {
    const ctx = this.ctx;
    ctx.save();
    // soft shadow
    ctx.shadowColor = light ? 'rgba(30,36,48,0.16)' : 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = r * 0.55;
    ctx.shadowOffsetY = r * 0.22;
    const body = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
    if (light) {
      body.addColorStop(0, 'rgba(255,255,255,0.62)');
      body.addColorStop(0.5, rgba(p.paper, 0.22));
      body.addColorStop(0.88, rgba(p.deep, 0.1));
      body.addColorStop(1, 'rgba(255,255,255,0.55)');
    } else {
      body.addColorStop(0, 'rgba(255,255,255,0.14)');
      body.addColorStop(0.55, rgba(p.accent, 0.08));
      body.addColorStop(1, 'rgba(255,255,255,0.24)');
    }
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    // refracted outer rim
    ctx.lineWidth = 2;
    ctx.strokeStyle = light ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.3)';
    ctx.beginPath();
    ctx.arc(x, y, r - 1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = light ? rgba(p.ink, 0.08) : 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, r - 5, 0, Math.PI * 2);
    ctx.stroke();
    // specular crescent
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = Math.max(2, r * 0.05);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(x, y, r - r * 0.17, Math.PI * 1.08, Math.PI * 1.46);
    ctx.stroke();
    ctx.restore();
  }
}
