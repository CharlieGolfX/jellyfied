import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { inParts } from '@/api/ids';
import { MEDIA } from '@/api/queries';
import type { ItemsResult } from '@/api/types';
import { useApi, useSession } from '@/auth/AuthProvider';
import { buildNotifications, NOTIFICATION_DAYS, type MediaNotification } from '@/lib/notifications';

const REFRESH = 15 * 60_000;

/** The start of the day `NOTIFICATION_DAYS` ago: the same all day, so the query stays the same. */
function since(now = new Date()): string {
  const d = new Date(now.getTime() - NOTIFICATION_DAYS * 86_400_000);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

/**
 * New episodes of the user's favorite shows and new albums by their favorite artists, from the last
 * month. Refreshed now and then, and whenever the library changes (the queries are under MEDIA).
 */
export function useMediaNotifications(): MediaNotification[] {
  const api = useApi();
  const { userId } = useSession();

  const favorites = useQuery({
    queryKey: [MEDIA, 'notify-favorites', userId],
    queryFn: () =>
      api.getInBackground<ItemsResult>('/Items', {
        userId,
        filters: 'IsFavorite',
        includeItemTypes: ['Series', 'MusicArtist'],
        recursive: true,
        enableImages: false,
        enableUserData: false,
      }),
    staleTime: 5 * 60_000,
    refetchInterval: REFRESH,
  });
  const favs = favorites.data?.Items ?? [];
  const seriesIds = favs.filter((i) => i.Type === 'Series').map((i) => i.Id);
  const artistIds = favs.filter((i) => i.Type === 'MusicArtist').map((i) => i.Id);
  const from = since();

  const fresh = useQuery({
    queryKey: [MEDIA, 'notify-new', userId, seriesIds, artistIds, from],
    queryFn: async () => {
      const recent = {
        userId,
        recursive: true,
        sortBy: 'DateCreated',
        sortOrder: 'Descending',
        minDateCreated: from,
        fields: ['DateCreated'],
      };
      const [episodes, albums] = await Promise.all([
        seriesIds.length
          ? api.getInBackground<ItemsResult>('/Items', { ...recent, includeItemTypes: 'Episode', isMissing: false, limit: 300 })
          : null,
        Promise.all(
          inParts(artistIds).map((part) =>
            api.getInBackground<ItemsResult>('/Items', { ...recent, includeItemTypes: 'MusicAlbum', artistIds: part, limit: 50 }),
          ),
        ),
      ]);
      // An album by artists from more than one part comes back with each.
      const byId = new Map(albums.flatMap((a) => a.Items).map((a) => [a.Id, a]));
      return { episodes: episodes?.Items ?? [], albums: [...byId.values()] };
    },
    enabled: seriesIds.length + artistIds.length > 0,
    staleTime: 5 * 60_000,
    refetchInterval: REFRESH,
  });

  const data = fresh.data;
  const seriesKey = seriesIds.join(',');
  return useMemo(() => (data ? buildNotifications(data.episodes, data.albums, new Set(seriesKey.split(','))) : []), [data, seriesKey]);
}
