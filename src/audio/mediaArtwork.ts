import type { ArtStyle, Palette } from '../data/types';

const cache = new Map<string, string>();

/**
 * Renders a compact 512px PNG of album art for the Media Session / lock screen.
 * Browsers require a raster image URL for MediaMetadata artwork.
 */
export function getMediaArtwork(artStyle: ArtStyle, palette: Palette, title: string): string {
  const key = `${artStyle}|${palette.accent}|${palette.base}|${title}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return '/icons/ar-icon-512.png';

  const g = ctx.createLinearGradient(0, 0, size, size);
  g.addColorStop(0, palette.base);
  g.addColorStop(0.6, palette.deep);
  g.addColorStop(1, palette.base);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  // big light field
  const rg = ctx.createRadialGradient(size * 0.72, size * 0.24, 10, size * 0.72, size * 0.24, size * 0.62);
  rg.addColorStop(0, palette.glow);
  rg.addColorStop(0.5, palette.accent);
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = 0.8;
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, size, size);
  ctx.globalAlpha = 1;

  // structural shape per style, kept intentionally simple
  ctx.save();
  ctx.translate(size / 2, size / 2);
  if (artStyle === 'orbit' || artStyle === 'echo') {
    ctx.strokeStyle = palette.paper;
    ctx.lineWidth = 26;
    ctx.beginPath();
    ctx.arc(0, 0, 138, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.arc(22, -22, 96, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = palette.paper;
    ctx.beginPath();
    ctx.arc(52, -52, 30, 0, Math.PI * 2);
    ctx.fill();
  } else if (artStyle === 'tide' || artStyle === 'ripple') {
    for (let i = 0; i < 4; i++) {
      ctx.strokeStyle = i % 2 ? palette.paper : palette.ink;
      ctx.globalAlpha = 0.7 - i * 0.1;
      ctx.lineWidth = i === 0 ? 3 : 1.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, 180 - i * 36, 160 - i * 32, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = palette.paper;
    ctx.beginPath();
    ctx.arc(20, -14, 26, 0, Math.PI * 2);
    ctx.fill();
  } else if (artStyle === 'solar') {
    ctx.fillStyle = palette.glow;
    ctx.beginPath();
    ctx.arc(0, 0, 176, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.arc(0, 0, 118, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = palette.paper;
    ctx.beginPath();
    ctx.arc(0, 0, 52, 0, Math.PI * 2);
    ctx.fill();
  } else if (artStyle === 'monolith') {
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.arc(64, -64, 96, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = palette.ink;
    ctx.beginPath();
    ctx.roundRect(-104, -172, 150, 344, 75);
    ctx.fill();
  } else if (artStyle === 'fold') {
    ctx.fillStyle = palette.paper;
    ctx.beginPath();
    ctx.moveTo(-220, -220);
    ctx.lineTo(40, -220);
    ctx.lineTo(-50, 0);
    ctx.lineTo(-220, 60);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = palette.ink;
    ctx.beginPath();
    ctx.moveTo(40, -220);
    ctx.lineTo(220, -220);
    ctx.lineTo(220, 220);
    ctx.lineTo(30, 220);
    ctx.lineTo(-50, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.moveTo(-220, 60);
    ctx.lineTo(-50, 0);
    ctx.lineTo(30, 220);
    ctx.lineTo(-220, 220);
    ctx.closePath();
    ctx.fill();
  } else if (artStyle === 'bloom') {
    for (let i = 0; i < 8; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 4);
      ctx.fillStyle = i % 2 ? palette.base : palette.glow;
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.ellipse(0, -92, 52, 108, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = palette.ink;
    ctx.beginPath();
    ctx.arc(0, 0, 48, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // horizon / paper / veil / totem default composition
    ctx.fillStyle = palette.glow;
    ctx.beginPath();
    ctx.arc(28, -40, 112, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = palette.ink;
    ctx.beginPath();
    ctx.moveTo(-220, 80);
    ctx.quadraticCurveTo(-40, -20, 220, 46);
    ctx.lineTo(220, 220);
    ctx.lineTo(-220, 220);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.moveTo(-220, 118);
    ctx.quadraticCurveTo(-40, 42, 220, 96);
    ctx.stroke();
  }
  ctx.restore();

  // fine inner border + caption mark
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 5;
  ctx.strokeRect(10, 10, size - 20, size - 20);
  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = 0.72;
  ctx.font = '600 18px sans-serif';
  ctx.fillText('AR MUSIC', 30, size - 30);
  ctx.globalAlpha = 1;

  const url = c.toDataURL('image/png');
  cache.set(key, url);
  return url;
}
