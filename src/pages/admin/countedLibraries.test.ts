import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JellyfinApi } from '@/api/client';
import { countLibraries, countTypesFor, getExcludedLibraries, parseExcluded, setLibraryCounted } from './countedLibraries';

beforeEach(() => {
  localStorage.clear();
  for (const id of getExcludedLibraries()) setLibraryCounted(id, true);
});

describe('which libraries count', () => {
  it('counts every library until one is left out, so new ones count too', () => {
    expect(getExcludedLibraries()).toEqual([]);
    setLibraryCounted('kids', false);
    setLibraryCounted('4k', false);
    expect(getExcludedLibraries()).toEqual(['kids', '4k']);
    setLibraryCounted('kids', true);
    expect(getExcludedLibraries()).toEqual(['4k']);
    expect(JSON.parse(localStorage.getItem('jellyfied.dashboardLibraries')!)).toEqual(['4k']);
  });

  it('reads only a list of ids', () => {
    expect(parseExcluded('["a",1,"a"]')).toEqual(['a']);
    expect(parseExcluded('oops')).toEqual([]);
  });
});

describe('counting', () => {
  it('asks each kind of library only for what it holds', () => {
    expect(countTypesFor('movies')).toEqual(['Movie']);
    expect(countTypesFor('tvshows')).toEqual(['Series', 'Episode']);
    expect(countTypesFor('music')).toEqual(['Audio']);
    expect(countTypesFor('photos')).toEqual([]);
    expect(countTypesFor(undefined)).toEqual(['Movie', 'Series', 'Episode', 'Audio']);
  });

  it('adds up the counted libraries', async () => {
    const totals: Record<string, number> = {
      'films:Movie': 120,
      'shows:Series': 30,
      'shows:Episode': 900,
      'mixed:Movie': 5,
      'mixed:Series': 1,
      'mixed:Episode': 10,
      'mixed:Audio': 2,
      'music:Audio': 4000,
    };
    const get = vi.fn((_path: string, q: { parentId: string; includeItemTypes: string }) =>
      Promise.resolve({ Items: [], TotalRecordCount: totals[`${q.parentId}:${q.includeItemTypes}`] ?? 0 }),
    );
    const api = { userId: 'admin', get } as unknown as JellyfinApi;
    const counts = await countLibraries(api, [
      { ItemId: 'films', Name: 'Films', CollectionType: 'movies' },
      { ItemId: 'shows', Name: 'Shows', CollectionType: 'tvshows' },
      { ItemId: 'mixed', Name: 'Mixed' },
      { ItemId: 'music', Name: 'Music', CollectionType: 'music' },
    ]);
    expect(counts).toEqual({ MovieCount: 125, SeriesCount: 31, EpisodeCount: 910, SongCount: 4002 });
    expect(get).toHaveBeenCalledWith('/Items', expect.objectContaining({ parentId: 'films', recursive: true, limit: 0, userId: 'admin' }));
    expect(get).toHaveBeenCalledTimes(8);
  });
});
