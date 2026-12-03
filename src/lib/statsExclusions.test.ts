import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JellyfinApi } from '@/api/client';
import type { BaseItemDto } from '@/api/types';
import type { Playtime } from './playtime';
import { countsInStats, excludeFromPlaytime, playedInLibraries, readExcludedLibraries, saveExcludedLibraries } from './statsExclusions';

afterEach(() => vi.unstubAllGlobals());

/** The played titles as the stats know them, with when the server last saw each played. */
const playedTitles = (entries: [id: string, last?: string, seriesId?: string][]) =>
  new Map(
    entries.map(([Id, last, SeriesId]) => [
      Id,
      { Id, Type: SeriesId ? 'Episode' : 'Movie', SeriesId, UserData: { LastPlayedDate: last } } as BaseItemDto,
    ]),
  );
const recent = '2026-11-30T10:00:00Z';

describe('leaving titles out of the playtime', () => {
  it("takes their time off each day's total and drops them, leaving music alone", () => {
    const playtime: Playtime = {
      version: 2,
      days: {
        '2026-11-01': { v: 5000, a: 300, i: { kept: [2000, 1, 2000], gone: [3000, 1, 3000] } },
        '2026-11-02': { v: 1000, a: 0, i: { gone: [1000, 0, 1000] } },
      },
      since: '2026-10-01',
    };
    const out = excludeFromPlaytime(playtime, new Set(['gone']));
    expect(out.days['2026-11-01']).toEqual({ v: 2000, a: 300, i: { kept: [2000, 1, 2000] } });
    expect(out.days['2026-11-02']).toEqual({ v: 0, a: 0, i: {} });
    expect(out.since).toBe('2026-10-01');
    // The account's own copy is not changed.
    expect(playtime.days['2026-11-02'].v).toBe(1000);
  });
});

const views = (...ids: string[]) => ({ Items: ids.map((Id) => ({ Id, Type: 'CollectionFolder' })), TotalRecordCount: ids.length });

