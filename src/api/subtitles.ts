import type { JellyfinApi } from './client';
import type { RemoteSubtitleInfo } from './generated';
import type { BaseItemDto, MediaStream } from './types';

export type { RemoteSubtitleInfo };

/**
 * Finding subtitles through the server's subtitle providers (the OpenSubtitles plugin and the
 * like). The server does the searching and downloading, and keeps the file next to the video.
 */

/** Exact matches for the file first, then the most downloaded; machine translations last. */
export function sortSubtitleResults(results: RemoteSubtitleInfo[]): RemoteSubtitleInfo[] {
  const rank = (r: RemoteSubtitleInfo) => (r.MachineTranslated || r.AiTranslated ? 2 : r.IsHashMatch ? 0 : 1);
  return [...results].sort((a, b) => rank(a) - rank(b) || (b.DownloadCount ?? 0) - (a.DownloadCount ?? 0));
}

export async function searchSubtitles(
  api: JellyfinApi,
  itemId: string,
  language: string,
  signal?: AbortSignal,
): Promise<RemoteSubtitleInfo[]> {
  const results = await api.get<RemoteSubtitleInfo[] | null>(
    `/Items/${encodeURIComponent(itemId)}/RemoteSearch/Subtitles/${encodeURIComponent(language)}`,
    { isPerfectMatch: false },
    signal,
  );
  return sortSubtitleResults(results ?? []);
}

export function downloadSubtitle(api: JellyfinApi, itemId: string, subtitleId: string): Promise<unknown> {
  return api.post(`/Items/${encodeURIComponent(itemId)}/RemoteSearch/Subtitles/${encodeURIComponent(subtitleId)}`);
}

/**
 * What tells a subtitle track apart: its file for one beside the video, its place in the file for
 * an embedded one. Not the index alone, since a new file can take the index of one sorted after it.
 */
export function subtitleKey(stream: Pick<MediaStream, 'Index' | 'Path'>): string {
  return stream.Path || `#${stream.Index}`;
}

/** The item's subtitle tracks now, to tell a newly added one apart later. */
export async function currentSubtitleKeys(api: JellyfinApi, itemId: string): Promise<string[]> {
  const item = await api.get<BaseItemDto & { MediaStreams?: MediaStream[] }>(`/Items/${itemId}`, { userId: api.userId });
  return subtitleStreamsOf(item).map(subtitleKey);
}

/** The subtitle tracks of an item fetched on its own. */
export function subtitleStreamsOf(item: BaseItemDto & { MediaStreams?: MediaStream[] }): MediaStream[] {
  return (item.MediaStreams ?? []).filter((s) => s.Type === 'Subtitle');
}

/**
 * After a download the server adds the file to the item in the background, which takes a few
 * seconds. Looks until a subtitle track shows up that wasn't there before, and returns it.
 */
export async function waitForNewSubtitle(
  api: JellyfinApi,
  itemId: string,
  knownKeys: string[],
  { tries = 15, interval = 2000, signal }: { tries?: number; interval?: number; signal?: AbortSignal } = {},
): Promise<MediaStream | null> {
  const known = new Set(knownKeys);
  for (let i = 0; i < tries; i++) {
    if (signal?.aborted) return null;
    if (i > 0) await new Promise((r) => setTimeout(r, interval));
    if (signal?.aborted) return null;
    try {
      const item = await api.get<BaseItemDto & { MediaStreams?: MediaStream[] }>(`/Items/${itemId}`, { userId: api.userId });
      const added = subtitleStreamsOf(item).find((s) => !known.has(subtitleKey(s)));
      if (added) return added;
    } catch {
      // Try again: the item may be in the middle of being refreshed.
    }
  }
  return null;
}
