import { useEffect, useRef, useState } from 'react';
import { ListMusic, Plus, Sparkles } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { ARGlassModal } from './glass/ARGlassModal';
import { ARGlassButton } from './glass/ARGlass';

/** Create-playlist dialog. */
export function PlaylistModal() {
  const open = useAppStore((s) => s.playlistModalOpen);
  const setOpen = useAppStore((s) => s.setPlaylistModalOpen);
  const createPlaylist = useAppStore((s) => s.createPlaylist);
  const openDetail = useAppStore((s) => s.openDetail);
  const [name, setName] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setName('');
      const t = window.setTimeout(() => inputRef.current?.focus(), 120);
      return () => window.clearTimeout(t);
    }
  }, [open]);

  const submit = () => {
    const id = createPlaylist(name);
    if (!id) return;
    setOpen(false);
    useAppStore.setState({ nav: 'library', libraryTab: 'playlists' });
    openDetail({ kind: 'userPlaylist', id });
  };

  return (
    <ARGlassModal
      open={open}
      onClose={() => setOpen(false)}
      eyebrow="Your library"
      title="New playlist"
      description="Give it a name. You can add songs from any track’s ••• menu afterwards."
      size="sm"
      footer={
        <div className="playlist-modal__footer">
          <ARGlassButton size="sm" layer={134} onClick={() => setOpen(false)}>Cancel</ARGlassButton>
          <ARGlassButton size="sm" tone="primary" layer={134} disabled={!name.trim()} onClick={submit}>
            <Plus size={15} strokeWidth={2.2} aria-hidden="true" />
            <span>Create playlist</span>
          </ARGlassButton>
        </div>
      }
    >
      <div className="playlist-modal__art" aria-hidden="true">
        <span className="playlist-modal__art-tile"><ListMusic size={26} strokeWidth={1.7} /></span>
        <span className="playlist-modal__art-copy">
          <Sparkles size={14} aria-hidden="true" /> Personal playlists live only in this browser.
        </span>
      </div>
      <label className="field-label" htmlFor="new-playlist-name">Playlist name</label>
      <input
        id="new-playlist-name"
        ref={inputRef}
        className="text-field"
        type="text"
        value={name}
        maxLength={42}
        placeholder="e.g. Rainy window, slow coffee"
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            submit();
          }
        }}
        autoComplete="off"
      />
      <div className="field-hint">{name.trim().length}/42 · {name.trim() ? 'Ready when you are.' : 'A name is required.'}</div>
    </ARGlassModal>
  );
}