describe('finding what was played in a library', () => {
  const page = (items: { Id: string; last?: string }[], total = items.length) => ({
    Items: items.map((i) => ({ Id: i.Id, Type: 'Movie', UserData: { LastPlayedDate: i.last } })),
    TotalRecordCount: total,
  });

  it('goes through what was played last, until it is older than the playtime kept', async () => {
    const get = vi.fn((path: string, q: { parentId: string; startIndex: number }) =>
      Promise.resolve(
        path === '/UserViews'
          ? views('kids', 'other')
          : q.parentId === 'kids'
            ? page([
                { Id: 'cartoon', last: '2026-11-30T10:00:00Z' },
                { Id: 'not-mine', last: '2026-11-20T10:00:00Z' },
                { Id: 'old', last: '2024-01-01T10:00:00Z' },
                { Id: 'never' },
              ])
            : page([]),
      ),
    );
    const api = { userId: 'u', get } as unknown as JellyfinApi;
    const found = await playedInLibraries(
      api,
      'u',
      ['kids', 'other'],
      playedTitles([
        ['cartoon', recent],
        ['elsewhere', recent],
      ]),
      '2025-12-01',
    );
    expect([...found]).toEqual(['cartoon']);
    expect(get).toHaveBeenCalledWith(
      '/Items',
      expect.objectContaining({ parentId: 'kids', recursive: true, sortBy: 'DatePlayed', sortOrder: 'Descending', startIndex: 0 }),
      undefined,
    );
  });

  it('reads further pages while the plays are recent enough', async () => {
    const full = Array.from({ length: 200 }, (_, i) => ({ Id: `m${i}`, last: '2026-11-30T10:00:00Z' }));
    const get = vi
      .fn()
      .mockResolvedValueOnce(views('kids'))
      .mockResolvedValueOnce(page(full, 201))
      .mockResolvedValueOnce(page([{ Id: 'last-one', last: '2026-11-29T10:00:00Z' }], 201));
    const api = { userId: 'u', get } as unknown as JellyfinApi;
    const found = await playedInLibraries(
      api,
      'u',
      ['kids'],
      playedTitles([
        ['m5', recent],
        ['last-one', recent],
      ]),
      '2025-12-01',
    );
    expect([...found].sort()).toEqual(['last-one', 'm5']);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it("leaves out libraries the user can't open, which Jellyfin would answer with 401", async () => {
    const get = vi.fn((path: string) =>
      Promise.resolve(path === '/UserViews' ? views('films') : page([{ Id: 'cartoon', last: '2026-11-30T10:00:00Z' }])),
    );
    const api = { userId: 'u', get } as unknown as JellyfinApi;
    const found = await playedInLibraries(api, 'u', ['xxx'], playedTitles([['cartoon', recent]]), '2025-12-01');
    expect([...found]).toEqual([]);
    expect(get.mock.calls.map(([path]) => path)).toEqual(['/UserViews']);
  });

  it('matches the libraries however their ids are written', async () => {
    const get = vi.fn((path: string) =>
      Promise.resolve(path === '/UserViews' ? views('KIDS-0000') : page([{ Id: 'cartoon', last: '2026-11-30T10:00:00Z' }])),
    );
    const api = { userId: 'u', get } as unknown as JellyfinApi;
    const found = await playedInLibraries(api, 'u', ['kids0000'], playedTitles([['cartoon', recent]]), '2025-12-01');
    expect([...found]).toEqual(['cartoon']);
  });
});

describe('titles whose last play the server no longer knows', () => {
  it('are placed by the libraries they sit in, a show once for all its episodes', async () => {
    const get = vi.fn((path: string) => {
      if (path === '/UserViews') return Promise.resolve(views('KIDS-0000'));
      if (path === '/Items') return Promise.resolve({ Items: [], TotalRecordCount: 0 });
      const ancestors: Record<string, string> = {
        '/Items/show/Ancestors': 'KIDS-0000',
        '/Items/film/Ancestors': 'films',
      };
      return Promise.resolve([{ Id: 'season' }, { Id: ancestors[path] }, { Id: 'root' }]);
    });
    const api = { userId: 'u', get } as unknown as JellyfinApi;
    const found = await playedInLibraries(
      api,
      'u',
      ['kids0000'],
      playedTitles([['ep1', undefined, 'show'], ['ep2', '2020-01-01T00:00:00Z', 'show'], ['film'], ['known', recent]]),
      '2025-12-01',
    );
    expect([...found].sort()).toEqual(['ep1', 'ep2']);
    // One question per show or film; none for what the search above would have found.
    expect(get.mock.calls.map(([path]) => path).filter((p) => p !== '/Items' && p !== '/UserViews')).toEqual([
      '/Items/show/Ancestors',
      '/Items/film/Ancestors',
    ]);
  });
});

describe('the setting', () => {
  it('is read from the container, and is empty where there is none', async () => {
    const api = { authorizationHeader: () => 'MediaBrowser Token="t"' } as unknown as JellyfinApi;
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ excludedLibraries: ['kids'] }))));
    expect(await readExcludedLibraries(api)).toEqual({ available: true, excluded: ['kids'] });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { status: 404 })));
    expect(await readExcludedLibraries(api)).toEqual({ available: false, excluded: [] });
  });

  it('is saved by an administrator', async () => {
    const api = { authorizationHeader: () => 'MediaBrowser Token="t"' } as unknown as JellyfinApi;
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ excludedLibraries: ['kids'] })));
    vi.stubGlobal('fetch', fetch);
    expect(await saveExcludedLibraries(api, ['kids'])).toEqual(['kids']);
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: 'PUT', body: JSON.stringify({ excludedLibraries: ['kids'] }) });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'no' }), { status: 403 })));
    await expect(saveExcludedLibraries(api, [])).rejects.toThrow();
  });

  it('only offers libraries whose plays are kept per title', () => {
    expect(countsInStats('movies')).toBe(true);
    expect(countsInStats('tvshows')).toBe(true);
    expect(countsInStats('homevideos')).toBe(true);
    expect(countsInStats(undefined)).toBe(true);
    expect(countsInStats('music')).toBe(false);
    expect(countsInStats('boxsets')).toBe(false);
    expect(countsInStats('livetv')).toBe(false);
  });
});
