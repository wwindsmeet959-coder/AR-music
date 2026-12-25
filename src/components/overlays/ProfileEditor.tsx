import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Check,
  Image as ImageIcon,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  ARGlassButton,
  ARGlassModal,
  ARGlassPanel,
  ARGlassToggle,
} from '../glass';
import { ProfileAvatar } from '../ProfileAvatar';
import {
  PROFILE_ARTIST_MAX_LEN,
  PROFILE_BIO_MAX,
  PROFILE_GENRES,
  PROFILE_LOCATION_MAX,
  PROFILE_MAX_ARTISTS,
  PROFILE_MAX_GENRES,
  PROFILE_NAME_MAX,
  PROFILE_THEMES,
  PROFILE_USERNAME_MAX,
  consentLine,
  draftFromProfile,
  emptyProfileDraft,
  normalizeUsername,
  profileTheme,
  validateDisplayName,
  validateUsername,
  type ProfileDraft,
  type UserProfile,
} from '../../data/profiles';
import { useAppStore } from '../../store/useAppStore';

/** Center-crop to a square, downscale to at most 512×512, encode JPEG locally. */
async function processAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file.');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Could not read that image. Try a JPEG or PNG.'));
      image.src = url;
    });
    const nw = img.naturalWidth;
    const nh = img.naturalHeight;
    if (!nw || !nh) throw new Error('Could not read that image. Try a JPEG or PNG.');
    const side = Math.min(nw, nh);
    const out = Math.max(1, Math.min(512, side));
    const canvas = document.createElement('canvas');
    canvas.width = out;
    canvas.height = out;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser could not process the image.');
    ctx.drawImage(img, (nw - side) / 2, (nh - side) / 2, side, side, 0, 0, out, out);
    return canvas.toDataURL('image/jpeg', 0.84);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ProfileEditorOverlay() {
  const open = useAppStore((s) => s.profileEditorOpen);
  const editingId = useAppStore((s) => s.profileEditorId);
  const profiles = useAppStore((s) => s.profiles);
  const editing = editingId ? profiles.find((p) => p.id === editingId) ?? null : null;
  if (!open) return null;
  return <ProfileEditorDialog editing={editing} />;
}

