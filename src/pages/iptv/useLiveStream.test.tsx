import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IptvChannel } from '@/iptv/playlist';
import { renderHook } from '@/test/renderHook';

/** Playing a channel with hls.js, of which only the events matter here. */

const m = vi.hoisted(() => ({
  relay: vi.fn(async () => 'https://media.example/relay'),
  players: [] as {
    url?: string;
    destroyed: boolean;
    levels: object[];
    audioTracks: object[];
    audioTrack: number;
    nextLevel: number;
    startLoad: () => void;
    recoverMediaError: () => void;
    emit: (event: string, data?: object) => void;
  }[],
}));
vi.mock('@/auth/AuthProvider', () => {
  const api = {};
  return { useApi: () => api };
});
vi.mock('@/iptv/api', () => ({ openRelay: m.relay }));
vi.mock('@/player/video/hlsSupport', () => ({ hlsJsSupported: () => true }));
vi.mock('hls.js', () => ({
  ErrorDetails: { MANIFEST_PARSING_ERROR: 'manifestParsing' },
  ErrorTypes: { MEDIA_ERROR: 'media', NETWORK_ERROR: 'network' },
  Events: {
    MANIFEST_PARSED: 'parsed',
    LEVEL_SWITCHED: 'level',
    AUDIO_TRACKS_UPDATED: 'tracks',
    AUDIO_TRACK_SWITCHED: 'track',
    FRAG_BUFFERED: 'buffered',
    ERROR: 'error',
  },
  default: class {
    handlers: Record<string, (event: string, data: object) => void> = {};
    url?: string;
    destroyed = false;
    levels: object[] = [];
    audioTracks: object[] = [];
    audioTrack = 0;
    nextLevel = -1;
    startLoad = vi.fn();
    recoverMediaError = vi.fn();
    constructor() {
      m.players.push(this);
    }
    on(event: string, handler: (event: string, data: object) => void) {
      this.handlers[event] = handler;
    }
    emit(event: string, data: object = {}) {
      this.handlers[event](event, data);
    }
    loadSource(url: string) {
      this.url = url;
    }
    attachMedia() {}
    destroy() {
      this.destroyed = true;
    }
  },
}));

import { useLiveStream } from './useLiveStream';

const channel = { id: 'c', name: 'Channel', url: 'https://tv.example/live.m3u8' } as IptvChannel;
const video = () => {
  const el = document.createElement('video');
  Object.defineProperty(el, 'textTracks', { value: Object.assign(new EventTarget(), { length: 0 }) });
  return el;
};
let element: HTMLVideoElement;
let hook: ReturnType<typeof watch>;
const watch = (relay = false) => {
  const ref = { current: element };
  return renderHook(() => useLiveStream(ref, channel, relay));
};
const player = () => m.players.at(-1)!;
const open = async (relay = false) => {
  hook = watch(relay);
  await act(async () => void (await vi.waitFor(() => expect(m.players.at(-1)?.url).toBeDefined())));
};
const emit = (event: string, data?: object) => act(() => player().emit(event, data));
const fatal = (type: string, details = 'other') => emit('error', { fatal: true, type, details });

beforeEach(() => {
  m.players.length = 0;
  m.relay.mockClear();
  element = video();
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
});
afterEach(() => {
  hook.unmount();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a live channel', () => {
  it('plays from the broadcaster, or through the server', async () => {
    await open();
    expect(player().url).toBe(channel.url);
    expect(hook.result.current.status).toBe('loading');
    act(() => void element.dispatchEvent(new Event('playing')));
    expect(hook.result.current.status).toBe('playing');
    hook.unmount();
    expect(player().destroyed).toBe(true);
    await open(true);
    expect(player().url).toBe('https://media.example/relay');
  });

  it('offers its qualities, best first and each once, and its sound tracks', async () => {
    await open();
    player().levels = [{ height: 480 }, { height: 720 }, { height: 720 }, { bitrate: 64_000 }];
    player().audioTracks = [{ name: 'English' }, { lang: 'es' }];
    emit('parsed');
    emit('tracks');
    emit('level', { level: 1 });
    expect(hook.result.current.qualities.map((q) => q.label)).toEqual(['64 kbps', '720p', '480p']);
    expect(hook.result.current.playingQuality).toBe('720p');
    // Also for the one that is left out of the list, as it has the same name.
    emit('level', { level: 2 });
    expect(hook.result.current.playingQuality).toBe('720p');
    expect(hook.result.current.audioTracks.map((a) => a.label)).toEqual(['English', 'es']);
    act(() => {
      hook.result.current.setQuality(0);
      hook.result.current.setAudio(1);
    });
    expect([player().nextLevel, player().audioTrack]).toEqual([0, 1]);
    expect([hook.result.current.quality, hook.result.current.audio]).toEqual([0, 1]);
  });

  it('tries again when the broadcast drops out, but not forever', async () => {
    await open();
    emit('parsed');
    vi.useFakeTimers();
    for (let i = 1; i <= 4; i++) {
      fatal('network');
      act(() => void vi.advanceTimersByTime(1000 * i));
      expect(player().startLoad).toHaveBeenCalledTimes(i);
    }
    expect(hook.result.current.status).toBe('loading');
    fatal('network');
    expect(hook.result.current).toMatchObject({ status: 'failed', reason: 'unavailable' });
    expect(player().destroyed).toBe(true);
  });

  it('gives up right away on one that never opened', async () => {
    await open();
    fatal('network');
    expect(hook.result.current.status).toBe('failed');
  });

  it('recovers from a picture it cannot decode, twice', async () => {
    await open();
    emit('parsed');
    fatal('media');
    fatal('media');
    expect(player().recoverMediaError).toHaveBeenCalledTimes(2);
    expect(hook.result.current.status).toBe('loading');
    fatal('media');
    expect(hook.result.current.status).toBe('failed');
  });

  it('starts counting again when the last trouble was a while ago', async () => {
    await open();
    emit('parsed');
    vi.useFakeTimers();
    for (let i = 0; i < 5; i++) {
      fatal('media');
      act(() => void vi.advanceTimersByTime(45_000));
    }
    expect(player().recoverMediaError).toHaveBeenCalledTimes(5);
    expect(hook.result.current.status).toBe('loading');
  });

  it('takes no notice of errors hls.js deals with itself', async () => {
    await open();
    emit('error', { fatal: false, type: 'network', details: 'other' });
    expect(hook.result.current.status).toBe('loading');
  });

  it('gives what is not a playlist to the browser itself', async () => {
    await open();
    fatal('network', 'manifestParsing');
    expect(player().destroyed).toBe(true);
    expect(element.getAttribute('src')).toBe(channel.url);
    act(() => void element.dispatchEvent(new Event('error')));
    expect(hook.result.current.status).toBe('failed');
  });

  it('fails when the server will not pass it on', async () => {
    m.relay.mockRejectedValueOnce(new Error('403'));
    hook = watch(true);
    await act(async () => {
      await vi.waitFor(() => expect(m.relay).toHaveBeenCalled());
    });
    expect(hook.result.current.status).toBe('failed');
  });
});
