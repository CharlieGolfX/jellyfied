import { act, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { button, buttons, click, press } from '@/test/dom';
import { Menu, type MenuItem } from './Menu';
import { ConfirmDialog, Modal } from './Modal';
import { errorMessage, ToastProvider, useToast } from './Toast';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
beforeEach(() => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
});
const render = (element: React.ReactNode) => act(() => root.render(element));
const dialogs = () => document.querySelectorAll('[role="dialog"]');
const menu = () => document.querySelector('[role="menu"]');

describe('Modal', () => {
  it('is named by its title, and takes the focus and gives it back', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    render(
      <Modal open title="Settings" onClose={() => {}}>
        text
      </Modal>,
    );
    const dialog = dialogs()[0];
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe('Settings');
    expect(document.activeElement).toBe(dialog);
    render(
      <Modal open={false} title="Settings" onClose={() => {}}>
        text
      </Modal>,
    );
    expect(dialogs()).toHaveLength(0);
    expect(document.activeElement).toBe(opener);
  });

  it('opens inside what is in full screen, where anything else would be hidden', () => {
    const player = document.createElement('div');
    document.body.appendChild(player);
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => player });
    try {
      render(
        <Modal open title="Find subtitles" onClose={() => {}}>
          text
        </Modal>,
      );
      expect(player.contains(dialogs()[0])).toBe(true);
    } finally {
      Reflect.deleteProperty(document, 'fullscreenElement');
    }
  });

  it('closes with Escape, its button and a click beside it, not one inside', async () => {
    const onClose = vi.fn();
    render(
      <Modal open title="Settings" onClose={onClose}>
        <p>inside</p>
      </Modal>,
    );
    await click(document.querySelector('p')!);
    expect(onClose).not.toHaveBeenCalled();
    press('Escape');
    await click(button('Close'));
    await click(dialogs()[0].previousElementSibling!);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('keeps Escape from what is under it, such as the player', () => {
    const under = vi.fn();
    window.addEventListener('keydown', under);
    render(
      <Modal open onClose={() => {}}>
        text
      </Modal>,
    );
    press('Escape');
    expect(under).not.toHaveBeenCalled();
    window.removeEventListener('keydown', under);
  });

  it('on top of another closes alone with Escape, then the other', () => {
    function Stack() {
      const [outer, setOuter] = useState(true);
      const [inner, setInner] = useState(true);
      return (
        <>
          <Modal open={outer} title="Outer" onClose={() => setOuter(false)}>
            text
          </Modal>
          <Modal open={outer && inner} title="Inner" onClose={() => setInner(false)}>
            text
          </Modal>
        </>
      );
    }
    render(<Stack />);
    const titles = () => [...document.querySelectorAll('h2')].map((h) => h.textContent);
    expect(titles()).toEqual(['Outer', 'Inner']);
    press('Escape');
    expect(titles()).toEqual(['Outer']);
    press('Escape');
    expect(titles()).toEqual([]);
  });

  it('keeps Tab inside', () => {
    render(
      <>
        <button>Behind</button>
        <Modal open title="Settings" onClose={() => {}}>
          <input aria-label="Name" />
          <button disabled>Off</button>
        </Modal>
      </>,
    );
    const [close, name] = [button('Close'), document.querySelector('input')!];
    // Backwards from the dialog itself, which has the focus to begin with.
    expect(press('Tab', undefined, { shiftKey: true })).toBe(true);
    expect(document.activeElement).toBe(name);
    press('Tab');
    expect(document.activeElement).toBe(close);
    // In between it is the browser's own.
    expect(press('Tab')).toBe(false);
    press('Tab', undefined, { shiftKey: true });
    expect(document.activeElement).toBe(name);
  });

  it('with an open menu in it: Escape closes the menu first', async () => {
    const onClose = vi.fn();
    render(
      <Modal open title="Outer" onClose={onClose}>
        <Menu trigger={({ toggle }) => <button onClick={toggle}>More</button>} items={[{ label: 'One' }]} />
      </Modal>,
    );
    await click(button('More'));
    press('Escape');
    expect(menu()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    press('Escape');
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('ConfirmDialog', () => {
  it('only does it when confirmed, and not twice while it is being done', async () => {
    const [onConfirm, onClose] = [vi.fn(), vi.fn()];
    const ask = (loading = false) =>
      render(
        <ConfirmDialog
          open
          title="Delete?"
          message="Gone for good."
          confirmLabel="Delete"
          loading={loading}
          onConfirm={onConfirm}
          onClose={onClose}
        />,
      );
    ask();
    await click(button('Cancel'));
    expect([onConfirm.mock.calls.length, onClose.mock.calls.length]).toEqual([0, 1]);
    await click(button('Delete'));
    expect(onConfirm).toHaveBeenCalledOnce();
    ask(true);
    await click(button('Delete'));
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});

describe('Menu', () => {
  const open = async (items: MenuItem[], align?: 'left' | 'right') => {
    render(<Menu align={align} trigger={({ toggle }) => <button onClick={toggle}>More</button>} items={items} />);
    await click(button('More'));
  };

  it('opens and closes with its button, and runs what is picked', async () => {
    const onSelect = vi.fn();
    await open([
      { header: true, label: 'Group' },
      { label: 'Play', onSelect },
      { divider: true, label: '' },
    ]);
    expect(menu()!.querySelectorAll('button')).toHaveLength(1);
    await click(button('Play'));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(menu()).toBeNull();
    await click(button('More'));
    await click(button('More'));
    expect(menu()).toBeNull();
  });

  it('is used with the keyboard, and gives the focus back to its button', async () => {
    const onSelect = vi.fn();
    await open([{ label: 'One' }, { label: 'Off', disabled: true }, { label: 'Two' }, { label: 'Three', onSelect }]);
    const focused = () => document.activeElement!.textContent;
    expect(focused()).toBe('One');
    const went = ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'Home', 'End'].map((key) => (press(key), focused()));
    expect(went).toEqual(['Two', 'Three', 'One', 'Three', 'One', 'Three']);
    await click(document.activeElement!);
    expect(onSelect).toHaveBeenCalledOnce();
    expect(focused()).toBe('More');
    await click(button('More'));
    press('Tab');
    expect(menu()).toBeNull();
    expect(focused()).toBe('More');
  });

  it('stays open for a list to tick, and says what is ticked', async () => {
    const onSelect = vi.fn();
    await open([{ label: 'Drama', keepOpen: true, checked: true, onSelect }]);
    const item = document.querySelector('[role="menuitemcheckbox"]')!;
    expect(item.getAttribute('aria-checked')).toBe('true');
    await click(item);
    expect(onSelect).toHaveBeenCalledOnce();
    expect(menu()).not.toBeNull();
  });

  it('does nothing for an item that is off', async () => {
    const onSelect = vi.fn();
    await open([{ label: 'Delete', disabled: true, onSelect }]);
    await click(button('Delete'));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('closes with Escape, a press elsewhere, and a resized window', async () => {
    const shut: (() => void)[] = [
      () => void press('Escape'),
      () => act(() => void document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))),
      () => act(() => void window.dispatchEvent(new Event('resize'))),
    ];
    await open([{ label: 'One' }]);
    act(() => void menu()!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    expect(menu()).not.toBeNull();
    for (const close of shut) {
      if (!menu()) await click(button('More'));
      close();
      expect(menu()).toBeNull();
    }
  });

  it('stays on the screen, and follows its button until that scrolls away', async () => {
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect');
    rect.mockReturnValue(new DOMRect(10, 100, 40, 20));
    await open([{ label: 'One' }]);
    const style = () => (menu() as HTMLElement).style;
    // Aligned right, 224 px wide, it would begin left of the window.
    expect([style().left, style().top]).toEqual(['8px', '126px']);
    rect.mockReturnValue(new DOMRect(1000, 50, 40, 20));
    act(() => void document.dispatchEvent(new Event('scroll')));
    expect(style().left).toBe(`${Math.min(1040 - 224, window.innerWidth - 224 - 8)}px`);
    rect.mockReturnValue(new DOMRect(1000, -50, 40, 20));
    act(() => void document.dispatchEvent(new Event('scroll')));
    expect(menu()).toBeNull();
    rect.mockRestore();
  });
});

describe('toasts', () => {
  let toast: ReturnType<typeof useToast>;
  function Use() {
    const api = useToast();
    useEffect(() => {
      toast = api;
    });
    return null;
  }
  const shown = () => buttons('Dismiss').map((b) => b.parentElement!.textContent);
  beforeEach(() => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Use />
      </ToastProvider>,
    );
  });

  it('go away by themselves, errors later', () => {
    act(() => {
      toast.success('Saved');
      toast.error(new Error('No luck'));
    });
    expect(shown()).toEqual(['Saved', 'No luck']);
    act(() => void vi.advanceTimersByTime(3500));
    expect(shown()).toEqual(['No luck']);
    act(() => void vi.advanceTimersByTime(2500));
    expect(shown()).toEqual([]);
  });

  it('can be put away, and no more than five are up', async () => {
    act(() => Array.from({ length: 7 }, (_, i) => toast.info(`n${i}`)).forEach(() => {}));
    expect(shown()).toEqual(['n2', 'n3', 'n4', 'n5', 'n6']);
    await click(buttons('Dismiss')[1]);
    expect(shown()).toEqual(['n2', 'n4', 'n5', 'n6']);
  });

  it('always say something', () => {
    const fallback = errorMessage(undefined);
    expect(fallback).not.toBe('');
    expect(errorMessage('plain')).toBe('plain');
    expect(errorMessage(new Error('told'))).toBe('told');
    expect([errorMessage(new Error('')), errorMessage({ odd: 1 }), errorMessage('')]).toEqual([fallback, fallback, fallback]);
  });
});
