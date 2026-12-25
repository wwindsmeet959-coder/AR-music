import { useEffect, useRef } from 'react';
import type { Palette } from '../../data/types';
import { audioEngine } from '../../audio/AudioEngine';

export interface VisualizerProps {
  playing: boolean;
  palette: Palette;
  bars?: number;
  className?: string;
  /** 'bars' for the dock, 'wave' for the full player backdrop strip */
  variant?: 'bars' | 'wave';
}

/**
 * Visualizer — reads real-time spectrum data from the Web Audio analyser.
 * When nothing is audible it settles into a quiet resting silhouette.
 */
export function Visualizer({ playing, palette, bars = 44, className = '', variant = 'bars' }: VisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const paletteRef = useRef(palette);
  paletteRef.current = palette;
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const dataRef = useRef<Uint8Array>(new Uint8Array(128));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    let w = 0;
    let h = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      w = Math.max(1, Math.round(r.width * dpr));
      h = Math.max(1, Math.round(r.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };
    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);

    const levels = new Float32Array(bars);
    let phase = 0;
    let last = performance.now();

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const pal = paletteRef.current;
      const isPlaying = playingRef.current;
      const data = dataRef.current;
      let live = false;
      if (isPlaying) live = audioEngine.getSpectrum(data);
      phase += dt * (isPlaying ? 2.2 : 0.7);

      ctx.clearRect(0, 0, w, h);
      const gap = Math.max(2 * dpr, w / bars * 0.32);
      const bw = (w - gap * (bars - 1)) / bars;

      if (bw < 1.5 || h < 4 * dpr) return; // canvas collapsed or hidden; skip this frame

      if (variant === 'wave') {
        // Smooth mirrored ribbon driven by the same spectrum bins
        ctx.lineWidth = 2 * dpr;
        for (let layer = 0; layer < 2; layer++) {
          ctx.beginPath();
          for (let x = 0; x <= w; x += 6 * dpr) {
            const u = x / w;
            const bin = Math.floor(u * (bars - 1));
            const raw = live ? data[Math.min(data.length - 1, Math.floor(u * 64) + 4)] / 255 : 0;
            const idle = 0.16 + 0.1 * Math.sin(u * 8 + phase + layer * 1.4) + 0.05 * Math.sin(u * 17 - phase * 1.3);
            const amp = Math.max(idle, raw * 1.15);
            const env = Math.sin(Math.PI * u) ** 0.6;
            const y = h / 2 + Math.sin(u * 12 + phase * (layer ? -1.2 : 1) + layer * 2) * amp * env * h * 0.42;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = layer === 0 ? pal.accent : pal.ink;
          ctx.globalAlpha = layer === 0 ? 0.78 : 0.22;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        return;
      }

      for (let i = 0; i < bars; i++) {
        const u = i / (bars - 1);
        const centered = 1 - Math.abs(u - 0.5) * 1.25;
        let target: number;
        if (live) {
          const bin = Math.floor((i / bars) ** 1.35 * 70) + 1;
          const v = data[Math.min(data.length - 1, bin)] / 255;
          target = Math.max(0.05, (v ** 1.25) * (0.55 + centered * 0.6));
        } else {
          target = 0.1 + 0.07 * Math.abs(Math.sin(i * 0.42 + phase)) * centered;
        }
        const cur = levels[i];
        levels[i] = target > cur ? cur + (target - cur) * Math.min(1, dt * 16) : cur + (target - cur) * Math.min(1, dt * 4.2);
        const bh = Math.max(2 * dpr, levels[i] * h * 0.94);
        const x = i * (bw + gap);
        const y = h - bh;
        const r = Math.max(0, Math.min(bw / 2, 3 * dpr));
        const g = ctx.createLinearGradient(0, y, 0, h);
        g.addColorStop(0, pal.accent);
        g.addColorStop(1, pal.glow);
        ctx.fillStyle = g;
        ctx.globalAlpha = live ? 0.92 : 0.5;
        ctx.beginPath();
        ctx.roundRect(x, y, bw, bh, r);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, [bars, variant]);

  return <canvas ref={canvasRef} className={`visualizer visualizer--${variant} ${className}`} aria-hidden="true" />;
}
