import { act, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSocket } from '@/test/fakeSocket';
import { stubMediaElements } from '@/test/renderHook';
import { renderPage, type FakeServer } from '@/test/renderPage';
import { registerActiveVideo, type ActiveVideo } from './activePlayer';
import { useAudioPlayer } from './AudioPlayerProvider';
import { RemoteControlReceiver } from './RemoteControl';

/** Another device controls this browser: what the server passes on, and what happens here. */

const live = vi.hoisted(() => ({ socket: null as unknown }));
vi.mock('@/realtime/RealtimeProvider', () => ({
  RealtimeProvider: ({ children }: { children: unknown }) => children,
  useSocket: () => live.socket,
}));

const song = (Id: string) => ({ Id, Name: `Song ${Id}`, Type: 'Audio', MediaType: 'Audio', RunTimeTicks: 1_800_000_000 });
const film = (Id: string) => ({ Id, Name: `Film ${Id}`, Type: 'Movie', MediaType: 'Video', RunTimeTicks: 60_000_000_000 });
const album = { Id: 'album', Name: 'Album', Type: 'MusicAlbum', IsFolder: true };
const all: { Id: string }[] = [song('s1'), song('s2'), song('s3'), film('f1'), film('f2'), album];

const server: FakeServer = (path, init, url) => {
  if (init?.method && init.method !== 'GET') return null;
  if (path === '/Users/Me') return { Id: 'user-1', Name: 'demo', Policy: {}, Configuration: {} };
  if (path === '/Items' && url.searchParams.has('ids')) {
    const ids = url.searchParams.getAll('ids').flatMap((v) => v.split(','));
    // As Jellyfin: in an order of its own.
    const Items = all.filter((i) => ids.includes(i.Id));
    return { Items, TotalRecordCount: Items.length };
  }
  if (path === '/Items') return { Items: [song('s2'), song('s3')], TotalRecordCount: 2 };
  return { Items: [], TotalRecordCount: 0 };
};

