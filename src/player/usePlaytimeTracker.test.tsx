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
function play(from: number, to: number, rate: number) {
  const media = Object.assign(new EventTarget(), { currentTime: from, paused: false, playbackRate: rate, duration: 1000 });
  const ref = { current: media as unknown as HTMLMediaElement };
  const { unmount } = renderHook(() => usePlaytimeTracker(ref, 'film-a', 'video', 1000));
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
});
