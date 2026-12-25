import { byId } from '../data/catalog';
import type { Track } from '../data/types';
import { saveOfflineAudio } from './offlineStore';

export interface DownloadedAudio {
  videoId: string;
  blob: Blob;
  mimeType: string;
  quality: string;
  filename: string;
  size: number;
}

function videoIdOf(track: Track): string | null {
  const id = track.remote?.videoId || (track.id.startsWith('ytm-') ? track.id.slice(4) : '');
  return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

export function canDownloadTrack(track: Track | undefined | null): boolean {
  return Boolean(track && videoIdOf(track));
}

export function downloadVideoId(track: Track): string | null {
  return videoIdOf(track);
}

function fileNameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ''));
    } catch {
      /* fall through */
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain?.[1]?.trim() || null;
}

function extensionFor(mimeType: string): string {
  if (mimeType.includes('opus')) return 'opus';
  if (mimeType.includes('mp4') || mimeType.includes('m4a')) return 'm4a';
  if (mimeType.includes('mpeg')) return 'mp3';
  return 'webm';
}

export function safeFileName(title: string, artist: string, mimeType: string): string {
  const clean = (s: string) =>
    s
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'Unknown';
  return `${clean(title)} - ${clean(artist)}.${extensionFor(mimeType)}`;
}

/** Fetch the best-quality audio stream for a live song and store it for offline playback. */
export async function downloadTrackAudio(track: Track): Promise<DownloadedAudio> {
  const videoId = videoIdOf(track);
  if (!videoId) throw new Error('Only streaming songs can be downloaded.');
  const title = track.title;
  const artist = track.remote?.artistLine || byId.artist(track.artistId)?.name || 'Unknown artist';
  const params = new URLSearchParams({ title, artist, quality: 'high' });
  let res: Response;
  try {
    res = await fetch(`/api/download/${encodeURIComponent(videoId)}?${params.toString()}`, {
      headers: { Accept: 'audio/*,*/*' },
    });
  } catch {
    throw new Error('Could not reach the download service. Check your connection and try again.');
  }
  if (!res.ok) {
    let message = `Download failed (${res.status}).`;
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      if (body?.error?.message) message = body.error.message;
    } catch {
      /* keep generic message */
    }
    throw new Error(message);
  }
  const mimeType = (res.headers.get('Content-Type') || 'audio/webm').split(';')[0];
  const blob = await res.blob();
  if (!blob.size) throw new Error('The downloaded file was empty. Please try again.');
  const bitrate = res.headers.get('X-Stream-Bitrate');
  const codec = res.headers.get('X-Stream-Codec');
  const qualityHeader = res.headers.get('X-Stream-Quality');
  const quality =
    qualityHeader?.trim() ||
    [bitrate ? `${bitrate} kbps` : '', codec ? codec.toUpperCase() : ''].filter(Boolean).join(' · ') ||
    'High quality';
  const filename =
    fileNameFromDisposition(res.headers.get('Content-Disposition')) || safeFileName(title, artist, mimeType);

  await saveOfflineAudio({
    videoId,
    blob,
    mimeType,
    title,
    artist,
    quality,
    filename,
    size: blob.size,
    savedAt: Date.now(),
  });

  return { videoId, blob, mimeType, quality, filename, size: blob.size };
}

/** Hand the blob to the browser / WebView download manager (best-effort). */
export function saveBlobToDevice(blob: Blob, filename: string): void {
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (err) {
    console.warn('[AR MUSIC] Could not hand the file to the download manager', err);
  }
}
