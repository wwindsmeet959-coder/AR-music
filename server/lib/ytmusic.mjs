/**
 * YouTube Music catalogue adapter (WEB_REMIX InnerTube), ported from AETHER's
 * `ytmusic/YouTubeMusicClient.kt` + `YouTubeMusicParser.kt`.
 *
 * Reads the music.youtube.com page once for its client version, guest visitor
 * id and visitor country — exactly like the page itself does — then calls
 * `search` and `music/get_search_suggestions` with that configuration. No
 * cookies and no account are ever used.
 */

const ORIGIN = 'https://music.youtube.com';
const API = `${ORIGIN}/youtubei/v1/`;
const CLIENT_NAME = 'WEB_REMIX';
const CLIENT_ID = '67';
const FALLBACK_CLIENT_VERSION = '1.20261031.09.00';
const CONFIG_TTL_MS = 6 * 60 * 60 * 1000;
const CONFIG_RETRY_MS = 5 * 60 * 1000;
const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/** InnerTube search filter: songs only. */
const PARAM_SONGS = 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D';

let config = null;
let refusedLanguage = null;
let refusedRegion = null;

function cleanRegion(r) {
  return /^[A-Za-z]{2}$/.test(r || '') ? r.toUpperCase() : '';
}

async function loadConfig() {
  try {
    const res = await fetch(`${ORIGIN}/`, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const version = /"INNERTUBE_CLIENT_VERSION"\s*:\s*"([0-9][0-9.]{4,40})"/.exec(html)?.[1];
    if (!version) return null;
    const visitor = /"VISITOR_DATA"\s*:\s*"([A-Za-z0-9%_=\-]{8,2000})"/.exec(html)?.[1] || null;
    const region = cleanRegion(/"INNERTUBE_CONTEXT_GL"\s*:\s*"([A-Za-z]{2})"/.exec(html)?.[1]);
    return { version, visitor, region, loadedAt: Date.now() };
  } catch {
    return null;
  }
}

async function pageConfig() {
  if (config && Date.now() - config.loadedAt < CONFIG_TTL_MS) return config;
  const loaded = await loadConfig();
  config = loaded || { version: FALLBACK_CLIENT_VERSION, visitor: null, region: '', loadedAt: Date.now() - CONFIG_TTL_MS + CONFIG_RETRY_MS };
  return config;
}

function languageOf(cfg) {
  const hl = (process.env.AETHER_LANG || 'en').trim();
  if (!hl || hl === refusedLanguage) return 'en';
  return hl;
}

function regionOf(cfg) {
  const preferred = cfg.region || cleanRegion(process.env.AETHER_REGION || '') || 'US';
  if (preferred === refusedRegion) return 'US';
  return preferred;
}

async function attempt(endpoint, fields, hl, gl) {
  const cfg = await pageConfig();
  const client = { clientName: CLIENT_NAME, clientVersion: cfg.version, hl, gl };
  if (cfg.visitor) client.visitorData = cfg.visitor;
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'Accept-Language': hl,
    'User-Agent': UA,
    Origin: ORIGIN,
    'X-Origin': ORIGIN,
    Referer: `${ORIGIN}/`,
    'X-Youtube-Client-Name': CLIENT_ID,
    'X-Youtube-Client-Version': cfg.version,
  };
  if (cfg.visitor) headers['X-Goog-Visitor-Id'] = cfg.visitor;
  let res;
  try {
    res = await fetch(`${API}${endpoint}?prettyPrint=false`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ context: { client, user: {} }, ...fields }),
      signal: AbortSignal.timeout(10000),
    });
  } catch (err) {
    const code = err?.cause?.code || err?.code;
    const e = new Error(code === 'ENOTFOUND' ? 'offline' : 'network');
    e.kind = code === 'ENOTFOUND' ? 'offline' : 'network';
    throw e;
  }
  if (res.status === 400) return { stale: true };
  if (res.status === 429) {
    const retry = Number(res.headers.get('retry-after'));
    const e = new Error('rate_limited');
    e.kind = 'rate_limited';
    e.retryAfterMs = Number.isFinite(retry) ? retry * 1000 : undefined;
    throw e;
  }
  if (!res.ok) {
    const e = new Error(`The music service answered ${res.status}`);
    e.kind = 'server';
    e.status = res.status;
    throw e;
  }
  try {
    return { json: await res.json() };
  } catch {
    const e = new Error('The music service returned an unreadable answer.');
    e.kind = 'server';
    throw e;
  }
}

