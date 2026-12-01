import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@/test/renderHook';
import { getActiveVideo, onActiveVideoChange, registerActiveVideo, type ActiveVideo } from './activePlayer';
import { useWakeLock } from './useWakeLock';
import { useWheelVolume } from './useWheelVolume';

describe('useWakeLock', () => {
  const locks: { released: boolean; release: () => Promise<void> }[] = [];
  const request = vi.fn(async () => {
    const lock = { released: false, release: async () => void (lock.released = true) };
    locks.push(lock);
    return lock;
  });
  const held = () => locks.filter((l) => !l.released).length;
  const visible = (state: 'visible' | 'hidden') => vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  const changed = () => act(async () => void document.dispatchEvent(new Event('visibilitychange')));
  const settle = () => act(async () => {});

  beforeEach(() => {
    locks.length = 0;
    request.mockClear();
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
    visible('visible');
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'wakeLock');
    vi.restoreAllMocks();
  });

  it('keeps the screen on while something plays, and lets it go afterwards', async () => {
    const hook = renderHook((active: boolean) => useWakeLock(active), { props: false });
    await settle();
    expect(request).not.toHaveBeenCalled();
    hook.rerender(true);
    await settle();
    expect(held()).toBe(1);
    hook.rerender(false);
    await settle();
    expect(held()).toBe(0);
  });

  it('takes the lock again when the tab comes back, not twice', async () => {
    const hook = renderHook(() => useWakeLock(true));
    await settle();
    // The browser drops it with the tab.
    locks[0].released = true;
    visible('hidden');
    await changed();
    expect(request).toHaveBeenCalledTimes(1);
    visible('visible');
    await changed();
    await changed();
    expect(request).toHaveBeenCalledTimes(2);
    hook.unmount();
    await settle();
    expect(held()).toBe(0);
  });

  it('gives back a lock that arrives too late', async () => {
    renderHook(() => useWakeLock(true)).unmount();
    await settle();
    expect(request).toHaveBeenCalledOnce();
    expect(held()).toBe(0);
  });

  it('leaves no lock behind when the tab is hidden and shown while one is being asked for', async () => {
    const hook = renderHook(() => useWakeLock(true));
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    hook.unmount();
    await settle();
    expect(held()).toBe(0);
  });

  it('does without where it is refused or missing', async () => {
    request.mockRejectedValueOnce(new DOMException('low battery', 'NotAllowedError'));
    renderHook(() => useWakeLock(true)).unmount();
    await settle();
    Reflect.deleteProperty(navigator, 'wakeLock');
    renderHook(() => useWakeLock(true)).unmount();
    expect(request).toHaveBeenCalledOnce();
  });
});

describe('useWheelVolume', () => {
  const turn = (el: Element, deltaY: number) => {
    const event = new WheelEvent('wheel', { deltaY, cancelable: true });
    el.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it('changes the volume instead of scrolling the page', () => {
    const onChange = vi.fn();
    const el = document.createElement('div');
    const { result, rerender, unmount } = renderHook((volume: number) => useWheelVolume(volume, onChange), { props: 0.5 });
    act(() => result.current(el));
    expect(turn(el, -100)).toBe(true);
    rerender(0.55);
    turn(el, -100);
    expect(onChange.mock.calls).toEqual([[0.55], [0.6]]);
    unmount();
    turn(el, -100);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('says nothing when the volume is already as far as it goes, and leaves sideways scrolling alone', () => {
    const onChange = vi.fn();
    const el = document.createElement('div');
    const { result } = renderHook(() => useWheelVolume(1, onChange));
    act(() => result.current(el));
    expect(turn(el, -100)).toBe(true);
    expect(turn(el, 0)).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('the player that is on screen', () => {
  const player = (itemId: string) => ({ itemId }) as ActiveVideo;

  it('is the one that was opened last; closing an older one changes nothing', () => {
    const seen: (string | undefined)[] = [];
    const off = onActiveVideoChange((a) => seen.push(a?.itemId));
    const closeA = registerActiveVideo(player('a'));
    const closeB = registerActiveVideo(player('b'));
    closeA();
    expect(getActiveVideo()?.itemId).toBe('b');
    closeB();
    expect(getActiveVideo()).toBeNull();
    off();
    registerActiveVideo(player('c'))();
    expect(seen).toEqual(['a', 'b', undefined]);
  });
});
