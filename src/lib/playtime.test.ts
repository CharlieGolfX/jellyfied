import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JellyfinApi } from '@/api/client';
import {
  backfillPlays,
  hasPendingPlaytime,
  oldestKept,
  playedThrough,
  prunePlaytime,
  recordPlayedThrough,
  recordPlaytime,
  syncPlaytime,
  VERIFY_AFTER,
  type Playtime,
} from './playtime';

const day = new Date(2026, 9, 21, 20);

function fakeServer(initial: Record<string, string> = {}) {
  let stored = initial;
  const api = {
    getInBackground: vi.fn(async () => ({ Id: 'jellyfied-playtime', CustomPrefs: stored })),
    post: vi.fn(async (_path: string, dto: { CustomPrefs: Record<string, string> }) => {
      stored = dto.CustomPrefs;
    }),
  } as unknown as JellyfinApi & { post: ReturnType<typeof vi.fn> };
  return { api, stored: () => stored };
}

const stripApplied = (raw: string) => {
  const { applied: _applied, ...rest } = JSON.parse(raw) as Playtime;
  return rest;
};

describe('playtime', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useRealTimers();
  });

  it('counts a video as played once most of it has played, a song at half or four minutes', () => {
    expect(playedThrough('video', 70, 100)).toBe(false);
    expect(playedThrough('video', 80, 100)).toBe(true);
    expect(playedThrough('audio', 100, 200)).toBe(true);
    expect(playedThrough('audio', 240, 1200)).toBe(true);
    expect(playedThrough('audio', 30, 200)).toBe(false);
  });

  it("adds what was played to the account's copy, per day, and keeps nothing pending afterwards", async () => {
    recordPlaytime('u1', 'film-a', 'video', 120, 120, day);
    recordPlaytime('u1', 'film-a', 'video', 30, 30, day);
    recordPlayedThrough('u1', 'film-a', 'video', day);
    recordPlaytime('u1', 'song-1', 'audio', 200, 200, day);
    recordPlayedThrough('u1', 'song-1', 'audio', day);
    const server = fakeServer({
      playtime: JSON.stringify({ version: 2, days: { '2026-10-20': { v: 60, a: 0, i: { 'film-b': [60, 1] } } }, since: '2026-10-20' }),
    });

    const total = await syncPlaytime(server.api, 'u1');
    expect(total.days).toEqual({
      '2026-10-20': { v: 60, a: 0, i: { 'film-b': [60, 1] } },
      '2026-10-21': { v: 150, a: 200, ap: 1, i: { 'film-a': [150, 1, 150] } },
    });
    expect(total.since).toBe('2026-10-20');
    expect(stripApplied(server.stored().playtime)).toEqual(total);
    expect(localStorage.getItem('jellyfied.playtime.pending.u1')).toBeNull();

    // Nothing new: the account's copy is read, not written again.
    await syncPlaytime(server.api, 'u1');
    expect(server.api.post).toHaveBeenCalledTimes(1);
  });

  it('lets the batch go once a later read still shows it, and sends it again when another device overwrote it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const server = fakeServer();
    recordPlaytime('u1', 'film-a', 'video', 100, 100, day);
    await syncPlaytime(server.api, 'u1');
    expect(hasPendingPlaytime('u1')).toBe(true);

    // Another device saves what it read before this one's save: this one's share is gone.
    const overwritten = { version: 2, days: { '2026-10-21': { v: 5, a: 0 } } };
    await server.api.post('', { CustomPrefs: { playtime: JSON.stringify(overwritten) } });
    await vi.advanceTimersByTimeAsync(VERIFY_AFTER);
    expect(hasPendingPlaytime('u1')).toBe(true);

    // Played some more meanwhile: the old batch goes first, again, and is not counted twice.
    recordPlaytime('u1', 'film-a', 'video', 7, 7, day);
    let total = await syncPlaytime(server.api, 'u1');
    expect(stripApplied(server.stored().playtime).days['2026-10-21'].v).toBe(105);
    expect(total.days['2026-10-21'].v).toBe(112);
    await syncPlaytime(server.api, 'u1');
    expect(stripApplied(server.stored().playtime).days['2026-10-21'].v).toBe(105);

    await vi.advanceTimersByTimeAsync(VERIFY_AFTER);
    total = await syncPlaytime(server.api, 'u1');
    expect(total.days['2026-10-21'].v).toBe(112);
    await vi.advanceTimersByTimeAsync(VERIFY_AFTER);
    expect(hasPendingPlaytime('u1')).toBe(false);
    expect(stripApplied(server.stored().playtime).days['2026-10-21'].v).toBe(112);
  });

  it('keeps what was played for the next time when saving fails', async () => {
    recordPlaytime('u1', 'film-a', 'video', 90, 90, day);
    const api = { getInBackground: vi.fn().mockRejectedValue(new Error('offline')) } as unknown as JellyfinApi;
    await expect(syncPlaytime(api, 'u1')).rejects.toThrow();
    expect(hasPendingPlaytime('u1')).toBe(true);
    const server = fakeServer();
    await syncPlaytime(server.api, 'u1');
    expect(stripApplied(server.stored().playtime).days['2026-10-21'].v).toBe(90);
  });

  it('reads what the first version stored, which had no days per title', async () => {
    const server = fakeServer({
      playtime: JSON.stringify({
        days: { '2026-10-21': { v: 300, a: 60 } },
        items: { 'film-a': { s: 300, n: 1, k: 'video' }, 'song-1': { s: 60, n: 2, k: 'audio' } },
        since: '2026-10-21',
      }),
    });
    const total = await syncPlaytime(server.api, 'u1');
    expect(total).toEqual({ version: 2, since: '2026-10-21', days: { '2026-10-21': { v: 300, a: 60, ap: 2, i: { 'film-a': [300, 1] } } } });
  });

  it('keeps how much of a title went by, also next to time from before that was kept', async () => {
    const server = fakeServer({
      playtime: JSON.stringify({ version: 2, days: { '2026-10-21': { v: 100, a: 0, i: { 'film-a': [100, 0] } } } }),
    });
    recordPlaytime('u1', 'film-a', 'video', 50, 100, day);
    const total = await syncPlaytime(server.api, 'u1');
    expect(total.days['2026-10-21']).toEqual({ v: 150, a: 0, i: { 'film-a': [150, 0, 200] } });
  });

  it('adds up several sittings of one title on one day, and songs', async () => {
    const at = { version: 2, since: '2026-10-21', days: { '2026-10-21': { v: 100, a: 10, ap: 2, i: { 'film-a': [100, 1, 120] } } } };
    const server = fakeServer({ playtime: JSON.stringify(at) });
    recordPlaytime('u1', 'film-a', 'video', 50, 60, day);
    recordPlayedThrough('u1', 'film-a', 'video', day);
    recordPlaytime('u1', 'song', 'audio', 5, 5, day);
    recordPlayedThrough('u1', 'song', 'audio', day);
    const total = await syncPlaytime(server.api, 'u1');
    expect(total.days['2026-10-21']).toEqual({ v: 150, a: 15, ap: 3, i: { 'film-a': [150, 2, 180] } });
    expect(total.since).toBe('2026-10-21');
  });

  it('remembers the earliest day measuring began, from either side', async () => {
    const server = fakeServer({ playtime: JSON.stringify({ version: 2, since: '2026-10-25', days: { '2026-10-25': { v: 1, a: 0 } } }) });
    recordPlaytime('u1', 'film-a', 'video', 50, 50, day);
    expect((await syncPlaytime(server.api, 'u1')).since).toBe('2026-10-21');
  });

  it.each(['{broken', 'null', '"text"', '{"version":2}'])('starts over when the account has %s', async (playtime) => {
    const server = fakeServer({ playtime });
    recordPlaytime('u1', 'film-a', 'video', 50, 50, day);
    expect((await syncPlaytime(server.api, 'u1')).days).toEqual({ '2026-10-21': { v: 50, a: 0, i: { 'film-a': [50, 0, 50] } } });
  });

  it('writes a setting along only when it changes', async () => {
    const server = fakeServer({ compare: 'on' });
    await syncPlaytime(server.api, 'u1', { compare: 'on' });
    expect(server.api.post).not.toHaveBeenCalled();
    await syncPlaytime(server.api, 'u1', { compare: null });
    expect(server.stored().compare).toBeNull();
    // Already off: nothing to write.
    await syncPlaytime(server.api, 'u1', { compare: null });
    expect(server.api.post).toHaveBeenCalledOnce();
  });

  it('counts nothing of a title whose length is unknown, and no time that is not any', () => {
    for (const duration of [0, NaN, -1]) expect(playedThrough('video', 1000, duration)).toBe(false);
    recordPlaytime('u1', 'film-a', 'video', 0, 0, day);
    recordPlaytime('u1', 'film-a', 'video', NaN, 10, day);
    expect(hasPendingPlaytime('u1')).toBe(false);
  });

  it('counts missed plays once per account', async () => {
    const server = fakeServer({
      playtime: JSON.stringify({ version: 2, days: { '2026-10-21': { v: 50, a: 0, i: { 'film-a': [50, 0] } } } }),
      compare: 'on',
    });
    const missed = new Map([['film-a', '2026-10-21']]);
    expect(await backfillPlays(server.api, 'u1', missed)).toBe(true);
    expect(await backfillPlays(server.api, 'u1', missed)).toBe(false);
    const total = await syncPlaytime(server.api, 'u1');
    expect(total.days['2026-10-21'].i).toEqual({ 'film-a': [50, 1] });
    expect(total.backfilled).toBe(true);
    expect(server.stored().compare).toBe('on');
  });

  it('keeps exactly the last twelve months, 366 days across a 29 February', () => {
    expect(oldestKept(new Date(2026, 9, 21))).toBe('2025-10-22');
    // From 1 March 2028 back over 29 February 2028: 366 days.
    expect(oldestKept(new Date(2028, 2, 1))).toBe('2027-03-02');
    const playtime: Playtime = {
      version: 2,
      since: '2025-01-01',
      days: { '2025-10-21': { v: 1, a: 0 }, '2025-10-22': { v: 2, a: 0 }, '2026-10-21': { v: 3, a: 0 } },
    };
    prunePlaytime(playtime, new Date(2026, 9, 21));
    expect(Object.keys(playtime.days)).toEqual(['2025-10-22', '2026-10-21']);
    expect(playtime.since).toBe('2025-10-22');
    // In January, the whole year before is kept for its year in review.
    const january: Playtime = { version: 2, days: { '2025-12-31': { v: 1, a: 0 }, '2026-01-01': { v: 2, a: 0 } } };
    expect(Object.keys(prunePlaytime(january, new Date(2027, 0, 31)).days)).toEqual(['2026-01-01']);
    expect(Object.keys(prunePlaytime(january, new Date(2027, 1, 1)).days)).toEqual([]);
  });
});
