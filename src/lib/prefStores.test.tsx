import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@/test/renderHook';

// Each store reads its value when it is loaded, so every test loads it afresh.
beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('style');
  vi.resetModules();
});
afterEach(() => document.querySelector('meta[name="theme-color"]')?.remove());

const css = (name: string) => document.documentElement.style.getPropertyValue(name);

describe('the poster size', () => {
  it.each([
    [null, 1],
    ['1.4', 1.4],
    ['9', 1.8],
    ['0.1', 0.6],
    ['-3', 1],
    ['big', 1],
    ['Infinity', 1],
  ])('stored as %s starts at %s', async (stored, size) => {
    if (stored) localStorage.setItem('jellyfied.cardScale', stored);
    const { cardScale } = await import('./cardScale');
    expect(cardScale()).toBe(size);
    expect(css('--card-scale')).toBe(String(size));
  });

  it('is kept within its limits, in whole percents, and shown and stored at once', async () => {
    const { setCardScale, useCardScale } = await import('./cardScale');
    const { result } = renderHook(() => useCardScale()[0]);
    act(() => setCardScale(1.23456));
    expect([result.current, css('--card-scale'), localStorage.getItem('jellyfied.cardScale')]).toEqual([1.23, '1.23', '1.23']);
    act(() => setCardScale(50));
    expect(result.current).toBe(1.8);
  });
});

describe('the library view', () => {
  it('is a grid unless a list was chosen, and remembers the choice', async () => {
    localStorage.setItem('jellyfied.libraryView', 'mosaic');
    const { setLibraryView, useLibraryView } = await import('./libraryView');
    const { result, unmount } = renderHook(() => useLibraryView()[0]);
    expect(result.current).toBe('grid');
    act(() => setLibraryView('list'));
    expect(result.current).toBe('list');
    unmount();
    vi.resetModules();
    const again = await import('./libraryView');
    expect(renderHook(() => again.useLibraryView()[0]).result.current).toBe('list');
  });
});

describe('the time format', () => {
  const evening = new Date(2026, 4, 5, 21, 5);

  it('is the 24-hour clock unless the other was chosen', async () => {
    const { formatTimeOfDay, getTimeFormat } = await import('./timeFormat');
    expect(getTimeFormat()).toBe('24h');
    expect(formatTimeOfDay(evening)).toBe('21:05');
    expect(formatTimeOfDay(new Date(2026, 4, 5, 0, 5))).toBe('00:05');
    expect(formatTimeOfDay(evening, '12h').replace(/\s/g, ' ')).toBe('9:05 PM');
    expect(formatTimeOfDay(new Date(2026, 4, 5, 0, 5), '12h').replace(/\s/g, ' ')).toBe('12:05 AM');
  });

  it('is sent to the account when chosen, and taken from it when that changes', async () => {
    const bus = await import('./prefsBus');
    const { getTimeFormat, setTimeFormat, useTimeFormat } = await import('./timeFormat');
    const changed = vi.fn();
    bus.onPrefChanged(changed);
    const { result } = renderHook(() => useTimeFormat()[0]);
    act(() => setTimeFormat('12h'));
    expect(changed).toHaveBeenCalledExactlyOnceWith('jellyfied.timeFormat');
    expect([result.current, localStorage.getItem('jellyfied.timeFormat')]).toEqual(['12h', '12h']);

    localStorage.setItem('jellyfied.timeFormat', '24h');
    act(() => bus.prefPulled('jellyfied.timeFormat'));
    expect([result.current, getTimeFormat()]).toEqual(['24h', '24h']);
    // What came from the account isn't sent back to it.
    expect(changed).toHaveBeenCalledOnce();
  });
});

