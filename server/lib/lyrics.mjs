/**
 * Lyrics provider — LRCLIB (lrclib.net), ported from AETHER's
 * `core/lyrics/LrclibProvider.kt` + `LrcParser.kt` + `LyricsMatcher.kt`.
 *
 * LRCLIB is free, open and needs no key or account. We look up by the song's
 * metadata (title, artist, album, length) — never by a music service's id:
 *   1. GET /api/get with all four (exact match);
 *   2. if that fails, GET /api/search by title + artist and pick only a
 *      candidate that is confidently the same recording.
 * Synced (LRC) lyrics are preferred; enhanced LRC word timings are preserved
 * for karaoke rendering. Plain lyrics are returned as plain, never pretending
 * to be timed.
 */

const BASE = process.env.AETHER_LYRICS_BASE || 'https://lrclib.net';
const UA = 'AR-MUSIC/1.0 (self-hosted Liquid Glass music app; lyrics via LRCLIB)';
const SYNCED_TTL = 6 * 60 * 60 * 1000;
const MISS_TTL = 30 * 60 * 1000;
const MIN_INTERVAL_MS = 250;

const cache = new Map(); // key -> { at, ttl, value }
let blockedUntil = 0;
let refusals = 0;
let lastAsked = 0;
let gate = Promise.resolve();

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Serialize outbound asks and keep them at least MIN_INTERVAL_MS apart. */
function politely(task) {
  const run = gate.then(async () => {
    const wait = Math.max(0, lastAsked + MIN_INTERVAL_MS - Date.now());
    if (wait) await sleep(wait);
    lastAsked = Date.now();
    return task();
  });
  gate = run.catch(() => {});
  return run;
}

function clean(s) {
  return String(s || '').trim();
}

class LyricsProblem extends Error {
  constructor(kind, message, extra = {}) {
    super(message);
    this.kind = kind; // not_found | rate_limited | offline | failed
    Object.assign(this, extra);
  }
}

async function lrclibGet(path, params) {
  const now = Date.now();
  if (now < blockedUntil) throw new LyricsProblem('rate_limited', 'LRCLIB asked us to slow down.', { retryAfterMs: blockedUntil - now });
  return politely(async () => {
    if (Date.now() < blockedUntil) throw new LyricsProblem('rate_limited', 'LRCLIB asked us to slow down.', { retryAfterMs: blockedUntil - Date.now() });
    const url = `${BASE}${path}?${new URLSearchParams(params).toString()}`;
    let res;
    try {
      res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(9000) });
    } catch (err) {
      const code = err?.cause?.code || err?.code;
      if (code === 'ENOTFOUND') throw new LyricsProblem('offline', 'Cannot reach LRCLIB.');
      throw new LyricsProblem('failed', 'LRCLIB request failed.');
    }
    if (res.status === 404) return null;
    if (res.status === 429) {
      const retry = Number(res.headers.get('retry-after'));
      refusals += 1;
      const waitMs = Math.min(10 * 60 * 1000, (Number.isFinite(retry) && retry > 0 ? retry * 1000 : 30_000 * 2 ** Math.min(refusals - 1, 4)));
      blockedUntil = Date.now() + waitMs;
      throw new LyricsProblem('rate_limited', 'LRCLIB asked us to slow down.', { retryAfterMs: waitMs });
    }
    if (!res.ok) throw new LyricsProblem('failed', `LRCLIB answered ${res.status}.`);
    refusals = 0;
    try {
      return await res.json();
    } catch {
      throw new LyricsProblem('failed', 'LRCLIB returned an unreadable answer.');
    }
  });
}

// ---------------------------------------------------------------------------
// LRC parsing (line + enhanced word timings)
// ---------------------------------------------------------------------------

