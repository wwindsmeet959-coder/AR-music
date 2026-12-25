import { useEffect, useRef, useState } from 'react';
import type { Palette, Track } from '../data/types';
import { Artwork } from '../data/Artwork';
import { useAppStore, type ArtworkTransition } from '../store/useAppStore';

type Phase = 'idle' | 'run';

const SIZE = 512;
const TAU = Math.PI * 2;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
const easeInCubic = (t: number) => t * t * t;
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOutQuint = (t: number) => 1 - (1 - t) ** 5;
const easeOutBack = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawCoverSource(ctx: CanvasRenderingContext2D, source: CanvasImageSource, size: number, iw: number, ih: number) {
  const w = iw || size;
  const h = ih || size;
  const side = Math.min(w, h) || 1;
  ctx.drawImage(source, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
}

async function rasterizeLayer(layer: HTMLElement | null, size = SIZE): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Real cover photo (streaming provider): drawn from the loaded <img> with
  // CORS so the transition canvas is never tainted.
  const photo = layer?.querySelector<HTMLImageElement>('img[data-cover]');
  if (photo && (photo.currentSrc || photo.src)) {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('cover load failed'));
        img.src = photo.currentSrc || photo.src;
      });
      if (img.decode) await img.decode().catch(() => undefined);
      drawCoverSource(ctx, img, size, img.naturalWidth, img.naturalHeight);
      return canvas;
    } catch {
      if (!layer?.querySelector('svg')) {
        ctx.fillStyle = '#ecebe6';
        ctx.fillRect(0, 0, size, size);
        return canvas;
      }
    }
  }

  const svg = layer?.querySelector('svg');
  if (!svg) return canvas;
  const xml = new XMLSerializer().serializeToString(svg);
  const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('artwork raster failed'));
      img.src = url;
    });
    if (img.decode) await img.decode().catch(() => undefined);
    ctx.drawImage(img, 0, 0, size, size);
  } catch {
    ctx.fillStyle = '#ecebe6';
    ctx.fillRect(0, 0, size, size);
  } finally {
    URL.revokeObjectURL(url);
  }
  return canvas;
}

function modeDuration(mode: ArtworkTransition) {
  return mode === 'scatter' ? 1500 : mode === 'paper-crush' ? 1700 : 1500;
}

const TRANSITION_LABELS: Record<ArtworkTransition, string> = {
  scatter: 'Scatter',
  'paper-crush': 'Paper Crush',
  disappear: 'Disappear',
  'liquid-morph': 'Liquid Morph',
};

/**
 * NowPlayingArtwork — large cover art with one of four selectable transitions
 * when the track changes: Scatter, Paper Crush, Disappear, Liquid Morph.
 */
