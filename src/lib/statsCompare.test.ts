import { beforeEach, expect, it, vi } from 'vitest';
import type { JellyfinApi } from '@/api/client';
import { dayOf, type Playtime } from './playtime';
import { loadStatsSource } from './statsCompare';
import { watchStats } from './watchStats';

beforeEach(() => localStorage.clear());

it('counts films that were missed at higher speeds, once', async () => {
  const today = dayOf(new Date());
  const film = { Id: 'f', Type: 'Movie', RunTimeTicks: 36_000_000_000, UserData: { Played: true } };
  let stored: Record<string, string> = {
    playtime: JSON.stringify({ version: 2, since: today, days: { [today]: { v: 1800, a: 0, i: { f: [1800, 0] } } } } satisfies Playtime),
  };
  const post = vi.fn(async (_path: string, dto: { CustomPrefs: Record<string, string> }) => {
    stored = dto.CustomPrefs;
  });
  const api = {
    getInBackground: async () => ({ CustomPrefs: stored }),
    get: async () => ({ Items: [film] }),
    post,
  } as unknown as JellyfinApi;

  for (let visit = 0; visit < 2; visit++) {
    const source = await loadStatsSource(api, 'u1');
    expect(watchStats(source.playtime, source.items, source.seriesGenres, '7d').films).toBe(1);
  }
  expect(post).toHaveBeenCalledOnce();
  expect((JSON.parse(stored.playtime) as Playtime).days[today].i).toEqual({ f: [1800, 1] });

  // Should saving fail, the stats still load.
  stored = { playtime: JSON.stringify({ version: 2, days: { [today]: { v: 1800, a: 0, i: { f: [1800, 0] } } } }) };
  post.mockRejectedValueOnce(new Error('offline'));
  expect((await loadStatsSource(api, 'u1')).playtime.days[today].v).toBe(1800);
});

it('leaves out the titles of the libraries an administrator left out, and keeps them in the account', async () => {
  const today = dayOf(new Date());
  const film = { Id: 'f', Type: 'Movie', UserData: { Played: true, LastPlayedDate: new Date().toISOString() } };
  const cartoon = { Id: 'c', Type: 'Movie', UserData: { Played: true, LastPlayedDate: new Date().toISOString() } };
  const stored: Record<string, string> = {
    playtime: JSON.stringify({
      version: 2,
      backfilled: true,
      since: today,
      days: { [today]: { v: 3000, a: 60, i: { f: [1800, 1, 1800], c: [1200, 1, 1200] } } },
    } satisfies Playtime),
  };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ excludedLibraries: ['kids'] })));
  const api = {
    authorizationHeader: () => 'MediaBrowser Token="t"',
    getInBackground: async () => ({ CustomPrefs: stored }),
    get: async (path: string, q: { parentId?: string }) => ({
      Items: path === '/UserViews' ? [{ Id: 'kids' }] : q.parentId === 'kids' ? [cartoon] : [film, cartoon],
    }),
    post: vi.fn(),
  } as unknown as JellyfinApi;
  try {
    const source = await loadStatsSource(api, 'u1');
    const stats = watchStats(source.playtime, source.items, source.seriesGenres, '7d');
    expect(stats.seconds).toBe(1800);
    expect(stats.musicSeconds).toBe(60);
    expect(stats.films).toBe(1);
    expect(source.items.has('c')).toBe(false);
    expect((JSON.parse(stored.playtime) as Playtime).days[today].i).toHaveProperty('c');
  } finally {
    vi.unstubAllGlobals();
  }
});
