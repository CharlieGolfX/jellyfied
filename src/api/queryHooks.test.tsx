import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@/test/renderHook';
import type { Query } from './client';
import { MEDIA, PAGE_SIZE, useInfiniteItems, useLetterIndex, usePrefetchItem, useSetFavorite, useSetPlayed } from './queries';

const api = vi.hoisted(() => ({
  get: undefined as unknown as ReturnType<typeof vi.fn>,
  post: undefined as unknown as ReturnType<typeof vi.fn>,
  delete: undefined as unknown as ReturnType<typeof vi.fn>,
}));
vi.mock('@/auth/AuthProvider', () => ({ useApi: () => api, useSession: () => ({ userId: 'u1' }) }));

let client: QueryClient;
const run = <T,>(hook: () => T) =>
  renderHook(hook, { wrapper: (children) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
const settle = async () => {
  for (let i = 0; i < 4; i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
};

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  api.get = vi.fn(async () => ({ Items: [], TotalRecordCount: 0 }));
  api.post = vi.fn(async () => undefined);
  api.delete = vi.fn(async () => undefined);
});
afterEach(() => client.clear());

describe('useInfiniteItems', () => {
  /** A server with `total` titles. Remembers the pages it was asked for. */
  const library = (total: number) => {
    const asked: [number, number][] = [];
    api.get.mockImplementation(async (_path: string, q: { startIndex: number; limit: number }) => {
      asked.push([q.startIndex, q.limit]);
      const n = Math.max(0, Math.min(q.limit, total - q.startIndex));
      return { Items: Array.from({ length: n }, (_, i) => ({ Id: `t${q.startIndex + i}` })), TotalRecordCount: total };
    });
    return asked;
  };

  it('loads page after page until it has everything', async () => {
    const asked = library(PAGE_SIZE + 50);
    const { result } = run(() => useInfiniteItems({ parentId: 'p' }));
    await settle();
    expect(result.current.hasNextPage).toBe(true);
    expect(result.current.hasPreviousPage).toBe(false);
    await act(() => result.current.fetchNextPage());
    await settle();
    expect(result.current.hasNextPage).toBe(false);
    expect(asked).toEqual([
      [0, 100],
      [100, 100],
    ]);
  });

  it('does not ask for ever when the server has fewer titles than it says', async () => {
    api.get.mockImplementation(async () => ({ Items: [], TotalRecordCount: 500 }));
    const { result } = run(() => useInfiniteItems({ parentId: 'p' }));
    await settle();
    expect(result.current.hasNextPage).toBe(false);
  });

  it('starts in the middle and grows upwards by whole rows, to exactly the start', async () => {
    const asked = library(500);
    const { result } = run(() => useInfiniteItems({ parentId: 'p' }, true, '/Items', 126, 7));
    await settle();
    expect(result.current.hasPreviousPage).toBe(true);
    await act(() => result.current.fetchPreviousPage());
    await settle();
    await act(() => result.current.fetchPreviousPage());
    await settle();
    // 98 is the most whole rows of seven that fit a page; what is left above is 28.
    expect(asked).toEqual([
      [126, 100],
      [28, 98],
      [0, 28],
    ]);
    expect(result.current.hasPreviousPage).toBe(false);
    expect(result.current.data!.pages.flatMap((p) => p.Items).map((i) => i.Id)).toEqual(Array.from({ length: 226 }, (_, i) => `t${i}`));
  });

  it('shows every title once in a random order, and keeps that order when loaded again', async () => {
    const all = Array.from({ length: 230 }, (_, i) => `t${i}`);
    let shuffled = 0;
    api.get.mockImplementation(async (_path: string, q: { ids?: string[]; sortBy?: string; limit?: number; parentId: string }) => {
      expect(q.parentId).toBe('p');
      if (q.ids) return { Items: q.ids.map((Id) => ({ Id })), TotalRecordCount: q.ids.length };
      // Another order each time, as the server does it.
      expect(q.sortBy).toBe('Random');
      shuffled++;
      const Items = [...all.slice(shuffled * 40), ...all.slice(0, shuffled * 40)].map((Id) => ({ Id }));
      return { Items: Items.slice(0, q.limit), TotalRecordCount: all.length };
    });
    const { result } = run(() => useInfiniteItems({ parentId: 'p', sortBy: 'Random', sortOrder: 'Ascending' }));
    const shown = () => result.current.data!.pages.flatMap((p) => p.Items).map((i) => i.Id);
    await settle();
    expect(result.current.data!.pages[0].TotalRecordCount).toBe(230);
    while (result.current.hasNextPage) {
      await act(() => result.current.fetchNextPage());
      await settle();
    }
    const first = shown();
    expect(first).toHaveLength(230);
    expect(new Set(first).size).toBe(230);
    await act(() => client.invalidateQueries({ queryKey: [MEDIA] }));
    await settle();
    expect(shown()).toEqual(first);
    expect(shuffled).toBe(1);
  });

  it('waits until it is wanted', async () => {
    const asked = library(10);
    run(() => useInfiniteItems({}, false));
    await settle();
    expect(asked).toEqual([]);
  });
});

describe('useLetterIndex', () => {
  // 100 titles: 5 under "#" (before A), 40 before M, 10 under M.
  const index = async (letter: string, order: 'Ascending' | 'Descending') => {
    api.get.mockImplementation(async (_path: string, q: Query) => {
      if (q.nameLessThan === 'A') return { TotalRecordCount: 5 };
      if (q.nameLessThan === 'M') return { TotalRecordCount: 40 };
      if (q.nameStartsWith === 'M') return { TotalRecordCount: 10 };
      return { TotalRecordCount: 100 };
    });
    const { result } = run(() => useLetterIndex({ parentId: 'p' }, letter, order));
    await settle();
    return result.current.data;
  };

  it.each([
    ['M', 'Ascending', 40],
    ['#', 'Ascending', 0],
    ['M', 'Descending', 50],
    ['#', 'Descending', 95],
  ] as const)('%s in a list that is %s is at %s', async (letter, order, at) => expect(await index(letter, order)).toBe(at));

  it('asks nothing without a letter', async () => {
    await index('', 'Ascending');
    expect(api.get).not.toHaveBeenCalled();
  });
});

describe('marking a title', () => {
  const key = [MEDIA, 'items', 'list'];
  const list = (Played: boolean, IsFavorite = false) => ({
    Items: [{ Id: 'a', UserData: { Played, IsFavorite, PlaybackPositionTicks: 7 } }],
  });
  const data = () => client.getQueryData<ReturnType<typeof list>>(key)!.Items[0].UserData;
  beforeEach(() => client.setQueryData(key, list(false)));

  it('as watched shows at once, and is sent', async () => {
    let answer = () => {};
    api.post.mockImplementation(() => new Promise<void>((resolve) => (answer = resolve)));
    const { result } = run(() => useSetPlayed());
    act(() => result.current.mutate({ id: 'a', played: true }));
    await settle();
    expect(data()).toMatchObject({ Played: true, PlaybackPositionTicks: 0, UnplayedItemCount: 0 });
    expect(api.post).toHaveBeenCalledWith('/UserPlayedItems/a', undefined, { userId: 'u1' });
    await act(async () => answer());
  });

  it('is taken back when the server refuses', async () => {
    api.delete.mockRejectedValue(new Error('no'));
    client.setQueryData(key, list(true));
    const { result } = run(() => useSetPlayed());
    act(() => result.current.mutate({ id: 'a', played: false }));
    await settle();
    expect(api.delete).toHaveBeenCalledWith('/UserPlayedItems/a', { userId: 'u1' });
    expect(data()).toMatchObject({ Played: true, PlaybackPositionTicks: 7 });
  });

  it('as a favourite, and not', async () => {
    const { result } = run(() => useSetFavorite());
    act(() => result.current.mutate({ id: 'a', favorite: true }));
    await settle();
    expect(data().IsFavorite).toBe(true);
    act(() => result.current.mutate({ id: 'a', favorite: false }));
    await settle();
    expect(data().IsFavorite).toBe(false);
    expect([api.post.mock.calls[0][0], api.delete.mock.calls[0][0]]).toEqual(['/UserFavoriteItems/a', '/UserFavoriteItems/a']);
  });

  it('is not undone by a list that was already on its way, while other lists carry on loading', async () => {
    const answers: Record<string, () => void> = {};
    const slow = (name: string, value: unknown) =>
      client
        .fetchQuery({ queryKey: [MEDIA, 'items', name], queryFn: () => new Promise((resolve) => (answers[name] = () => resolve(value))) })
        .catch(() => {});
    client.setQueryData([MEDIA, 'items', 'other'], { Items: [{ Id: 'b', UserData: {} }] });
    client.setQueryDefaults([MEDIA], { staleTime: 0 });
    void slow('list', list(false));
    void slow('other', {
      Items: [
        { Id: 'b', UserData: {} },
        { Id: 'c', UserData: {} },
      ],
    });
    vi.spyOn(client, 'invalidateQueries').mockResolvedValue();
    const { result } = run(() => useSetPlayed());
    act(() => result.current.mutate({ id: 'a', played: true }));
    await settle();
    answers.list();
    answers.other();
    await settle();
    expect(data().Played).toBe(true);
    expect(client.getQueryData<{ Items: unknown[] }>([MEDIA, 'items', 'other'])!.Items).toHaveLength(2);
  });
});

describe('usePrefetchItem', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('loads an item the mouse rests on, not one it passes over or a finger taps', async () => {
    const { result } = run(() => usePrefetchItem('film'));
    result.current.onPointerEnter({ pointerType: 'mouse' });
    await vi.advanceTimersByTimeAsync(149);
    result.current.onPointerLeave();
    result.current.onPointerEnter({ pointerType: 'touch' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.get).not.toHaveBeenCalled();
    result.current.onPointerEnter({ pointerType: 'mouse' });
    await vi.advanceTimersByTimeAsync(150);
    expect(api.get).toHaveBeenCalledExactlyOnceWith('/Items/film', { userId: 'u1' });
  });
});
