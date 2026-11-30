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
