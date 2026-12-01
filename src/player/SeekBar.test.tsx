import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { press } from '@/test/dom';
import { SeekBar } from './SeekBar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
const onSeek = vi.fn();

const render = (props: Partial<Parameters<typeof SeekBar>[0]> = {}) =>
  act(() => root.render(<SeekBar current={100} duration={1000} onSeek={onSeek} {...props} />));
const bar = () => host.querySelector<HTMLElement>('[role="slider"]')!;
const point = (type: string, clientX: number) =>
  act(() => void bar().dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX })));
const at = () => Number(bar().getAttribute('aria-valuenow'));

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  onSeek.mockReset();
  // The track is 200 px wide and starts 50 px from the left.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(50, 0, 200, 4));
  Element.prototype.setPointerCapture = () => {};
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe('SeekBar', () => {
  it('seeks once the pointer is let go, to where it is by then', () => {
    render();
    point('pointerdown', 100);
    expect(at()).toBe(250);
    point('pointermove', 150);
    expect(at()).toBe(500);
    expect(onSeek).not.toHaveBeenCalled();
    point('pointerup', 200);
    expect(onSeek).toHaveBeenCalledExactlyOnceWith(750);
    expect(at()).toBe(100);
  });

  it('stays inside the video when the pointer is dragged past the ends', () => {
    render();
    point('pointerdown', 100);
    point('pointerup', 900);
    point('pointerdown', 100);
    point('pointerup', -900);
    expect(onSeek.mock.calls).toEqual([[1000], [0]]);
  });

  it('only shows the time under a pointer that passes over it', () => {
    render();
    point('pointermove', 150);
    expect(host.textContent).toBe('8:20');
    point('pointerup', 150);
    expect(onSeek).not.toHaveBeenCalled();
  });

  it('lets go when the browser takes the pointer away, without seeking', () => {
    render();
    point('pointerdown', 100);
    point('pointercancel', 100);
    expect(at()).toBe(100);
    point('pointermove', 200);
    point('pointerup', 200);
    expect(onSeek).not.toHaveBeenCalled();
  });

  it('moves ten seconds with the arrow keys, not past the ends', () => {
    render();
    press('ArrowLeft', bar());
    press('ArrowRight', bar());
    render({ current: 4 });
    press('ArrowLeft', bar());
    render({ current: 995 });
    press('ArrowRight', bar());
    expect(onSeek.mock.calls).toEqual([[90], [110], [0], [1000]]);
  });

  it("takes the arrow keys it used, so the player's own shortcuts don't skip as well", () => {
    render();
    expect(press('ArrowRight', bar())).toBe(true);
    expect(press('ArrowLeft', bar())).toBe(true);
    expect(press('m', bar())).toBe(false);
  });

  it.each([0, NaN, Infinity])('does nothing while the length is %s', (duration) => {
    render({ duration, current: 0 });
    point('pointerdown', 100);
    point('pointerup', 200);
    expect(press('ArrowRight', bar())).toBe(false);
    expect(press('ArrowLeft', bar())).toBe(false);
    expect(onSeek).not.toHaveBeenCalled();
    expect(bar().getAttribute('aria-valuemax')).toBe('0');
    expect(host.innerHTML).not.toMatch(/NaN|Infinity/);
  });

  it('marks the chapters, but not one at the very start', () => {
    render({ markers: [0, 250, 500] });
    expect([...host.querySelectorAll('span')].map((s) => s.style.left)).toEqual(['25%', '50%']);
  });
});