function ProfileEditorDialog({ editing }: { editing: UserProfile | null }) {
  const closeProfileEditor = useAppStore((s) => s.closeProfileEditor);
  const saveProfile = useAppStore((s) => s.saveProfile);
  const profiles = useAppStore((s) => s.profiles);

  const [initial] = useState<ProfileDraft>(() => (editing ? draftFromProfile(editing) : emptyProfileDraft()));
  const [displayName, setDisplayName] = useState(initial.displayName);
  const [username, setUsername] = useState(initial.username);
  const [bio, setBio] = useState(initial.bio);
  const [location, setLocation] = useState(initial.location);
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | null>(initial.avatarDataUrl);
  const [themeKey, setThemeKey] = useState(initial.themeKey);
  const [genres, setGenres] = useState<string[]>(initial.genres);
  const [artists, setArtists] = useState<string[]>(initial.favoriteArtists);
  const [artistInput, setArtistInput] = useState('');
  const [isPrivate, setIsPrivate] = useState(initial.isPrivate);
  const [showHistory, setShowHistory] = useState(initial.showListeningHistory);
  const [showRecent, setShowRecent] = useState(initial.showRecentlyPlayed);
  const [showPicture, setShowPicture] = useState(initial.showProfilePicture);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setError(null);
  }, [displayName, username, bio, location]);

  const activeTheme = profileTheme(themeKey);
  const previewProfile: UserProfile = useMemo(() => {
    const normalized = normalizeUsername(username);
    return {
      id: editing?.id ?? 'preview',
      username: normalized || 'yourname',
      displayName: displayName.trim() || 'Your name',
      bio: bio.trim(),
      location: location.trim(),
      avatarDataUrl,
      themeKey,
      genres,
      favoriteArtists: artists,
      isPrivate,
      showListeningHistory: showHistory,
      showRecentlyPlayed: showRecent,
      showProfilePicture: showPicture,
      createdAt: editing?.createdAt ?? 0,
      updatedAt: editing?.updatedAt ?? 0,
    };
  }, [editing, username, displayName, bio, location, avatarDataUrl, themeKey, genres, artists, isPrivate, showHistory, showRecent, showPicture]);

  const toggleGenre = (genre: string) => {
    if (genres.includes(genre)) {
      setGenres(genres.filter((g) => g !== genre));
      setError(null);
      return;
    }
    if (genres.length >= PROFILE_MAX_GENRES) {
      setError(`Choose up to ${PROFILE_MAX_GENRES} favourite genres.`);
      return;
    }
    setGenres([...genres, genre]);
    setError(null);
  };

  const addArtist = () => {
    const raw = artistInput.trim().slice(0, PROFILE_ARTIST_MAX_LEN);
    if (!raw) return;
    if (artists.length >= PROFILE_MAX_ARTISTS) {
      setError(`You can list up to ${PROFILE_MAX_ARTISTS} favourite artists.`);
      return;
    }
    if (!artists.some((a) => a.toLowerCase() === raw.toLowerCase())) {
      setArtists([...artists, raw]);
    }
    setArtistInput('');
    setError(null);
  };

  const onPickFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const data = await processAvatarFile(file);
      setAvatarDataUrl(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read that image. Try a JPEG or PNG.');
    }
  };

  const submit = () => {
    const nameError = validateDisplayName(displayName);
    if (nameError) {
      setError(nameError);
      return;
    }
    const userError = validateUsername(username);
    if (userError) {
      setError(userError);
      return;
    }
    const normalized = normalizeUsername(username);
    const duplicate = profiles.find((p) => p.username === normalized && p.id !== editing?.id);
    if (duplicate) {
      const owner = duplicate.displayName.trim() || 'another profile';
      setError(`“@${normalized}” is already used by ${owner} in this browser.`);
      return;
    }
    if (bio.trim().length > PROFILE_BIO_MAX) {
      setError(`Bio can be at most ${PROFILE_BIO_MAX} characters.`);
      return;
    }
    if (location.trim().length > PROFILE_LOCATION_MAX) {
      setError(`Location can be at most ${PROFILE_LOCATION_MAX} characters.`);
      return;
    }
    const draft: ProfileDraft = {
      id: editing?.id ?? null,
      username: normalized,
      displayName: displayName.trim(),
      bio: bio.trim(),
      location: location.trim(),
      avatarDataUrl,
      themeKey,
      genres,
      favoriteArtists: artists,
      isPrivate,
      showListeningHistory: showHistory,
      showRecentlyPlayed: showRecent,
      showProfilePicture: showPicture,
    };
    const result = saveProfile(draft);
    if (!result.ok) {
      setError(result.error ?? 'Could not save this profile. Try again.');
    }
  };

  return (
    <ARGlassModal
      open
      onClose={closeProfileEditor}
      eyebrow="Local profile"
      title={editing ? 'Edit profile' : 'Create profile'}
      description="Saved only in this browser. Nothing here is uploaded or shared with other AR MUSIC users."
      size="lg"
      className="profile-editor-modal"
      bodyClassName="profile-editor-body"
      footer={
        <div className="profile-editor-footer">
          <span className="profile-editor-footer__note">Usernames are local to this browser only.</span>
          <div className="profile-editor-footer__actions">
            <ARGlassButton size="sm" layer={136} onClick={closeProfileEditor}>
              Cancel
            </ARGlassButton>
            <ARGlassButton size="sm" tone="primary" layer={136} onClick={submit}>
              <Check size={15} strokeWidth={2.2} aria-hidden="true" />
              <span>{editing ? 'Save changes' : 'Create profile'}</span>
            </ARGlassButton>
          </div>
        </div>
      }
    >
      {/* Live preview */}
      <ARGlassPanel kind="card" layer={124} radius={26} className="profile-editor-preview" look={{ frost: 0.94, reflection: 1, tint: 0.075, bloom: 0.42 }}>
        <div className="eyebrow">Live preview · {activeTheme.label} theme</div>
        <div className="profile-editor-preview__row">
          <ProfileAvatar profile={previewProfile} size="lg" respectPrivacy />
          <div className="profile-editor-preview__copy">
            <div className="profile-editor-preview__name">{previewProfile.displayName}</div>
            <div className="profile-editor-preview__username" style={{ color: activeTheme.c1 }}>@{previewProfile.username}</div>
            {previewProfile.bio && <p className="profile-editor-preview__bio">{previewProfile.bio}</p>}
          </div>
        </div>
        {(previewProfile.genres.length > 0 || previewProfile.favoriteArtists.length > 0) && (
          <div className="profile-editor-preview__chips">
            {previewProfile.genres.map((g) => (
              <span key={g} className="chip chip--accent">{g}</span>
            ))}
            {previewProfile.favoriteArtists.map((a) => (
              <span key={a} className="chip chip--glass">{a}</span>
            ))}
          </div>
        )}
      </ARGlassPanel>

      {/* Picture */}
      <ARGlassPanel kind="card" layer={124} radius={24} className="profile-editor-card" look={{ frost: 0.92, reflection: 1, tint: 0.07, bloom: 0.36 }}>
        <div className="eyebrow">Profile picture</div>
        <p className="profile-editor-hint">
          Optional. The picture is centre-cropped, downscaled to at most 512×512 and stored in this browser only. It is shown when “Show
          profile picture” is on.
        </p>
        <div className="profile-editor-actions">
          <input ref={fileRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={onPickFile} />
          <ARGlassButton size="sm" layer={128} onClick={() => fileRef.current?.click()}>
            <ImageIcon size={15} aria-hidden="true" />
            <span>Choose picture</span>
          </ARGlassButton>
          {avatarDataUrl && (
            <ARGlassButton size="sm" layer={128} onClick={() => setAvatarDataUrl(null)}>
              <Trash2 size={15} aria-hidden="true" />
              <span>Remove picture</span>
            </ARGlassButton>
          )}
        </div>
      </ARGlassPanel>

      {/* Basic fields */}
      <ARGlassPanel kind="card" layer={124} radius={24} className="profile-editor-card" look={{ frost: 0.92, reflection: 1, tint: 0.07, bloom: 0.36 }}>
        <div className="profile-editor-fields">
          <ProfileField
            label="Display name"
            value={displayName}
            onChange={(v) => setDisplayName(v.slice(0, PROFILE_NAME_MAX))}
            placeholder="How your name appears on this device"
            maxLength={PROFILE_NAME_MAX}
          />
          <ProfileField
            label="Username"
            value={username}
            onChange={(v) => setUsername(v.slice(0, PROFILE_USERNAME_MAX))}
            placeholder="e.g. nishant.music (unique in this browser)"
            maxLength={PROFILE_USERNAME_MAX}
            prefix="@"
            supporting="Unique only among profiles saved in this browser — it is not a global account handle."
          />
          <ProfileField
            label="Bio"
            value={bio}
            onChange={(v) => setBio(v.slice(0, PROFILE_BIO_MAX))}
            placeholder="A short line about your taste in music (optional)"
            maxLength={PROFILE_BIO_MAX}
            multiline
          />
          <ProfileField
            label="Location"
            value={location}
            onChange={(v) => setLocation(v.slice(0, PROFILE_LOCATION_MAX))}
            placeholder="Optional — e.g. a city or region"
            maxLength={PROFILE_LOCATION_MAX}
          />
        </div>
      </ARGlassPanel>

      {/* Theme */}
      <ARGlassPanel kind="card" layer={124} radius={24} className="profile-editor-card" look={{ frost: 0.92, reflection: 1, tint: 0.07, bloom: 0.36 }}>
        <div className="eyebrow">Profile theme</div>
        <p className="profile-editor-hint">Tints your avatar monogram and profile identity. Preview updates instantly.</p>
        <div className="profile-theme-grid" role="radiogroup" aria-label="Profile theme">
          {PROFILE_THEMES.map((theme) => {
            const selected = theme.key === themeKey;
            return (
              <button
                key={theme.key}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`profile-theme-chip ${selected ? 'is-active' : ''}`}
                onClick={() => setThemeKey(theme.key)}
              >
                <span
                  className="profile-theme-chip__swatch"
                  style={{ background: `linear-gradient(140deg, ${theme.c1}, ${theme.c2}, ${theme.c3})` }}
                  aria-hidden="true"
                >
                  {selected && <Check size={12} strokeWidth={2.8} />}
                </span>
                <span>{theme.label}</span>
              </button>
            );
          })}
        </div>
      </ARGlassPanel>

      {/* Genres */}
      <ARGlassPanel kind="card" layer={124} radius={24} className="profile-editor-card" look={{ frost: 0.92, reflection: 1, tint: 0.07, bloom: 0.36 }}>
        <div className="profile-editor-card__head">
          <div className="eyebrow">Favourite genres</div>
          <span className="profile-editor-count">{genres.length}/{PROFILE_MAX_GENRES}</span>
        </div>
        <div className="profile-genre-grid">
          {PROFILE_GENRES.map((genre) => {
            const selected = genres.includes(genre);
            return (
              <button
                key={genre}
                type="button"
                aria-pressed={selected}
                className={`profile-genre-chip ${selected ? 'is-active' : ''}`}
                onClick={() => toggleGenre(genre)}
              >
                {genre}
              </button>
            );
          })}
        </div>
      </ARGlassPanel>

      {/* Artists */}
      <ARGlassPanel kind="card" layer={124} radius={24} className="profile-editor-card" look={{ frost: 0.92, reflection: 1, tint: 0.07, bloom: 0.36 }}>
        <div className="profile-editor-card__head">
          <div className="eyebrow">Favourite artists</div>
          <span className="profile-editor-count">{artists.length}/{PROFILE_MAX_ARTISTS}</span>
        </div>
        <div className="profile-artist-add">
          <ProfileField
            label="Add an artist"
            value={artistInput}
            onChange={(v) => setArtistInput(v.slice(0, PROFILE_ARTIST_MAX_LEN))}
            placeholder="Type a name and tap Add"
            maxLength={PROFILE_ARTIST_MAX_LEN}
            onEnter={addArtist}
          />
          <ARGlassButton
            size="sm"
            layer={128}
            disabled={!artistInput.trim() || artists.length >= PROFILE_MAX_ARTISTS}
            onClick={addArtist}
          >
            <Plus size={15} aria-hidden="true" />
            <span>Add</span>
          </ARGlassButton>
        </div>
        {artists.length > 0 && (
          <div className="profile-artist-list">
            {artists.map((artist) => (
              <button
                key={artist}
                type="button"
                className="profile-artist-chip"
                onClick={() => setArtists(artists.filter((a) => a !== artist))}
                aria-label={`Remove ${artist}`}
              >
                <span>{artist}</span>
                <X size={13} aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </ARGlassPanel>

      {/* Privacy */}
      <ARGlassPanel kind="card" layer={124} radius={24} className="profile-editor-card" look={{ frost: 0.92, reflection: 1, tint: 0.07, bloom: 0.36 }}>
        <div className="eyebrow">Privacy</div>
        <p className="profile-editor-hint">
          These switches control what the local profile screen shows in this browser only — they are not server permissions.
        </p>
        <div className="profile-privacy-list">
          <div className="profile-privacy-row">
            <div>
              <div className="profile-privacy-row__label">Private local presentation</div>
              <div className="profile-privacy-row__desc">Hides your listening stats, top artists and recently played from the profile screen.</div>
            </div>
            <ARGlassToggle label="Private local presentation" checked={isPrivate} onChange={setIsPrivate} glassId="pe-private" />
          </div>
          <div className={`profile-privacy-row ${isPrivate ? 'is-disabled' : ''}`}>
            <div>
              <div className="profile-privacy-row__label">Show listening history</div>
              <div className="profile-privacy-row__desc">Allows top artists and mood stats to appear on your profile.</div>
            </div>
            <ARGlassToggle label="Show listening history" checked={showHistory} onChange={setShowHistory} disabled={isPrivate} glassId="pe-history" />
          </div>
          <div className={`profile-privacy-row ${isPrivate ? 'is-disabled' : ''}`}>
            <div>
              <div className="profile-privacy-row__label">Show recently played</div>
              <div className="profile-privacy-row__desc">Allows the Recently played list to appear on your profile.</div>
            </div>
            <ARGlassToggle label="Show recently played" checked={showRecent} onChange={setShowRecent} disabled={isPrivate} glassId="pe-recent" />
          </div>
          <div className="profile-privacy-row">
            <div>
              <div className="profile-privacy-row__label">Show profile picture</div>
              <div className="profile-privacy-row__desc">Shows your picture; when off, your theme monogram is shown instead.</div>
            </div>
            <ARGlassToggle label="Show profile picture" checked={showPicture} onChange={setShowPicture} glassId="pe-picture" />
          </div>
        </div>
        <p className="profile-editor-hint profile-editor-hint--consent">{consentLine()}</p>
      </ARGlassPanel>

      {error && (
        <p className="profile-editor-error" role="alert">
          {error}
        </p>
      )}
    </ARGlassModal>
  );
}

function ProfileField({
  label,
  value,
  onChange,
  placeholder,
  maxLength,
  prefix,
  supporting,
  multiline = false,
  onEnter,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  maxLength: number;
  prefix?: string;
  supporting?: string;
  multiline?: boolean;
  onEnter?: () => void;
}) {
  return (
    <label className="profile-field">
      <span className="profile-field__head">
        <span className="profile-field__label">{label}</span>
        <span className="profile-field__count">{value.length}/{maxLength}</span>
      </span>
      <span className="profile-field__box">
        {prefix && <span className="profile-field__prefix" aria-hidden="true">{prefix}</span>}
        {multiline ? (
          <textarea
            className="profile-field__input profile-field__input--area"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            rows={3}
            maxLength={maxLength}
          />
        ) : (
          <input
            className="profile-field__input"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && onEnter) {
                e.preventDefault();
                onEnter();
              }
            }}
            placeholder={placeholder}
            maxLength={maxLength}
          />
        )}
      </span>
      {supporting && <span className="profile-field__support">{supporting}</span>}
    </label>
  );
}
