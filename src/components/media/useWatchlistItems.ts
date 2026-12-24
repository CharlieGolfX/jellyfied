import { useEffect, useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { itemsByIds } from '@/api/ids';
import { CARD_QUERY, MEDIA } from '@/api/queries';
import type { BaseItemDto } from '@/api/types';
import { useApi, useSession } from '@/auth/AuthProvider';
import { isFinished, pruneWatchlist, useWatchlist } from '@/lib/watchlist';

/**
 * The items on the watchlist, in its order. What has been watched since, or is no longer on the
 * server, is taken off the list as it is found.
 */
export function useWatchlistItems(): { items: BaseItemDto[] | undefined; loading: boolean } {
  const api = useApi();
  const { userId } = useSession();
  const ids = useWatchlist();
  const query = useQuery({
    queryKey: [MEDIA, 'watchlist', ids],
    queryFn: async () => ({ ids, items: await itemsByIds(api, ids, { ...CARD_QUERY, userId }) }),
    enabled: ids.length > 0,
    // Taking one off shouldn't blank the row while the rest load again.
    placeholderData: keepPreviousData,
  });

  const answer = query.isPlaceholderData ? undefined : query.data;
  useEffect(() => {
    if (!answer) return;
    const found = new Map(answer.items.map((i) => [i.Id, i]));
    const drop = answer.ids.filter((id) => {
      const item = found.get(id);
      return !item || isFinished(item);
    });
    if (drop.length) pruneWatchlist(drop);
  }, [answer]);

  const items = useMemo(() => {
    if (ids.length === 0) return [];
    if (!query.data) return undefined;
    const found = new Map(query.data.items.map((i) => [i.Id, i]));
    return ids.flatMap((id) => {
      const item = found.get(id);
      return item && !isFinished(item) ? [item] : [];
    });
  }, [ids, query.data]);

  return { items, loading: ids.length > 0 && query.isLoading };
}
