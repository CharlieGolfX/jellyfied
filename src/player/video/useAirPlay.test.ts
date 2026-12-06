import { act } from 'react';
import { renderHook } from '@/test/renderHook';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let video: HTMLVideoElement & { webkitCurrentPlaybackTargetIsWireless?: boolean };

async function setup() {
  vi.stubGlobal('WebKitPlaybackTargetAvailabilityEvent', Event);
  vi.resetModules();
  const { useAirPlay } = await import('./useAirPlay');
  video = document.createElement('video');
  return renderHook(() => useAirPlay({ current: video }));
}

const wireless = (on: boolean) =>
  act(() => {
    video.webkitCurrentPlaybackTargetIsWireless = on;
    video.dispatchEvent(new Event('webkitcurrentplaybacktargetiswirelesschanged'));
  });

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useAirPlay', () => {
  it('turns active as soon as the video goes to an AirPlay device', async () => {
    const { result } = await setup();
    wireless(true);
    expect(result.current.active).toBe(true);
  });

  it('stays active while a new stream is loaded, which drops the device for a moment', async () => {
    const { result } = await setup();
    wireless(true);
    wireless(false);
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.active).toBe(true);
    wireless(true);
    act(() => vi.advanceTimersByTime(5000));
    expect(result.current.active).toBe(true);
  });

  it('turns inactive once the device has stayed away', async () => {
    const { result } = await setup();
    wireless(true);
    wireless(false);
    expect(result.current.active).toBe(true);
    act(() => vi.advanceTimersByTime(3000));
    expect(result.current.active).toBe(false);
  });
});
