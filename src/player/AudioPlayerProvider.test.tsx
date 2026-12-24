import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BaseItemDto } from '@/api/types';
import { ToastProvider } from '@/components/ui/Toast';
import { t } from '@/i18n';
import { renderHook, stubMediaElements } from '@/test/renderHook';

const m = vi.hoisted(() => ({
  api: null as unknown,
  castTarget: null as { sessionId: string; deviceName: string } | null,
  sendRemotePlay: vi.fn(() => Promise.resolve()),
  chromecast: { status: 'off' },
  castPlay: vi.fn(() => Promise.resolve()),
  ids: 0,
}));

vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ api: m.api }) }));
vi.mock('@/api/device', () => ({ generateId: () => `session-${++m.ids}` }));
vi.mock('./castTarget', () => ({ getCastTarget: () => m.castTarget, sendRemotePlay: m.sendRemotePlay }));
vi.mock('./chromecast', () => ({ getChromecast: () => m.chromecast, castPlay: m.castPlay }));

import { AudioPlayerProvider, useAudioPlayer, useAudioTime } from './AudioPlayerProvider';
import { setNormalizationMode } from './normalization';

const track = (Id: string, patch: Partial<BaseItemDto> = {}) =>
  ({ Id, Name: `Song ${Id}`, Type: 'Audio', MediaType: 'Audio', RunTimeTicks: 1_800_000_000, ...patch }) as BaseItemDto;
const tracks = ['a', 'b', 'c'].map((id) => track(id));

const request = vi.fn((_method: string, _path: string, _opts?: unknown) => Promise.resolve());
const get = vi.fn((_path: string, _query?: unknown): Promise<unknown> => Promise.resolve({}));
const api = {
  get,
  userId: 'user-1',
  deviceId: 'device-1',
  url: (path: string, query: Record<string, unknown>) => `${path}?session=${String(query.PlaySessionId)}`,
  imageUrl: () => '/image.jpg',
  request,
};
/** The reports sent to the server, as "path item" pairs. */
const reports = () => request.mock.calls.map(([, path, opts]) => `${path} ${(opts as { body: { ItemId: string } }).body.ItemId}`);

/** The audio element the player made: the only one, as it is created once. */
let audio: HTMLAudioElement;
const fire = (type: string) => act(() => void audio.dispatchEvent(new Event(type)));

function start() {
  const hook = renderHook(() => ({ ...useAudioPlayer(), currentTime: useAudioTime() }), {
    wrapper: (children) => (
      <ToastProvider>
        <AudioPlayerProvider>{children}</AudioPlayerProvider>
      </ToastProvider>
    ),
  });
  return hook;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  stubMediaElements();
  m.api = api;
  m.castTarget = null;
  m.chromecast = { status: 'off' };
  m.ids = 0;
  const RealAudio = window.Audio;
  // The player makes its one audio element itself; keep hold of it.
  vi.stubGlobal('Audio', function Audio() {
    audio = new RealAudio();
    return audio;
  });
});

