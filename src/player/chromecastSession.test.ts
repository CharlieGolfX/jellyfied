import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JellyfinApi } from '@/api/client';
import type { BaseItemDto } from '@/api/types';

const CHROME = 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36';
type Cast = typeof import('./chromecast');

/** Google's Cast SDK, as far as it is used: one device, and a session the test opens and closes. */
function castSdk() {
  let changed: (event: { sessionState: string }) => void = () => {};
  let listener: (namespace: string, message: string) => void = () => {};
  const device = {
    sendMessage: vi.fn(async () => undefined),
    addMessageListener: (_ns: string, l: typeof listener) => (listener = l),
    getCastDevice: () => ({ friendlyName: 'Living room' }),
    getVolume: () => 0.5,
    setVolume: vi.fn(async () => undefined),
    isMute: vi.fn((): boolean | null => false),
    setMute: vi.fn(async () => undefined),
  };
  let session: typeof device | null = null;
  const context = {
    setOptions: vi.fn(),
    requestSession: vi.fn(async () => sdk.open()),
    getCurrentSession: () => session,
    endCurrentSession: vi.fn(() => sdk.close()),
    addEventListener: (_type: string, handler: typeof changed) => (changed = handler),
  };
  const sdk = {
    device,
    context,
    open: (state = 'SESSION_STARTED') => {
      session = device;
      changed({ sessionState: state });
    },
    close: () => {
      session = null;
      changed({ sessionState: 'SESSION_ENDED' });
    },
    says: (type: string, data?: unknown) => listener('ns', JSON.stringify({ type, data })),
    install: () => {
      Object.assign(window, {
        cast: {
          framework: {
            CastContext: { getInstance: () => context },
            CastContextEventType: { SESSION_STATE_CHANGED: 'changed' },
            SessionState: {
              SESSION_STARTED: 'SESSION_STARTED',
              SESSION_RESUMED: 'SESSION_RESUMED',
              SESSION_ENDED: 'SESSION_ENDED',
              SESSION_START_FAILED: 'SESSION_START_FAILED',
            },
          },
        },
        chrome: { cast: { AutoJoinPolicy: { ORIGIN_SCOPED: 'origin' } } },
      });
      (window as unknown as { __onGCastApiAvailable: (ok: boolean) => void }).__onGCastApiAvailable(true);
    },
  };
  return sdk;
}

let cast: Cast;
let sdk: ReturnType<typeof castSdk>;
const scripts = () => document.head.querySelectorAll<HTMLScriptElement>('script[src*="cast_sender"]');
const api = {
  serverUrl: 'https://media.example/jf/',
  userId: 'u1',
  deviceId: 'dev',
  accessToken: 'tok',
  get: vi.fn(async () => ({ Version: '10.11.5' })),
} as unknown as JellyfinApi;
const auth = { api, serverId: 's1' };

const load = async (ua = CHROME) => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua);
  cast = await import('./chromecast');
};
const connect = async () => {
  await load();
  const connected = cast.connectChromecast();
  sdk.install();
  expect(await connected).toBe(true);
};

beforeEach(() => {
  vi.resetModules();
  sessionStorage.clear();
  document.head.replaceChildren();
  sdk = castSdk();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'cast');
  Reflect.deleteProperty(window, 'chrome');
  Reflect.deleteProperty(window, '__onGCastApiAvailable');
});

describe('loading the Cast SDK', () => {
  it('is not even tried where there is no Chromecast', async () => {
    await load('Mozilla/5.0 (X11; Linux x86_64; rv:150.0) Gecko/20100101 Firefox/150.0');
    expect(await cast.connectChromecast()).toBe(false);
    expect(scripts()).toHaveLength(0);
    expect(cast.getChromecast().status).toBe('off');
  });

  it('happens once, for Jellyfin’s receiver', async () => {
    await load();
    const both = Promise.all([cast.loadChromecast(), cast.loadChromecast()]);
    expect(cast.getChromecast().status).toBe('loading');
    sdk.install();
    expect(await both).toEqual([true, true]);
    expect(scripts()).toHaveLength(1);
    expect(sdk.context.setOptions).toHaveBeenCalledWith({ receiverApplicationId: 'F007D354', autoJoinPolicy: 'origin' });
    expect(cast.getChromecast().status).toBe('ready');
  });

  it('can be tried again after it failed', async () => {
    await load();
    const first = cast.loadChromecast();
    scripts()[0].dispatchEvent(new Event('error'));
    expect(await first).toBe(false);
    expect(cast.getChromecast().status).toBe('unavailable');
    const second = cast.loadChromecast();
    expect(scripts()).toHaveLength(2);
    sdk.install();
    expect(await second).toBe(true);
  });

  it('gives up after fifteen seconds without an answer', async () => {
    vi.useFakeTimers();
    await load();
    const result = cast.loadChromecast();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await result).toBe(false);
    expect(cast.getChromecast().status).toBe('unavailable');
  });

  it('happens by itself only on a page that was casting before it was reloaded', async () => {
    await load();
    cast.resumeChromecast();
    expect(scripts()).toHaveLength(0);
    sessionStorage.setItem('jellyfied.chromecast', '1');
    cast.resumeChromecast();
    expect(scripts()).toHaveLength(1);
  });
});

