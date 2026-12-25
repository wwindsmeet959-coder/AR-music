/**
 * Local-first listener profiles for the web app.
 *
 * Everything here is pure logic: validation, sanitising, theme lookup and the
 * immutable profile store operations. Profiles live only in this browser's
 * localStorage — AR MUSIC has no account server, so usernames are unique
 * among profiles in this browser only and nothing is uploaded or shared.
 */

export interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  location: string;
  avatarDataUrl: string | null;
  themeKey: string;
  genres: string[];
  favoriteArtists: string[];
  isPrivate: boolean;
  showListeningHistory: boolean;
  showRecentlyPlayed: boolean;
  showProfilePicture: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ProfileDraft {
  id?: string | null;
  username: string;
  displayName: string;
  bio: string;
  location: string;
  avatarDataUrl: string | null;
  themeKey: string;
  genres: string[];
  favoriteArtists: string[];
  isPrivate: boolean;
  showListeningHistory: boolean;
  showRecentlyPlayed: boolean;
  showProfilePicture: boolean;
}

export interface ProfileSaveResult {
  ok: boolean;
  error?: string;
  profile?: UserProfile;
  profiles?: UserProfile[];
}

export interface ProfileTheme {
  key: string;
  label: string;
  c1: string;
  c2: string;
  c3: string;
}

/** Same seven themes as the native build (Ember, Aurora, Dusk, Rose, Forest, Gold, Mono). */
export const PROFILE_THEMES: ProfileTheme[] = [
  { key: 'ember', label: 'Ember', c1: '#E0653B', c2: '#A53F1C', c3: '#5B2233' },
  { key: 'aurora', label: 'Aurora', c1: '#2E8B8B', c2: '#3B5BA9', c3: '#2A2D64' },
  { key: 'dusk', label: 'Dusk', c1: '#8A5CF5', c2: '#4B2E83', c3: '#2A1B4D' },
  { key: 'rose', label: 'Rose', c1: '#D9557A', c2: '#9A2F57', c3: '#4A1A33' },
  { key: 'forest', label: 'Forest', c1: '#3E8E5A', c2: '#1F5F45', c3: '#143A31' },
  { key: 'gold', label: 'Gold', c1: '#D6A84B', c2: '#9A6A1E', c3: '#4A3413' },
  { key: 'mono', label: 'Mono', c1: '#6B6B70', c2: '#2E2E33', c3: '#141416' },
];

export function profileTheme(key: string | null | undefined): ProfileTheme {
  return PROFILE_THEMES.find((t) => t.key === key) ?? PROFILE_THEMES[0];
}

export function profileThemeGradient(key: string | null | undefined): string {
  const t = profileTheme(key);
  return `linear-gradient(140deg, ${t.c1} 0%, ${t.c2} 52%, ${t.c3} 100%)`;
}

export const PROFILE_GENRES: string[] = [
  'Pop', 'Hip-Hop', 'R&B', 'Rock', 'Indie', 'Electronic', 'Bollywood', 'Punjabi',
  'Jazz', 'Classical', 'Lo-fi', 'Metal', 'Folk', 'Ambient', 'Soul', 'Country',
];

export const PROFILE_BIO_MAX = 160;
export const PROFILE_LOCATION_MAX = 40;
export const PROFILE_MAX_GENRES = 6;
export const PROFILE_MAX_ARTISTS = 8;
export const PROFILE_ARTIST_MAX_LEN = 30;
export const PROFILE_NAME_MAX = 40;
export const PROFILE_USERNAME_MIN = 3;
export const PROFILE_USERNAME_MAX = 20;

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

/** Local username rules; returns an error message or null when valid. */
export function validateUsername(raw: string): string | null {
  const u = normalizeUsername(raw);
  if (!u) return 'Choose a username.';
  if (u.length < PROFILE_USERNAME_MIN) return 'Usernames need at least 3 characters.';
  if (u.length > PROFILE_USERNAME_MAX) return 'Usernames can be at most 20 characters.';
  if (!/^[a-z0-9]/.test(u)) return 'Start with a letter or number.';
  if (!/^[a-z0-9._]+$/.test(u)) return 'Use only a–z, 0–9, dots and underscores.';
  if (u.endsWith('.') || u.includes('..')) return 'Dots cannot be consecutive or at the end.';
  return null;
}