describe('playing a queue', () => {
  it('loads the chosen track from the server and reports that it started', () => {
    const { result } = start();
    act(() => result.current.play(tracks, 1));
    expect(result.current.current?.Id).toBe('b');
    expect(audio.src).toContain('/Audio/b/universal?session=session-1');
    expect(result.current.duration).toBe(180);
    expect(result.current.isLoading).toBe(true);
    expect(reports()).toEqual(['/Sessions/Playing b']);
    fire('playing');
    expect(result.current.isPlaying).toBe(true);
    expect(result.current.isLoading).toBe(false);
  });

  it('moves on when a track ends, and reports the one that stopped', () => {
    const { result } = start();
    act(() => result.current.play(tracks));
    fire('ended');
    expect(result.current.current?.Id).toBe('b');
    expect(reports()).toEqual(['/Sessions/Playing a', '/Sessions/Playing/Stopped a', '/Sessions/Playing b']);
  });

  it('stops after the last track', () => {
    const { result } = start();
    act(() => result.current.play(tracks, 2));
    fire('playing');
    fire('ended');
    expect(result.current.current?.Id).toBe('c');
    expect(result.current.isPlaying).toBe(false);
    expect(reports().at(-1)).toBe('/Sessions/Playing/Stopped c');
  });

  it('starts over after the last track when repeating all, and replays one track when repeating one', () => {
    const { result } = start();
    act(() => result.current.play(tracks, 2));
    act(() => result.current.cycleRepeat());
    expect(result.current.repeat).toBe('all');
    fire('ended');
    expect(result.current.current?.Id).toBe('a');

    act(() => result.current.cycleRepeat());
    expect(result.current.repeat).toBe('one');
    audio.currentTime = 42;
    fire('ended');
    expect(result.current.current?.Id).toBe('a');
    expect(audio.currentTime).toBe(0);
    act(() => result.current.cycleRepeat());
    expect(result.current.repeat).toBe('off');
  });

  it('restarts the track when it is played again, instead of loading it twice', () => {
    const { result } = start();
    act(() => result.current.play(tracks));
    audio.currentTime = 30;
    act(() => result.current.play([track('a'), track('z')]));
    expect(audio.currentTime).toBe(0);
    expect(reports()).toEqual(['/Sessions/Playing a']);
  });

  it('does nothing with an empty list', () => {
    const { result } = start();
    act(() => result.current.play([]));
    expect(result.current.current).toBeNull();
  });

  it('plays a song that is in the queue twice in a row twice', () => {
    const { result } = start();
    act(() => result.current.play([track('a'), track('a'), track('b')]));
    fire('playing');
    const played = vi.spyOn(audio, 'play');
    fire('ended');
    expect(result.current.index).toBe(1);
    expect(played).toHaveBeenCalled();
  });
});

describe('controls', () => {
  it('goes to the next and previous track, and back to the start of a track that is under way', () => {
    const { result } = start();
    act(() => result.current.play(tracks));
    act(() => result.current.next());
    expect(result.current.current?.Id).toBe('b');
    audio.currentTime = 10;
    act(() => result.current.previous());
    expect(result.current.current?.Id).toBe('b');
    expect(audio.currentTime).toBe(0);
    act(() => result.current.previous());
    expect(result.current.current?.Id).toBe('a');
  });

  it('stays on the last track unless repeating all', () => {
    const { result } = start();
    act(() => result.current.play(tracks, 2));
    act(() => result.current.next());
    expect(result.current.current?.Id).toBe('c');
    act(() => result.current.cycleRepeat());
    act(() => result.current.next());
    expect(result.current.current?.Id).toBe('a');
  });

  it('pauses, resumes and seeks', () => {
    const { result } = start();
    act(() => result.current.play(tracks));
    fire('playing');
    act(() => result.current.toggle());
    expect(audio.paused).toBe(true);
    fire('pause');
    expect(result.current.isPlaying).toBe(false);
    act(() => result.current.toggle());
    expect(audio.paused).toBe(false);
    act(() => result.current.seek(-5));
    expect(result.current.currentTime).toBe(0);
    act(() => result.current.seek(61));
    expect(result.current.currentTime).toBe(61);
  });

  it('reports pausing and resuming to the server', () => {
    const { result } = start();
    act(() => result.current.play(tracks));
    request.mockClear();
    fire('pause');
    fire('play');
    expect(request.mock.calls.map(([, path, opts]) => [path, (opts as { body: { EventName: string } }).body.EventName])).toEqual([
      ['/Sessions/Playing/Progress', 'pause'],
      ['/Sessions/Playing/Progress', 'unpause'],
    ]);
  });

  it('keeps the volume for next time, and unmutes when it is changed', () => {
    const { result } = start();
    act(() => result.current.toggleMute());
    expect(audio.muted).toBe(true);
    act(() => result.current.setVolume(0.4));
    expect(audio.volume).toBe(0.4);
    expect(audio.muted).toBe(false);
    expect(localStorage.getItem('jellyfied.volume')).toBe('0.4');
    act(() => result.current.setVolume(7));
    expect(result.current.volume).toBe(1);
  });

  it('starts with the volume that was kept', () => {
    localStorage.setItem('jellyfied.volume', '0.25');
    expect(start().result.current.volume).toBe(0.25);
  });
});

