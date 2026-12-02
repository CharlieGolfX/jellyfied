import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JellyfinApi } from '@/api/client';
import { getComparison, setComparing, shareDaily, summaries, type StatsSource } from './statsCompare';

const source: StatsSource = {
  playtime: { version: 2, since: '2026-01-01', days: { '2026-05-01': { v: 3600, a: 0, i: { f: [3600, 1, 3600] } } } },
  items: new Map([['f', { Id: 'f', Type: 'Movie', RunTimeTicks: 36_000_000_000, Genres: ['Drama'] } as never]]),
  seriesGenres: new Map(),
};

let stored: Record<string, string | null>;
let api: JellyfinApi;
/** What was asked of the container, and what it answers. */
let asked: { method: string; url: string; body?: unknown; auth?: string }[];
let answer: () => Response;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 4, 2, 12), toFake: ['Date'] });
  localStorage.clear();
  stored = { compare: 'on' };
  asked = [];
  answer = () => Response.json({ joined: true, participants: 4, minUsers: 3 });
  api = new JellyfinApi('https://media.example', 'tok', 'u1');
  vi.spyOn(api, 'getInBackground').mockImplementation(async () => ({ CustomPrefs: stored }) as never);
  vi.spyOn(api, 'get').mockImplementation(async () => ({ Items: [] }) as never);
  vi.spyOn(api, 'post').mockImplementation(async (_path, dto) => {
    stored = (dto as { CustomPrefs: typeof stored }).CustomPrefs;
    return undefined as never;
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      // Which libraries the stats leave out: none here (see statsExclusions.test.ts).
      if (url.endsWith('/jellyfied-api/stats/settings')) return Response.json({ excludedLibraries: [] });
      asked.push({
        method: init.method!,
        url,
        body: init.body ? JSON.parse(String(init.body)) : undefined,
        auth: (init.headers as Record<string, string>).Authorization,
      });
      return answer();
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('comparing stats', () => {
  it('asks the container, as this user, for one period', async () => {
    await expect(getComparison(api, '30d')).resolves.toMatchObject({ participants: 4 });
    expect(asked).toEqual([{ method: 'GET', url: '/jellyfied-api/stats?range=30d', auth: expect.stringContaining('Token="tok"') }]);
  });

  it('is not available where something else answers, or nothing useful does', async () => {
    answer = () => new Response('<!doctype html>');
    await expect(getComparison(api, '30d')).rejects.toMatchObject({ status: 404 });
    answer = () => Response.json({ code: 'x' }, { status: 503 });
    await expect(getComparison(api, '30d')).rejects.toMatchObject({ status: 503 });
  });

  it('sends numbers and genres, and never a title', () => {
    const all = summaries(source, new Date(2026, 4, 2));
    expect(Object.keys(all)).toEqual(['7d', '30d', '3m', '6m', '12m']);
    expect(all['7d']).toMatchObject({ video: 3600, films: 1, episodes: 0, genres: { Drama: 3600 } });
    expect(summaries(source, new Date(2026, 6, 1))['7d']).toMatchObject({ video: 0, films: 0 });
  });

  it('starts by sharing, and stopping takes it back', async () => {
    stored = {};
    await setComparing(api, 'u1', true, source);
    expect(stored.compare).toBe('on');
    expect(asked.map((a) => a.method)).toEqual(['POST']);
    expect(Object.keys((asked[0].body as { summaries: object }).summaries)).toContain('12m');
    await setComparing(api, 'u1', false);
    expect(stored.compare ?? null).toBeNull();
    expect(asked.map((a) => a.method)).toEqual(['POST', 'DELETE']);
  });

  it('shares about once a day', async () => {
    await shareDaily(api, 'u1');
    expect(asked).toHaveLength(1);
    vi.setSystemTime(new Date(2026, 4, 3, 7, 59));
    await shareDaily(api, 'u1');
    expect(asked).toHaveLength(1);
    vi.setSystemTime(new Date(2026, 4, 3, 8, 1));
    await shareDaily(api, 'u1');
    expect(asked).toHaveLength(2);
    // Per account.
    await shareDaily(api, 'u2');
    expect(asked).toHaveLength(3);
  });

  it('shares nothing of someone who did not choose to', async () => {
    stored = {};
    await shareDaily(api, 'u1');
    expect(asked).toEqual([]);
  });

  it('tries again when sharing failed', async () => {
    answer = () => new Response('', { status: 502 });
    await expect(shareDaily(api, 'u1')).rejects.toThrow();
    answer = () => Response.json({ joined: true });
    await shareDaily(api, 'u1');
    expect(asked).toHaveLength(2);
  });
});
