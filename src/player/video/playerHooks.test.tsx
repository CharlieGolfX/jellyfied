import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JellyfinApi } from '@/api/client';
import type { BaseItemDto } from '@/api/types';
import { renderHook } from '@/test/renderHook';
import { getActiveVideo } from '../activePlayer';
import { playerTitles } from './titles';
import { useRemoteHandle } from './useRemoteHandle';
import { useUpNext } from './useUpNext';
import { useVideoMediaSession } from './useVideoMediaSession';

const server = vi.hoisted(() => ({ get: undefined as unknown as ReturnType<typeof vi.fn> }));
vi.mock('@/auth/AuthProvider', () => ({ useApi: () => server, useSession: () => ({ userId: 'u1' }) }));

const film = { Id: 'film', Name: 'The Film', Type: 'Movie', ProductionYear: 1999 } as BaseItemDto;
const episode = {
  Id: 'e2',
  Name: 'Second',
  Type: 'Episode',
  SeriesName: 'The Show',
  SeriesId: 'show',
  SeasonId: 'season',
  ParentIndexNumber: 1,
  IndexNumber: 2,
} as BaseItemDto;

describe('what the player calls the item', () => {
  it('a film by its name and year', () => {
    expect(playerTitles(film)).toEqual({
      title: 'The Film',
      subtitle: '1999',
      titleParts: { label: 'The Film', to: '/item/film' },
      subtitleParts: [{ label: '1999' }],
    });
  });

  it('an episode by its show, season and name, each with its page', () => {
    expect(playerTitles(episode)).toEqual({
      title: 'The Show',
      subtitle: 'S1 · E2 · Second',
      titleParts: { label: 'The Show', to: '/item/show' },
      subtitleParts: [
        { label: 'S1', to: '/item/season' },
        { label: 'E2 · Second', to: '/item/e2' },
      ],
    });
  });

  it('a double episode and a special (season 0) too', () => {
    const { subtitleParts } = playerTitles({ ...episode, ParentIndexNumber: 0, IndexNumberEnd: 3 });
    expect(subtitleParts.map((p) => p.label)).toEqual(['S0', 'E2-3 · Second']);
  });

  it('nothing until it is known', () => {
    expect(playerTitles(undefined)).toMatchObject({ title: '', subtitle: '', subtitleParts: [] });
  });
});

describe('what plays next', () => {
  const answer = async (item: BaseItemDto, queue?: string[], position?: number) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result, unmount } = renderHook(() => useUpNext(item.Id, item, queue, position), {
      wrapper: (children) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });
    for (let i = 0; i < 4; i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
    unmount();
    return result.current;
  };
  beforeEach(() => {
    server.get = vi.fn(async (path: string) =>
      path === '/Shows/show/Episodes' ? { Items: [episode, { ...episode, Id: 'e3' }] } : { Id: path.slice('/Items/'.length) },
    );
  });

  it('is the next of the queue, before the next episode', async () => {
    const next = await answer(episode, ['e1', 'e2', 'other']);
    expect(next.nextId).toBe('other');
    expect(next.nextItem?.Id).toBe('other');
    expect(server.get).not.toHaveBeenCalledWith('/Shows/show/Episodes', expect.anything());
  });

  it('is the next episode at the end of a queue, or without one', async () => {
    expect((await answer(episode)).nextId).toBe('e3');
    expect((await answer(episode, ['e1', 'e2'])).nextId).toBe('e3');
  });

  it('is nothing after a film, or the last episode', async () => {
    expect((await answer(film)).nextId).toBeUndefined();
    server.get.mockImplementation(async () => ({ Items: [episode] }));
    expect((await answer(episode)).nextId).toBeUndefined();
  });

  it('moves past a video that is in the queue twice', async () => {
    // A, B, A, C: after B comes the second A, and after that C.
    const queue = ['a', 'b', 'a', 'c'];
    const order = ['a'];
    let at: number | undefined = 0;
    for (let i = 0; i < 3; i++) {
      const next = await answer({ ...film, Id: order.at(-1)! }, queue, at);
      order.push(next.nextId ?? 'end');
      at = next.nextIndex;
    }
    expect(order).toEqual(queue);
    expect((await answer({ ...film, Id: 'c' }, queue, at)).nextId).toBeUndefined();
  });
});

