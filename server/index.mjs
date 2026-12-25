/**
 * AR MUSIC local backend — live catalogue, streaming, mood radio and downloads.
 *
 * Zero-dependency Node server. Exposes:
 *   GET /api/health
 *   GET /api/search?q=&limit=              live catalogue songs
 *   GET /api/suggest?q=                    search suggestions
 *   GET /api/stream/:videoId               resolve a playable high-quality audio stream
 *   GET /api/audio/:videoId                Range-chunked audio proxy (re-resolves on 403/410)
 *   GET /api/download/:videoId             full best-quality audio as an attachment
 *   GET /api/radio?mood=&limit=&exclude=   random, artist-diverse same-mood batch
 *   GET /api/latest?limit=                 fresh songs
 *   GET /api/trending?limit=               chart / most-searched songs
 *   GET /api/recommendations?moods=&artists=&exclude=&limit=   history-based picks
 *   GET /api/lyrics?title=&artist=&album=&duration=   synced/plain lyrics via LRCLIB
 *   GET /api/charts?country=IN            chart playlists + top artists (browse)
 *   GET /api/home                         home feed shelves (guest browse)
 *   GET /api/new-releases                 latest albums & songs (browse)
 *   GET /api/playlist/:id | /api/album/:id | /api/artist/:id   collection pages
 *
 * It also serves the production build from ./dist when present, so
 * `npm run build && npm start` runs the whole app from one port.
 *
 * Upstream attribution: catalogue/browse data uses InnerTube (WEB_REMIX), and
 * stream resolution is a Node port of AETHER 3.1.1 (GPL-3.0). Those names are
 * kept only in internal code, never in the app's user-facing branding.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveStream, forgetStream, rangeBytesFor } from './lib/stream.mjs';
import { searchSongs, searchSuggestions, getCharts, getHome, getNewReleases, getCollection, getArtist, getRadioTracks, getRecommendations, getLatestSongs, getTrendingSongs } from './lib/ytmusic.mjs';
import { lookupLyrics, LyricsProblem } from './lib/lyrics.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const SERVE_STATIC = process.env.SERVE_STATIC !== '0';
const VERSION = '1.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.txt': 'text/plain; charset=utf-8',
};

function sendJson(res, status, body, extraHeaders = {}) {
  if (res.headersSent) return;
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    ...extraHeaders,
  });
  if (res.req?.method === 'HEAD') return res.end();
  res.end(text);
}

function fail(res, status, code, message, extra = {}, headers = {}) {
  sendJson(res, status, { error: { code, message, ...extra } }, headers);
}

function mapStreamError(res, err) {
  const e = err || { type: 'network' };
  switch (e.type) {
    case 'not_found':
      return fail(res, 404, 'not_found', 'That song could not be found.');
    case 'not_playable':
      return fail(res, 422, 'not_playable', 'This song cannot be streamed right now.', { reason: e.reason ?? null });
    case 'rate_limited':
      return fail(res, 429, 'rate_limited', 'The music service is rate-limiting this server. Try again shortly.', { retryAfterMs: e.retryAfterMs ?? null });
    case 'offline':
      return fail(res, 503, 'offline', 'The server cannot reach the music service right now.');
    case 'server':
      return fail(res, 502, 'unavailable', 'This track is temporarily unavailable.', { status: e.status ?? null });
    default:
      return fail(res, 503, 'network', 'Could not reach the music service to resolve this song.');
  }
}

// ---------------------------------------------------------------------------
// Rate-limit friendly caches for catalogue endpoints
// ---------------------------------------------------------------------------

const searchCache = new Map(); // q -> { at, value }
const suggestCache = new Map();
const SEARCH_TTL = 5 * 60 * 1000;

async function handleBrowse(res, fn) {
  try {
    const result = await fn();
    return sendJson(res, 200, { provider: 'ar-stream', providerLabel: 'AR Stream', source: 'live', ...result });
  } catch (err) {
    if (err?.kind === 'rate_limited') return fail(res, 429, 'rate_limited', 'The music service is rate-limiting this server. Try again shortly.', { retryAfterMs: err.retryAfterMs ?? null });
    if (err?.kind === 'offline') return fail(res, 503, 'offline', 'The server cannot reach the music service right now.');
    if (err?.kind === 'not_found') return fail(res, 404, 'not_found', 'That page could not be found.');
    return fail(res, 502, 'unavailable', 'Could not load that page right now.');
  }
}

const STREAM_PROVIDER = 'ar-stream';
const STREAM_PROVIDER_LABEL = 'AR Stream';

async function handleSearch(res, url) {
  const q = (url.searchParams.get('q') || '').trim().slice(0, 160);
  const limit = Math.max(1, Math.min(40, Number(url.searchParams.get('limit')) || 20));
  if (!q) return sendJson(res, 200, { provider: STREAM_PROVIDER, query: '', tracks: [] });
  const key = `${q.toLowerCase()}|${limit}`;
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.at < SEARCH_TTL) return sendJson(res, 200, { ...hit.value, cached: true });
  try {
    const result = await searchSongs(q, { limit });
    const payload = { provider: STREAM_PROVIDER, providerLabel: STREAM_PROVIDER_LABEL, source: 'live', query: result.query, tracks: result.tracks };
    searchCache.set(key, { at: Date.now(), value: payload });
    if (searchCache.size > 200) {
      for (const [k, v] of [...searchCache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 60)) searchCache.delete(k);
    }
    return sendJson(res, 200, payload);
  } catch (err) {
    if (err?.kind === 'rate_limited') return fail(res, 429, 'rate_limited', 'The music service is rate-limiting this server. Try again shortly.', { retryAfterMs: err.retryAfterMs ?? null });
    if (err?.kind === 'offline') return fail(res, 503, 'offline', 'The server cannot reach the music service right now.');
    return fail(res, 502, 'unavailable', 'Search is unavailable right now. Try again shortly.');
  }
}

async function handleSuggest(res, url) {
  const q = (url.searchParams.get('q') || '').trim().slice(0, 120);
  if (q.length < 2) return sendJson(res, 200, { suggestions: [] });
  const hit = suggestCache.get(q.toLowerCase());
  if (hit && Date.now() - hit.at < SEARCH_TTL) return sendJson(res, 200, { suggestions: hit.value });
  try {
    const suggestions = await searchSuggestions(q);
    suggestCache.set(q.toLowerCase(), { at: Date.now(), value: suggestions });
    return sendJson(res, 200, { suggestions });
  } catch {
    return sendJson(res, 200, { suggestions: [] });
  }
}

// ---------------------------------------------------------------------------
// Stream resolution + audio delivery
// ---------------------------------------------------------------------------

async function handleStream(res, videoId) {
  const result = await resolveStream(videoId);
  if (!result.ok) return mapStreamError(res, result.error);
  const s = result.stream;
  return sendJson(res, 200, {
    provider: STREAM_PROVIDER,
    providerLabel: STREAM_PROVIDER_LABEL,
    id: `ytm:${videoId}`,
    videoId,
    url: `/api/audio/${videoId}?k=${encodeURIComponent(s.cacheKey || videoId)}`,
    mimeType: s.mimeType,
    codec: s.codec,
    bitrateKbps: s.bitrateKbps,
    sampleRateHz: s.sampleRateHz,
    contentLength: s.contentLength,
    expiresAt: s.expiresAtMs,
    servedVia: s.servedVia,
    cacheKey: s.cacheKey,
  });
}

/** Parse a Range header against an optional total length. null => no range header. */
function parseRange(header, total) {
  if (!header) return { start: 0, end: null, suffix: false };
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim());
  if (!m) return { invalid: true };
  const [, a, b] = m;
  if (a === '' && b === '') return { invalid: true };
  if (a === '') {
    const n = Number(b);
    if (!Number.isFinite(n) || n <= 0) return { invalid: true };
    if (total == null) return { start: null, end: null, suffix: true, want: n };
    return { start: Math.max(0, total - n), end: total - 1 };
  }
  const start = Number(a);
  if (!Number.isFinite(start) || start < 0) return { invalid: true };
  if (total != null && start >= total) return { invalid: true, unsatisfiable: true };
  let end = b === '' ? null : Number(b);
  if (end != null && !Number.isFinite(end)) end = null;
  if (end != null && end < start) return { invalid: true };
  if (end != null && total != null) end = Math.min(end, total - 1);
  return { start, end };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function handleAudio(req, res, url, videoId) {
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return fail(res, 404, 'not_found', 'Unknown song id.');

  let result = await resolveStream(videoId);
  if (!result.ok) return mapStreamError(res, result.error);
  let stream = result.stream;

  const total = stream.contentLength ?? null;
  const range = parseRange(req.headers.range, total);
  if (range.invalid) {
    res.writeHead(range.unsatisfiable && total ? 416 : 416, {
      'Content-Range': total ? `bytes */${total}` : 'bytes */*',
      'Accept-Ranges': 'bytes',
      'Content-Length': 0,
    });
    return res.end();
  }

  const maxChunk = rangeBytesFor(stream);
  let start = range.start ?? 0;
  let end;
  if (range.suffix && range.want != null) {
    if (total == null) {
      // Unknown total with a suffix request: ask upstream for the tail as-is.
      start = 0;
      end = null;
    } else {
      start = Math.max(0, total - range.want);
      end = total - 1;
    }
  } else {
    end = range.end != null ? range.end : total != null ? Math.min(total - 1, start + maxChunk - 1) : null;
  }
  if (range.end != null && range.end > (end ?? Infinity)) end = Math.max(range.end, start + maxChunk - 1);
  // Never ask upstream for more than a bounded chunk (AETHER's Range strategy).
  if (end == null) end = Number.isFinite(total) ? Math.min(total - 1, start + maxChunk - 1) : start + maxChunk - 1;
  if (end - start + 1 > maxChunk) end = start + maxChunk - 1;
  if (total != null) end = Math.min(end, total - 1);
  if (end < start) {
    res.writeHead(416, { 'Content-Range': total ? `bytes */${total}` : 'bytes */*', 'Accept-Ranges': 'bytes', 'Content-Length': 0 });
    return res.end();
  }

  let aborted = false;
  const controllers = new Set();
  req.on('close', () => {
    aborted = true;
    for (const c of controllers) c.abort();
  });

  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    controllers.add(controller);
    const onAbort = () => controller.abort();
    req.once('close', onAbort);
    let upstream;
    try {
      upstream = await fetch(stream.url, {
        method: 'GET',
        headers: {
          'User-Agent': stream.headers?.['User-Agent'] || 'Mozilla/5.0',
          Range: `bytes=${start}-${end}`,
          'Accept-Encoding': 'identity',
        },
        signal: controller.signal,
      });
    } catch {
      req.off('close', onAbort);
      controllers.delete(controller);
      if (aborted) return;
      if (attempt === 0) {
        forgetStream(videoId);
        await sleep(120);
        const again = await resolveStream(videoId);
        if (again.ok) {
          stream = again.stream;
          continue;
        }
        return mapStreamError(res, again.error);
      }
      return fail(res, 502, 'network', 'Could not fetch audio from the stream source.');
    }
    req.off('close', onAbort);

    if ((upstream.status === 403 || upstream.status === 410 || upstream.status === 404) && attempt === 0) {
      upstream.body?.cancel().catch(() => {});
      controllers.delete(controller);
      // The URL was refused or expired: forget this app/format and resolve again.
      forgetStream(videoId);
      await sleep(120);
      const again = await resolveStream(videoId);
      if (again.ok) {
        stream = again.stream;
        continue;
      }
      return mapStreamError(res, again.error);
    }
    if (!upstream.ok && upstream.status !== 206) {
      upstream.body?.cancel().catch(() => {});
      controllers.delete(controller);
      return fail(res, 502, 'upstream', `The stream source answered ${upstream.status}.`);
    }

    // What did upstream actually give us?
    const lenHeader = upstream.headers.get('content-length');
    const upRange = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(upstream.headers.get('content-range') || '');
    let realStart = upRange ? Number(upRange[1]) : start;
    let realEnd = upRange ? Number(upRange[2]) : upRange ? null : lenHeader ? start + Number(lenHeader) - 1 : end;
    let realTotal = upRange && upRange[3] !== '*' ? Number(upRange[3]) : total ?? (upstream.status === 200 && lenHeader ? Number(lenHeader) : null);
    if (upstream.status === 200 && req.headers.range && realStart === 0 && start > 0) {
      // Upstream ignored the Range header; we cannot serve a mid-file slice from a 200 body.
      upstream.body?.cancel().catch(() => {});
      controllers.delete(controller);
      return fail(res, 502, 'range_unsupported', 'The stream source ignored the byte range request.');
    }
    if (upstream.status === 200 && realTotal == null && lenHeader) realEnd = Number(lenHeader) - 1;
    const body = upstream.body;
    if (!body) {
      controllers.delete(controller);
      return fail(res, 502, 'upstream', 'The stream source returned an empty body.');
    }
    const headers = {
      'Content-Type': stream.mimeType || 'audio/webm',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'X-Stream-Provider': STREAM_PROVIDER,
      'X-Stream-Codec': `${stream.codec || 'audio'} ${stream.bitrateKbps || ''}kbps`.trim(),
    };
    const contentLength = realEnd != null ? realEnd - realStart + 1 : lenHeader ? Number(lenHeader) : null;
    if (contentLength != null && contentLength >= 0) headers['Content-Length'] = String(contentLength);
    if (realTotal != null && realEnd != null) headers['Content-Range'] = `bytes ${realStart}-${realEnd}/${realTotal}`;
    else if (realTotal != null && realStart != null) headers['Content-Range'] = `bytes ${realStart}-${realEnd}/${realTotal}`;
    if (req.method === 'HEAD') {
      res.writeHead(206, headers);
      res.end();
      upstream.body?.cancel().catch(() => {});
      controllers.delete(controller);
      return;
    }
    res.writeHead(206, headers);
    const reader = body.getReader();
    const pump = async () => {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (aborted || res.destroyed) {
            controller.abort();
            break;
          }
          if (!res.write(value)) {
            await new Promise((resolve) => {
              res.once('drain', resolve);
              res.once('close', resolve);
            });
          }
        }
      } catch {
        /* upstream aborted mid-body */
      } finally {
        controllers.delete(controller);
        if (!res.writableEnded) res.end();
      }
    };
    void pump();
    return;
  }
  return fail(res, 502, 'network', 'Could not fetch audio from the stream source.');
}