describe('volume normalization', () => {
  afterEach(() => setNormalizationMode('track'));

  it('lowers a loud track by its gain, under the volume the user chose', () => {
    const { result } = start();
    act(() => result.current.setVolume(0.8));
    act(() => result.current.play([track('loud', { NormalizationGain: -6 }), track('plain')]));
    expect(audio.volume).toBeCloseTo(0.8 * 0.501, 3);
    expect(result.current.volume).toBe(0.8);
    fire('ended');
    expect(audio.volume).toBe(0.8);
  });

  it('reports the volume the user chose, not the lowered one', () => {
    vi.useFakeTimers();
    try {
      const { result } = start();
      act(() => result.current.play([track('loud', { NormalizationGain: -12 })]));
      fire('pause');
      const progress = request.mock.calls.find(([, path]) => path === '/Sessions/Playing/Progress');
      expect(progress).toBeDefined();
      expect((progress![2] as { body: { VolumeLevel: number } }).body.VolumeLevel).toBe(100);
    } finally {
      vi.useRealTimers();
    }
  });

  it('applies nothing when switched off', () => {
    setNormalizationMode('off');
    const { result } = start();
    act(() => result.current.play([track('loud', { NormalizationGain: -6 })]));
    expect(audio.volume).toBe(1);
  });

  it("uses the album's gain in album mode", async () => {
    setNormalizationMode('album');
    get.mockResolvedValue({ Id: 'album-1', NormalizationGain: -12 });
    const { result } = start();
    act(() => result.current.play([track('loud', { NormalizationGain: -6, AlbumId: 'album-1' })]));
    await act(async () => {});
    expect(get).toHaveBeenCalledWith('/Items/album-1', { userId: 'user-1' });
    expect(audio.volume).toBeCloseTo(0.251, 3);
  });
});

describe('a song that does not play', () => {
  const failed = (name: string) => document.body.textContent!.includes(t('player.songFailed', { name }));

  it('is named, and the next one plays', () => {
    const { result } = start();
    act(() => result.current.play(tracks));
    fire('error');
    expect(failed('Song a')).toBe(true);
    expect(result.current.current?.Id).toBe('b');
    fire('playing');
    expect(failed('Song b')).toBe(false);
  });

  it('is not followed by the whole queue when nothing plays', () => {
    const { result } = start();
    act(() => result.current.play(['a', 'b', 'c', 'd', 'e'].map((id) => track(id))));
    for (let i = 0; i < 5; i++) fire('error');
    expect(result.current.index).toBe(2);
    expect(result.current.isPlaying).toBe(false);
  });
});

describe('the media keys', () => {
  afterEach(() => void Reflect.deleteProperty(navigator, 'mediaSession'));

  it('are taken back from a video that played in between', () => {
    const handlers = new Map<string, unknown>();
    const session = { metadata: null as unknown, setActionHandler: (a: string, h: unknown) => handlers.set(a, h), setPositionState() {} };
    Object.defineProperty(navigator, 'mediaSession', { configurable: true, value: session });
    vi.stubGlobal('MediaMetadata', function MediaMetadata() {});
    const { result } = start();
    act(() => result.current.play(tracks));
    const mine = session.metadata;
    expect(mine).not.toBeNull();
    // As the video player does when it closes.
    session.metadata = null;
    handlers.set('play', null);
    fire('play');
    expect(session.metadata).toBe(mine);
    expect(handlers.get('play')).not.toBeNull();
  });
});

