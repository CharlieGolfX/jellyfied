import { act, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { press } from '@/test/dom';
import type { PlayerPanel } from './shared';
import { usePlayerShortcuts } from './usePlayerShortcuts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Options = Parameters<typeof usePlayerShortcuts>[0];
const calls = {
  togglePlay: vi.fn(),
  skip: vi.fn(),
  toggleFullscreen: vi.fn(),
  togglePip: vi.fn(),
  minimize: vi.fn(),
  goNext: vi.fn(),
  poke: vi.fn(),
  flash: vi.fn(),
};
/** What the keys have set so far. */
let now: Record<string, unknown>;
let root: Root;
let host: HTMLElement;

function Player(props: Partial<Options> & { start?: Record<string, unknown> }) {
  const start = props.start ?? {};
  const [panel, setPanel] = useState<PlayerPanel>((start.panel as PlayerPanel) ?? 'none');
  const [speed, setSpeed] = useState((start.speed as number) ?? 1);
  const [subtitleDelay, setSubtitleDelay] = useState((start.subtitleDelay as number) ?? 0);
  const [audioDelay, setAudioDelay] = useState((start.audioDelay as number) ?? 0);
  const [volume, setVolume] = useState((start.volume as number) ?? 0.5);
  const [muted, setMuted] = useState(Boolean(start.muted));
  const [showInfo, setShowInfo] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(Boolean(start.showShortcuts));
  useEffect(() => {
    now = { panel, speed, subtitleDelay, audioDelay, volume, muted, showInfo, showShortcuts };
  });
  usePlayerShortcuts({
    isFull: true,
    nextId: 'next',
    inSync: false,
    subtitleTiming: true,
    audioDelayAvailable: true,
    steps: { back: 10, forward: 30 },
    ...calls,
    panel,
    setPanel,
    speed,
    setSpeed,
    subtitleDelay,
    setSubtitleDelay,
    audioDelay,
    setAudioDelay,
    setVolume,
    setMuted,
    setShowInfo,
    showShortcuts,
    setShowShortcuts,
    ...props,
  });
  return <input aria-label="field" />;
}
/** A player with other options or another state to start from. */
const player = (props: Partial<Options> & { start?: Record<string, unknown> } = {}) => {
  act(() => root.unmount());
  root = createRoot(host);
  act(() => root.render(<Player {...props} />));
};

beforeEach(() => {
  Object.values(calls).forEach((f) => f.mockReset());
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  player();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('the player shortcuts', () => {
  it.each([' ', 'k', 'K'])('"%s" plays and pauses', (key) => {
    expect(press(key)).toBe(true);
    expect(calls.togglePlay).toHaveBeenCalledOnce();
    expect(calls.poke).toHaveBeenCalledOnce();
  });

  it('skip by the chosen lengths', () => {
    for (const key of ['ArrowLeft', 'j', 'ArrowRight', 'l']) press(key);
    expect(calls.skip.mock.calls).toEqual([[-10], [-10], [30], [30]]);
  });

  it('turn the volume up, which also unmutes, and down, between silent and full', () => {
    player({ start: { volume: 0.97, muted: true } });
    press('ArrowUp');
    expect(now).toMatchObject({ volume: 1, muted: false });
    player({ start: { volume: 0.03 } });
    press('ArrowDown');
    expect(now.volume).toBe(0);
    press('m');
    expect(now.muted).toBe(true);
    press('m');
    expect(now.muted).toBe(false);
  });

  it('go full screen, to picture-in-picture, and show the playback info and the list of shortcuts', () => {
    for (const key of ['f', 'p', 'i', '?']) press(key);
    expect(calls.toggleFullscreen).toHaveBeenCalledOnce();
    expect(calls.togglePip).toHaveBeenCalledOnce();
    expect(now).toMatchObject({ showInfo: true, showShortcuts: true });
  });

  it('"n" goes to the next item, if there is one', () => {
    press('n');
    expect(calls.goNext).toHaveBeenCalledOnce();
    player({ nextId: undefined });
    press('n');
    expect(calls.goNext).toHaveBeenCalledOnce();
  });

  it('shift the subtitles a tenth of a second, without rounding errors', () => {
    for (let i = 0; i < 3; i++) press('h');
    expect(now.subtitleDelay).toBe(0.3);
    expect(calls.flash).toHaveBeenLastCalledWith('Subtitle delay +0.3 s');
    for (let i = 0; i < 4; i++) press('g');
    expect(now.subtitleDelay).toBe(-0.1);
    player({ start: { subtitleDelay: 60 } });
    press('h');
    expect(now.subtitleDelay).toBe(60);
  });

  it('hold the sound back, but cannot bring it forward', () => {
    press('z');
    expect(now.audioDelay).toBe(0);
    press('x');
    expect(now.audioDelay).toBe(0.025);
    press('z');
    expect(now.audioDelay).toBe(0);
    player({ start: { audioDelay: 3 } });
    press('x');
    expect(now.audioDelay).toBe(3);
  });

  it('leave the delay keys to the browser where there is nothing to delay', () => {
    player({ subtitleTiming: false, audioDelayAvailable: false });
    expect(['g', 'h', 'z', 'x'].map((key) => press(key))).toEqual([false, false, false, false]);
    expect(now).toMatchObject({ subtitleDelay: 0, audioDelay: 0 });
  });

  it('change the speed a step at a time, from the slowest to the fastest', () => {
    press('>');
    expect(now.speed).toBe(1.25);
    press('<');
    press('<');
    expect(now.speed).toBe(0.75);
    player({ start: { speed: 2 } });
    press('>');
    expect(now.speed).toBe(2);
    player({ start: { speed: 0.5 } });
    press('<');
    expect(now.speed).toBe(0.5);
  });

  it('leave the speed alone in a SyncPlay group, where everyone plays at the same one', () => {
    player({ inSync: true });
    press('>');
    expect(now.speed).toBe(1);
  });

  it('Escape closes one thing at a time, and the player last', () => {
    player({ start: { showShortcuts: true, panel: 'settings' } });
    press('Escape');
    expect(now).toMatchObject({ showShortcuts: false, panel: 'settings' });
    press('Escape');
    expect(now.panel).toBe('none');
    expect(calls.minimize).not.toHaveBeenCalled();
    press('Escape');
    expect(calls.minimize).toHaveBeenCalledOnce();
  });

  it('Escape in full screen is for the browser, which leaves full screen', () => {
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: document.body });
    expect(press('Escape')).toBe(false);
    expect(calls.minimize).not.toHaveBeenCalled();
    Reflect.deleteProperty(document, 'fullscreenElement');
  });

  it('leave typing, key combinations and other keys alone', () => {
    expect(press('k', host.querySelector('input')!)).toBe(false);
    expect(press('f', document.body, { ctrlKey: true })).toBe(false);
    expect(press('l', document.body, { metaKey: true })).toBe(false);
    expect(press('k', document.body, { altKey: true })).toBe(false);
    expect(press('q')).toBe(false);
    for (const call of Object.values(calls)) expect(call).not.toHaveBeenCalled();
  });

  it('leave keys pressed in a dialog opened over the player to the dialog', () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('aria-modal', 'true');
    const download = document.createElement('button');
    dialog.append(download);
    host.append(dialog);
    expect(press(' ', download)).toBe(false);
    expect(press('f', download)).toBe(false);
    for (const call of Object.values(calls)) expect(call).not.toHaveBeenCalled();
    dialog.remove();
  });

  it('leave a key that something in the player already used, such as the seek bar, but keep the controls up', () => {
    const used = (e: Event) => e.preventDefault();
    host.addEventListener('keydown', used);
    press('ArrowRight', host);
    expect(calls.skip).not.toHaveBeenCalled();
    expect(calls.poke).toHaveBeenCalledOnce();
  });

  it('are off in the mini player', () => {
    player({ isFull: false });
    expect(press(' ')).toBe(false);
    expect(calls.togglePlay).not.toHaveBeenCalled();
  });
});