async function handleLyrics(res, url) {
  const title = url.searchParams.get('title') || '';
  const artist = url.searchParams.get('artist') || '';
  const album = url.searchParams.get('album') || '';
  const durationSec = Number(url.searchParams.get('duration')) || 0;
  try {
    const doc = await lookupLyrics({ title, artist, album, durationSec });
    return sendJson(res, 200, { provider: 'lrclib', ...doc });
  } catch (err) {
    if (err instanceof LyricsProblem) {
      if (err.kind === 'rate_limited') {
        return fail(res, 429, 'rate_limited', 'LRCLIB asked us to slow down. Try again shortly.', { retryAfterMs: err.retryAfterMs ?? null }, { 'Retry-After': String(Math.ceil((err.retryAfterMs ?? 30000) / 1000)) });
      }
      if (err.kind === 'offline') return fail(res, 503, 'offline', 'The server cannot reach LRCLIB right now.');
      return fail(res, 502, 'unavailable', 'The lyrics service did not answer properly.');
    }
    return fail(res, 500, 'internal', 'Unexpected lyrics error.');
  }
}

// ---------------------------------------------------------------------------
// Discovery (mood radio, home feed, downloads)
// ---------------------------------------------------------------------------

async function handleDiscovery(res, fn) {
  try {
    const result = await fn();
    return sendJson(res, 200, { provider: STREAM_PROVIDER, providerLabel: STREAM_PROVIDER_LABEL, source: 'live', ...result });
  } catch (err) {
    if (err?.kind === 'rate_limited') return fail(res, 429, 'rate_limited', 'The music service is rate-limiting this server. Try again shortly.', { retryAfterMs: err.retryAfterMs ?? null });
    if (err?.kind === 'offline') return fail(res, 503, 'offline', 'The server cannot reach the music service right now.');
    return fail(res, 502, 'unavailable', 'Could not load fresh music right now. Try again shortly.');
  }
}