const LINE_TS = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const WORD_TS = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;
const META_TAG = /^\[(ti|ar|al|au|by|offset|length|re|ve|tool|encoding|language|#):/i;

function fracToMs(frac) {
  if (!frac) return 0;
  return Math.round(Number((frac + '000').slice(0, 3)));
}

function tsToMs(min, sec, frac) {
  return Number(min) * 60000 + Number(sec) * 1000 + fracToMs(frac);
}

/** Parse enhanced-LRC word tags out of a line; returns text without tags + timed words. */
function parseWords(rest) {
  WORD_TS.lastIndex = 0;
  const words = [];
  let current = null;
  let cursor = 0;
  let m;
  while ((m = WORD_TS.exec(rest))) {
    const segment = rest.slice(cursor, m.index);
    if (current) current.text += segment;
    cursor = WORD_TS.lastIndex;
    current = { startMs: tsToMs(m[1], m[2], m[3]), text: '' };
    words.push(current);
  }
  if (current) current.text += rest.slice(cursor);
  const plain = rest.replace(WORD_TS, '').replace(/[ \t]+/g, ' ').trim();
  const cleaned = [];
  for (const w of words) {
    const t = w.text.replace(/\s+/g, ' ').trim();
    if (t) cleaned.push({ startMs: w.startMs, text: t });
  }
  return { text: plain, words: cleaned };
}

/**
 * Parse an LRC document into ordered synced lines with computed end times.
 * Handles [mm:ss.xx] line stamps (multiple per line), [offset:ms], and
 * enhanced <mm:ss.xx> word stamps.
 */
export function parseLrc(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const rows = [];
  let offset = 0;

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (META_TAG.test(line)) {
      const off = /^\[offset:\s*([+-]?\d+)\s*\]$/i.exec(line);
      if (off) offset = Number(off[1]) || 0;
      continue;
    }
    LINE_TS.lastIndex = 0;
    const stamps = [];
    let m;
    let lastEnd = 0;
    while ((m = LINE_TS.exec(line))) {
      if (m.index > lastEnd && line.slice(lastEnd, m.index).trim()) break; // timestamps must be leading
      stamps.push(tsToMs(m[1], m[2], m[3]));
      lastEnd = LINE_TS.lastIndex;
    }
    if (!stamps.length) continue;
    const rest = line.slice(lastEnd);
    const { text, words } = parseWords(rest);
    if (!text && words.length === 0) continue;
    for (const startMs of stamps) rows.push({ startMs: startMs - offset, text, words: words.map((w) => ({ ...w, startMs: w.startMs - offset })) });
  }
  if (!rows.length) return null;
  rows.sort((a, b) => a.startMs - b.startMs);
  // De-duplicate identical timestamps + text (common in multi-format LRC).
  const lines = [];
  for (const row of rows) {
    const prev = lines[lines.length - 1];
    if (prev && prev.startMs === row.startMs && prev.text === row.text) continue;
    lines.push({ ...row, startMs: Math.max(0, row.startMs), endMs: undefined });
  }
  if (!lines.length) return null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const next = lines[i + 1];
    let end = next ? next.startMs : undefined;
    if (line.words.length) {
      for (let w = 0; w < line.words.length; w++) {
        const word = line.words[w];
        const nextWord = line.words[w + 1];
        word.startMs = Math.max(0, word.startMs);
        word.endMs = nextWord ? nextWord.startMs : end;
      }
      const lastWord = line.words[line.words.length - 1];
      if (end == null && lastWord.endMs != null) end = lastWord.endMs;
    }
    line.endMs = end;
    if (line.endMs != null && line.endMs <= line.startMs) line.endMs = undefined;
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

function normText(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\((?:from|feat\.?|ft\.?|with|remaster(?:ed)?|live|version|edit|music video)[^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+-\s+.*$/, ' ')
    .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]+/g, ' ')
    .trim();
}

function titleMatch(want, got) {
  const a = normText(want);
  const b = normText(got);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.8;
  const ta = new Set(a.split(' '));
  const tb = new Set(b.split(' '));
  let common = 0;
  for (const t of ta) if (tb.has(t)) common += 1;
  return common / Math.max(ta.size, tb.size);
}

function artistMatch(want, got) {
  const a = normText(want);
  const b = normText(got);
  if (!a || !b) return 0;
  const partsA = a.split(/\s+/).filter((x) => x.length > 1);
  const partsB = new Set(b.split(/\s+/).filter((x) => x.length > 1));
  if (!partsA.length) return 0;
  let common = 0;
  for (const p of partsA) if (partsB.has(p)) common += 1;
  if (b.includes(a) || a.includes(b)) return 1;
  return common / Math.max(1, Math.min(partsA.length, partsB.size));
}

/** Score a LRCLIB record against the request; returns 0 when it should not be used. */
function scoreRecord(record, want) {
  const wantDur = want.durationSec;
  const recDur = Number(record.duration);
  const diff = wantDur && recDur ? Math.abs(wantDur - recDur) : 0;
  if (wantDur && recDur && diff > Math.max(10, wantDur * 0.06)) return 0;
  const tScore = titleMatch(want.title, record.trackName);
  const aScore = artistMatch(want.artist, record.artistName);
  if (tScore < 0.5 || aScore < 0.34) return 0;
  let score = tScore * 45 + aScore * 28;
  const synced = Boolean(clean(record.syncedLyrics) || clean(record.lyricsfile));
  if (synced) score += 26;
  if (record.hasWordSync) score += 8;
  if (wantDur && recDur) score += Math.max(0, 16 - diff * 2.2);
  if (want.album && record.albumName && normText(want.album) === normText(record.albumName)) score += 6;
  return score;
}

function trimBlankLines(lines) {
  const out = lines.map((l) => l.replace(/\s+$/g, ''));
  while (out.length && !out[0].trim()) out.shift();
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return out.filter((l, i) => l.trim() || (i > 0 && out[i - 1]?.trim()));
}

function buildDoc(record, want) {
  if (record.instrumental) {
    return {
      found: true,
      provider: 'lrclib',
      attribution: { name: 'LRCLIB', url: 'https://lrclib.net' },
      id: record.id ?? null,
      synced: false,
      instrumental: true,
      hasWordSync: false,
      lines: [],
      plain: [],
      matched: { title: record.trackName, artist: record.artistName, album: record.albumName ?? null, durationSec: Number(record.duration) || 0 },
    };
  }
  // Structured `lyricsfile` sometimes carries word timings when syncedLyrics does not.
  let lines = parseLrc(record.syncedLyrics);
  let synced = Boolean(lines && lines.length);
  if (!synced && record.lyricsfile) {
    try {
      const file = typeof record.lyricsfile === 'string' ? JSON.parse(record.lyricsfile) : record.lyricsfile;
      const raw = file?.syncedLyrics || file?.lrc || file?.lyrics || null;
      if (typeof raw === 'string') {
        lines = parseLrc(raw);
        synced = Boolean(lines && lines.length);
      }
    } catch {
      /* ignore malformed structured file */
    }
  }
  const plain = !synced && record.plainLyrics ? trimBlankLines(String(record.plainLyrics).split(/\r?\n/)) : [];
  if (!synced && plain.length === 0) return null;
  const hasWordSync = Boolean(synced && lines.some((l) => l.words.length > 0));
  return {
    found: true,
    provider: 'lrclib',
    attribution: { name: 'LRCLIB', url: 'https://lrclib.net' },
    id: record.id ?? null,
    synced,
    estimated: false,
    instrumental: false,
    hasWordSync,
    lines: synced ? lines : [],
    plain,
    matched: {
      title: record.trackName,
      artist: record.artistName,
      album: record.albumName ?? null,
      durationSec: Number(record.duration) || 0,
    },
  };
}

export async function lookupLyrics({ title, artist, album, durationSec }) {
  title = clean(title);
  artist = clean(artist);
  album = clean(album);
  const dur = Number(durationSec);
  const want = { title, artist, album: album || undefined, durationSec: Number.isFinite(dur) && dur > 0 ? Math.round(dur) : 0 };
  if (!title || !artist || /^unknown artist$/i.test(artist)) {
    return { found: false, provider: 'lrclib', reason: 'metadata' };
  }
  const key = `lrclib:${normText(title)}|${normText(artist)}|${normText(album)}|${want.durationSec}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.value;

  let doc = null;
  let plainFallback = null;

  // 1. Exact lookup (requires duration, which LRCLIB matches within a couple of seconds).
  if (want.durationSec) {
    const params = { track_name: title, artist_name: artist, duration: String(want.durationSec) };
    if (album) params.album_name = album;
    const exact = await lrclibGet('/api/get', params);
    const record = Array.isArray(exact) ? exact[0] : exact;
    if (record && record.trackName) {
      const score = scoreRecord(record, want);
      if (score > 0 && record.instrumental) {
        doc = buildDoc(record, want);
      } else if (score > 0) {
        const candidate = buildDoc(record, want);
        if (candidate?.synced) doc = candidate;
        else if (candidate) plainFallback = candidate;
      }
    }
  }

  // 2. Search; prefer synced candidates that pass the matcher.
  if (!doc) {
    const params = { track_name: title, artist_name: artist };
    const list = await lrclibGet('/api/search', params);
    if (Array.isArray(list) && list.length) {
      let best = null;
      let bestScore = 0;
      for (const record of list) {
        if (!record || (!record.syncedLyrics && !record.plainLyrics && !record.instrumental && !record.lyricsfile)) continue;
        const s = scoreRecord(record, want);
        if (s > bestScore) {
          bestScore = s;
          best = record;
        }
      }
      if (best && bestScore >= 45) {
        const candidate = buildDoc(best, want);
        if (candidate?.synced || candidate?.instrumental) doc = candidate;
        else if (candidate) plainFallback = candidate;
      }
    }
  }

  const value = doc || plainFallback || { found: false, provider: 'lrclib', reason: 'not_found' };
  cache.set(key, { at: Date.now(), ttl: value.found ? SYNCED_TTL : MISS_TTL, value });
  if (cache.size > 400) {
    const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 100);
    for (const [k] of oldest) cache.delete(k);
  }
  return value;
}

export { LyricsProblem };