/** Mirrors AETHER's call(): refresh on a stale client, and learn refused language/country. */
async function call(endpoint, fields) {
  let cfg = await pageConfig();
  let r = await attempt(endpoint, fields, languageOf(cfg), regionOf(cfg));
  if (!r.stale) return r.json;
  config = null;
  cfg = await pageConfig();
  let hl = languageOf(cfg);
  let gl = regionOf(cfg);
  r = await attempt(endpoint, fields, hl, gl);
  if (!r.stale) return r.json;
  if (hl !== 'en') {
    const alt = await attempt(endpoint, fields, 'en', gl);
    if (!alt.stale) {
      refusedLanguage = (process.env.AETHER_LANG || '').trim() || null;
      return alt.json;
    }
    hl = 'en';
  }
  if (gl !== 'US') {
    const alt = await attempt(endpoint, fields, hl, 'US');
    if (!alt.stale) {
      refusedRegion = regionOf(cfg);
      return alt.json;
    }
  }
  const e = new Error('The music service refused the request.');
  e.kind = 'server';
  throw e;
}

function collect(obj, key, out) {
  if (!obj || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    for (const item of obj) collect(item, key, out);
    return;
  }
  if (obj[key]) out.push(obj[key]);
  for (const k in obj) collect(obj[k], key, out);
}

function walk(obj, visit, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 40) return;
  visit(obj);
  if (Array.isArray(obj)) {
    for (const item of obj) walk(item, visit, depth + 1);
    return;
  }
  for (const k in obj) walk(obj[k], visit, depth + 1);
}

function parseClock(text) {
  const m = /^\s*(\d+):(\d{2})(?::(\d{2}))?\s*$/.exec(text || '');
  if (!m) return 0;
  return m[3] ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : Number(m[1]) * 60 + Number(m[2]);
}

