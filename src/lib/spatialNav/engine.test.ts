import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { start } from './engine';

/** Places an element on the "screen", as jsdom lays nothing out. */
function place(el: HTMLElement, left: number, top: number, width = 100, height = 50) {
  el.getBoundingClientRect = () =>
    ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
  el.scrollIntoView = vi.fn();
  return el;
}
function add<K extends keyof HTMLElementTagNameMap>(tag: K, left: number, top: number, parent: HTMLElement = document.body) {
  const el = document.createElement(tag);
  if (el instanceof HTMLAnchorElement) el.href = '#';
  parent.append(el);
  return place(el, left, top);
}
const press = (key: string, target: Element = document.activeElement ?? document.body) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(e);
  return e.defaultPrevented;
};

let stop: () => void;
beforeEach(() => {
  stop = start();
});
afterEach(() => {
  stop();
  document.body.replaceChildren();
});

describe('moving with the arrow keys', () => {
  it('goes along a row and down to the next, and says it used the key', () => {
    const a = add('a', 0, 0);
    const b = add('a', 120, 0);
    const c = add('a', 120, 100);
    a.focus();
    expect(press('ArrowRight')).toBe(true);
    expect(document.activeElement).toBe(b);
    expect(b.scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: 'nearest' }));
    press('ArrowDown');
    expect(document.activeElement).toBe(c);
    expect(c.scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: 'center' }));
  });

  it('leaves the key to the page when there is nothing that way, so it can scroll', () => {
    const a = add('a', 0, 0);
    a.focus();
    expect(press('ArrowUp')).toBe(false);
    expect(document.activeElement).toBe(a);
  });

  it('starts from what is first on screen when nothing has the focus', () => {
    const first = add('button', 0, 10);
    add('button', 0, 100);
    press('ArrowDown', document.body);
    expect(document.activeElement).toBe(first);
  });

  it('leaves alone what uses the arrows itself', () => {
    const input = add('input', 0, 0);
    const right = add('a', 200, 0);
    const below = add('a', 0, 100);
    input.focus();
    expect(press('ArrowRight')).toBe(false);
    expect(document.activeElement).toBe(input);
    // Up and down leave a text field.
    press('ArrowDown');
    expect(document.activeElement).toBe(below);
    void right;
  });

  it('leaves a key that the page has already used', () => {
    const a = add('a', 0, 0);
    add('a', 120, 0);
    a.focus();
    a.addEventListener('keydown', (e) => e.preventDefault());
    press('ArrowRight');
    expect(document.activeElement).toBe(a);
  });

  it('stays in the dialog on top', () => {
    const page = add('a', 120, 0);
    const dialog = document.createElement('div');
    dialog.setAttribute('aria-modal', 'true');
    document.body.append(dialog);
    const inside = add('button', 0, 0, dialog);
    const below = add('button', 0, 100, dialog);
    inside.focus();
    press('ArrowRight');
    expect(document.activeElement).toBe(inside);
    press('ArrowDown');
    expect(document.activeElement).toBe(below);
    void page;
  });

  it('is off while something that owns the arrows is open, or only sideways for "x"', () => {
    const a = add('a', 0, 0);
    add('a', 120, 0);
    const below = add('a', 0, 100);
    const owner = document.createElement('div');
    owner.dataset.ownArrows = '';
    document.body.append(owner);
    a.focus();
    press('ArrowRight');
    press('ArrowDown');
    expect(document.activeElement).toBe(a);
    owner.dataset.ownArrows = 'x';
    press('ArrowRight');
    expect(document.activeElement).toBe(a);
    press('ArrowDown');
    expect(document.activeElement).toBe(below);
  });

  it('works in a dialog opened over something that owns the arrows', () => {
    const owner = document.createElement('div');
    owner.dataset.ownArrows = '';
    document.body.append(owner);
    const dialog = document.createElement('div');
    dialog.setAttribute('aria-modal', 'true');
    owner.append(dialog);
    const first = add('button', 0, 0, dialog);
    const second = add('button', 0, 100, dialog);
    first.focus();
    press('ArrowDown');
    expect(document.activeElement).toBe(second);
  });

  it('skips what is hidden or has no size', () => {
    const a = add('a', 0, 0);
    const hidden = add('a', 120, 0);
    hidden.setAttribute('aria-hidden', 'true');
    place(add('a', 240, 0), 240, 0, 0, 0);
    const shown = add('a', 360, 0);
    a.focus();
    press('ArrowRight');
    expect(document.activeElement).toBe(shown);
  });

  it('stops listening when turned off', () => {
    const a = add('a', 0, 0);
    add('a', 120, 0);
    a.focus();
    stop();
    expect(press('ArrowRight')).toBe(false);
    expect(document.activeElement).toBe(a);
    stop = start();
  });
});

describe('a gamepad', () => {
  let frames: FrameRequestCallback[];
  let buttons: boolean[];
  const tick = (now: number) => frames.splice(0).forEach((f) => f(now));

  beforeEach(() => {
    stop();
    frames = [];
    buttons = [];
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => [{ axes: [0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: Boolean(buttons[i]) })) }],
    });
    stop = start();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, 'getGamepads');
  });

  it('moves with the D-pad, repeating while it is held', () => {
    const a = add('a', 0, 0);
    const b = add('a', 120, 0);
    const c = add('a', 240, 0);
    a.focus();
    buttons[15] = true;
    tick(0);
    expect(document.activeElement).toBe(b);
    tick(100);
    expect(document.activeElement).toBe(b);
    tick(450);
    expect(document.activeElement).toBe(c);
  });

  it('presses with A, and goes back with B', () => {
    const a = add('button', 0, 0);
    const clicked = vi.fn();
    a.addEventListener('click', clicked);
    a.focus();
    buttons[0] = true;
    tick(0);
    tick(16);
    expect(clicked).toHaveBeenCalledOnce();
    buttons[0] = false;
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    buttons[1] = true;
    tick(32);
    expect(back).toHaveBeenCalledOnce();
  });

  it('closes an open dialog with B instead of going back', () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('aria-modal', 'true');
    document.body.append(dialog);
    const escape = vi.fn();
    window.addEventListener('keydown', (e) => e.key === 'Escape' && escape());
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    buttons[1] = true;
    tick(0);
    expect(escape).toHaveBeenCalledOnce();
    expect(back).not.toHaveBeenCalled();
  });
});
