import type { Track } from '../data/types';
import type { StreamSource } from './types';

export interface AudioEngineCallbacks {
  onProgress?: (position: number, duration: number) => void;
  onEnded?: () => void;
  onError?: (message: string) => void;
  onStateChange?: (playing: boolean) => void;
}

interface SynthDeck {
  gain: GainNode;
  filter: BiquadFilterNode;
  sources: AudioScheduledSourceNode[];
  interval: ReturnType<typeof setInterval> | null;
  disposed: boolean;
  nextTime: number;
  nextIndex: number;
  chordDur: number;
}

const EQ_FREQS = [60, 240, 1000, 3500, 9000];

const SCALES: Record<string, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
};

const PROGRESSIONS: Record<string, number[]> = {
  major: [0, 4, 5, 3, 0, 5, 3, 4],
  lydian: [0, 1, 4, 5, 0, 4, 1, 3],
  minor: [0, 5, 2, 6, 0, 3, 5, 4],
  dorian: [0, 3, 6, 4, 0, 6, 3, 2],
};

function midiToHz(m: number) {
  return 440 * 2 ** ((m - 69) / 12);
}

/**
 * Audio transport for AR MUSIC.
 *
 * - URL sources (from a licensed provider) play through an HTMLAudioElement
 *   routed into a Web Audio graph (EQ → analyser → output).
 * - The clearly labelled demo mode synthesizes original ambient previews
 *   locally. No fake streaming URLs are ever generated or embedded.
 */
export class AudioEngine {
  callbacks: AudioEngineCallbacks = {};
  mode: 'idle' | 'synth' | 'url' = 'idle';
  private track: Track | null = null;
  private source: StreamSource | null = null;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private eq: BiquadFilterNode[] = [];
  private analyser: AnalyserNode | null = null;
  private convolver: ConvolverNode | null = null;
  private wetGain: GainNode | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;

  private deck: SynthDeck | null = null;
  private playing = false;
  private offset = 0;
  private anchor = 0;
  private duration = 0;
  private rate = 1;
  private volume = 0.78;
  private muted = false;
  private endedFired = false;
  private tick: ReturnType<typeof setInterval> | null = null;
  private lastEmit = 0;
  private eqEnabled = false;
  private eqBands: number[] = [0, 0, 0, 0, 0];
  private graphFailed = false;

  // ------------------------------------------------------------------ setup

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      const ctx = new Ctor({ latencyHint: 'playback' });
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.effectiveGain();
      this.masterGain = master;

      let node: AudioNode = master;
      for (let i = 0; i < EQ_FREQS.length; i++) {
        const f = ctx.createBiquadFilter();
        f.type = 'peaking';
        f.frequency.value = EQ_FREQS[i];
        f.Q.value = i === 0 || i === 4 ? 0.9 : 1.1;
        f.gain.value = 0;
        node.connect(f);
        node = f;
        this.eq.push(f);
      }

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.82;
      analyser.minDecibels = -84;
      analyser.maxDecibels = -18;
      node.connect(analyser);
      analyser.connect(ctx.destination);
      this.analyser = analyser;