function audioExtension(mime) {
  const m = String(mime || '').toLowerCase();
  if (m.includes('webm')) return 'webm';
  if (m.includes('mp4') || m.includes('m4a') || m.includes('aac')) return 'm4a';
  if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
  if (m.includes('ogg')) return 'ogg';
  return 'webm';
}

function cleanFileBase(title, artist) {
  const strip = (s) =>
    String(s || '')
      .replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const t = strip(title) || 'AR Music song';
  const a = strip(artist) || 'Unknown artist';
  return `${t} - ${a}`.slice(0, 110).trim() || 'AR Music song';
}

function attachmentHeader(title, artist, mime) {
  const ext = audioExtension(mime);
  const base = cleanFileBase(title, artist);
  const ascii =
    base
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\x20-\x7E]/g, '')
      .replace(/["\\]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 110) || 'AR Music song';
  return `attachment; filename="${ascii}.${ext}"; filename*=UTF-8''${encodeURIComponent(`${base}.${ext}`)}`;
}

function codecLabel(stream) {
  const c = String(stream.codec || '').toLowerCase();
  if (c.startsWith('opus')) return 'Opus';
  if (c.startsWith('aac')) return 'AAC';
  return c ? c.toUpperCase() : 'Audio';
}

/** Stream the highest-quality audio stream as an attachment (full song file). */
async function handleDownload(req, res, url, videoId) {
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return fail(res, 404, 'not_found', 'Unknown song id.');
  const title = (url.searchParams.get('title') || '').slice(0, 160);
  const artist = (url.searchParams.get('artist') || '').slice(0, 160);

  let result = await resolveStream(videoId);
  if (!result.ok) return mapStreamError(res, result.error);
  let stream = result.stream;

  let aborted = false;
  const controllers = new Set();
  req.on('close', () => {
    aborted = true;
    for (const c of controllers) c.abort();
  });

  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    controllers.add(controller);
    const onAbort = () => controller.abort();
    req.once('close', onAbort);
    let upstream;
    try {
      upstream = await fetch(stream.url, {
        method: 'GET',
        headers: {
          'User-Agent': stream.headers?.['User-Agent'] || 'Mozilla/5.0',
          'Accept-Encoding': 'identity',
        },
        signal: controller.signal,
      });
    } catch {
      req.off('close', onAbort);
      controllers.delete(controller);
      if (aborted) return;
      if (attempt === 0) {
        forgetStream(videoId);
        await sleep(120);
        const again = await resolveStream(videoId);
        if (again.ok) {
          stream = again.stream;
          continue;
        }
        return mapStreamError(res, again.error);
      }
      return fail(res, 502, 'network', 'Could not fetch the audio for download.');
    }
    req.off('close', onAbort);

    if ((upstream.status === 403 || upstream.status === 410 || upstream.status === 404) && attempt === 0) {
      upstream.body?.cancel().catch(() => {});
      controllers.delete(controller);
      forgetStream(videoId);
      await sleep(120);
      const again = await resolveStream(videoId);
      if (again.ok) {
        stream = again.stream;
        continue;
      }
      return mapStreamError(res, again.error);
    }
    if (!upstream.ok) {
      upstream.body?.cancel().catch(() => {});
      controllers.delete(controller);
      return fail(res, 502, 'upstream', `The audio source answered ${upstream.status}.`);
    }

    const mime = stream.mimeType || (upstream.headers.get('content-type') || 'audio/webm').split(';')[0];
    const bitrate = stream.bitrateKbps || null;
    const codec = codecLabel(stream);
    const headers = {
      'Content-Type': mime,
      'Content-Disposition': attachmentHeader(title, artist, mime),
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Disposition, X-Stream-Quality, X-Stream-Bitrate, X-Stream-Codec',
      'X-Stream-Provider': STREAM_PROVIDER,
      'X-Stream-Quality': bitrate ? `High quality (${codec} ${bitrate} kbps)` : `High quality (${codec})`,
      'X-Stream-Codec': stream.codec || codec.toLowerCase(),
    };
    if (bitrate) headers['X-Stream-Bitrate'] = String(bitrate);
    // No Content-Length here: the upstream may deliver fewer bytes than the
    // advertised length (throttled range requests), so a fixed length would
    // break the browser download with ERR_CONTENT_LENGTH_MISMATCH. The
    // response streams as chunked and the client reads it as a Blob.

    if (req.method === 'HEAD') {
      res.writeHead(200, headers);
      upstream.body?.cancel().catch(() => {});
      controllers.delete(controller);
      res.end();
      return;
    }

    res.writeHead(200, headers);
    const reader = upstream.body?.getReader();
    if (!reader) {
      controllers.delete(controller);
      res.end();
      return;
    }
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (aborted || res.destroyed) {
          controller.abort();
          break;
        }
        if (!res.write(value)) {
          await new Promise((resolve) => {
            res.once('drain', resolve);
            res.once('close', resolve);
          });
        }
      }
    } catch {
      /* client left or upstream aborted mid-file */
    } finally {
      controllers.delete(controller);
      if (!res.writableEnded) res.end();
    }
    return;
  }
  return fail(res, 502, 'network', 'Could not fetch the audio for download.');
}