describe('the media keys', () => {
  const handlers = new Map<string, ((d: Record<string, unknown>) => void) | null>();
  const session = {
    metadata: null as unknown,
    setActionHandler: (action: string, handler: never) => {
      // As a browser does for actions it doesn't know.
      if (action === 'seekto' && !session.knowsSeekTo) throw new TypeError('unknown action');
      handlers.set(action, handler);
    },
    setPositionState: vi.fn(),
    knowsSeekTo: true,
  };
  const calls = { togglePlay: vi.fn(), skip: vi.fn(), seekTo: vi.fn(), goNext: vi.fn() };
  const video = Object.assign(document.createElement('video'), { pause: vi.fn() });
  const api = new JellyfinApi('https://media.example', 'tok', 'u1');
  const steps = { back: 10, forward: 30 };
  const videoRef = { current: video };
  const mount = (props: { item?: BaseItemDto; playing: boolean; nextId?: string }) =>
    renderHook(
      (p: typeof props) => useVideoMediaSession({ api, item: p.item, videoRef, playing: p.playing, nextId: p.nextId, steps, ...calls }),
      {
        props,
      },
    );

  beforeEach(() => {
    handlers.clear();
    session.metadata = null;
    session.knowsSeekTo = true;
    session.setPositionState.mockClear();
    Object.values(calls).forEach((f) => f.mockReset());
    Object.defineProperty(navigator, 'mediaSession', { configurable: true, value: session });
    vi.stubGlobal(
      'MediaMetadata',
      class {
        constructor(data: object) {
          Object.assign(this, data);
        }
        toJSON() {
          return { ...this };
        }
      },
    );
    Object.defineProperty(video, 'duration', { configurable: true, value: 600 });
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'mediaSession');
    vi.unstubAllGlobals();
  });

  it('are claimed once the video plays, with its title', () => {
    const hook = mount({ item: episode, playing: false });
    expect(session.metadata).toBeNull();
    hook.rerender({ item: episode, playing: true });
    expect(session.metadata).toMatchObject({ title: 'S1 · E2 · Second', artist: 'The Show' });
    hook.unmount();
    expect(session.metadata).toBeNull();
    expect(handlers.get('play')).toBeNull();
  });

  it('control the video', () => {
    const hook = mount({ item: film, playing: true, nextId: 'next' });
    expect(session.metadata).toMatchObject({ title: 'The Film', artist: '1999' });
    handlers.get('play')!({});
    handlers.get('pause')!({});
    handlers.get('seekbackward')!({});
    handlers.get('seekforward')!({ seekOffset: 5 });
    handlers.get('seekto')!({ seekTime: 0 });
    handlers.get('seekto')!({});
    handlers.get('nexttrack')!({});
    expect(calls.togglePlay).toHaveBeenCalledOnce();
    // "Play" is not "pause": nothing happens to a video that plays already.
    Object.defineProperty(video, 'paused', { configurable: true, value: false });
    handlers.get('play')!({});
    Reflect.deleteProperty(video, 'paused');
    expect(calls.togglePlay).toHaveBeenCalledOnce();
    expect(video.pause).toHaveBeenCalledOnce();
    expect(calls.skip.mock.calls).toEqual([[-10], [5]]);
    expect(calls.seekTo.mock.calls).toEqual([[0]]);
    expect(calls.goNext).toHaveBeenCalledOnce();
    hook.rerender({ item: film, playing: true });
    expect(handlers.get('nexttrack')).toBeNull();
    hook.unmount();
  });

  it('work without the ones a browser does not know', () => {
    session.knowsSeekTo = false;
    const hook = mount({ item: film, playing: true, nextId: 'next' });
    expect(handlers.get('nexttrack')).toBeTypeOf('function');
    hook.unmount();
  });

  it('show how far the video is, while they are its own', () => {
    const hook = mount({ item: film, playing: true });
    video.currentTime = 42;
    video.dispatchEvent(new Event('seeked'));
    expect(session.setPositionState).toHaveBeenLastCalledWith({ duration: 600, position: 42, playbackRate: 1 });
    // Music took them over: it is left alone, also when the video goes away.
    const music = {};
    session.metadata = music;
    session.setPositionState.mockClear();
    video.dispatchEvent(new Event('seeked'));
    expect(session.setPositionState).not.toHaveBeenCalled();
    hook.unmount();
    expect(session.metadata).toBe(music);
  });
});

describe('the handle for remote control', () => {
  it('always does what the player would do now', () => {
    const video = document.createElement('video');
    const videoRef = { current: video };
    const make = (seek: () => void) => ({
      play: vi.fn(),
      pause: vi.fn(),
      seek,
      stop: vi.fn(),
      next: vi.fn(),
      setVolume: vi.fn(),
      setMuted: vi.fn(),
      setAudioIndex: vi.fn(),
      setSubtitleIndex: vi.fn(),
      toggleFullscreen: vi.fn(),
    });
    const [first, second] = [vi.fn(), vi.fn()];
    const hook = renderHook((seek: () => void) => useRemoteHandle('film', videoRef, make(seek)), { props: first });
    const handle = getActiveVideo()!;
    expect([handle.itemId, handle.video]).toEqual(['film', video]);
    hook.rerender(second);
    expect(getActiveVideo()).toBe(handle);
    handle.seek(12);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledExactlyOnceWith(12);
    hook.unmount();
    expect(getActiveVideo()).toBeNull();
  });
});
