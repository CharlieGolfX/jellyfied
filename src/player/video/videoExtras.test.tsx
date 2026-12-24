import type { RefObject } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BaseItemDto } from '@/api/types';
import { t } from '@/i18n';
import { renderHook } from '@/test/renderHook';
import type { ActiveStream } from './shared';

/** The audio delay of the video player, and handing a video over to a Chromecast. */

const m = vi.hoisted(() => ({
  serverUrl: '',
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
  setDelay: vi.fn((_video: unknown, _seconds: number) => true),
  hasGraph: vi.fn(() => false),
  release: vi.fn(),
  cast: { status: 'available', deviceName: '' },
  castPlay: vi.fn(async (..._args: unknown[]) => undefined),
}));
vi.mock('@/auth/AuthProvider', () => {
  const api = {
    get serverUrl() {
      return m.serverUrl;
    },
  };
  return { useApi: () => api, useSession: () => ({ userId: 'user-1', serverId: 'server-1' }) };
});
vi.mock('@/components/ui/Toast', () => ({ useToast: () => m.toast }));
vi.mock('../audioDelay', () => ({ setAudioDelay: m.setDelay, hasAudioGraph: m.hasGraph, releaseAudioDelay: m.release }));
vi.mock('../chromecast', () => ({ castPlay: m.castPlay, useChromecast: () => m.cast }));

import { useCastHandoff } from './useCastHandoff';
import { useVideoAudioDelay } from './useVideoAudioDelay';

const stream = { source: { Id: 'source' }, method: 'DirectPlay', audioIndex: 1, subIndex: -1 } as unknown as ActiveStream;
const ref = <T,>(current: T) => ({ current }) as RefObject<T>;
let video: HTMLVideoElement;

beforeEach(() => {
  vi.clearAllMocks();
  m.serverUrl = window.location.origin;
  m.setDelay.mockReturnValue(true);
  m.hasGraph.mockReturnValue(false);
  m.cast = { status: 'available', deviceName: '' };
  video = document.createElement('video');
  Object.defineProperty(video, 'currentTime', { value: 90, writable: true });
});
afterEach(() => vi.restoreAllMocks());

describe('the audio delay', () => {
  const setDelay = vi.fn();
  const load = vi.fn(async () => {});
  const startDelay = (delay: number, options: { hls?: boolean; available?: boolean } = {}) => {
    const fixed = {
      videoRef: ref(video),
      setDelay,
      available: options.available ?? true,
      streamRef: ref<ActiveStream | null>(stream),
      hlsRef: ref(options.hls ? ({} as never) : null),
      load,
      maxBitrate: 1000,
    };
    return renderHook((props: { delay: number }) => useVideoAudioDelay({ ...fixed, ...props }), { props: { delay } });
  };

  it('is applied to the video, and let go of with it', () => {
    const hook = startDelay(0.2);
    expect(m.setDelay).toHaveBeenLastCalledWith(video, 0.2);
    hook.rerender({ delay: 0.5 });
    expect(m.setDelay).toHaveBeenLastCalledWith(video, 0.5);
    // On its own server there is no need to load anything again.
    expect(load).not.toHaveBeenCalled();
    hook.unmount();
    expect(m.release).toHaveBeenCalledWith(video);
  });

  it('loads a video from another server again, from where it was: it would be silent otherwise', () => {
    m.serverUrl = 'https://elsewhere.example';
    const hook = startDelay(0);
    expect(video.crossOrigin).toBeNull();
    hook.rerender({ delay: 0.2 });
    expect(video.crossOrigin).toBe('anonymous');
    expect(load).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ start: 90, audioIndex: 1, subIndex: -1, mediaSourceId: 'source' }),
    );
    hook.rerender({ delay: 0.3 });
    expect(load).toHaveBeenCalledOnce();
    hook.unmount();
  });

  it('leaves a stream that hls.js fetches as it is', () => {
    m.serverUrl = 'https://elsewhere.example';
    startDelay(0.2, { hls: true }).unmount();
    expect(load).not.toHaveBeenCalled();
  });

  it('goes back to none, and says so, where it cannot be done', () => {
    m.setDelay.mockReturnValue(false);
    startDelay(0.2).unmount();
    expect(setDelay).toHaveBeenCalledWith(0);
    expect(m.toast.error).toHaveBeenCalledWith(t('player.videoPlayer.audioDelayUnavailable'));
  });

  it('does nothing where it is not offered', () => {
    startDelay(0.2, { available: false }).unmount();
    expect(m.setDelay).not.toHaveBeenCalled();
  });
});

describe('connecting a Chromecast while a video is open', () => {
  const film = { Id: 'film' } as BaseItemDto;
  const onMoved = vi.fn();
  const startHandoff = (inSync = false, current: ActiveStream | null = stream) => {
    const refs = { videoRef: ref(video), streamRef: ref(current) };
    const hook = renderHook(() => useCastHandoff({ item: film, inSync, onMoved, ...refs }));
    return {
      ...hook,
      connect: async () => {
        m.cast = { status: 'connected', deviceName: 'Living room' };
        hook.rerender();
        await Promise.resolve();
        await Promise.resolve();
      },
    };
  };

  it('moves it over, where it is and with the same sound', async () => {
    const hook = startHandoff();
    expect(m.castPlay).not.toHaveBeenCalled();
    await hook.connect();
    expect(m.castPlay.mock.calls[0].slice(1)).toEqual([
      [film],
      { startPositionTicks: 900_000_000, mediaSourceId: 'source', audioStreamIndex: 1, subtitleStreamIndex: undefined },
    ]);
    expect(m.toast.info).toHaveBeenCalledWith(t('player.videoPlayer.playingOn', { deviceName: 'Living room' }));
    expect(onMoved).toHaveBeenCalledOnce();
    hook.unmount();
  });

  it('keeps playing here when that fails', async () => {
    m.castPlay.mockRejectedValueOnce(new Error('no'));
    const hook = startHandoff();
    await hook.connect();
    await vi.waitFor(() => expect(m.toast.error).toHaveBeenCalled());
    expect(onMoved).not.toHaveBeenCalled();
    hook.unmount();
  });

  it('leaves alone what a group watches, and what was opened with it connected already', async () => {
    const together = startHandoff(true);
    await together.connect();
    together.unmount();
    startHandoff().unmount();
    expect(m.castPlay).not.toHaveBeenCalled();
  });
});
