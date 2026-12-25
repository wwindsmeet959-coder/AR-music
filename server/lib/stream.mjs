/**
 * AETHER streaming adapter — core resolution logic.
 *
 * Ported to Node/ESM from the AETHER 3.1.1 YouTube stream resolver
 * (stream source provided by the user in AETHER-streaming-source.zip):
 *   sources/youtube/.../YouTubeStreamResolver.kt  +  docs/STREAMING.md
 *
 * The resolver asks YouTube's own client apps (VISIONOS → IOS → ANDROID_VR)
 * via InnerTube for a guest stream, ranks the adaptive audio formats
 * (Opus first, higher bitrate first, DRC copies excluded), and only accepts a
 * stream once BOTH its first and last bytes have been served. Expired or
 * refused streams are forgotten so the next resolve walks to another app.
 */

const API = 'https://www.youtube.com/youtubei/v1';
const VISITOR_TTL_MS = 6 * 60 * 60 * 1000;
const EXPIRY_MARGIN_MS = 60 * 1000;
const REFUSED_MS = 10 * 60 * 1000;

/** PODIUM / AETHER player identities, in the order measured to serve. */
const APPS = [
  {
    name: 'VISIONOS',
    id: 101,
    version: '1.02',
    userAgent: 'com.google.visionos.youtube/1.02(RealityDevice14,1; U; CPU visionOS 25_6_0 like Mac OS X; US)',
    device: { deviceMake: 'Apple', deviceModel: 'RealityDevice14,1', osName: 'visionOS', osVersion: '25.6.0.23O471' },
  },
  {
    name: 'IOS',
    id: 5,
    version: '21.03.2',
    userAgent: 'com.google.ios.youtube/21.03.2(iPhone16,2; U; CPU iOS 18_7_2 like Mac OS X; US)',
    device: { deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.7.2.22H124' },
  },
  {
    name: 'ANDROID_VR',
    id: 28,
    version: '1.65.10',
    userAgent: 'com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    device: { deviceMake: 'Oculus', deviceModel: 'Quest 3', androidSdkVersion: 32, osName: 'Android', osVersion: '12L' },
  },
];

const visitors = new Map(); // appName -> { visitor, at }
const resolved = new Map(); // `${videoId}|${efficient}` -> stream
const servedVia = new Map(); // `${videoId}|${efficient}` -> `${app}:${itag}`
const refused = new Map(); // videoId -> { set, at }
let lastServed = null;

/** Extract a long query parameter from a URL string (AETHER's queryLong). */
function queryLong(url, name) {
  const q = url.split('?')[1];
  if (!q) return null;
  for (const part of q.split('&')) {
    if (part.startsWith(name + '=')) {
      const v = Number(part.slice(name.length + 1));
      return Number.isFinite(v) ? v : null;
    }
  }
  return null;
}

function errorResult(type, extra = {}) {
  return { ok: false, error: { type, ...extra } };
}

function clientContext(app, visitor, region) {
  return {
    clientName: app.name,
    clientVersion: app.version,
    ...app.device,
    hl: 'en',
    gl: /^[A-Za-z]{2}$/.test(region) ? region.toUpperCase() : 'US',
    ...(visitor ? { visitorData: visitor } : {}),
  };
}

function appHeaders(app, visitor) {
  const h = {
    'Content-Type': 'application/json',
    'User-Agent': app.userAgent,
    'X-Youtube-Client-Name': String(app.id),
    'X-Youtube-Client-Version': app.version,
  };
  if (visitor) h['X-Goog-Visitor-Id'] = visitor;
  return h;
}

async function visitorFor(app) {
  const cached = visitors.get(app.name);
  if (cached && Date.now() - cached.at < VISITOR_TTL_MS) return cached.visitor;
  try {
    const res = await fetch(`${API}/visitor_id?prettyPrint=false`, {
      method: 'POST',
      headers: appHeaders(app, null),
      body: JSON.stringify({ context: { client: clientContext(app, null, 'US') } }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const visitor = json?.responseContext?.visitorData;
    if (!visitor) return null;
    visitors.set(app.name, { visitor, at: Date.now() });
    return visitor;
  } catch {
    return null;
  }
}

async function probeRange(url, userAgent, range) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': userAgent, Range: `bytes=${range}` }, signal: ctrl.signal });
    if (!res.ok) return false;
    // Read at most the first two bytes of the probe, then drop the body.
    const reader = res.body?.getReader();
    if (reader) {
      await reader.read().catch(() => undefined);
      await reader.cancel().catch(() => undefined);
    }
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Both ends of the stream must answer (AETHER's both-ends verification). */
async function serves(url, userAgent, length) {
  const head = probeRange(url, userAgent, '0-');
  const tail = length != null && length > 2 ? probeRange(url, userAgent, `${length - 2}-${length - 1}`) : Promise.resolve(true);
  const [h, t] = await Promise.all([head, tail]);
  return h && t;
}

function playableStream(format, app, videoId) {
  const url = format.url;
  const mime = String(format.mimeType || '');
  const length = format.contentLength != null ? Number(format.contentLength) : queryLong(url, 'clen');
  const expire = queryLong(url, 'expire');
  const codecName = mime.includes('opus') ? 'opus' : mime.includes('mp4') ? (mime.includes('mp4a.40.5') ? 'aac-he' : 'aac') : undefined;
  return {
    videoId,
    url,
    headers: { 'User-Agent': app.userAgent },
    mimeType: mime.split(';')[0],
    codec: codecName,
    bitrateKbps: format.bitrate != null ? Math.round(Number(format.bitrate) / 1000) : undefined,
    sampleRateHz: format.audioSampleRate != null ? Number(format.audioSampleRate) : undefined,
    contentLength: Number.isFinite(length) ? length : undefined,
    expiresAtMs: expire ? expire * 1000 : undefined,
    itag: format.itag != null ? Number(format.itag) : undefined,
    cacheKey: `ytm:${videoId}:${format.itag}`,
    servedVia: `${app.name}:${format.itag}`,
  };
}

async function tryApp(app, videoId, efficient, region) {
  const visitor = await visitorFor(app);
  const body = {
    context: {
      client: clientContext(app, visitor, region),
      user: { lockedSafetyMode: false },
    },
    videoId,
    contentCheckOk: true,
    racyCheckOk: true,
    playbackContext: { contentPlaybackContext: { html5Preference: 'HTML5_PREF_WANTS' } },
  };
  let res;
  try {
    res = await fetch(`${API}/player?prettyPrint=false`, {
      method: 'POST',
      headers: appHeaders(app, visitor),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
  } catch (err) {
    const code = err?.cause?.code || err?.code;
    if (code === 'ENOTFOUND') return errorResult('offline');
    return errorResult('network', { message: String(err?.message || err) });
  }
  if (res.status === 429) {
    const retry = Number(res.headers.get('retry-after'));
    return errorResult('rate_limited', { retryAfterMs: Number.isFinite(retry) ? retry * 1000 : undefined });
  }
  if (!res.ok) return errorResult('server', { status: res.status });
  let json;
  try {
    json = await res.json();
  } catch {
    return errorResult('server');
  }
  const status = json?.playabilityStatus?.status;
  if (status === 'ERROR') return errorResult('not_found', { what: 'song' });
  if (status !== 'OK') return errorResult('not_playable', { reason: json?.playabilityStatus?.reason || status || 'unplayable' });
  const returnedId = json?.videoDetails?.videoId;
  if (returnedId && returnedId !== videoId) return errorResult('not_playable', { reason: 'another video' });

  const formats = (json?.streamingData?.adaptiveFormats || [])
    .filter((f) => typeof f?.mimeType === 'string' && f.mimeType.startsWith('audio/') && f.url)
    .filter((f) => f.isDrc !== true && !(typeof f.xtags === 'string' && f.xtags.toLowerCase().includes('drc')));
  if (!formats.length) return errorResult('not_playable', { reason: 'no audio' });

  let ranked;
  if (efficient) {
    const asc = [...formats].sort((a, b) => (a.bitrate ?? Infinity) - (b.bitrate ?? Infinity));
    ranked = asc.filter((f) => (f.bitrate ?? 0) >= 60000);
    if (!ranked.length) ranked = asc;
  } else {
    ranked = [...formats].sort((a, b) => {
      const ao = a.mimeType.includes('opus') ? 1 : 0;
      const bo = b.mimeType.includes('opus') ? 1 : 0;
      if (ao !== bo) return bo - ao;
      return (b.bitrate ?? 0) - (a.bitrate ?? 0);
    });
  }

  const refusedSet = refused.get(videoId);
  const failed = refusedSet && Date.now() - refusedSet.at < REFUSED_MS ? refusedSet.set : new Set();
  for (const format of ranked.filter((f) => !failed.has(`${app.name}:${f.itag}`)).slice(0, 2)) {
    const length = format.contentLength != null ? Number(format.contentLength) : queryLong(format.url, 'clen');
    if (await serves(format.url, app.userAgent, length)) {
      return { ok: true, stream: playableStream(format, app, videoId) };
    }
  }
  return errorResult('not_playable', { reason: 'refused' });
}

/** Resolve a YouTube video id to a playable audio stream. Never throws on service failures. */
export async function resolveStream(videoId, { efficient = false, region = process.env.AETHER_REGION || 'US' } = {}) {
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return errorResult('not_found', { what: 'song' });
  const key = `${videoId}|${efficient}`;
  const hit = resolved.get(key);
  if (hit && ((hit.expiresAtMs ?? Infinity) - Date.now() > EXPIRY_MARGIN_MS)) return { ok: true, stream: hit };

  const order = [...APPS].sort((a, b) => (a.name === lastServed ? -1 : 0) - (b.name === lastServed ? -1 : 0));
  let verdict = errorResult('not_playable', { reason: null });
  for (const app of order) {
    const outcome = await tryApp(app, videoId, efficient, region);
    if (outcome.ok) {
      lastServed = app.name;
      resolved.set(key, outcome.stream);
      servedVia.set(key, outcome.stream.servedVia);
      return outcome;
    }
    if (outcome.error.type === 'not_found') return outcome;
    if (outcome.error.type === 'rate_limited') return outcome;
    if (outcome.error.type === 'offline') return outcome;
    verdict = outcome;
  }
  return verdict;
}

/** Retire the app/format that served a refused stream so the next walk picks another. */
export function forgetStream(videoId) {
  for (const key of [...resolved.keys()]) {
    if (key === videoId || key.startsWith(`${videoId}|`)) resolved.delete(key);
  }
  const failed = new Set();
  for (const [key, via] of [...servedVia.entries()]) {
    if (key.startsWith(`${videoId}|`)) {
      failed.add(via);
      servedVia.delete(key);
    }
  }
  if (failed.size) {
    const earlier = refused.get(videoId);
    const prev = earlier && Date.now() - earlier.at < REFUSED_MS ? earlier.set : new Set();
    refused.set(videoId, { set: new Set([...prev, ...failed]), at: Date.now() });
  }
}

/** Bytes per upstream range request (AETHER's ChunkedDataSource limits). */
export function rangeBytesFor(stream) {
  try {
    const c = new URL(stream.url).searchParams.get('c');
    if (c && (c === 'ANDROID_VR' || c.startsWith('TVHTML5_SIMPLY'))) return 1024 * 1024;
  } catch {
    /* ignore */
  }
  return 2 * 1024 * 1024;
}

export const STREAM_APPS = APPS.map((a) => a.name);
