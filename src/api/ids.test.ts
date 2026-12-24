import { describe, expect, it, vi } from 'vitest';
import type { JellyfinApi } from './client';
import { addIds, inParts, itemsByIds } from './ids';

const ids = Array.from({ length: 250 }, (_, i) => `i${i}`);

describe('long lists of ids', () => {
  it('are cut into parts that fit an address', () => {
    expect(inParts(ids).map((p) => p.length)).toEqual([100, 100, 50]);
    expect(inParts(ids).flat()).toEqual(ids);
    expect(inParts([])).toEqual([]);
  });

  it('are looked up in parts, and come back in their own order without what the server lacks', async () => {
    // The server answers in an order of its own, and i7 has been deleted.
    const get = vi.fn(async (_path: string, q: { ids: string[] }) => ({
      Items: q.ids
        .toReversed()
        .filter((id) => id !== 'i7')
        .map((Id) => ({ Id })),
    }));
    const found = await itemsByIds({ get } as unknown as JellyfinApi, [...ids, 'i3'], { userId: 'u1' });
    expect(get.mock.calls.map(([path, q]) => [path, q.ids.length])).toEqual([
      ['/Items', 100],
      ['/Items', 100],
      ['/Items', 50],
    ]);
    expect(get.mock.calls[0][1]).toMatchObject({ userId: 'u1' });
    expect(found.map((i) => i.Id)).toEqual([...ids.filter((id) => id !== 'i7'), 'i3']);
  });

  it('fail as a whole when a part does, so nothing passes for deleted', async () => {
    const get = vi.fn().mockResolvedValueOnce({ Items: [] }).mockRejectedValue(new Error('offline'));
    await expect(itemsByIds({ get } as unknown as JellyfinApi, ids)).rejects.toThrow('offline');
  });

  it('are added one part after the other, so they keep their order', async () => {
    let busy = false;
    const added: string[] = [];
    const post = vi.fn(async (_path: string, _body: unknown, q: { ids: string[]; userId: string }) => {
      expect(busy).toBe(false);
      busy = true;
      await new Promise((r) => setTimeout(r));
      added.push(...q.ids);
      busy = false;
    });
    await addIds({ post } as unknown as JellyfinApi, '/Playlists/p/Items', ids, { userId: 'u1' });
    expect(added).toEqual(ids);
    expect(post).toHaveBeenCalledTimes(3);
  });
});