describe('the theme', () => {
  const meta = () => {
    const el = document.createElement('meta');
    el.name = 'theme-color';
    document.head.appendChild(el);
    return el;
  };

  it('leaves the colours of the stylesheet alone by default', async () => {
    const tag = meta();
    await import('./theme');
    expect(css('--color-accent')).toBe('');
    expect(css('--color-base-900')).toBe('');
    expect(tag.content).toBe('#101010');
  });

  it('sets the colours it was given, and takes them away again', async () => {
    const tag = meta();
    const { setTheme } = await import('./theme');
    setTheme({ accent: '#e5a00d', background: 'black' });
    expect(css('--color-accent')).toBe('#e5a00d');
    expect(css('--color-accent-ink')).toBe('#101010');
    expect(css('--color-base-950')).toBe('hsl(0 0% 0%)');
    expect(css('--color-base-500')).toBe('hsl(0 0% 40%)');
    expect(tag.content).toBe('hsl(0 0% 0%)');
    setTheme({ accent: '#00a4dc', background: 'dark' });
    expect(css('--color-accent')).toBe('');
    expect(css('--color-accent-ink')).toBe('');
    expect(css('--color-base-950')).toBe('');
    expect(tag.content).toBe('#101010');
  });

  it.each(['{"accent":"red","background":"disco"}', '"text"', 'null', '{broken'])('falls back to the default for %s', async (stored) => {
    localStorage.setItem('jellyfied.theme', stored);
    const { DEFAULT_THEME, useTheme } = await import('./theme');
    expect(renderHook(() => useTheme()[0]).result.current).toEqual(DEFAULT_THEME);
  });

  it('follows the account', async () => {
    const bus = await import('./prefsBus');
    const { useTheme } = await import('./theme');
    const { result } = renderHook(() => useTheme()[0]);
    localStorage.setItem('jellyfied.theme', '{"accent":"#AA5CC3","background":"forest"}');
    act(() => bus.prefPulled('jellyfied.theme'));
    expect(result.current).toEqual({ accent: '#aa5cc3', background: 'forest' });
    expect(css('--color-accent')).toBe('#aa5cc3');
  });
});

describe('the subtitle look', () => {
  it('drops what is not on offer and keeps the rest', async () => {
    localStorage.setItem('jellyfied.subtitleStyle', '{"size":"xlarge","color":"puce","edge":"none","styled":false}');
    const { getSubtitleStyle, subtitleLineCss, subtitleScale } = await import('@/player/subtitleStyle');
    const style = getSubtitleStyle();
    expect(style).toEqual({ size: 'xlarge', color: 'white', background: 'none', edge: 'none', styled: false });
    expect(subtitleScale(style)).toBe(1.75);
    expect(subtitleLineCss(style)).toEqual({ color: '#ffffff', backgroundColor: 'transparent', textShadow: 'none' });
  });

  it('changes one thing at a time, and follows the account', async () => {
    const bus = await import('./prefsBus');
    const { setSubtitleStyle, useSubtitleStyle } = await import('@/player/subtitleStyle');
    const { result } = renderHook(() => useSubtitleStyle()[0]);
    act(() => setSubtitleStyle({ color: 'yellow' }));
    expect(result.current).toMatchObject({ color: 'yellow', size: 'medium', edge: 'outline' });
    expect(JSON.parse(localStorage.getItem('jellyfied.subtitleStyle')!)).toEqual(result.current);
    localStorage.setItem('jellyfied.subtitleStyle', '{"color":"cyan"}');
    act(() => bus.prefPulled('jellyfied.subtitleStyle'));
    expect(result.current.color).toBe('cyan');
  });
});

describe('the skip lengths', () => {
  it('change one at a time, and follow the account', async () => {
    const bus = await import('./prefsBus');
    const { getSeekSteps, setSeekSteps, useSeekSteps } = await import('@/player/seekSteps');
    const { result } = renderHook(() => useSeekSteps()[0]);
    act(() => setSeekSteps({ forward: 60 }));
    expect(result.current).toEqual({ back: 10, forward: 60 });
    localStorage.setItem('jellyfied.seekSteps', '{"back":5,"forward":15}');
    act(() => bus.prefPulled('jellyfied.seekSteps'));
    expect(getSeekSteps()).toEqual({ back: 5, forward: 15 });
    expect(result.current).toEqual({ back: 5, forward: 15 });
  });
});

describe('sending preferences right away', () => {
  it('waits for everyone asked, and does not fail when one of them does', async () => {
    const { flushPrefs, onFlushPrefs } = await import('./prefsBus');
    const sent: string[] = [];
    onFlushPrefs(() => Promise.reject(new Error('offline')));
    onFlushPrefs(async () => {
      await Promise.resolve();
      sent.push('sent');
    });
    const off = onFlushPrefs(async () => void sent.push('gone'));
    off();
    await flushPrefs();
    expect(sent).toEqual(['sent']);
  });
});
