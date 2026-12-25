import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ChevronRight, Disc3, Download, Heart, HeartOff, ListMinus, ListPlus, ListStart, Play, Plus, Trash2 } from 'lucide-react';
import { byId } from '../../data/catalog';
import { useAppStore } from '../../store/useAppStore';
import { ARGlassPanel } from './ARGlass';

/** ARGlassContextMenu — floating liquid glass menu for tracks and queue rows. */
export function ARGlassContextMenu() {
  const menu = useAppStore((s) => s.contextMenu);
  const setMenu = useAppStore((s) => s.setContextMenu);
  if (!menu) return null;
  return createPortal(<ContextMenuInner key={`${menu.trackId}-${menu.x}-${menu.y}`} />, document.body);
}

function ContextMenuInner() {
  const menu = useAppStore((s) => s.contextMenu)!;
  const setMenu = useAppStore((s) => s.setContextMenu);
  const liked = useAppStore((s) => s.likedTrackIds.includes(menu.trackId));
  const downloaded = useAppStore((s) => s.downloadedTrackIds.includes(menu.trackId));
  const downloading = useAppStore((s) => s.downloadingTrackIds.includes(menu.trackId));
  const userPlaylists = useAppStore((s) => s.userPlaylists);
  const { playNext, addToQueue, toggleLike, toggleDownload, addToPlaylist, removeFromQueue, removeFromPlaylist, showToast } = useAppStore.getState();
  const [view, setView] = useState<'root' | 'playlists'>('root');
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(() => {
    const width = 252;
    const estHeight = 330;
    return {
      left: Math.max(12, Math.min(menu.x, window.innerWidth - width - 12)),
      top: Math.max(12, Math.min(menu.y, window.innerHeight - estHeight - 12)),
    };
  });

  const close = () => setMenu(null);

  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const left = Math.max(10, Math.min(menu.x, window.innerWidth - r.width - 10));
    const top = Math.max(10, Math.min(menu.y, window.innerHeight - r.height - 10));
    if (Math.abs(left - pos.left) > 1 || Math.abs(top - pos.top) > 1) setPos({ left, top });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    const onScroll = () => close();
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const track = byId.track(menu.trackId);
  if (!track) return null;
  const artist = byId.artist(track.artistId);
  const album = byId.album(track.albumId);

  const run = (fn: () => void) => {
    fn();
    close();
  };

  return (
    <ARGlassPanel
      ref={panelRef}
      kind="menu"
      layer={130}
      radius={24}
      mode="card"
      dragStrength={0.08}
      look={{ frost: 1.04, shadow: 1.15, tint: 0.07, thickness: 1.05, dim: 0.1 }}
      className="ar-context-menu"
      style={{ left: pos.left, top: pos.top }}
      role="menu"
      aria-label={`Options for ${track.title}`}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="ctx-head">
        <div className="eyebrow">{view === 'root' ? 'Track options' : 'Add to playlist'}</div>
        <div className="ctx-title">{view === 'root' ? track.title : 'Choose a playlist'}</div>
        <div className="ctx-sub">{view === 'root' ? `${artist?.name} · ${album?.title}` : 'Plays in your personal collection'}</div>
      </div>
      <div className="ctx-rule" />
      {view === 'root' ? (
        <div className="ctx-items">
          <MenuButton icon={<Play size={16} />} label="Play next" onClick={() => run(() => playNext(track.id))} />
          <MenuButton icon={<ListPlus size={16} />} label="Add to queue" onClick={() => run(() => addToQueue(track.id))} />
          <MenuButton
            icon={<Download size={16} />}
            label={downloading ? 'Downloading…' : downloaded ? 'Remove download' : 'Download high quality'}
            onClick={() => {
              if (downloading) return;
              run(() => {
                void toggleDownload(track.id);
              });
            }}
          />
          <MenuButton
            icon={liked ? <HeartOff size={16} /> : <Heart size={16} />}
            label={liked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
            onClick={() => run(() => toggleLike(track.id))}
          />
          <MenuButton icon={<ListStart size={16} />} label="Add to playlist" trailing={<ChevronRight size={15} />} onClick={() => setView('playlists')} />
          {menu.source === 'queue' && typeof menu.queueIndex === 'number' && (
            <MenuButton icon={<ListMinus size={16} />} label="Remove from queue" onClick={() => run(() => { removeFromQueue(menu.queueIndex!); showToast('Removed from queue'); })} />
          )}
          {menu.source === 'playlist' && menu.playlistId && (
            <MenuButton
              icon={<Trash2 size={16} />}
              label="Remove from this playlist"
              onClick={() => run(() => { removeFromPlaylist(menu.playlistId!, track.id); showToast('Removed from playlist'); })}
            />
          )}
          <div className="ctx-rule" />
          <div className="ctx-meta">
            <Disc3 size={14} aria-hidden="true" />
            <span>{album?.title} · {track.year} · {track.quality}</span>
          </div>
        </div>
      ) : (
        <div className="ctx-items">
          <MenuButton icon={<ArrowLeft size={16} />} label="Back" onClick={() => setView('root')} />
          {userPlaylists.length === 0 && <div className="ctx-empty">No personal playlists yet. Create one in Your Library.</div>}
          {userPlaylists.slice(0, 5).map((p) => (
            <MenuButton
              key={p.id}
              icon={<span className="ctx-dot" style={{ background: p.palette.accent }} />}
              label={p.name}
              trailing={<Plus size={14} />}
              onClick={() => run(() => addToPlaylist(p.id, track.id))}
            />
          ))}
        </div>
      )}
    </ARGlassPanel>
  );
}

function MenuButton({ icon, label, onClick, trailing }: { icon: React.ReactNode; label: string; onClick: () => void; trailing?: React.ReactNode }) {
  return (
    <button type="button" role="menuitem" className="ctx-item" onClick={onClick}>
      <span className="ctx-item__icon" aria-hidden="true">{icon}</span>
      <span className="ctx-item__label">{label}</span>
      {trailing && <span className="ctx-item__trail" aria-hidden="true">{trailing}</span>}
    </button>
  );
}