// ---------------------------------------------------------------------------
// Static production build (dist/) + SPA fallback
// ---------------------------------------------------------------------------

function serveStatic(req, res, pathname) {
  if (!SERVE_STATIC) return false;
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  if (rel.includes('\0')) return false;
  let file = path.join(DIST, path.normalize(rel));
  if (!file.startsWith(DIST)) return false;
  let stat = null;
  try {
    stat = fs.statSync(file);
  } catch {
    stat = null;
  }
  if (!stat || stat.isDirectory()) {
    // SPA fallback for extension-less routes; missing files with extensions stay 404.
    if (path.extname(pathname)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return true;
    }
    file = path.join(DIST, 'index.html');
    try {
      stat = fs.statSync(file);
    } catch {
      return false;
    }
  }
  const ext = path.extname(file).toLowerCase();
  const isHashed = file.includes(`${path.sep}assets${path.sep}`);
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': isHashed ? 'public, max-age=31536000, immutable' : ext === '.html' || file.endsWith('sw.js') ? 'no-cache' : 'public, max-age=3600',
  };
  if (ext === '.webmanifest') headers['Content-Type'] = MIME['.webmanifest'];
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
  return true;
}

// ---------------------------------------------------------------------------
// HTTP server
// ---------------------------------------------------------------------------

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  let url;
  try {
    url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  } catch {
    return fail(res, 400, 'bad_request', 'Malformed URL.');
  }
  const pathname = url.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
      'Access-Control-Allow-Headers': 'Range, Content-Type',
      'Access-Control-Max-Age': '86400',
    });
    return res.end();
  }

  try {
    if (pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        service: 'ar-music-backend',
        version: VERSION,
        sources: ['AR Stream (catalogue + streaming)', 'LRCLIB (lyrics)'],
        upstream: 'AR Music streaming backend (Node)',
        time: Date.now(),
      });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'method_not_allowed', 'Only GET is supported.');

    if (pathname === '/api/search') return await handleSearch(res, url);
    if (pathname === '/api/charts') return await handleBrowse(res, () => getCharts(url.searchParams.get('country')));
    if (pathname === '/api/home') return await handleBrowse(res, () => getHome());
    if (pathname === '/api/new-releases') return await handleBrowse(res, () => getNewReleases());
    const playlistMatch = /^\/api\/playlist\/([^/]+)$/.exec(pathname);
    if (playlistMatch) return await handleBrowse(res, () => getCollection(decodeURIComponent(playlistMatch[1]), { playlist: true }));
    const albumMatch = /^\/api\/album\/([^/]+)$/.exec(pathname);
    if (albumMatch) return await handleBrowse(res, () => getCollection(decodeURIComponent(albumMatch[1])));
    const artistMatch = /^\/api\/artist\/([^/]+)$/.exec(pathname);
    if (artistMatch) return await handleBrowse(res, () => getArtist(decodeURIComponent(artistMatch[1])));
    if (pathname === '/api/suggest') return await handleSuggest(res, url);
    if (pathname === '/api/lyrics') return await handleLyrics(res, url);
    if (pathname === '/api/radio') {
      return await handleDiscovery(res, () =>
        getRadioTracks(String(url.searchParams.get('mood') || 'normal'), {
          limit: Number(url.searchParams.get('limit')) || 20,
          exclude: url.searchParams.get('exclude') || '',
        }),
      );
    }
    if (pathname === '/api/recommendations') {
      return await handleDiscovery(res, () =>
        getRecommendations({
          moods: url.searchParams.get('moods') || '',
          artists: url.searchParams.get('artists') || '',
          exclude: url.searchParams.get('exclude') || '',
          limit: Number(url.searchParams.get('limit')) || 16,
        }),
      );
    }
    if (pathname === '/api/latest') {
      return await handleDiscovery(res, () => getLatestSongs(Number(url.searchParams.get('limit')) || 12));
    }
    if (pathname === '/api/trending') {
      return await handleDiscovery(res, () => getTrendingSongs(Number(url.searchParams.get('limit')) || 12));
    }
    const downloadMatch = /^\/api\/download\/([^/]+)$/.exec(pathname);
    if (downloadMatch) return await handleDownload(req, res, url, decodeURIComponent(downloadMatch[1]));
    const streamMatch = /^\/api\/stream\/([^/]+)$/.exec(pathname);
    if (streamMatch) return await handleStream(res, decodeURIComponent(streamMatch[1]));
    const audioMatch = /^\/api\/audio\/([^/]+)$/.exec(pathname);
    if (audioMatch) return await handleAudio(req, res, url, decodeURIComponent(audioMatch[1]));

    if (pathname.startsWith('/api/')) return fail(res, 404, 'not_found', 'Unknown API route.');
    if (serveStatic(req, res, pathname)) return;
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: { code: 'not_found', message: 'Not found. Run `npm run dev` for the Vite dev server, or `npm run build` before `npm start`.' } }));
  } catch (err) {
    console.error('[api] unhandled error', err);
    if (!res.headersSent) fail(res, 500, 'internal', 'Unexpected server error.');
    else res.destroy();
  } finally {
    if (pathname.startsWith('/api/') && pathname !== '/api/health') {
      const elapsed = Date.now() - started;
      if (process.env.API_LOG !== '0') console.log(`[api] ${req.method} ${pathname}${url.search} → ${res.statusCode} (${elapsed}ms)`);
    }
  }
});

export { server };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  server.listen(PORT, HOST, () => {
    console.log(`\n  AR MUSIC · streaming backend listening on http://localhost:${PORT}`);
    console.log(`  • API:  /api/health · /api/search · /api/radio · /api/recommendations · /api/stream/:id · /api/download/:id · /api/lyrics`);
    const hasDist = fs.existsSync(path.join(DIST, 'index.html'));
    console.log(SERVE_STATIC && hasDist ? `  • App:  http://localhost:${PORT}/ (serving ./dist)\n` : `  • App:  run \`npm run dev\` (Vite proxies /api here)\n`);
  });
}

server.on('clientError', (err, socket) => {
  socket?.destroy?.();
});