let socket: ReturnType<typeof fakeSocket>;
let page: Awaited<ReturnType<typeof renderPage>>;
let audio: ReturnType<typeof useAudioPlayer>;
let location: ReturnType<typeof useLocation>;
function Watch() {
  const heard = useAudioPlayer();
  const here = useLocation();
  useEffect(() => {
    audio = heard;
    location = here;
  });
  return <RemoteControlReceiver />;
}
const send = async (type: string, data?: unknown) => {
  await socket.send(type, data);
  await page.settle();
};
const queued = () => audio.queue.map((i) => i.Id);

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  stubMediaElements();
  socket = fakeSocket();
  live.socket = socket.socket;
  page = await renderPage(<Watch />, { path: '/start', server });
});
afterEach(() => {
  page.unmount();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('being controlled by another device', () => {
  it('is offered to the server, again after every reconnect', async () => {
    const offers = () => page.requests.filter((r) => r.path === '/Sessions/Capabilities/Full');
    expect(offers()).toHaveLength(1);
    expect(offers()[0].body).toMatchObject({ SupportsMediaControl: true, PlayableMediaTypes: ['Audio', 'Video'] });
    await socket.open();
    expect(offers()).toHaveLength(2);
  });

  it('plays songs in the order they were sent, from the one asked for', async () => {
    await send('Play', { ItemIds: ['s3', 's1', 's2'], StartIndex: 1, PlayCommand: 'PlayNow' });
    expect(queued()).toEqual(['s3', 's1', 's2']);
    expect(audio.current?.Id).toBe('s1');
  });

  it('adds songs next or last', async () => {
    await send('Play', { ItemIds: ['s1'] });
    await send('Play', { ItemIds: ['s2'], PlayCommand: 'PlayLast' });
    await send('Play', { ItemIds: ['s3'], PlayCommand: 'PlayNext' });
    expect(queued()).toEqual(['s1', 's3', 's2']);
  });

  it('opens a film where the other device was, with its tracks', async () => {
    await send('Play', {
      ItemIds: ['f1', 'f2'],
      StartPositionTicks: 5_000_000,
      AudioStreamIndex: 2,
      SubtitleStreamIndex: -1,
      MediaSourceId: 'version',
    });
    expect(location.pathname).toBe('/play/f1');
    expect(location.state).toMatchObject({
      queue: ['f1', 'f2'],
      startPositionTicks: 5_000_000,
      audioStreamIndex: 2,
      subtitleStreamIndex: -1,
      mediaSourceId: 'version',
    });
  });

  it('plays an album the way a click on it would', async () => {
    await send('Play', { ItemIds: ['album'] });
    expect(queued()).toEqual(['s2', 's3']);
  });

  it('does nothing for an empty request, or for items it cannot see', async () => {
    await send('Play', {});
    await send('Play', { ItemIds: ['unknown'] });
    expect(queued()).toEqual([]);
    expect(location.pathname).toBe('/start');
  });

  it('controls the music', async () => {
    await send('Play', { ItemIds: ['s1', 's2'] });
    await send('Playstate', { Command: 'NextTrack' });
    expect(audio.current?.Id).toBe('s2');
    await send('Playstate', { Command: 'Seek', SeekPositionTicks: 600_000_000 });
    expect(audio.getTime()).toBe(60);
    await send('Playstate', { Command: 'Rewind' });
    expect(audio.getTime()).toBe(50);
    await send('Playstate', { Command: 'FastForward' });
    expect(audio.getTime()).toBe(80);
    await send('GeneralCommand', { Name: 'SetVolume', Arguments: { Volume: '30' } });
    expect(audio.volume).toBeCloseTo(0.3);
    await send('GeneralCommand', { Name: 'VolumeUp' });
    expect(audio.volume).toBeCloseTo(0.35);
    await send('GeneralCommand', { Name: 'SetVolume', Arguments: { Volume: 'loud' } });
    expect(audio.volume).toBeCloseTo(0.35);
    await send('GeneralCommand', { Name: 'Mute' });
    await send('GeneralCommand', { Name: 'Mute' });
    expect(audio.muted).toBe(true);
    await send('GeneralCommand', { Name: 'Unmute' });
    expect(audio.muted).toBe(false);
    await send('Playstate', { Command: 'Stop' });
    expect(audio.current).toBeNull();
    // With nothing playing there is nothing to control.
    await send('Playstate', { Command: 'NextTrack' });
    expect(audio.current).toBeNull();
  });

  it('controls the video rather than the music while one is open', async () => {
    const element = document.createElement('video');
    element.currentTime = 100;
    const handle = {
      itemId: 'f1',
      video: element,
      play: vi.fn(),
      pause: vi.fn(),
      seek: vi.fn(),
      stop: vi.fn(),
      next: vi.fn(),
      setVolume: vi.fn(),
      setMuted: vi.fn(),
      setAudioIndex: vi.fn(),
      setSubtitleIndex: vi.fn(),
      toggleFullscreen: vi.fn(),
    } satisfies ActiveVideo;
    const close = registerActiveVideo(handle);
    for (const Command of ['PlayPause', 'Pause', 'Unpause', 'Rewind', 'FastForward', 'NextTrack', 'PreviousTrack', 'Stop'])
      await send('Playstate', { Command });
    await send('Playstate', { Command: 'Seek', SeekPositionTicks: 70_000_000 });
    expect(handle.play).toHaveBeenCalledTimes(2);
    expect(handle.pause).toHaveBeenCalledOnce();
    expect(handle.seek.mock.calls).toEqual([[90], [130], [0], [7]]);
    expect(handle.next).toHaveBeenCalledOnce();
    expect(handle.stop).toHaveBeenCalledOnce();

    element.volume = 1;
    await send('GeneralCommand', { Name: 'VolumeUp' });
    await send('GeneralCommand', { Name: 'VolumeDown' });
    expect(handle.setVolume.mock.calls).toEqual([[1], [0.95]]);
    for (const Name of ['Mute', 'Unmute', 'ToggleMute', 'ToggleFullscreen']) await send('GeneralCommand', { Name });
    expect(handle.setMuted.mock.calls).toEqual([[true], [false], ['toggle']]);
    expect(handle.toggleFullscreen).toHaveBeenCalledOnce();
    await send('GeneralCommand', { Name: 'SetAudioStreamIndex', Arguments: { Index: '2' } });
    await send('GeneralCommand', { Name: 'SetSubtitleStreamIndex', Arguments: { Index: '-1' } });
    expect(handle.setAudioIndex).toHaveBeenCalledExactlyOnceWith(2);
    expect(handle.setSubtitleIndex).toHaveBeenCalledExactlyOnceWith(-1);
    act(close);
  });

  it('opens pages and shows messages', async () => {
    await send('GeneralCommand', { Name: 'DisplayContent', Arguments: { ItemId: 'f2' } });
    expect(location.pathname).toBe('/item/f2');
    await send('GeneralCommand', { Name: 'GoToSettings' });
    expect(location.pathname).toBe('/settings');
    await send('GeneralCommand', { Name: 'GoHome' });
    expect(location.pathname).toBe('/');
    await send('GeneralCommand', { Name: 'DisplayMessage', Arguments: { Header: 'Dinner', Text: 'is ready' } });
    expect(document.body.textContent).toContain('Dinner: is ready');
  });
});