      // Lush, short algorithmic reverb for the demo synth only.
      const len = Math.floor(ctx.sampleRate * 2.6);
      const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const data = impulse.getChannelData(ch);
        for (let i = 0; i < len; i++) {
          const t = i / len;
          data[i] = (Math.random() * 2 - 1) * (1 - t) ** 2.8 * (1 - t * 0.2);
        }
      }
      const conv = ctx.createConvolver();
      conv.buffer = impulse;
      const wet = ctx.createGain();
      wet.gain.value = 0.34;
      conv.connect(wet);
      wet.connect(master);
      this.convolver = conv;
      this.wetGain = wet;

      this.applyEq();
      return ctx;
    } catch (err) {
      console.warn('[AR Audio] Web Audio unavailable; continuing with silent demo transport.', err);
      this.graphFailed = true;
      this.ctx = null;
      return null;
    }
  }

  private ensureAudioElement(): HTMLAudioElement {
    if (this.audioEl) return this.audioEl;
    const el = new Audio();
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    el.setAttribute('playsinline', '');
    (el as HTMLAudioElement & { disableRemotePlayback?: boolean }).disableRemotePlayback = false;
    el.addEventListener('ended', () => this.handleMediaEnded());
    el.addEventListener('error', () => {
      if (!this.audioEl || !this.audioEl.getAttribute('src')) return;
      this.callbacks.onError?.('We could not play this track. It may be unavailable in your region or your session may have expired.');
    });
    const syncDuration = () => {
      const d = el.duration;
      if (this.mode === 'url' && Number.isFinite(d) && d > 0 && Math.abs(d - this.duration) > 0.25) {
        this.duration = d;
        this.emitProgress(true);
      }
    };
    el.addEventListener('loadedmetadata', syncDuration);
    el.addEventListener('durationchange', syncDuration);
    this.audioEl = el;
    const ctx = this.ensureContext();
    if (ctx) {
      try {
        const src = ctx.createMediaElementSource(el);
        if (this.masterGain) src.connect(this.masterGain);
        this.mediaSource = src;
      } catch (err) {
        console.warn('[AR Audio] MediaElementSource routing failed', err);
      }
    }
    return el;
  }

  private effectiveGain() {
    return this.muted ? 0 : Math.pow(Math.max(0, Math.min(1, this.volume)), 1.4);
  }

  private applyGain() {
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.effectiveGain(), this.ctx.currentTime, 0.025);
    }
  }

  private applyEq() {
    if (!this.ctx) return;
    this.eq.forEach((f, i) => {
      const db = this.eqEnabled ? (this.eqBands[i] ?? 0) * 12 : 0;
      f.gain.setTargetAtTime(db, this.ctx!.currentTime, 0.03);
    });
  }

  // --------------------------------------------------------------- transport

  load(track: Track, source: StreamSource) {
    this.stopCurrentSource();
    this.track = track;
    this.source = source;
    this.duration = track.duration;
    this.offset = 0;
    this.playing = false;
    this.endedFired = false;
    this.anchor = 0;

    if (source.kind === 'url') {
      this.mode = 'url';
      const el = this.ensureAudioElement();
      el.src = source.url;
      el.playbackRate = this.rate;
      el.load();
    } else {
      this.mode = 'synth';
      if (this.audioEl) {
        this.audioEl.pause();
        this.audioEl.removeAttribute('src');
        try {
          this.audioEl.load();
        } catch {
          /* noop */
        }
      }
    }
    this.startTicker();
    this.emitProgress(true);
  }

  play() {
    if (!this.track) return;
    this.endedFired = false;
    if (this.mode === 'url') {
      const el = this.audioEl;
      if (!el) return;
      this.ensureContext();
      if (this.ctx?.state === 'suspended') void this.ctx.resume().catch(() => undefined);
      try {
        if (Math.abs(el.currentTime - this.offset) > 0.35 && this.offset > 0) el.currentTime = this.offset;
      } catch {
        /* seeking before metadata is ready is non-fatal */
      }
      el.playbackRate = this.rate;
      this.playing = true;
      this.anchor = performance.now();
      const p = el.play();
      if (p) {
        p.catch((err) => {
          if (err?.name === 'AbortError') return;
          this.playing = false;
          this.callbacks.onStateChange?.(false);
          this.callbacks.onError?.('Playback was blocked or the stream failed. Tap play to try again.');
        });
      }
      this.callbacks.onStateChange?.(true);
      return;
    }

    // demo synth
    this.playing = true;
    this.anchor = performance.now();
    if (this.mode === 'synth') {
      const ctx = this.ensureContext();
      if (ctx) {
        if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
        if (!this.deck) this.buildSynthDeck(this.offset);
      }
    }
    this.callbacks.onStateChange?.(true);
  }

  pause() {
    if (!this.playing && this.mode === 'url') {
      this.audioEl?.pause();
      return;
    }
    const pos = this.getPosition();
    this.playing = false;
    this.offset = pos;
    this.anchor = 0;
    if (this.mode === 'synth') {
      if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend().catch(() => undefined);
    } else {
      this.audioEl?.pause();
    }
    this.emitProgress(true);
    this.callbacks.onStateChange?.(false);
  }

  seek(seconds: number) {
    if (!this.track) return;
    const clamped = Math.max(0, Math.min(seconds, this.duration));
    this.offset = clamped;
    this.endedFired = false;
    if (this.playing) this.anchor = performance.now();
    if (this.mode === 'url') {
      const el = this.audioEl;
      if (el) {
        try {
          el.currentTime = clamped;
        } catch {
          /* ignore */
        }
      }
    } else if (this.mode === 'synth' && this.ctx) {
      const wasPlaying = this.playing;
      this.disposeDeck();
      if (wasPlaying) {
        void this.ctx.resume().catch(() => undefined);
        this.buildSynthDeck(clamped);
      }
    }
    this.emitProgress(true);
  }

  restart() {
    this.endedFired = false;
    this.seek(0);
  }

  setVolume(v: number) {
    this.volume = v;
    this.applyGain();
  }

  setMuted(m: boolean) {
    this.muted = m;
    this.applyGain();
  }

  setRate(rate: number) {
    const r = Math.max(0.5, Math.min(2, rate));
    if (r === this.rate) return;
    const pos = this.getPosition();
    this.rate = r;
    this.offset = pos;
    if (this.playing) this.anchor = performance.now();
    if (this.audioEl) {
      this.audioEl.playbackRate = r;
      const el = this.audioEl as HTMLAudioElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean };
      el.preservesPitch = true;
      if ('webkitPreservesPitch' in el) el.webkitPreservesPitch = true;
    }
    if (this.mode === 'synth' && this.ctx && this.deck) {
      // Rebuild so chord durations and envelopes follow the new tempo.
      const wasPlaying = this.playing;
      this.disposeDeck();
      if (wasPlaying) this.buildSynthDeck(this.offset);
    }
  }

  setEqualizer(enabled: boolean, bands: number[]) {
    this.eqEnabled = enabled;
    this.eqBands = [...bands];
    this.applyEq();
  }

  getPosition(): number {
    if (!this.track) return 0;
    if (this.mode === 'url' && this.audioEl) {
      const t = this.audioEl.currentTime;
      if (Number.isFinite(t) && t > 0) return Math.min(t, this.duration);
    }
    if (this.playing && this.anchor) {
      return Math.min(this.duration, this.offset + ((performance.now() - this.anchor) / 1000) * this.rate);
    }
    return Math.min(this.duration, this.offset);
  }

  get currentTrackId() {
    return this.track?.id ?? null;
  }

  get isPlaying() {
    return this.playing;
  }

  getSpectrum(out: Uint8Array): boolean {
    if (this.analyser && this.ctx) {
      this.analyser.getByteFrequencyData(out as Uint8Array<ArrayBuffer>);
      return true;
    }
    return false;
  }

  getAnalyserSize() {
    return this.analyser?.frequencyBinCount ?? 128;
  }

  /** Test / diagnostics helper. */
  debugState() {
    return {
      mode: this.mode,
      playing: this.playing,
      ctxState: this.ctx?.state ?? 'none',
      graphFailed: this.graphFailed,
      position: this.getPosition(),
      duration: this.duration,
      rate: this.rate,
      deck: Boolean(this.deck),
      sourceKind: this.source?.kind ?? null,
    };
  }

  // ----------------------------------------------------------------- ticker

  private startTicker() {
    if (this.tick) return;
    this.tick = setInterval(() => this.onTick(), 100);
  }

  private onTick() {
    if (!this.track) return;
    if (this.playing) {
      const pos = this.getPosition();
      if (this.mode === 'synth' && pos >= this.duration - 0.02) {
        this.handleSynthEnded();
      } else if (this.mode === 'url' && this.audioEl?.ended) {
        this.handleMediaEnded();
      }
      const now = performance.now();
      if (now - this.lastEmit > 200) {
        this.lastEmit = now;
        this.emitProgress(false);
      }
    }
  }

  private emitProgress(force: boolean) {
    if (!this.track) return;
    const pos = this.getPosition();
    if (force || Math.abs(pos - this.lastEmittedPos) > 0.05) {
      this.lastEmittedPos = pos;
      this.callbacks.onProgress?.(pos, this.duration);
    }
  }
  private lastEmittedPos = 0;

  private handleSynthEnded() {
    if (this.endedFired) return;
    this.endedFired = true;
    this.playing = false;
    this.offset = this.duration;
    this.anchor = 0;
    this.disposeDeck();
    this.emitProgress(true);
    this.callbacks.onStateChange?.(false);
    this.callbacks.onEnded?.();
  }

  private handleMediaEnded() {
    if (this.endedFired) return;
    this.endedFired = true;
    this.playing = false;
    this.offset = this.duration;
    this.anchor = 0;
    this.emitProgress(true);
    this.callbacks.onStateChange?.(false);
    this.callbacks.onEnded?.();
  }

  // ------------------------------------------------------------- synth deck

  private stopCurrentSource() {
    this.disposeDeck();
    if (this.ctx && this.ctx.state === 'running' && this.mode !== 'url') {
      // keep the context alive for the next synth preview
    }
    if (this.audioEl) {
      this.audioEl.pause();
    }
  }

  private disposeDeck() {
    const deck = this.deck;
    if (!deck) return;
    this.deck = null;
    deck.disposed = true;
    if (deck.interval) clearInterval(deck.interval);
    const ctx = this.ctx;
    const now = ctx?.currentTime ?? 0;
    try {
      deck.gain.gain.cancelScheduledValues(now);
      deck.gain.gain.setTargetAtTime(0.0001, now, 0.06);
    } catch {
      /* noop */
    }
    const sources = deck.sources;
    setTimeout(() => {
      for (const s of sources) {
        try {
          s.stop();
        } catch {
          /* already stopped */
        }
        try {
          s.disconnect();
        } catch {
          /* noop */
        }
      }
      try {
        deck.gain.disconnect();
        deck.filter.disconnect();
      } catch {
        /* noop */
      }
    }, 320);
  }

  private buildSynthDeck(startPosition: number) {
    const ctx = this.ensureContext();
    const track = this.track;
    if (!ctx || !track || !this.masterGain) return;
    const synth = track.synth;
    const chordDur = 4.8 / this.rate;
    const energy = synth.energy;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1250 + energy * 1500;
    filter.Q.value = 0.5;
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    filter.connect(gain);
    gain.connect(this.masterGain);
    if (this.convolver) gain.connect(this.convolver);

    const now = ctx.currentTime + 0.04;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.92, now + 1.1);

    const segment = Math.floor(startPosition / chordDur);
    const intoSegment = startPosition - segment * chordDur;

    const deck: SynthDeck = {
      gain,
      filter,
      sources: [],
      interval: null,
      disposed: false,
      nextTime: Math.max(now, now + (chordDur - intoSegment) * 0.0),
      nextIndex: segment,
      chordDur,
    };
    this.deck = deck;

    // First (partial) chord begins immediately at the correct progression point.
    this.scheduleChord(deck, segment, now + 0.02, Math.max(0.5, chordDur - intoSegment));
    deck.nextIndex = segment + 1;
    deck.nextTime = now + 0.02 + Math.max(0.5, chordDur - intoSegment);

    const scheduleAhead = () => {
      if (deck.disposed || !this.ctx) return;
      // If the context was suspended (tab hidden / paused), skip past slots
      // rather than stacking them at the same instant on resume.
      let catchup = 0;
      while (deck.nextTime < this.ctx.currentTime - 0.04 && catchup < 200) {
        deck.nextTime += deck.chordDur;
        deck.nextIndex += 1;
        catchup += 1;
      }
      const horizon = this.ctx.currentTime + 10;
      let guard = 0;
      while (deck.nextTime < horizon && guard < 8) {
        this.scheduleChord(deck, deck.nextIndex, deck.nextTime, deck.chordDur);
        deck.nextTime += deck.chordDur;
        deck.nextIndex += 1;
        guard += 1;
      }
    };
    scheduleAhead();
    deck.interval = setInterval(scheduleAhead, 900);
  }

  private scheduleChord(deck: SynthDeck, chordIndex: number, start: number, dur: number) {
    const ctx = this.ctx;
    const track = this.track;
    if (!ctx || !track || deck.disposed) return;
    const synth = track.synth;
    const scale = SCALES[synth.mode] ?? SCALES.major;
    const progression = PROGRESSIONS[synth.mode] ?? PROGRESSIONS.major;
    const energy = synth.energy;
    const degree = progression[chordIndex % progression.length];
    const baseMidi = synth.root + 12;
    const atk = Math.min(1.6, dur * 0.36);
    const rel = Math.min(2.2, dur * 0.48);
    const holdEnd = start + Math.max(0.25, dur - rel * 0.55);

    const voice = (midi: number, type: OscillatorType, level: number, detune = 0, attack = atk, release = rel, sust = holdEnd) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = midiToHz(midi);
      osc.detune.value = detune;
      const vg = ctx.createGain();
      vg.gain.setValueAtTime(0.0001, start);
      vg.gain.linearRampToValueAtTime(level, start + attack);
      vg.gain.setValueAtTime(level, Math.max(start + attack + 0.01, sust));
      vg.gain.exponentialRampToValueAtTime(0.0001, Math.max(start + attack + 0.05, sust + release));
      osc.connect(vg);
      vg.connect(deck.filter);
      osc.start(start);
      osc.stop(Math.max(start + attack, sust + release) + 0.08);
      deck.sources.push(osc);
      osc.onended = () => {
        try {
          vg.disconnect();
        } catch {
          /* noop */
        }
      };
    };

    // Scale-degree voicing: root, 3rd, 5th, 7th, 9th (four notes for the pad)
    const deg = (step: number) => {
      const octave = Math.floor(step / 7);
      const idx = ((step % 7) + 7) % 7;
      return scale[idx] + octave * 12;
    };
    const notes = [0, 2, 4, 6].map((offset) => baseMidi + deg(degree + offset));
    // keep the pad in a warm, never piercing register
    while (notes[3] > 84) notes.forEach((_, i) => (notes[i] -= 12));

    voice(notes[0] - 12, 'sine', 0.055);
    voice(notes[0], 'triangle', 0.1);
    voice(notes[1], 'triangle', 0.085, -3);
    voice(notes[2], 'sine', 0.1, 4);
    voice(notes[3], 'sine', 0.07, 6 + (chordIndex % 3));
    voice(notes[2] + 12, 'sine', 0.026 + energy * 0.02, -5);

    // soft bass foundation
    const bassMidi = synth.root - 12 + deg(degree) - 12;
    const bass = ctx.createOscillator();
    bass.type = 'sine';
    bass.frequency.value = midiToHz(Math.max(33, bassMidi + 12));
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.0001, start);
    bg.gain.linearRampToValueAtTime(0.11, start + Math.min(1.2, dur * 0.25));
    bg.gain.setValueAtTime(0.11, Math.max(start + 1.3, holdEnd));
    bg.gain.exponentialRampToValueAtTime(0.0001, Math.max(start + 1.4, holdEnd + rel * 0.8));
    bass.connect(bg);
    bg.connect(deck.filter);
    bass.start(start);
    bass.stop(Math.max(start + 1.5, holdEnd + rel * 0.8) + 0.08);
    deck.sources.push(bass);
    bass.onended = () => {
      try {
        bg.disconnect();
      } catch {
        /* noop */
      }
    };

    // Gentle plucked pulse for rhythmic definition (more present on energetic tracks)
    const pulses = energy > 0.55 ? 4 : energy > 0.35 ? 3 : 2;
    const pulseMin = notes[2] + 12;
    for (let p = 0; p < pulses; p++) {
      const t = start + 0.22 + (p / pulses) * dur * 0.86;
      if (t > start + dur - 0.2) continue;
      const step = degree + 2 + ((p * 3 + chordIndex) % 5);
      const midi = baseMidi + 12 + deg(step);
      const osc = ctx.createOscillator();
      osc.type = p % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.value = midiToHz(midi > 86 ? midi - 12 : midi);
      const pg = ctx.createGain();
      const peak = (0.028 + energy * 0.05) * (p === 0 ? 1 : 0.72);
      pg.gain.setValueAtTime(0.0001, t);
      pg.gain.linearRampToValueAtTime(peak, t + 0.012);
      pg.gain.exponentialRampToValueAtTime(0.0001, t + 0.9 + energy * 0.6);
      osc.connect(pg);
      pg.connect(deck.filter);
      osc.start(t);
      osc.stop(t + 1.7);
      deck.sources.push(osc);
      osc.onended = () => {
        try {
          pg.disconnect();
        } catch {
          /* noop */
        }
      };
    }
    void pulseMin;
  }
}

export const audioEngine = new AudioEngine();
