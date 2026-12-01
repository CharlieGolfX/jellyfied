import { act } from 'react';

/** Finding and using what a page shows, for tests: by what a person sees, so wherever it is in the document. */

const all = <T extends Element>(selector: string, root: ParentNode = document) => [...root.querySelectorAll<T>(selector)];
const named = (el: Element) => el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '';

/** Buttons (and menu items, switches…) with exactly this label or text. */
export function buttons(name: string, root?: ParentNode): HTMLElement[] {
  return all<HTMLElement>('button, a[href], [role="button"], [role="menuitem"]', root).filter((b) => named(b) === name);
}

export function button(name: string, root?: ParentNode): HTMLElement {
  const [found] = buttons(name, root);
  if (!found) throw new Error(`no button "${name}" among: ${all('button', root).map(named).join(' | ')}`);
  return found;
}

/** The field with this label, placeholder or aria-label. */
export function field<T extends HTMLElement = HTMLInputElement>(name: string, root?: ParentNode): T {
  for (const el of all<T>('input, textarea, select', root)) {
    const label = el.closest('label') ?? (el.id ? document.querySelector(`label[for="${el.id}"]`) : null);
    const names = [
      el.getAttribute('aria-label'),
      el.getAttribute('placeholder'),
      label?.querySelector('span')?.textContent,
      label?.textContent,
    ];
    if (names.some((n) => n?.trim() === name)) return el;
  }
  throw new Error(`no field "${name}"`);
}

export const click = (el: Element) => act(async () => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));

/** Fills a field the way typing does: React only notices a value set behind its back. */
export function fill(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = Object.getPrototypeOf(el) as object;
  return act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
}

/** Presses a key on an element, the focused one by default. Returns whether something took it. */
export function press(key: string, target: EventTarget = document.activeElement ?? document.body, init: KeyboardEventInit = {}): boolean {
  let taken = false;
  act(() => {
    taken = !target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  });
  return taken;
}

export const submit = (form: Element) =>
  act(async () => void form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true })));
