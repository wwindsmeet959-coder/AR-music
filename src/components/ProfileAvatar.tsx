import { User } from 'lucide-react';
import type { CSSProperties } from 'react';
import { profileInitials, profileThemeGradient, type UserProfile } from '../data/profiles';

export interface ProfileAvatarProps {
  profile?: UserProfile | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  /** Local privacy switch: hide the picture but still show the themed monogram. */
  respectPrivacy?: boolean;
  className?: string;
  style?: CSSProperties;
}

/**
 * Local profile avatar: the stored picture when present and allowed by the
 * profile's picture-visibility switch, otherwise a theme-gradient monogram.
 * With no active profile it shows a neutral person glyph (never fake data).
 */
export function ProfileAvatar({
  profile,
  size = 'md',
  respectPrivacy = true,
  className = '',
  style,
}: ProfileAvatarProps) {
  const themeStyle: CSSProperties = profile
    ? { background: profileThemeGradient(profile.themeKey), color: '#ffffff' }
    : {};
  const showPicture = Boolean(profile?.avatarDataUrl) && (!respectPrivacy || Boolean(profile?.showProfilePicture));
  return (
    <span
      className={`avatar profile-avatar profile-avatar--${size} ${className}`}
      style={{ ...themeStyle, ...style }}
      aria-hidden="true"
    >
      {profile ? (
        <span className="profile-avatar__initials">{profileInitials(profile.displayName, profile.username)}</span>
      ) : (
        <User size={size === 'xs' ? 14 : size === 'sm' ? 16 : size === 'lg' ? 26 : 20} strokeWidth={1.9} />
      )}
      {showPicture && profile?.avatarDataUrl && (
        <img className="profile-avatar__img" src={profile.avatarDataUrl} alt="" draggable={false} />
      )}
    </span>
  );
}
