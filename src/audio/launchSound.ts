/**
 * Original AR MUSIC launch signature.
 *
 * A soft, resonant "glass pop": two detuned sine partials with a rising
 * pitch envelope, a short high-passed sparkle transient, and a smooth
 * exponential decay. No samples are used — the sound is synthesized with
 * the Web Audio API, so it stays short (~0.9 s), premium and royalty-free.
 *
 * The returned handle lets the launch layer stop the sound immediately when
 * Skip / Escape ends the take.
 */

let ctx: AudioContext | null = null;

export interface LaunchSoundHandle {
  stop: () => void;
}

function getContext(): AudioContext | null {
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

export function playLaunchPop(): LaunchSoundHandle | null {
  const ac = getContext();
  if (!ac) return null;

  const start = ac.currentTime + 0.01;
  const sources: AudioScheduledSourceNode[] = [];

  // Master gain with a soft attack and smooth decay.
  const master = ac.createGain();
  master.gain.setValueAtTime(0.0001, start);
  master.gain.exponentialRampToValueAtTime(0.5, start + 0.012);
  master.gain.exponentialRampToValueAtTime(0.0001, start + 0.9);

  // Two detuned sine partials: a warm body plus a brighter overtone.
  const partials = [523.25, 783.99]; // G3, F5
  for (const freq of partials) {
    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.15, start + 0.08);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.6, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + 0.85);
    osc.connect(g).connect(master);
    osc.start(start);
    osc.stop(start + 0.9);
    sources.push(osc);
  }

  // Short high-frequency sparkle: filtered noise, ~90 ms.
  const noiseLen = Math.max(1, Math.floor(ac.sampleRate * 0.09));
  const buffer = ac.createBuffer(1, noiseLen, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < noiseLen; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / noiseLen, 2);
  const source = ac.createBufferSource();
  source.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = 6000;
  const sparkleGain = ac.createGain();
  sparkleGain.gain.setValueAtTime(0.12, start);
  sparkleGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.09);
  source.connect(filter).connect(sparkleGain).connect(master);
  source.start(start);
  sources.push(source);

  master.connect(ac.destination);

  let stopped = false;
  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      try {
        const now = ac.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setTargetAtTime(0.0001, now, 0.015);
        for (const s of sources) {
          try {
            s.stop(now + 0.06);
          } catch {
            /* already stopped */
          }
        }
      } catch {
        /* audio context may be closed */
      }
      window.setTimeout(() => {
        try {
          master.disconnect();
        } catch {
          /* already disconnected */
        }
      }, 180);
    },
  };
}