export function validateDisplayName(raw: string): string | null {
  const n = raw.trim();
  if (!n) return 'Add a display name.';
  if (n.length > PROFILE_NAME_MAX) return 'Display names can be at most 40 characters.';
  return null;
}

/** Up to two initials, matching the native monogram helper. */
export function profileInitials(displayName: string, username: string): string {
  const source = displayName.trim() || username.trim();
  const words = source.split(/\s+/).filter((w) => w.length > 0);
  if (words.length >= 2) return (words[0].slice(0, 1) + words[1].slice(0, 1)).toUpperCase();
  if (source.length >= 2) return source.slice(0, 2).toUpperCase();
  if (source.length === 1) return source.slice(0, 1).toUpperCase();
  return 'AR';
}

export function emptyProfileDraft(): ProfileDraft {
  return {
    id: null,
    username: '',
    displayName: '',
    bio: '',
    location: '',
    avatarDataUrl: null,
    themeKey: 'ember',
    genres: [],
    favoriteArtists: [],
    isPrivate: false,
    showListeningHistory: true,
    showRecentlyPlayed: true,
    showProfilePicture: true,
  };
}

export function draftFromProfile(profile: UserProfile): ProfileDraft {
  return {
    id: profile.id,
    username: profile.username,
    displayName: profile.displayName,
    bio: profile.bio,
    location: profile.location,
    avatarDataUrl: profile.avatarDataUrl,
    themeKey: profile.themeKey,
    genres: [...profile.genres],
    favoriteArtists: [...profile.favoriteArtists],
    isPrivate: profile.isPrivate,
    showListeningHistory: profile.showListeningHistory,
    showRecentlyPlayed: profile.showRecentlyPlayed,
    showProfilePicture: profile.showProfilePicture,
  };
}