describe('a cast session', () => {
  it('is connected to the device that was picked, until it ends', async () => {
    await connect();
    expect(cast.getChromecast()).toMatchObject({ status: 'connected', deviceName: 'Living room' });
    expect(sessionStorage.getItem('jellyfied.chromecast')).toBe('1');
    cast.disconnectChromecast();
    expect(cast.getChromecast()).toMatchObject({ status: 'ready', deviceName: '', item: null });
    expect(sessionStorage.getItem('jellyfied.chromecast')).toBeNull();
  });

  it('is not there when the user closes the list of devices', async () => {
    await load();
    sdk.context.requestSession.mockRejectedValue('cancel');
    const connected = cast.connectChromecast();
    sdk.install();
    expect(await connected).toBe(false);
  });

  it('shows what the device reports, and nothing once it stopped', async () => {
    await connect();
    sdk.says('playbackstart', { NowPlayingItem: { Id: 'film', Name: 'Film' }, PlayState: { PositionTicks: 10, IsPaused: false } });
    expect(cast.getChromecast()).toMatchObject({ item: { Id: 'film' }, playState: { PositionTicks: 10 } });
    // Progress that doesn't repeat the title, and a message that says nothing.
    sdk.says('playbackprogress', { PlayState: { PositionTicks: 20 } });
    sdk.says('somethingelse');
    expect(cast.getChromecast()).toMatchObject({ item: { Id: 'film' }, playState: { PositionTicks: 20 } });
    sdk.says('playbackstop', {});
    expect(cast.getChromecast()).toMatchObject({ item: null, playState: null, reportedAt: null, status: 'connected' });
  });

  it('passes on what went wrong', async () => {
    await connect();
    const errors = vi.fn();
    cast.onChromecastError(errors);
    sdk.says('connectionerror');
    sdk.says('playbackerror');
    expect(errors).toHaveBeenCalledTimes(2);
    expect(errors.mock.calls[0][0]).not.toBe(errors.mock.calls[1][0]);
  });
});

describe('casting', () => {
  const film = { Id: 'film', Name: 'Film', Type: 'Movie', MediaType: 'Video', IsFolder: false, Overview: 'long' } as BaseItemDto;

  it('tells the device what to play, and where to get it', async () => {
    await connect();
    await cast.castPlay(auth, [film], { startPositionTicks: 50, audioStreamIndex: 1, mediaSourceId: 'src' });
    expect(sdk.device.sendMessage).toHaveBeenCalledExactlyOnceWith(
      'urn:x-cast:com.connectsdk',
      expect.objectContaining({
        command: 'PlayNow',
        userId: 'u1',
        deviceId: 'dev',
        accessToken: 'tok',
        serverAddress: 'https://media.example/jf',
        serverId: 's1',
        serverVersion: '10.11.5',
        receiverName: 'Living room',
        options: expect.objectContaining({
          items: [{ Id: 'film', ServerId: 's1', Name: 'Film', Type: 'Movie', MediaType: 'Video', IsFolder: false }],
          startPositionTicks: 50,
          audioStreamIndex: 1,
          mediaSourceId: 'src',
        }),
      }),
    );
  });

  it.each([
    [{ shuffle: true }, 'Shuffle'],
    [{ queue: 'PlayNext' as const }, 'PlayNext'],
    [{ queue: 'PlayLast' as const, shuffle: true }, 'PlayLast'],
  ])('with %o is %s', async (options, command) => {
    await connect();
    await cast.castPlay(auth, [film], options);
    expect(sdk.device.sendMessage).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ command }));
  });

  it('refuses a server address the device could never open', async () => {
    await connect();
    const local = { ...auth, api: { ...api, serverUrl: 'http://localhost:8096' } as unknown as JellyfinApi };
    await expect(cast.castPlay(local, [film])).rejects.toThrow();
    expect(sdk.device.sendMessage).not.toHaveBeenCalled();
  });

  it('works without knowing the server version', async () => {
    await connect();
    const failing = { ...api, serverUrl: 'https://other.example', get: () => Promise.reject(new Error('no')) };
    await cast.castCommand({ ...auth, api: failing as unknown as JellyfinApi }, 'Pause');
    expect(sdk.device.sendMessage).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ command: 'Pause', serverVersion: undefined }),
    );
  });

  it('fails once the session is gone', async () => {
    await connect();
    sdk.close();
    await expect(cast.castSeek(auth, 12)).rejects.toThrow();
    await cast.castSetVolume(50);
    await cast.castToggleMute();
    expect(sdk.device.setVolume).not.toHaveBeenCalled();
    expect(sdk.device.setMute).not.toHaveBeenCalled();
  });

  it('seeks in seconds, and sets the volume within its limits', async () => {
    await connect();
    await cast.castSeek(auth, 12.5);
    expect(sdk.device.sendMessage).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ command: 'Seek', options: { position: 12.5 } }),
    );
    await cast.castSetVolume(40);
    await cast.castSetVolume(150);
    await cast.castSetVolume(-5);
    expect(sdk.device.setVolume.mock.calls).toEqual([[0.4], [1], [0]]);
  });

  it('turns the sound off and on again', async () => {
    await connect();
    await cast.castToggleMute();
    expect(sdk.device.setMute).toHaveBeenLastCalledWith(true);
    expect(cast.getChromecast().playState?.IsMuted).toBe(true);
    // A device that doesn't say counts as it was last told.
    sdk.device.isMute.mockReturnValue(null);
    await cast.castToggleMute();
    expect(sdk.device.setMute).toHaveBeenLastCalledWith(false);
  });
});