describe('changing the queue', () => {
  it('goes on to the second copy when the first of two is removed', () => {
    const { result } = start();
    act(() => result.current.play([track('a'), track('a'), track('b')]));
    fire('playing');
    const played = vi.spyOn(audio, 'play');
    act(() => result.current.removeAt(0));
    expect(result.current.queue.map((q) => q.Id)).toEqual(['a', 'b']);
    expect(played).toHaveBeenCalled();
  });

  it('adds tracks at the end, or right after the one that is playing', () => {
    const { result } = start();
    act(() => result.current.play(tracks, 1));
    act(() => result.current.enqueue([track('y')]));
    act(() => result.current.playNext([track('x')]));
    expect(result.current.queue.map((q) => q.Id)).toEqual(['a', 'b', 'x', 'c', 'y']);
    expect(result.current.current?.Id).toBe('b');
  });

  it('starts playing when tracks are queued next with nothing playing', () => {
    const { result } = start();
    act(() => result.current.playNext([track('x')]));
    expect(result.current.current?.Id).toBe('x');
  });

  it('keeps playing the same track when one before it is removed, and moves on when it is the one removed', () => {
    const { result } = start();
    act(() => result.current.play(tracks, 1));
    act(() => result.current.removeAt(0));
    expect(result.current.current?.Id).toBe('b');
    expect(result.current.index).toBe(0);
    act(() => result.current.removeAt(0));
    expect(result.current.current?.Id).toBe('c');
    act(() => result.current.removeAt(0));
    expect(result.current.current).toBeNull();
    expect(result.current.index).toBe(0);
    // With the queue emptied that way, what is added next still plays.
    act(() => result.current.enqueue([track('d')]));
    expect(result.current.current?.Id).toBe('d');
  });

  it('jumps to a track in the queue', () => {
    const { result } = start();
    act(() => result.current.play(tracks));
    act(() => result.current.jumpTo(2));
    expect(result.current.current?.Id).toBe('c');
  });

  it('shuffles what is still to come and leaves what was played where it is', () => {
    const many = Array.from({ length: 40 }, (_, i) => track(`t${i}`));
    const { result } = start();
    act(() => result.current.play(many, 2));
    act(() => result.current.shuffleQueue());
    const ids = result.current.queue.map((q) => q.Id);
    expect(ids.slice(0, 3)).toEqual(['t0', 't1', 't2']);
    expect([...ids].sort()).toEqual(many.map((q) => q.Id).sort());
    expect(ids).not.toEqual(many.map((q) => q.Id));
  });

  it('empties the queue on stop and unloads the track', () => {
    const { result } = start();
    act(() => result.current.play(tracks));
    act(() => result.current.stop());
    expect(result.current.queue).toEqual([]);
    expect(audio.getAttribute('src')).toBeNull();
    expect(reports().at(-1)).toBe('/Sessions/Playing/Stopped a');
  });

  it('stops when the user signs out', () => {
    const { result, rerender } = start();
    act(() => result.current.play(tracks));
    m.api = null;
    rerender();
    expect(result.current.queue).toEqual([]);
  });
});

describe('while playing on another device', () => {
  it('sends music to a connected Chromecast instead of playing it here', () => {
    m.chromecast = { status: 'connected' };
    const { result } = start();
    act(() => result.current.play(tracks, 1));
    act(() => result.current.enqueue([track('y')]));
    expect(result.current.queue).toEqual([]);
    expect(m.castPlay).toHaveBeenNthCalledWith(1, expect.anything(), tracks, { shuffle: false, queue: undefined, startIndex: 1 });
    expect(m.castPlay).toHaveBeenNthCalledWith(2, expect.anything(), [track('y')], { shuffle: false, queue: 'PlayLast', startIndex: 0 });
  });

  it('sends music to the Jellyfin app chosen with "Play on"', () => {
    m.castTarget = { sessionId: 's1', deviceName: 'Living room' };
    const { result } = start();
    act(() => result.current.playNext(tracks));
    expect(result.current.queue).toEqual([]);
    expect(m.sendRemotePlay).toHaveBeenCalledWith(api, m.castTarget, ['a', 'b', 'c'], { command: 'PlayNext', startIndex: 0 });
  });
});
