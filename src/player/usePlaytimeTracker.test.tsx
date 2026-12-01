import { beforeEach, describe, expect, it, vi } from 'vitest';
import { recordPlayedThrough, recordPlaytime } from '@/lib/playtime';
import { renderHook } from '@/test/renderHook';
import { usePlaytimeTracker } from './usePlaytimeTracker';

vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { userId: 'u1' } }) }));
vi.mock('@/lib/playtime', async (original) => ({
  ...(await original<typeof import('@/lib/playtime')>()),
  recordPlaytime: vi.fn(),
  recordPlayedThrough: vi.fn(),
}));

/** Plays from `from` to `to` seconds of a 1000 second film at `rate`, then closes the player. */
function play(from: number, to: number, rate: number, duration = 1000, known = 1000) {
  const media = Object.assign(new EventTarget(), { currentTime: from, paused: false, playbackRate: rate, duration });
  const ref = { current: media as unknown as HTMLMediaElement };
  const { unmount } = renderHook(() => usePlaytimeTracker(ref, 'film-a', 'video', known));
  while (media.currentTime < to) {
    media.currentTime = Math.min(to, media.currentTime + 0.25 * rate);
    media.dispatchEvent(new Event('timeupdate'));
  }
  unmount();
  expect(vi.mocked(recordPlaytime).mock.calls.reduce((sum, call) => sum + call[4], 0)).toBeCloseTo(to - from);
  return vi.mocked(recordPlaytime).mock.calls.reduce((sum, call) => sum + call[3], 0);
}

describe('usePlaytimeTracker', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([0.5, 1, 1.25, 1.5, 2])('counts a film played through at %s× speed once, and the time it took', (rate) => {
    expect(play(0, 1000, rate)).toBeCloseTo(1000 / rate);
    expect(recordPlayedThrough).toHaveBeenCalledOnce();
  });

  it.each([0.5, 1, 2])('does not count half a film at %s× speed', (rate) => {
    expect(play(0, 500, rate)).toBeCloseTo(500 / rate);
    expect(recordPlayedThrough).not.toHaveBeenCalled();
  });

  it.each([NaN, Infinity, 0])('goes by the length the server gave while the player says %s', (duration) => {
    play(0, 790, 1, duration);
    expect(recordPlayedThrough).not.toHaveBeenCalled();
    vi.clearAllMocks();
    play(0, 810, 1, duration);
    expect(recordPlayedThrough).toHaveBeenCalledOnce();
  });

  it("goes by the player's own length when it knows it", () => {
    play(0, 500, 1, 600, 1000);
    expect(recordPlayedThrough).toHaveBeenCalledOnce();
  });

  it('does not count what was skipped, or what moves while paused', () => {
    const media = Object.assign(new EventTarget(), { currentTime: 0, paused: false, playbackRate: 1, duration: 1000 });
    const { unmount } = renderHook(() => usePlaytimeTracker({ current: media as unknown as HTMLMediaElement }, 'film-a', 'video', 1000));
    const to = (seconds: number, ...events: string[]) => {
      media.currentTime = seconds;
      events.forEach((e) => media.dispatchEvent(new Event(e)));
    };
    to(1, 'timeupdate');
    to(900, 'timeupdate');
    to(500, 'seeked', 'timeupdate');
    to(501, 'timeupdate');
    media.paused = true;
    to(502, 'timeupdate');
    unmount();
    expect(vi.mocked(recordPlaytime).mock.calls.map((c) => c.slice(1))).toEqual([['film-a', 'video', 2, 2]]);
    expect(recordPlayedThrough).not.toHaveBeenCalled();
  });
});