export function NowPlayingArtwork({ track, className = '' }: { track: Track; className?: string }) {
  const [displayTrack, setDisplayTrack] = useState<Track>(track);
  const [prevTrack, setPrevTrack] = useState<Track | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [mode, setMode] = useState<ArtworkTransition>('liquid-morph');
  const [showCanvas, setShowCanvas] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const prevLayerRef = useRef<HTMLDivElement>(null);
  const nextLayerRef = useRef<HTMLDivElement>(null);
  const seqRef = useRef(0);
  const displayedRef = useRef(displayTrack);
  displayedRef.current = displayTrack;

  // Track change: park the outgoing artwork under the incoming one.
  useEffect(() => {
    if (track.id === displayedRef.current.id) return;
    const old = displayedRef.current;
    setPrevTrack(old);
    setDisplayTrack(track);
    setPhase('run');
  }, [track]);

  // Drive the selected transition once both layers are mounted.
  useEffect(() => {
    if (phase !== 'run') return;
    const seq = ++seqRef.current;
    const state = useAppStore.getState();
    const reduced = state.settings.reducedMotion;
    const speed = Math.max(0.5, Math.min(2, state.settings.animationSpeed || 1));
    const chosen: ArtworkTransition = reduced ? 'disappear' : state.settings.artworkTransition;
    setMode(chosen);

    let raf = 0;
    let timer = 0;
    let cancelled = false;

    const finish = () => {
      if (cancelled || seqRef.current !== seq) return;
      setPrevTrack(null);
      setPhase('idle');
      setShowCanvas(false);
    };

    if (reduced) {
      timer = window.setTimeout(finish, 90);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }

    const duration = modeDuration(chosen) / speed;

    if (chosen === 'disappear') {
      timer = window.setTimeout(finish, duration);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }

    const canvas = canvasRef.current;
    const container = containerRef.current;
    const prevLayer = prevLayerRef.current;
    const nextLayer = nextLayerRef.current;
    if (!canvas || !container || !prevLayer || !nextLayer) {
      finish();
      return;
    }

    let begin = 0;
    let ctx: CanvasRenderingContext2D | null = null;
    let scaled = false;

    const paint = (t: number) => {
      if (!ctx) return;
      if (chosen === 'scatter') drawScatter(ctx, prevImg, nextImg, t, prevTrack?.palette.paper ?? '#fff');
      else if (chosen === 'paper-crush') drawPaperCrush(ctx, prevImg, nextImg, t, prevTrack ?? displayTrack, displayTrack);
      else drawLiquidMorph(ctx, prevImg, nextImg, t, displayTrack.palette.paper);
    };

    let prevImg: HTMLCanvasElement;
    let nextImg: HTMLCanvasElement;

    const tick = (now: number) => {
      if (cancelled || seqRef.current !== seq) return;
      if (!begin) begin = now;
      const t = clamp01((now - begin) / duration);
      paint(t);
      if (t >= 1) {
        finish();
        return;
      }
      raf = requestAnimationFrame(tick);
    };

    void (async () => {
      [prevImg, nextImg] = await Promise.all([rasterizeLayer(prevLayer), rasterizeLayer(nextLayer)]);
      if (cancelled || seqRef.current !== seq) return;
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const px = Math.max(240, Math.min(1024, Math.round((rect.width || 360) * dpr)));
      canvas.width = px;
      canvas.height = px;
      ctx = canvas.getContext('2d');
      if (!ctx) {
        finish();
        return;
      }
      const scale = px / SIZE;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      scaled = true;
      setShowCanvas(true);
      // Ensure CSS reveals the canvas before the first painted frame.
      raf = requestAnimationFrame((now) => {
        if (!begin) begin = now;
        paint(0);
        raf = requestAnimationFrame(tick);
      });
    })();

    void scaled;
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      seqRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  return (
    <div
      ref={containerRef}
      className={`art-transition art-transition--${mode} is-${phase} ${showCanvas ? 'has-canvas' : ''} ${className}`}
      role="img"
      aria-label={`${displayTrack.title} cover art`}
      data-transition={TRANSITION_LABELS[mode]}
    >
      <div ref={nextLayerRef} className="art-layer art-layer--next">
        <Artwork artStyle={displayTrack.artStyle} palette={displayTrack.palette} title={displayTrack.title} src={displayTrack.remote?.artworkUrl} />
      </div>
      {prevTrack && (
        <div ref={prevLayerRef} className="art-layer art-layer--prev" aria-hidden="true">
          <Artwork artStyle={prevTrack.artStyle} palette={prevTrack.palette} title={prevTrack.title} src={prevTrack.remote?.artworkUrl} />
        </div>
      )}
      <canvas ref={canvasRef} className="art-canvas" aria-hidden="true" />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 1. Scatter — tile particles scatter outward and reassemble as the new cover
// ---------------------------------------------------------------------------

function drawScatter(ctx: CanvasRenderingContext2D, prev: HTMLCanvasElement, next: HTMLCanvasElement, t: number, paper: string) {
  const N = 16;
  const tile = SIZE / N;
  const rnd = mulberry32(4137);
  ctx.globalAlpha = 1;
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, SIZE, SIZE);
  const glow = ctx.createRadialGradient(SIZE / 2, SIZE / 2, 30, SIZE / 2, SIZE / 2, SIZE * 0.72);
  glow.addColorStop(0, 'rgba(255,255,255,0.6)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, SIZE, SIZE);

  for (let i = 0; i < N * N; i++) {
    const gx = i % N;
    const gy = Math.floor(i / N);
    const cx = (gx + 0.5) * tile;
    const cy = (gy + 0.5) * tile;
    const dx = cx - SIZE / 2;
    const dy = cy - SIZE / 2;
    const dist = Math.hypot(dx, dy) || 1;
    const ang = Math.atan2(dy, dx) + (rnd() - 0.5) * 1.2;
    const speed = 130 + rnd() * 420;
    const startAng = rnd() * TAU;
    const startDist = 250 + rnd() * 300;
    const outDelay = rnd() * 0.16;
    const inDelay = rnd() * 0.16;

    // outgoing particles
    const out = clamp01((t - outDelay) / 0.46);
    if (out > 0 && out < 1) {
      const e = easeOutCubic(out);
      const x = cx + Math.cos(ang) * speed * e;
      const y = cy + Math.sin(ang) * speed * e + 150 * e * e;
      const sc = Math.max(0.03, 1 - e * 0.78);
      const alpha = 1 - smooth(0.6, 1, out);
      const rot = (rnd() - 0.5) * 0.5 + (rnd() - 0.5) * 1.6 * e;
      drawTile(ctx, prev, gx, gy, tile, x, y, rot, sc, alpha);
    }

    // incoming particles
    const inn = clamp01((t - 0.36 - inDelay) / 0.56);
    if (inn > 0) {
      const e = easeOutCubic(inn);
      const sx = SIZE / 2 + Math.cos(startAng) * startDist;
      const sy = SIZE / 2 + Math.sin(startAng) * startDist;
      const x = lerp(sx, cx, e);
      const y = lerp(sy, cy, e);
      const sc = lerp(0.22 + (i % 5) * 0.06, 1, easeOutQuint(inn));
      const alpha = smooth(0, 0.16, inn);
      const rot = Math.sin(i * 3.1) * 2.4 * (1 - e);
      drawTile(ctx, next, gx, gy, tile, x, y, rot, sc, alpha);
    }
  }
}

function drawTile(
  ctx: CanvasRenderingContext2D,
  img: HTMLCanvasElement,
  gx: number,
  gy: number,
  tile: number,
  x: number,
  y: number,
  rot: number,
  sc: number,
  alpha: number,
) {
  if (alpha <= 0.003 || sc <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(rot);
  const s = tile * sc;
  ctx.drawImage(img, gx * tile, gy * tile, tile, tile, -s / 2 - 0.4, -s / 2 - 0.4, s + 0.8, s + 0.8);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 2. Paper Crush — the cover crumples into a paper ball then unfolds as the next
// ---------------------------------------------------------------------------

function drawPaperCrush(
  ctx: CanvasRenderingContext2D,
  prev: HTMLCanvasElement,
  next: HTMLCanvasElement,
  t: number,
  prevTrack: Track,
  nextTrack: Track,
) {
  const N = 10;
  const tile = SIZE / N;
  const cx = SIZE / 2;
  const cy = SIZE / 2;
  const rnd = mulberry32(90210);
  ctx.globalAlpha = 1;
  ctx.fillStyle = t < 0.5 ? prevTrack.palette.base : nextTrack.palette.paper;
  ctx.fillRect(0, 0, SIZE, SIZE);
  const sheen = ctx.createLinearGradient(0, 0, SIZE, SIZE);
  sheen.addColorStop(0, 'rgba(255,255,255,0.42)');
  sheen.addColorStop(0.55, 'rgba(255,255,255,0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.05)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, SIZE, SIZE);

  // Phase 1 — tiles swirl into the centre
  if (t < 0.5) {
    const u = clamp01(t / 0.46);
    for (let i = 0; i < N * N; i++) {
      const gx = i % N;
      const gy = Math.floor(i / N);
      const x0 = (gx + 0.5) * tile;
      const y0 = (gy + 0.5) * tile;
      const order = rnd();
      const bx = (rnd() - 0.5) * 70;
      const by = (rnd() - 0.5) * 70;
      const spin = (rnd() - 0.5) * 3.2;
      const delay = order * 0.24;
      const e = easeInCubic(clamp01((u - delay) / (1 - delay)));
      const rx = x0 - cx;
      const ry = y0 - cy;
      const ang = e * 1.2 * (order - 0.5);
      const px = cx + rx * Math.cos(ang) - ry * Math.sin(ang);
      const py = cy + rx * Math.sin(ang) + ry * Math.cos(ang);
      const x = lerp(px, cx + bx, e);
      const y = lerp(py, cy + by, e);
      const sc = lerp(1, 0.34, e);
      const alpha = 1 - smooth(0.82, 1, e) * 0.5;
      drawTile(ctx, prev, gx, gy, tile, x, y, spin * e, sc, alpha);
    }
  }

  // Phase 2 — paper ball appears, is squeezed, then bursts open
  const ballIn = smooth(0.3, 0.46, t);
  const ballOut = 1 - smooth(0.56, 0.68, t);
  if (ballIn > 0 && ballOut > 0) {
    drawPaperBall(ctx, cx, cy + 6, lerp(30, 62, easeOutBack(ballIn)) * (1 - 0.12 * Math.sin(clamp01((t - 0.44) / 0.14) * Math.PI)), t, Math.min(ballIn, ballOut), prevTrack.palette.paper);
  }

  // Phase 3 — new artwork unfolds from the centre
  if (t > 0.5) {
    for (let i = 0; i < N * N; i++) {
      const gx = i % N;
      const gy = Math.floor(i / N);
      const x0 = (gx + 0.5) * tile;
      const y0 = (gy + 0.5) * tile;
      const order = rnd();
      const bx = (rnd() - 0.5) * 76;
      const by = (rnd() - 0.5) * 76;
      const spin = (rnd() - 0.5) * 3.0;
      const distC = Math.hypot(x0 - cx, y0 - cy) / (SIZE * 0.71);
      const delay = distC * 0.28 + rnd() * 0.06;
      const local = clamp01((t - 0.5 - delay * 0.44) / (0.5 - delay * 0.36));
      if (local <= 0) continue;
      const e = easeOutCubic(local);
      const rx = x0 - cx;
      const ry = y0 - cy;
      const ang = (1 - e) * 1.1 * (order - 0.5);
      const px = cx + rx * Math.cos(ang) - ry * Math.sin(ang);
      const py = cy + rx * Math.sin(ang) + ry * Math.cos(ang);
      const x = lerp(cx + bx, px, e);
      const y = lerp(cy + by, py, e);
      const sc = lerp(0.3, 1, easeOutQuint(local));
      const alpha = smooth(0, 0.18, local);
      drawTile(ctx, next, gx, gy, tile, x, y, spin * 0.8 * (1 - e), sc, alpha);
    }
  }
}

function drawPaperBall(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, t: number, alpha: number, tint: string) {
  const br = mulberry32(77);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate((t - 0.45) * 2.2);
  const squeeze = Math.sin(clamp01((t - 0.42) / 0.16) * Math.PI);
  const pop = 1 + 0.24 * Math.sin(clamp01((t - 0.56) / 0.12) * Math.PI);
  ctx.scale((1 + squeeze * 0.22) * pop * (radius / 52), (1 - squeeze * 0.24) * (1 / pop) * (radius / 52));
  ctx.shadowColor = 'rgba(40,35,28,0.4)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 16;
  const outline: [number, number][] = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * TAU;
    const rr = 48 + (br() - 0.5) * 14 + Math.sin(i * 2.3) * 3;
    outline.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  ctx.beginPath();
  outline.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  ctx.closePath();
  ctx.fillStyle = tint;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.clip();
  const g = ctx.createRadialGradient(-18, -22, 4, 0, 0, 68);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.28)');
  g.addColorStop(1, 'rgba(40,35,30,0.46)');
  ctx.fillStyle = g;
  ctx.fillRect(-90, -90, 180, 180);
  ctx.globalAlpha = alpha * 0.55;
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + 0.4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 10, Math.sin(a) * 10);
    ctx.lineTo(Math.cos(a + 0.25) * 62, Math.sin(a + 0.25) * 62);
    ctx.lineTo(Math.cos(a + 0.85) * 62, Math.sin(a + 0.85) * 62);
    ctx.closePath();
    ctx.fillStyle = i % 2 ? tint : 'rgba(0,0,0,0.07)';
    ctx.fill();
  }
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(50,42,34,0.3)';
  for (let i = 0; i < 16; i++) {
    const a1 = br() * TAU;
    const a2 = a1 + 0.7 + br() * 1.8;
    const r1 = 8 + br() * 34;
    const r2 = 8 + br() * 36;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a1) * r1, Math.sin(a1) * r1);
    ctx.lineTo(Math.cos(a2) * r2, Math.sin(a2) * r2);
    ctx.stroke();
  }
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.beginPath();
  ctx.arc(-6, -8, 36, Math.PI * 1.05, Math.PI * 1.42);
  ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 3. Liquid Morph — fluid warp field + organic dissolve between two covers
// ---------------------------------------------------------------------------

function drawLiquidMorph(ctx: CanvasRenderingContext2D, prev: HTMLCanvasElement, next: HTMLCanvasElement, p: number, paper: string) {
  const W = 192;
  const H = 192;
  const field = document.createElement('canvas');
  field.width = W;
  field.height = H;
  const fctx = field.getContext('2d');
  if (!fctx) return;

  const a = fctx.createImageData(W, H);
  const b = fctx.createImageData(W, H);
  const swap = document.createElement('canvas');
  swap.width = W;
  swap.height = H;
  const sctx = swap.getContext('2d');
  if (!sctx) return;

  fctx.drawImage(prev, 0, 0, W, H);
  const ad = fctx.getImageData(0, 0, W, H).data;
  fctx.clearRect(0, 0, W, H);
  fctx.drawImage(next, 0, 0, W, H);
  const bd = fctx.getImageData(0, 0, W, H).data;

  const t = easeInOutCubic(p);
  const amp = Math.sin(Math.PI * p) * 22;
  const threshold = t * 1.66 - 0.42;
  const guard = smooth(0, 0.12, p);
  const out = a;

  for (let y = 0; y < H; y++) {
    const ny = y / H;
    for (let x = 0; x < W; x++) {
      const nx = x / W;
      const wx = Math.sin((ny * 4.4 + nx * 1.8) * Math.PI * 2 + t * 6.4) * amp + Math.sin(ny * 10.5 + t * 4.2) * amp * 0.3;
      const wy = Math.cos((nx * 4.2 - ny * 1.5) * Math.PI * 2 - t * 5.0) * amp + Math.cos(nx * 9.5 - t * 3.6) * amp * 0.3;
      const wave = 0.5 * Math.sin(nx * 7 + ny * 3.2 + t * 5) * Math.sin(ny * 6.2 - t * 2.2);
      const fieldVal = nx * 0.52 + ny * 0.52 + wave * 0.36;
      const mask = smooth(-0.2, 0.2, threshold - fieldVal) * guard;

      const so = (Math.min(H - 1, Math.max(0, Math.round(y + wy))) * W + Math.min(W - 1, Math.max(0, Math.round(x + wx)))) * 4;
      const sn = (Math.min(H - 1, Math.max(0, Math.round(y - wy * 0.8))) * W + Math.min(W - 1, Math.max(0, Math.round(x - wx * 0.8)))) * 4;
      const band = Math.exp(-(((threshold - fieldVal) / 0.12) ** 2)) * Math.sin(Math.PI * p);
      const oi = (y * W + x) * 4;
      out.data[oi] = ad[so] * (1 - mask) + bd[sn] * mask + band * 120;
      out.data[oi + 1] = ad[so + 1] * (1 - mask) + bd[sn + 1] * mask + band * 120;
      out.data[oi + 2] = ad[so + 2] * (1 - mask) + bd[sn + 2] * mask + band * 120;
      out.data[oi + 3] = 255;
    }
  }
  sctx.putImageData(out, 0, 0);
  ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.drawImage(swap, 0, 0, SIZE, SIZE);

  // travelling specular sweep
  const sheen = Math.sin(Math.PI * p);
  if (sheen > 0.02) {
    const sx = lerp(-180, SIZE + 180, easeInOutCubic(p));
    const shine = ctx.createLinearGradient(sx - 120, 0, sx + 120, 0);
    shine.addColorStop(0, 'rgba(255,255,255,0)');
    shine.addColorStop(0.5, `rgba(255,255,255,${0.26 * sheen})`);
    shine.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = shine;
    ctx.fillRect(0, 0, SIZE, SIZE);
  }
}

export type { Palette };