/** Split "A, B & C" style artist credits into individual names. */
export function splitArtists(text) {
  const cleaned = String(text || '')
    .replace(/\s+feat\.?\s+/gi, ', ')
    .replace(/\s+ft\.?\s+/gi, ', ');
  const parts = cleaned
    .split(/\s*,\s*|\s+&\s+|\s+x\s+|\s+with\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length ? parts : ['Unknown artist'];
}

function pickThumb(renderer) {
  const lists = [];
  walk(renderer?.thumbnail, (o) => {
    if (Array.isArray(o?.thumbnails)) lists.push(...o.thumbnails);
  });
  const withUrl = lists.filter((t) => typeof t?.url === 'string');
  if (!withUrl.length) return undefined;
  withUrl.sort((a, b) => (b.width || 0) - (a.width || 0));
  // The page hands out small thumbnails (w60 / w120); ask the CDN for a crisp 544px copy.
  return withUrl[0].url.replace(/=w\d+-h\d+/, '=w544-h544');
}

function normalizeItem(renderer) {
  const cols = renderer?.flexColumns || [];
  const runsOf = (col) => col?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
  const title = runsOf(cols[0]).map((r) => r?.text || '').join('').trim();
  const metaRuns = runsOf(cols[1]);
  const videoId =
    renderer?.playlistItemData?.videoId ||
    runsOf(cols[0])[0]?.navigationEndpoint?.watchEndpoint?.videoId ||
    metaRuns.find((r) => r?.navigationEndpoint?.watchEndpoint?.videoId)?.navigationEndpoint?.watchEndpoint?.videoId;
  if (!title || !videoId) return null;

  // Split the metadata column on " • " separator runs.
  const segments = [''];
  for (const run of metaRuns) {
    const t = run?.text || '';
    if (t.trim() === '•') segments.push('');
    else segments[segments.length - 1] += t;
  }
  const seg = segments.map((s) => s.trim()).filter(Boolean);
  const artistsText = seg[0] || 'Unknown artist';
  let albumTitle = 'Single';
  let durationSec = 0;
  for (let i = 1; i < seg.length; i++) {
    if (/^\d+:\d{2}(:\d{2})?$/.test(seg[i])) durationSec = parseClock(seg[i]);
    else if (!albumTitle || albumTitle === 'Single') albumTitle = seg[i];
  }
  const third = runsOf(cols[2]).map((r) => r?.text || '').join('').trim();
  const plays = /plays?$/.test(third) ? third : undefined;
  let badge;
  for (const b of renderer?.badges || []) {
    if (b?.musicInlineBadgeRenderer?.icon?.iconType === 'MUSIC_EXPLICIT_BADGE') badge = 'explicit';
  }
  return {
    videoId,
    title,
    artists: splitArtists(artistsText),
    artistLine: artistsText,
    albumTitle,
    durationSec,
    artworkUrl: pickThumb(renderer),
    plays,
    explicit: badge === 'explicit',
  };
}

/** Search the live catalogue for songs. */
export async function searchSongs(query, { limit = 20 } = {}) {
  const q = String(query || '').trim().slice(0, 160);
  if (!q) return { tracks: [], query: '' };
  const json = await call('search', { query: q, params: PARAM_SONGS });
  const renderers = [];
  walk(json, (o) => {
    if (o.musicResponsiveListItemRenderer) renderers.push(o.musicResponsiveListItemRenderer);
  });
  const seen = new Set();
  const tracks = [];
  for (const r of renderers) {
    const item = normalizeItem(r);
    if (!item || seen.has(item.videoId)) continue;
    seen.add(item.videoId);
    tracks.push(item);
    if (tracks.length >= Math.max(1, Math.min(40, limit))) break;
  }
  return { tracks, query: q, filter: 'songs' };
}

/** Search suggestions (music/get_search_suggestions). */
export async function searchSuggestions(input) {
  const q = String(input || '').trim().slice(0, 120);
  if (!q) return [];
  const json = await call('music/get_search_suggestions', { input: q });
  const out = [];
  walk(json, (o) => {
    const runs = o?.searchSuggestionRenderer?.suggestion?.runs;
    if (Array.isArray(runs)) {
      const text = runs.map((r) => r?.text || '').join('').trim();
      if (text && !out.includes(text)) out.push(text);
    }
  });
  return out.slice(0, 8);
}


// ---------------------------------------------------------------------------
// Browse pages (home, charts, new releases, albums, playlists, artists)
// Generic renderer extraction ported from AETHER's YouTubeMusicParser:
// shelves come from sectionListRenderer blocks; songs from
// musicResponsiveListItemRenderer rows; albums/playlists/artists from
// musicTwoRowItemRenderer cards. Results are cached for 15 minutes.
// ---------------------------------------------------------------------------

const BROWSE_TTL_MS = 15 * 60 * 1000;
const browseCache = new Map();
const TYPE_LABELS = new Set(['Song', 'Video', 'Album', 'Single', 'EP', 'Playlist', 'Artist', 'Profile', 'Podcast', 'Episode']);

function runsText(runs) {
  return (runs || []).map((r) => r?.text || '').join('');
}

function navBrowseId(run) {
  return run?.navigationEndpoint?.browseEndpoint?.browseId || null;
}

function splitSegments(runs) {
  const segments = [''];
  for (const run of runs || []) {
    const t = run?.text || '';
    if (t.trim() === '•' || t.trim() === '·') segments.push('');
    else segments[segments.length - 1] += t;
  }
  return segments.map((s) => s.trim()).filter(Boolean);
}

function isArtistBrowseId(id) {
  return Boolean(id) && !id.startsWith('MPRE') && !id.startsWith('VL') && !id.startsWith('OLAK') && !id.startsWith('FEmusic');
}

function refsFromRuns(runs) {
  const artists = [];
  let album = null;
  const seen = new Set();
  for (const run of runs || []) {
    const bid = navBrowseId(run);
    const text = (run?.text || '').trim();
    if (!bid || !text || text === '•' || text === '·') continue;
    if (bid.startsWith('MPRE')) {
      if (!album) album = { id: bid, title: text };
    } else if (isArtistBrowseId(bid) && !seen.has(bid)) {
      seen.add(bid);
      artists.push({ id: bid, name: text });
    }
  }
  return { artists, album };
}

function explicitOf(renderer) {
  for (const b of renderer?.badges || []) {
    if (b?.musicInlineBadgeRenderer?.icon?.iconType === 'MUSIC_EXPLICIT_BADGE') return true;
  }
  return false;
}

function parseBrowseSong(r) {
  const cols = r?.flexColumns || [];
  const colRuns = (i) => cols[i]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
  const title = runsText(colRuns(0)).trim();
  const videoId =
    r?.playlistItemData?.videoId ||
    r?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId ||
    colRuns(0).find((x) => x?.navigationEndpoint?.watchEndpoint?.videoId)?.navigationEndpoint?.watchEndpoint?.videoId ||
    colRuns(1).find((x) => x?.navigationEndpoint?.watchEndpoint?.videoId)?.navigationEndpoint?.watchEndpoint?.videoId;
  if (!title || !videoId) return null;
  const detailRuns = [...colRuns(1), ...colRuns(2)];
  const { artists: artistRefs, album: albumRef } = refsFromRuns(detailRuns);
  const segments = splitSegments(colRuns(1));
  const label = TYPE_LABELS.has(segments[0]) ? segments[0] : null;
  const rest = label ? segments.slice(1) : segments;
  let durationSec = 0;
  for (const c of r?.fixedColumns || []) {
    const t = c?.musicResponsiveListItemFixedColumnRenderer?.text?.runs?.map((x) => x?.text || '').join('').trim();
    if (t && /^\d+:\d{2}(:\d{2})?$/.test(t)) { durationSec = parseClock(t); break; }
  }
  const playsSeg = rest.find((s) => /plays?$/.test(s));
  const clockSeg = rest.find((s) => /^\d+:\d{2}(:\d{2})?$/.test(s));
  if (!durationSec && clockSeg) durationSec = parseClock(clockSeg);
  const albumTitle =
    albumRef?.title ||
    rest.find((s) => s !== clockSeg && s !== playsSeg && !/^\d{4}$/.test(s)) ||
    'Single';
  const artistLine = artistRefs.length ? artistRefs.map((a) => a.name).join(', ') : rest[0] && rest[0] !== albumTitle ? rest[0] : 'Unknown artist';
  return {
    kind: 'song',
    videoId,
    title,
    artists: artistRefs.length ? artistRefs.map((a) => a.name) : splitArtists(artistLine),
    artistIds: artistRefs.map((a) => a.id),
    artistLine,
    albumTitle,
    albumBrowseId: albumRef?.id || null,
    durationSec,
    artworkUrl: pickThumb(r),
    plays: playsSeg,
    explicit: explicitOf(r),
    label,
  };
}

function parseBrowseCard(r) {
  const title = runsText(r?.title?.runs).trim();
  const nav = r?.navigationEndpoint || r?.title?.runs?.find((x) => x?.navigationEndpoint)?.navigationEndpoint;
  const browseId = nav?.browseEndpoint?.browseId || null;
  if (!title || !browseId || browseId.startsWith('FEmusic')) return null;
  const subRuns = r?.subtitle?.runs || [];
  const { artists: artistRefs } = refsFromRuns(subRuns);
  const segments = splitSegments(subRuns);
  const label = TYPE_LABELS.has(segments[0]) ? segments[0] : null;
  const rest = label ? segments.slice(1) : segments;
  const yearSeg = rest.find((s) => /^\d{4}$/.test(s));
  const year = yearSeg ? Number(yearSeg) : null;
  let kind = null;
  if (browseId.startsWith('MPRE')) kind = 'album';
  else if (browseId.startsWith('VL') || browseId.startsWith('OLAK')) kind = 'playlist';
  else if (browseId.startsWith('UC')) kind = 'artist';
  else if (label === 'Album' || label === 'Single' || label === 'EP') kind = 'album';
  else if (label === 'Playlist') kind = 'playlist';
  else if (label === 'Artist' || label === 'Profile') kind = 'artist';
  if (!kind) return null;
  const artistLine = artistRefs.length
    ? artistRefs.map((a) => a.name).join(', ')
    : rest.filter((s) => s !== yearSeg).join(' • ') || 'Unknown artist';
  return {
    kind,
    browseId,
    title,
    label: label || (kind === 'album' ? 'Album' : kind === 'playlist' ? 'Playlist' : 'Artist'),
    artistLine,
    artists: artistRefs.map((a) => a.name),
    artistIds: artistRefs.map((a) => a.id),
    year,
    artworkUrl: pickThumb({ thumbnail: r?.thumbnailRenderer }),
    explicit: explicitOf(r),
  };
}

function extractBrowseItems(root) {
  const songs = [];
  const cards = [];
  const seenSongs = new Set();
  const seenCards = new Set();
  walk(root, (o) => {
    if (o?.musicResponsiveListItemRenderer) {
      const s = parseBrowseSong(o.musicResponsiveListItemRenderer);
      if (s && !seenSongs.has(s.videoId)) { seenSongs.add(s.videoId); songs.push(s); }
    }
    if (o?.musicTwoRowItemRenderer) {
      const c = parseBrowseCard(o.musicTwoRowItemRenderer);
      if (c && !seenCards.has(`${c.kind}:${c.browseId}`)) { seenCards.add(`${c.kind}:${c.browseId}`); cards.push(c); }
    }
  });
  // Keep document order roughly: walk is depth-first over object keys, which
  // follows contents[] order for these pages.
  return { songs, cards };
}

function shelfTitle(block) {
  const fromRuns = (obj) => runsText(obj?.runs).trim();
  return (
    fromRuns(block?.musicCarouselShelfRenderer?.header?.title) ||
    fromRuns(block?.musicShelfRenderer?.title) ||
    fromRuns(block?.gridRenderer?.header?.gridHeaderRenderer?.title) ||
    ''
  );
}

function extractShelves(json) {
  const sections = [];
  walk(json, (o) => {
    if (o?.sectionListRenderer && Array.isArray(o.sectionListRenderer.contents)) sections.push(o.sectionListRenderer);
  });
  const shelves = [];
  const seenSections = new Set();
  for (const section of sections) {
    if (seenSections.has(section)) continue;
    seenSections.add(section);
    for (const block of section.contents || []) {
      const { songs, cards } = extractBrowseItems(block);
      const items = mergeShelfItems(songs, cards);
      if (items.length) shelves.push({ title: shelfTitle(block), items });
    }
  }
  if (!shelves.length) {
    const { songs, cards } = extractBrowseItems(json);
    const items = mergeShelfItems(songs, cards);
    if (items.length) shelves.push({ title: '', items });
  }
  return shelves;
}

function mergeShelfItems(songs, cards) {
  // Document order between the two renderer kinds is not recoverable from two
  // walks; shelves are homogeneous in practice (all songs or all cards), so
  // songs-first is safe for the pages we consume.
  return [...songs, ...cards];
}

function findRenderer(json, key) {
  let found = null;
  walk(json, (o) => {
    if (!found && o?.[key]) found = o[key];
  });
  return found;
}

function headerInfo(json) {
  const hdr = findRenderer(json, 'musicResponsiveHeaderRenderer') || findRenderer(json, 'musicDetailHeaderRenderer');
  if (!hdr) return null;
  const title = runsText(hdr?.title?.runs).trim();
  const subRuns = hdr?.subtitle?.runs || [];
  const { artists } = refsFromRuns(subRuns);
  const segments = splitSegments(subRuns);
  const yearSeg = segments.find((s) => /^\d{4}$/.test(s));
  return {
    title,
    subtitle: runsText(subRuns).trim(),
    artistLine: artists.length ? artists.map((a) => a.name).join(', ') : segments.filter((s) => s !== yearSeg).join(' • '),
    artists: artists.map((a) => a.name),
    artistIds: artists.map((a) => a.id),
    year: yearSeg ? Number(yearSeg) : null,
    artworkUrl: pickThumb(hdr),
  };
}

async function browseCached(key, fields) {
  const hit = browseCache.get(key);
  if (hit && Date.now() - hit.at < BROWSE_TTL_MS) return hit.value;
  const json = await call('browse', fields);
  if (browseCache.size > 220) {
    for (const [k, v] of [...browseCache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 60)) browseCache.delete(k);
  }
  browseCache.set(key, { at: Date.now(), value: json });
  return json;
}

/** Generic browse page as shelves of songs/cards. */
export async function getBrowseShelves(browseId, { country } = {}) {
  const fields = { browseId };
  if (country && /^[A-Za-z]{2}$/.test(country)) fields.formData = { selectedValues: [country.toUpperCase()] };
  const json = await browseCached(`${browseId}|${country || ''}`, fields);
  return { browseId, shelves: extractShelves(json) };
}

/** Charts page (playlists per chart + top artists). Defaults to the listener's region. */
export async function getCharts(country) {
  const code = country && /^[A-Za-z]{2}$/.test(country) ? country.toUpperCase() : null;
  const fields = { browseId: 'FEmusic_charts' };
  if (code) fields.formData = { selectedValues: [code] };
  const json = await browseCached(`charts|${code || ''}`, fields);
  return { country: code, shelves: extractShelves(json) };
}

/** Home feed shelves (guest). */
export async function getHome() {
  const json = await browseCached('home', { browseId: 'FEmusic_home' });
  return { shelves: extractShelves(json) };
}

/** Latest releases: new albums & singles (cards) + new music videos (songs). */
export async function getNewReleases() {
  const [albumsJson, videosJson] = await Promise.all([
    browseCached('new-albums', { browseId: 'FEmusic_new_releases_albums' }),
    browseCached('new-videos', { browseId: 'FEmusic_new_releases_videos' }),
  ]);
  const albums = extractShelves(albumsJson).flatMap((s) => s.items).filter((i) => i.kind === 'album');
  const songs = extractShelves(videosJson).flatMap((s) => s.items).filter((i) => i.kind === 'song');
  const seen = new Set();
  return {
    albums: albums.filter((a) => (seen.has(a.browseId) ? false : (seen.add(a.browseId), true))),
    songs,
  };
}

/** A playlist (charts playlists use VL ids) or album, with its ordered tracks. */
export async function getCollection(browseId, { playlist = false } = {}) {
  const id = String(browseId || '').trim();
  if (!/^[A-Za-z0-9_-]{4,80}$/.test(id)) {
    const e = new Error('Invalid browse id.');
    e.kind = 'not_found';
    throw e;
  }
  const effective = playlist ? `VL${id.replace(/^VL/, '')}` : id;
  const json = await browseCached(`collection|${effective}`, { browseId: effective });
  const shelves = extractShelves(json);
  const songs = shelves.flatMap((s) => s.items).filter((i) => i.kind === 'song');
  return { browseId: effective, header: headerInfo(json), shelves, tracks: songs };
}

/** An artist page: header, top songs and album cards. */
export async function getArtist(browseId) {
  const id = String(browseId || '').trim();
  if (!/^[A-Za-z0-9_-]{4,80}$/.test(id)) {
    const e = new Error('Invalid browse id.');
    e.kind = 'not_found';
    throw e;
  }
  const json = await browseCached(`artist|${id}`, { browseId: id });
  const shelves = extractShelves(json);
  const all = shelves.flatMap((s) => s.items);
  const seen = new Set();
  return {
    browseId: id,
    header: headerInfo(json),
    shelves,
    topSongs: all.filter((i) => i.kind === 'song').filter((s) => (seen.has(s.videoId) ? false : (seen.add(s.videoId), true))).slice(0, 30),
    albums: all.filter((i) => i.kind === 'album'),
  };
}

// ---------------------------------------------------------------------------
// Mood radio + discovery (home "Made for you", latest songs, most searched)
// ---------------------------------------------------------------------------

/**
 * Canonical mood ids used by the app, mapped to the catalogue's own curated
 * mood / genre categories. `normal` is intentionally not a mood category: it
 * is the everyday popular mix served from the charts.
 */
export const MOOD_CATEGORY_TITLES = {
  sad: ['Sad'],
  romantic: ['Romance'],
  party: ['Party', 'Dance & electronic'],
  happy: ['Feel good'],
  chill: ['Chill', 'Sleep'],
  focus: ['Focus'],
  workout: ['Workout', 'Energize'],
  devotional: ['Devotional', 'Ghazal/sufi'],
  nostalgic: ['Decades'],
  intense: ['Gaming', 'Desi hip-hop'],
  normal: [],
};

const radioSearchCache = new Map();
const RADIO_SEARCH_TTL_MS = 10 * 60 * 1000;

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function primaryArtistKey(track) {
  const first = (Array.isArray(track?.artists) && track.artists[0]) || String(track?.artistLine || '').split(/[,&]/)[0] || 'unknown';
  return first.trim().toLowerCase();
}

function playableLength(track) {
  const d = Number(track?.durationSec) || 0;
  return d <= 900 && !(d > 0 && d < 30);
}

function idSet(value) {
  const list = Array.isArray(value) ? value : String(value || '').split(',');
  return new Set(
    list
      .map((s) => String(s || '').trim().replace(/^ytm-/, ''))
      .filter(Boolean),
  );
}

/** Pick up to `limit` tracks, preferring one song per artist before allowing seconds. */
function pickDiverse(ordered, limit) {
  const out = [];
  const used = new Set();
  const perArtist = new Map();
  const take = (max) => {
    for (const t of ordered) {
      if (out.length >= limit) return;
      if (!t || used.has(t.videoId)) continue;
      const key = primaryArtistKey(t);
      const n = perArtist.get(key) || 0;
      if (n >= max) continue;
      used.add(t.videoId);
      perArtist.set(key, n + 1);
      out.push(t);
    }
  };
  take(1);
  if (out.length < limit) take(2);
  if (out.length < limit) take(Infinity);
  return out;
}

async function getMoodChips() {
  const json = await browseCached('moods-catalog', { browseId: 'FEmusic_moods_and_genres' });
  const chips = new Map();
  walk(json, (o) => {
    const b = o?.musicNavigationButtonRenderer;
    if (!b) return;
    const title = runsText(b.buttonText?.runs).trim();
    const params = b.clickCommand?.browseEndpoint?.params;
    const key = title.toLowerCase();
    if (title && params && !chips.has(key)) chips.set(key, { title, params });
  });
  return chips;
}

async function getCategoryPlaylists(title) {
  const chips = await getMoodChips();
  const chip = chips.get(String(title || '').trim().toLowerCase());
  if (!chip) return [];
  const json = await browseCached(`mood-cat|${chip.title.toLowerCase()}`, {
    browseId: 'FEmusic_moods_and_genres_category',
    params: chip.params,
  });
  const seen = new Set();
  const out = [];
  for (const shelf of extractShelves(json)) {
    for (const item of shelf.items) {
      if (item.kind !== 'playlist' || !item.browseId || seen.has(item.browseId)) continue;
      seen.add(item.browseId);
      out.push({ browseId: item.browseId, title: item.title, artworkUrl: item.artworkUrl });
    }
  }
  return out;
}

async function getChartPlaylists() {
  const charts = await getCharts();
  const seen = new Set();
  const out = [];
  for (const shelf of charts.shelves) {
    for (const item of shelf.items) {
      if (item.kind !== 'playlist' || !item.browseId || seen.has(item.browseId)) continue;
      seen.add(item.browseId);
      out.push({ browseId: item.browseId, title: item.title });
    }
  }
  return out;
}

/**
 * A random, artist-diverse batch of songs for a mood. Playlists are drawn at
 * random from the mood's own curated category on every call, so consecutive
 * batches keep exploring the catalogue rather than repeating one shelf.
 */
export async function getRadioTracks(moodId, { limit = 20, exclude = [] } = {}) {
  const mood = MOOD_CATEGORY_TITLES[moodId] ? moodId : 'normal';
  const lim = Math.max(1, Math.min(30, Number(limit) || 20));
  const excluded = idSet(exclude);
  const titles = MOOD_CATEGORY_TITLES[mood];
  const pool = [];
  if (titles.length) {
    const lists = await Promise.all(titles.map((t) => getCategoryPlaylists(t).catch(() => [])));
    for (const list of lists) pool.push(...list);
  }
  if (!pool.length) {
    const charts = await getChartPlaylists().catch(() => []);
    pool.push(...charts);
  }
  const seenPlaylist = new Set();
  const playlists = shuffle(pool.filter((p) => (seenPlaylist.has(p.browseId) ? false : (seenPlaylist.add(p.browseId), true))));
  if (!playlists.length) return { mood, tracks: [], playlists: [] };

  const candidates = [];
  const seenVideos = new Set();
  const usedPlaylists = [];
  const maxPlaylists = Math.min(playlists.length, Math.max(2, Math.ceil(lim / 8) + 1), 6);
  for (let i = 0; i < playlists.length && usedPlaylists.length < maxPlaylists; i += 2) {
    const batch = playlists.slice(i, i + 2);
    const results = await Promise.all(batch.map((p) => getCollection(p.browseId, { playlist: true }).catch(() => null)));
    for (let j = 0; j < results.length; j++) {
      const col = results[j];
      if (!col) continue;
      usedPlaylists.push(batch[j]);
      for (const t of col.tracks || []) {
        if (!t?.videoId || seenVideos.has(t.videoId) || excluded.has(t.videoId) || !playableLength(t)) continue;
        seenVideos.add(t.videoId);
        candidates.push({ ...t, mood });
      }
    }
    const artists = new Set(candidates.map(primaryArtistKey));
    if (artists.size >= lim * 2 && candidates.length >= lim * 2) break;
  }

  const tracks = pickDiverse(shuffle(candidates), lim);
  return { mood, tracks, playlists: usedPlaylists.map((p) => ({ id: p.browseId, title: p.title })) };
}

/** Fresh songs merged from a few rotating "latest / new" catalogue searches. */
export async function getLatestSongs(limit = 12) {
  const lim = Math.max(1, Math.min(24, Number(limit) || 12));
  const year = new Date().getFullYear();
  const key = `latest|${year}|${lim}`;
  const hit = radioSearchCache.get(key);
  if (hit && Date.now() - hit.at < RADIO_SEARCH_TTL_MS) return hit.value;

  const queries = [`latest songs ${year}`, `new songs ${year}`, `new music ${year}`];
  const results = await Promise.all(queries.map((q) => searchSongs(q, { limit: lim + 4 }).catch(() => ({ tracks: [] }))));
  const merged = [];
  const seen = new Set();
  const maxLen = Math.max(0, ...results.map((r) => r.tracks.length));
  for (let i = 0; i < maxLen; i++) {
    for (const r of results) {
      const t = r.tracks[i];
      if (!t || seen.has(t.videoId) || !playableLength(t)) continue;
      seen.add(t.videoId);
      merged.push(t);
    }
  }
  const value = { tracks: pickDiverse(shuffle(merged), lim), year };
  radioSearchCache.set(key, { at: Date.now(), value });
  return value;
}

/** What the charts are playing right now ("most searched / trending"). */
export async function getTrendingSongs(limit = 12) {
  const lim = Math.max(1, Math.min(24, Number(limit) || 12));
  const key = `trending|${lim}`;
  const hit = radioSearchCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.value;

  const playlists = await getChartPlaylists().catch(() => []);
  for (const card of playlists.slice(0, 3)) {
    try {
      const col = await getCollection(card.browseId, { playlist: true });
      const seen = new Set();
      const tracks = [];
      for (const t of col.tracks || []) {
        if (!t?.videoId || seen.has(t.videoId) || !playableLength(t)) continue;
        seen.add(t.videoId);
        tracks.push(t);
        if (tracks.length >= lim) break;
      }
      if (tracks.length) {
        const value = { chartTitle: card.title || 'Popular right now', tracks };
        radioSearchCache.set(key, { at: Date.now(), value });
        return value;
      }
    } catch {
      /* try the next chart */
    }
  }
  const fallback = await getRadioTracks('normal', { limit: lim }).catch(() => ({ tracks: [] }));
  const value = { chartTitle: 'Popular right now', tracks: fallback.tracks };
  radioSearchCache.set(key, { at: Date.now(), value });
  return value;
}

/**
 * "Made for you" — mood picks from the listener's recent moods blended with
 * fresh songs from the artists they have been playing.
 */
export async function getRecommendations({ moods = [], artists = [], exclude = [], limit = 16 } = {}) {
  const lim = Math.max(1, Math.min(30, Number(limit) || 16));
  const excluded = idSet(exclude);
  const moodIds = [...new Set((Array.isArray(moods) ? moods : String(moods || '').split(',')))]
    .map((m) => String(m || '').trim().toLowerCase())
    .filter((m) => MOOD_CATEGORY_TITLES[m])
    .slice(0, 2);
  const artistNames = [...new Set((Array.isArray(artists) ? artists : String(artists || '').split(',')))]
    .map((a) => String(a || '').trim())
    .filter(Boolean)
    .slice(0, 2);
  const perMood = moodIds.length ? Math.max(5, Math.ceil((lim * 0.72) / moodIds.length)) : 0;

  const [moodResults, artistResults] = await Promise.all([
    Promise.all(moodIds.map((m) => getRadioTracks(m, { limit: perMood + 2, exclude }).catch(() => ({ tracks: [] })))),
    Promise.all(
      artistNames.map((a) =>
        searchSongs(`${a} songs`, { limit: 8 })
          .then((r) => {
            const needle = a.toLowerCase();
            return (r.tracks || []).filter(
              (t) =>
                String(t.artistLine || '').toLowerCase().includes(needle) ||
                (Array.isArray(t.artists) && t.artists.some((x) => String(x).toLowerCase().includes(needle))),
            );
          })
          .catch(() => []),
      ),
    ),
  ]);

  // Interleave moods so no single mood dominates the shelf.
  const moodTracks = [];
  const maxMoodLen = Math.max(0, ...moodResults.map((r) => r.tracks?.length || 0));
  for (let i = 0; i < maxMoodLen; i++) {
    for (const r of moodResults) {
      const t = r.tracks?.[i];
      if (t) moodTracks.push({ ...t });
    }
  }
  const artistTracks = [];
  const maxArtistLen = Math.max(0, ...artistResults.map((list) => list.length));
  for (let i = 0; i < maxArtistLen; i++) {
    for (const list of artistResults) {
      const t = list[i];
      if (t) artistTracks.push(t);
    }
  }

  // Two mood picks for every artist pick, so the shelf feels like the history.
  const merged = [];
  let mi = 0;
  let ai = 0;
  while (mi < moodTracks.length || ai < artistTracks.length) {
    for (let k = 0; k < 2 && mi < moodTracks.length; k++) merged.push(moodTracks[mi++]);
    if (ai < artistTracks.length) merged.push(artistTracks[ai++]);
  }
  const seen = new Set();
  const clean = merged.filter((t) => {
    if (!t?.videoId || excluded.has(t.videoId) || seen.has(t.videoId) || !playableLength(t)) return false;
    seen.add(t.videoId);
    return true;
  });
  return { tracks: pickDiverse(clean, lim), moods: moodIds, artists: artistNames };
}
