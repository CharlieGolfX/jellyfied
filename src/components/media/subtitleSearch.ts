import type { BaseItemDto } from '@/api/types';
import { useCurrentUser } from '@/auth/AuthProvider';

const SEARCHABLE = new Set(['Movie', 'Episode', 'Video', 'MusicVideo', 'Trailer']);

/** Videos the server can look for subtitles for: ones with a file on disk. */
export function supportsSubtitleSearch(item: Pick<BaseItemDto, 'Type' | 'IsFolder' | 'LocationType'>): boolean {
  return SEARCHABLE.has(item.Type) && !item.IsFolder && item.LocationType !== 'Virtual';
}

/** Downloading subtitles needs administrator rights or the subtitle-management permission. */
export function useCanFindSubtitles(): boolean {
  const { data } = useCurrentUser();
  return Boolean(data?.Policy?.IsAdministrator || data?.Policy?.EnableSubtitleManagement);
}
