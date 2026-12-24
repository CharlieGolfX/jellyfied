import { useQuery } from '@tanstack/react-query';
import { useItem } from '@/api/queries';
import type { BaseItemDto, ItemsResult } from '@/api/types';
import { useApi, useSession } from '@/auth/AuthProvider';

/**
 * What plays after this item: the next entry of the queue it was started with, or the next episode.
 * `position` is the item's place in the queue, which can hold the same item more than once.
 */
export function useUpNext(itemId: string, item: BaseItemDto | undefined, queue: string[] | undefined, position?: number) {
  const api = useApi();
  const { userId } = useSession();
  const queueIndex = !queue ? -1 : position !== undefined && queue[position] === itemId ? position : queue.indexOf(itemId);
  const nextFromQueue = queue && queueIndex >= 0 && queueIndex < queue.length - 1 ? queue[queueIndex + 1] : undefined;
  const nextEpisode = useQuery({
    queryKey: ['next-episode', itemId],
    queryFn: () =>
      api.get<ItemsResult>(`/Shows/${item!.SeriesId}/Episodes`, {
        userId,
        startItemId: itemId,
        limit: 2,
        isMissing: false,
        fields: ['PrimaryImageAspectRatio'],
      }),
    enabled: !nextFromQueue && item?.Type === 'Episode' && Boolean(item.SeriesId),
    staleTime: Infinity,
  });
  const nextId = nextFromQueue ?? nextEpisode.data?.Items.find((i) => i.Id !== itemId)?.Id;
  const { data: nextItem } = useItem(nextId);
  /** Where the next one is in the queue, when it is from there. */
  const nextIndex = nextFromQueue ? queueIndex + 1 : undefined;
  return { nextId, nextItem, nextIndex };
}
