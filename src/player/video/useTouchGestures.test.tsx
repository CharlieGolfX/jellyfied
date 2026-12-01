import type { TouchEvent } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@/test/renderHook';
import { useTouchGestures } from './useTouchGestures';

const calls = { hideControls: vi.fn(), closeMenu: vi.fn(), skip: vi.fn(), seekTo: vi.fn(), toggleFullscreen: vi.fn(), flash: vi.fn() };
const video = { currentTime: 100, duration: 2000 };
const container = { clientWidth: 1000, getBoundingClientRect: () => new DOMRect(0, 0, 1000, 500) };

const setup = (props: Partial<Parameters<typeof useTouchGestures>[0]> = {}) =>
  renderHook(() =>
    useTouchGestures({
      enabled: true,
      videoRef: { current: video as HTMLVideoElement },
      containerRef: { current: container as HTMLElement },
      controlsShown: false,
      menuOpen: false,
      back: 10,
      forward: 30,
      ...calls,
      ...props,
    }),
  ).result.current;

const event = (points: [number, number][]) => {
  const touches = points.map(([clientX, clientY]) => ({ clientX, clientY }));
  return { touches, changedTouches: touches } as unknown as TouchEvent;
};
type Gestures = ReturnType<typeof setup>;
const tap = (g: Gestures, x: number, hold = 50) => {
  g.handlers.onTouchStart(event([[x, 200]]));
  vi.advanceTimersByTime(hold);
  g.handlers.onTouchEnd(event([[x, 200]]));
};

beforeEach(() => {
  vi.useFakeTimers();
  Object.values(calls).forEach((f) => f.mockReset());
  Object.assign(video, { currentTime: 100, duration: 2000 });
});
afterEach(() => vi.useRealTimers());

describe('touch gestures', () => {
  it('a tap puts the controls away when they were up, and only then', () => {
    tap(setup(), 500);
    expect(calls.hideControls).not.toHaveBeenCalled();
    tap(setup({ controlsShown: true }), 500);
    expect(calls.hideControls).toHaveBeenCalledOnce();
  });

  it('a double tap at the sides skips, and each further tap skips again', () => {
    const g = setup();
    tap(g, 900);
    tap(g, 900);
    tap(g, 900);
    expect(calls.skip.mock.calls).toEqual([[30], [30]]);
    vi.advanceTimersByTime(1000);
    tap(g, 100);
    tap(g, 100);
    expect(calls.skip).toHaveBeenLastCalledWith(-10);
    expect(calls.seekTo).not.toHaveBeenCalled();
  });

  it('a double tap in the middle is full screen; a third one is not', () => {
    const g = setup();
    tap(g, 500);
    tap(g, 500);
    tap(g, 500);
    expect(calls.toggleFullscreen).toHaveBeenCalledOnce();
    expect(calls.skip).not.toHaveBeenCalled();
  });

  it('taps far apart, in time or place, are not a double tap', () => {
    const g = setup();
    tap(g, 900);
    vi.advanceTimersByTime(400);
    tap(g, 900);
    tap(g, 100);
    expect(calls.skip).not.toHaveBeenCalled();
  });

  it('a long press is not a tap', () => {
    const g = setup({ controlsShown: true });
    tap(g, 500, 700);
    expect(calls.hideControls).not.toHaveBeenCalled();
  });

  it('a tap with a menu open only closes it', () => {
    const g = setup({ menuOpen: true, controlsShown: true });
    tap(g, 900);
    tap(g, 900);
    expect(calls.closeMenu).toHaveBeenCalledTimes(2);
    expect(calls.skip).not.toHaveBeenCalled();
    expect(calls.hideControls).not.toHaveBeenCalled();
  });

  it('a swipe sideways shows where it leads and seeks there when the finger lifts', () => {
    const g = setup();
    g.handlers.onTouchStart(event([[100, 200]]));
    g.handlers.onTouchMove(event([[600, 210]]));
    expect(calls.flash).toHaveBeenLastCalledWith('3:20  (+1:40)');
    expect(calls.seekTo).not.toHaveBeenCalled();
    g.handlers.onTouchEnd(event([[600, 210]]));
    expect(calls.seekTo).toHaveBeenCalledExactlyOnceWith(200);
  });

  it('a swipe stays inside the video', () => {
    const g = setup();
    g.handlers.onTouchStart(event([[900, 200]]));
    g.handlers.onTouchMove(event([[0, 200]]));
    g.handlers.onTouchEnd(event([[0, 200]]));
    expect(calls.seekTo).toHaveBeenLastCalledWith(0);
    video.currentTime = 1990;
    g.handlers.onTouchStart(event([[0, 200]]));
    g.handlers.onTouchMove(event([[900, 200]]));
    g.handlers.onTouchEnd(event([[900, 200]]));
    expect(calls.seekTo).toHaveBeenLastCalledWith(1999);
  });

  it('a movement up or down, or of a video without a length, is not a swipe', () => {
    const g = setup();
    g.handlers.onTouchStart(event([[100, 100]]));
    g.handlers.onTouchMove(event([[140, 300]]));
    g.handlers.onTouchEnd(event([[140, 300]]));
    video.duration = NaN;
    g.handlers.onTouchStart(event([[100, 100]]));
    g.handlers.onTouchMove(event([[600, 100]]));
    g.handlers.onTouchEnd(event([[600, 100]]));
    expect(calls.seekTo).not.toHaveBeenCalled();
  });

  it('a second finger ends the gesture', () => {
    const g = setup({ controlsShown: true });
    g.handlers.onTouchStart(event([[100, 200]]));
    g.handlers.onTouchStart(
      event([
        [100, 200],
        [300, 200],
      ]),
    );
    g.handlers.onTouchEnd(event([[100, 200]]));
    expect(calls.hideControls).not.toHaveBeenCalled();
  });

  it('a gesture the system takes over (a call, the notification shade) does nothing', () => {
    const g = setup({ controlsShown: true });
    g.handlers.onTouchStart(event([[100, 200]]));
    g.handlers.onTouchMove(event([[600, 200]]));
    g.handlers.onTouchCancel();
    g.handlers.onTouchStart(event([[500, 200]]));
    g.handlers.onTouchCancel();
    expect(calls.seekTo).not.toHaveBeenCalled();
    expect(calls.hideControls).not.toHaveBeenCalled();
  });

  it('do nothing in the mini player', () => {
    const g = setup({ enabled: false, controlsShown: true });
    tap(g, 900);
    tap(g, 900);
    expect(calls.skip).not.toHaveBeenCalled();
    expect(calls.hideControls).not.toHaveBeenCalled();
  });

  it('tells the mouse click that follows a touch from a real one', () => {
    const g = setup();
    expect(g.fromTouch()).toBe(false);
    tap(g, 500);
    expect(g.fromTouch()).toBe(true);
    vi.advanceTimersByTime(700);
    expect(g.fromTouch()).toBe(false);
  });
});
