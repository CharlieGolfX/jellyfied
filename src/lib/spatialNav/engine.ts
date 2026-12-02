import { pickNext, type Box, type Direction } from './geometry';

/**
 * Moving the focus with arrow keys, a TV remote's D-pad or a gamepad, to whatever lies in that
 * direction on screen. Enter (or the gamepad's A) then opens or presses it, as a click would.
 *
 * It listens on the document, after the page's own handlers: a key something has already used
 * (a slider, the search suggestions) is left alone. Anything that takes over the arrow keys for
 * itself, such as the full-screen player, the photo viewer or the year in review, marks itself
 * with `data-own-arrows` while it is open: all four arrows, or only left and right with "x".
 */

const KEYS: Record<string, Direction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/** Where focus may go: the dialog on top, an open menu, or the page. */
function scope(): ParentNode {
  const modals = document.querySelectorAll('[aria-modal="true"]');
  if (modals.length) return modals[modals.length - 1];
  return document.querySelector('[role="menu"]') ?? document;
}

function reachable(el: HTMLElement): boolean {
  if (el.tabIndex < 0) return false;
  if (el.closest('[aria-hidden="true"], [inert]')) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

/** Whether the focused element uses this arrow key itself. */
function ownsArrow(el: Element | null, dir: Direction): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.getAttribute('role') === 'slider') return true;
  if (el instanceof HTMLInputElement) {
    if (el.type === 'range') return true;
    // Text fields keep left and right for the cursor; up and down leave them.
    if (['checkbox', 'radio', 'button', 'submit', 'reset'].includes(el.type)) return false;
    return dir === 'left' || dir === 'right';
  }
  return false;
}

const toBox = (r: DOMRect): Box => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height });

/** Where focus last was, for when the element it was on has gone (a row scrolled away). */
let lastBox: Box | null = null;

/** When focus last moved: a key held down (or pressed quickly) scrolls at once rather than smoothly. */
let lastMove = 0;
const QUICK = 350;

function focus(el: HTMLElement, dir: Direction) {
  el.focus({ preventScroll: true });
  const now = performance.now();
  // A smooth scroll that the next press interrupts can stop short, leaving the focus off screen.
  const smooth = now - lastMove > QUICK && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  lastMove = now;
  // Rows are brought to the middle of the screen; along a row only as far as needed.
  el.scrollIntoView?.({
    block: dir === 'up' || dir === 'down' ? 'center' : 'nearest',
    inline: 'nearest',
    behavior: smooth ? 'smooth' : 'auto',
  });
  lastBox = toBox(el.getBoundingClientRect());
}

/** Moves the focus one step in `dir`. Returns false when there is nothing that way. */
export function move(dir: Direction): boolean {
  const root = scope();
  const current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  const inScope = current && (root === document || (root as Element).contains(current));
  const all = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(reachable);
  const candidates = all.filter((el) => el !== current && !(current && current.contains(el)));
  if (candidates.length === 0) return false;

  let from: Box | null = inScope ? toBox(current.getBoundingClientRect()) : root === document ? lastBox : null;
  if (!from) {
    // Nothing focused yet: start with what is first on screen.
    const onScreen = candidates.find((el) => el.getBoundingClientRect().bottom > 0) ?? candidates[0];
    focus(onScreen, dir);
    return true;
  }
  const i = pickNext(
    from,
    candidates.map((el) => toBox(el.getBoundingClientRect())),
    dir,
  );
  if (i < 0) return false;
  focus(candidates[i], dir);
  return true;
}

function onKey(e: KeyboardEvent) {
  const dir = KEYS[e.key];
  if (!dir || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  // A dialog opened over the player (or the like) is on top, and its arrows are ours again.
  const owner = document.querySelector('[aria-modal="true"]') ? null : document.querySelector<HTMLElement>('[data-own-arrows]');
  if (owner && (owner.dataset.ownArrows !== 'x' || dir === 'left' || dir === 'right')) return;
  if (ownsArrow(e.target as Element, dir)) return;
  if (move(dir)) e.preventDefault();
}

// ---- Gamepads ---------------------------------------------------------------

const REPEAT_AFTER = 400;
const REPEAT_EVERY = 120;
const STICK = 0.5;

function pressKey(key: string) {
  const target = document.activeElement ?? document.body;
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

/** B, the gamepad's back button: closes what is open, or goes back a page. */
function back() {
  if (document.querySelector('[aria-modal="true"], [role="menu"], [data-own-arrows]')) pressKey('Escape');
  else history.back();
}

function pollGamepads() {
  const held = new Map<string, number>();
  let frame = 0;
  const step = (now: number) => {
    const pads = [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => Boolean(p));
    if (pads.length === 0) {
      frame = 0;
      return;
    }
    const pressed = new Set<string>();
    for (const pad of pads) {
      const b = (i: number) => Boolean(pad.buttons[i]?.pressed);
      const [x = 0, y = 0] = pad.axes;
      if (b(12) || y < -STICK) pressed.add('ArrowUp');
      if (b(13) || y > STICK) pressed.add('ArrowDown');
      if (b(14) || x < -STICK) pressed.add('ArrowLeft');
      if (b(15) || x > STICK) pressed.add('ArrowRight');
      if (b(0)) pressed.add('A');
      if (b(1)) pressed.add('B');
    }
    for (const key of pressed) {
      const since = held.get(key);
      const arrow = key.startsWith('Arrow');
      if (since === undefined) {
        held.set(key, now);
        if (arrow) pressKey(key);
        else if (key === 'A') (document.activeElement as HTMLElement | null)?.click();
        else back();
      } else if (arrow && now - since >= REPEAT_AFTER) {
        // Held down: repeat, as a keyboard does.
        held.set(key, now - REPEAT_AFTER + REPEAT_EVERY);
        pressKey(key);
      }
    }
    for (const key of held.keys()) if (!pressed.has(key)) held.delete(key);
    frame = requestAnimationFrame(step);
  };
  const begin = () => {
    if (!frame) frame = requestAnimationFrame(step);
  };
  window.addEventListener('gamepadconnected', begin);
  if ([...(navigator.getGamepads?.() ?? [])].some(Boolean)) begin();
  return () => {
    window.removeEventListener('gamepadconnected', begin);
    cancelAnimationFrame(frame);
  };
}

/** Turns arrow-key and gamepad navigation on. Returns what turns it off again. */
export function start(): () => void {
  document.addEventListener('keydown', onKey);
  const stopPads = typeof navigator.getGamepads === 'function' ? pollGamepads() : () => {};
  document.documentElement.dataset.spatialNav = '';
  return () => {
    document.removeEventListener('keydown', onKey);
    stopPads();
    delete document.documentElement.dataset.spatialNav;
    lastBox = null;
  };
}
