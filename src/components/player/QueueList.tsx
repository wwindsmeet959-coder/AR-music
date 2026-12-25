import { Trash2 } from 'lucide-react';
import { Artwork } from '../../data/Artwork';
import { byId, formatDuration } from '../../data/catalog';
import { useAppStore } from '../../store/useAppStore';
import { EqualizerBars } from '../cards';

/**
 * Shared queue list — used inside the mobile queue sheet and as the right
 * "up next" column of the full-screen player on wide viewports.
 * Rows can be dragged to reorder the queue (HTML5 drag & drop).
 */
export function QueueList({ className = '' }: { className?: string }) {
  const queue = useAppStore((s) => s.queue);
  const queueIndex = useAppStore((s) => s.queueIndex);
  const currentTrackId = useAppStore((s) => s.currentTrackId);
  const playFromQueue = useAppStore((s) => s.playFromQueue);
  const removeFromQueue = useAppStore((s) => s.removeFromQueue);
  const reorderQueue = useAppStore((s) => s.reorderQueue);

  return (
    <div className={`queue-list ${className}`}>
      {queue.length === 0 && <div className="track-empty">Queue is empty.</div>}
      {queue.map((id, i) => {
        const t = byId.track(id);
        if (!t) return null;
        const artist = byId.artist(t.artistId);
        const isCurrent = id === currentTrackId || i === queueIndex;
        return (
          <div
            key={`${id}-${i}`}
            className={`queue-row ${isCurrent ? 'is-current' : ''}`}
            draggable
            data-queue-row={i}
            onDragStart={(e) => {
              e.dataTransfer.setData('text/plain', String(i));
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const from = Number(e.dataTransfer.getData('text/plain'));
              if (!Number.isFinite(from)) return;
              let to = -1;
              const target = (e.currentTarget as HTMLElement).closest('[data-queue-row]');
              if (target) to = Number((target as HTMLElement).dataset.queueRow ?? '-1');
              if (!Number.isFinite(to) || to < 0) return;
              reorderQueue(from, to);
            }}
            onDragEnd={() => {
              /* drag is over */
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              useAppStore.getState().setContextMenu({ x: e.clientX, y: e.clientY, trackId: id, source: 'queue', queueIndex: i });
            }}
          >
            <button type="button" className="queue-row__main" onClick={() => playFromQueue(i)} aria-label={`Play ${t.title}`}>
              <span className="queue-row__index" aria-hidden="true">
                {isCurrent ? <EqualizerBars playing={useAppStore.getState().isPlaying} /> : i + 1}
              </span>
              <span className="queue-row__art" aria-hidden="true">
                <Artwork artStyle={t.artStyle} palette={t.palette} title={t.title} src={t.remote?.artworkUrl} />
              </span>
              <span className="queue-row__meta">
                <span className="queue-row__title">{t.title}</span>
                <span className="queue-row__artist">{artist?.name}</span>
              </span>
              <span className="queue-row__dur">{formatDuration(t.duration)}</span>
            </button>
            {i !== queueIndex && (
              <button
                type="button"
                className="queue-row__remove"
                aria-label={`Remove ${t.title} from queue`}
                onClick={() => removeFromQueue(i)}
              >
                <Trash2 size={15} strokeWidth={1.9} aria-hidden="true" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