function newProfileId(now: number): string {
  return `pf-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Validate + save a draft against the current profile list. Pure: returns the
 * next list and saved profile, or an error message. Never mutates the input.
 */
export function saveProfileInList(
  profiles: UserProfile[],
  draft: ProfileDraft,
  now: number = Date.now(),
): ProfileSaveResult {
  const nameError = validateDisplayName(draft.displayName);
  if (nameError) return { ok: false, error: nameError };
  const username = normalizeUsername(draft.username);
  const userError = validateUsername(username);
  if (userError) return { ok: false, error: userError };
  const bio = draft.bio.trim();
  if (bio.length > PROFILE_BIO_MAX) return { ok: false, error: `Bio can be at most ${PROFILE_BIO_MAX} characters.` };
  const location = draft.location.trim();
  if (location.length > PROFILE_LOCATION_MAX) return { ok: false, error: `Location can be at most ${PROFILE_LOCATION_MAX} characters.` };

  const existing = draft.id ? profiles.find((p) => p.id === draft.id) : undefined;
  if (draft.id && !existing) return { ok: false, error: 'That profile no longer exists.' };

  const duplicate = profiles.find((p) => p.username === username && p.id !== existing?.id);
  if (duplicate) {
    const owner = duplicate.displayName.trim() || 'another profile';
    return { ok: false, error: `“@${username}” is already used by ${owner} in this browser.` };
  }

  const genres = [...new Set(draft.genres.map((g) => g.trim()).filter((g) => PROFILE_GENRES.includes(g)))].slice(0, PROFILE_MAX_GENRES);
  const seenArtists = new Set<string>();
  const favoriteArtists: string[] = [];
  for (const raw of draft.favoriteArtists) {
    const artist = raw.trim().slice(0, PROFILE_ARTIST_MAX_LEN);
    if (!artist) continue;
    const key = artist.toLowerCase();
    if (seenArtists.has(key)) continue;
    seenArtists.add(key);
    favoriteArtists.push(artist);
    if (favoriteArtists.length >= PROFILE_MAX_ARTISTS) break;
  }

  const themeKey = PROFILE_THEMES.some((t) => t.key === draft.themeKey) ? draft.themeKey : 'ember';
  const profile: UserProfile = {
    id: existing?.id ?? newProfileId(now),
    username,
    displayName: draft.displayName.trim(),
    bio,
    location,
    avatarDataUrl: draft.avatarDataUrl ?? null,
    themeKey,
    genres,
    favoriteArtists,
    isPrivate: Boolean(draft.isPrivate),
    showListeningHistory: Boolean(draft.showListeningHistory),
    showRecentlyPlayed: Boolean(draft.showRecentlyPlayed),
    showProfilePicture: Boolean(draft.showProfilePicture),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  const next = existing
    ? profiles.map((p) => (p.id === existing.id ? profile : p))
    : [profile, ...profiles];
  return { ok: true, profile, profiles: next };
}

/** Reset everything except display name and username. Pure. */
export function resetProfileInList(profiles: UserProfile[], id: string, now: number = Date.now()): UserProfile[] {
  return profiles.map((p) =>
    p.id === id
      ? {
          ...p,
          bio: '',
          location: '',
          avatarDataUrl: null,
          themeKey: 'ember',
          genres: [],
          favoriteArtists: [],
          isPrivate: false,
          showListeningHistory: true,
          showRecentlyPlayed: true,
          showProfilePicture: true,
          updatedAt: now,
        }
      : p,
  );
}

/**
 * Merge profiles from an AR MUSIC JSON export into the local list. Pure and
 * defensive: invalid/duplicate usernames are skipped, fields are clamped and
 * no field from the file can escape the known profile shape.
 */
export function sanitizeImportedProfiles(current: UserProfile[], raw: unknown): UserProfile[] {
  if (!Array.isArray(raw)) return current;
  const next = [...current];
  const now = Date.now();
  raw.forEach((item, i) => {
    if (!item || typeof item !== 'object') return;
    const r = item as Record<string, unknown>;
    const displayName = typeof r.displayName === 'string' ? r.displayName.trim().slice(0, PROFILE_NAME_MAX) : '';
    const username = normalizeUsername(typeof r.username === 'string' ? r.username : '');
    if (validateDisplayName(displayName) || validateUsername(username)) return;
    const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 80) : `pf-import-${now.toString(36)}-${i}`;
    if (next.some((p) => p.username === username && p.id !== id)) return;
    const bio = typeof r.bio === 'string' ? r.bio.trim().slice(0, PROFILE_BIO_MAX) : '';
    const location = typeof r.location === 'string' ? r.location.trim().slice(0, PROFILE_LOCATION_MAX) : '';
    const avatarDataUrl =
      typeof r.avatarDataUrl === 'string' && r.avatarDataUrl.startsWith('data:image/') && r.avatarDataUrl.length <= 500_000
        ? r.avatarDataUrl
        : null;
    const themeKey = typeof r.themeKey === 'string' && PROFILE_THEMES.some((t) => t.key === r.themeKey) ? r.themeKey : 'ember';
    const genres = Array.isArray(r.genres)
      ? [...new Set(r.genres.filter((g): g is string => typeof g === 'string' && PROFILE_GENRES.includes(g)))].slice(0, PROFILE_MAX_GENRES)
      : [];
    const favoriteArtists: string[] = [];
    if (Array.isArray(r.favoriteArtists)) {
      for (const a of r.favoriteArtists) {
        if (typeof a !== 'string') continue;
        const name = a.trim().slice(0, PROFILE_ARTIST_MAX_LEN);
        if (!name || favoriteArtists.some((x) => x.toLowerCase() === name.toLowerCase())) continue;
        favoriteArtists.push(name);
        if (favoriteArtists.length >= PROFILE_MAX_ARTISTS) break;
      }
    }
    const createdAt = typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) && r.createdAt > 0 ? r.createdAt : now;
    const profile: UserProfile = {
      id,
      username,
      displayName,
      bio,
      location,
      avatarDataUrl,
      themeKey,
      genres,
      favoriteArtists,
      isPrivate: Boolean(r.isPrivate),
      showListeningHistory: r.showListeningHistory !== false,
      showRecentlyPlayed: r.showRecentlyPlayed !== false,
      showProfilePicture: r.showProfilePicture !== false,
      createdAt,
      updatedAt: now,
    };
    const idx = next.findIndex((p) => p.id === id);
    if (idx >= 0) next[idx] = profile;
    else next.push(profile);
  });
  return next;
}

export function deleteProfileFromList(profiles: UserProfile[], id: string): { profiles: UserProfile[]; nextActiveId: string | null } {
  const next = profiles.filter((p) => p.id !== id);
  return { profiles: next, nextActiveId: next[0]?.id ?? null };
}

/** Active profile if it still exists, otherwise the first saved profile. */
export function resolveActiveProfile(profiles: UserProfile[], activeProfileId: string | null): UserProfile | undefined {
  return profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
}

export function consentLine(): string {
  return 'Profiles are stored only in this browser. They are not uploaded and cannot be seen by other AR MUSIC users.';
}
