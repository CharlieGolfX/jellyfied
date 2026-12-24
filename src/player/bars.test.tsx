import { act, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDeviceId } from '@/api/device';
import type { BaseItemDto } from '@/api/types';
import { t } from '@/i18n';
import { button, buttons, click, field, fill } from '@/test/dom';
import { stubMediaElements } from '@/test/renderHook';
import { renderPage, type FakeServer } from '@/test/renderPage';
import { AudioBar } from './AudioBar';
import { useAudioPlayer } from './AudioPlayerProvider';
import { CastButton } from './CastButton';
import { getCastTarget, setCastTarget } from './castTarget';
import { LyricsPanel } from './LyricsPanel';
import { RemoteBar, remotePosition } from './RemoteBar';

const song = (Id: string, patch: Partial<BaseItemDto> = {}) =>
  ({
    Id,
    Name: `Song ${Id}`,
    Type: 'Audio',
    MediaType: 'Audio',
    RunTimeTicks: 1_800_000_000,
    ArtistItems: [{ Id: 'artist', Name: 'The Band' }],
    AlbumId: 'album',
    Album: 'The Album',
    ...patch,
  }) as BaseItemDto;
const songs = [song('a'), song('b'), song('c')];
const tv = {
  Id: 'session-tv',
  DeviceId: 'tv',
  DeviceName: 'Living room',
  Client: 'Jellyfin TV',
  UserName: 'demo',
  SupportsRemoteControl: true,
  NowPlayingItem: {
    Id: 'ep',
    Name: 'Pilot',
    Type: 'Episode',
    SeriesName: 'The Show',
    ParentIndexNumber: 1,
    IndexNumber: 2,
    RunTimeTicks: 6e9,
  },
  PlayState: { PositionTicks: 6e8, IsPaused: true, IsMuted: false, VolumeLevel: 70 },
};
let sessions: object[];
const server: FakeServer = (path, init) => {
  if (init?.method && init.method !== 'GET') return null;
  if (path === '/Users/Me') return { Id: 'user-1', Name: 'demo', Policy: {}, Configuration: {} };
  if (path === '/Sessions') return sessions;
  if (path === '/Audio/a/Lyrics')
    return {
      Lyrics: [
        { Text: 'First line', Start: 0 },
        { Text: 'Second line', Start: 200_000_000 },
      ],
    };
  if (path.endsWith('/Lyrics')) return undefined;
  return { Items: [], TotalRecordCount: 0 };
};

let page: Awaited<ReturnType<typeof renderPage>>;
let player: ReturnType<typeof useAudioPlayer>;
function Bars() {
  const now = useAudioPlayer();
  useEffect(() => {
    player = now;
  });
  return (
    <>
      <CastButton />
      {now.current && <AudioBar />}
      <RemoteBar />
    </>
  );
}
const open = async () => (page = await renderPage(<Bars />, { server }));
const sent = () => page.requests.filter((r) => r.method === 'POST' && r.path.startsWith('/Sessions/session-tv'));
const testId = (id: string) => document.querySelector(`[data-testid="${id}"]`);
const everything = () => document.body.textContent ?? '';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  stubMediaElements();
  sessions = [tv];
});
afterEach(() => {
  page?.unmount();
  setCastTarget(null);
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('the music bar', () => {
  const play = async (index = 0) => {
    await open();
    await act(async () => player.play(songs, index));
    await page.settle();
  };

  it('shows the song, its artist and album, each with its page', async () => {
    await play();
    const links = [...document.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/item/album', '/item/artist']);
    expect(everything()).toContain('Song a');
    expect(everything()).toContain('The Album');
  });

  it('moves through the queue and stops at its end', async () => {
    await play(1);
    await click(button(t('common.next')));
    expect(player.current?.Id).toBe('c');
    expect((button(t('common.next')) as HTMLButtonElement).disabled).toBe(true);
    await click(button(t('common.previous')));
    expect(player.current?.Id).toBe('b');
  });

  it('shows the queue: jump to a song, take one out', async () => {
    await play();
    await click(document.querySelector(`[title="${t('player.audioBar.queue')}"], [aria-label="${t('player.audioBar.queue')}"]`)!);
    await click(buttons(t('player.audioBar.removeFromQueue'))[0]);
    expect(player.queue.map((i) => i.Id)).toEqual(['a', 'c']);
    const row = [...document.querySelectorAll('button')].find((b) => b.textContent!.startsWith('Song c'))!;
    await click(row);
    expect(player.current?.Id).toBe('c');
  });

  it('mutes, and turning the volume sounds again', async () => {
    await play();
    await click(button(t('player.audioBar.mute')));
    expect(player.muted).toBe(true);
    await fill(document.querySelector<HTMLInputElement>('input[type="range"]')!, '0.5');
    expect([player.volume, player.muted]).toEqual([0.5, false]);
  });

  it('shows the words of a song that has them, and jumps to a line', async () => {
    await play();
    await click(document.querySelector(`[title="${t('player.audioBar.lyrics')}"], [aria-label="${t('player.audioBar.lyrics')}"]`)!);
    await click(button('Second line'));
    expect(player.getTime()).toBe(20);
    await click(button(t('common.close')));
    expect(testId('lyrics')).toBeNull();
  });
});

describe('the words of a song', () => {
  it('light up as they are sung', async () => {
    const lines = [
      { Text: 'One', Start: 0 },
      { Text: '', Start: 100_000_000 },
      { Text: 'Three', Start: 200_000_000 },
    ];
    page = await renderPage(<LyricsPanel lines={lines} currentTime={12} onSeek={() => {}} onClose={() => {}} />, { server });
    expect(document.querySelector('[aria-current]')?.textContent).toBe('♪');
  });

  it('are plain text without times', async () => {
    page = await renderPage(<LyricsPanel lines={[{ Text: 'Just words' }]} currentTime={12} onSeek={() => {}} onClose={() => {}} />, {
      server,
    });
    expect(testId('lyrics')?.querySelector('p')?.textContent).toBe('Just words');
    expect(document.querySelector('[aria-current]')).toBeNull();
  });
});

describe('playing on another device', () => {
  it('starts by picking it, and ends with this one', async () => {
    await open();
    await click(button(t('player.castButton.playOnAnotherDevice')));
    await page.settle();
    expect(testId('cast-target')?.textContent).toContain('Living room');
    expect(testId('cast-target')?.textContent).toContain('The Show S1');
    await click(testId('cast-target')!);
    expect(getCastTarget()).toMatchObject({ sessionId: 'session-tv', deviceName: 'Living room', client: 'Jellyfin TV' });
    expect(testId('remote-bar')).not.toBeNull();
    await click(button(t('player.castButton.playOnAnotherDevice')));
    await click(button(t('common.thisDevice')));
    expect(getCastTarget()).toBeNull();
    expect(testId('remote-bar')).toBeNull();
  });

  it('leaves out this browser and what cannot be controlled', async () => {
    sessions = [
      { ...tv, Id: 'x', SupportsRemoteControl: false },
      { ...tv, Id: 'y', DeviceId: getDeviceId() },
    ];
    await open();
    await click(button(t('player.castButton.playOnAnotherDevice')));
    await page.settle();
    expect(testId('cast-target')).toBeNull();
    expect(everything()).toContain(t('player.castButton.noOtherJellyfinAppsFound'));
  });

  const cast = async () => {
    setCastTarget({ sessionId: 'session-tv', deviceName: 'Living room', client: 'Jellyfin TV', userName: 'demo' });
    await open();
    await page.settle();
  };

  it('shows what plays there and passes the controls on', async () => {
    await cast();
    expect(testId('remote-title')?.textContent).toContain('The Show S1');
    expect(testId('remote-time')?.textContent).toBe('1:00 / 10:00');
    await click(button(t('player.remoteBar.playOnDevice')));
    await click(button(t('common.next')));
    await click(button(t('common.previous')));
    await click(button(t('player.remoteBar.muteDevice')));
    // Dragged there: only where it comes to rest is sent, and it stays there until the device says so.
    for (const volume of ['60', '50', '40']) await fill(field(t('player.remoteBar.deviceVolume')), volume);
    await page.until(() => expect(sent()).toHaveLength(5));
    expect(field(t('player.remoteBar.deviceVolume')).value).toBe('40');
    await click(button(t('player.remoteBar.stopOnDevice')));
    expect(sent().map((r) => r.path.slice('/Sessions/session-tv/'.length))).toEqual([
      'Playing/Unpause',
      'Playing/NextTrack',
      'Playing/PreviousTrack',
      'Command',
      'Command',
      'Playing/Stop',
    ]);
    expect(sent()[4].body).toEqual({ Name: 'SetVolume', Arguments: { Volume: '40' } });
  });

  it('says so when the device is gone, and lets go of it', async () => {
    sessions = [];
    await cast();
    expect(testId('remote-title')?.textContent).toBe(t('player.remoteBar.deviceIsOffline'));
    await click(button(t('player.remoteBar.stopPlayingOnDevice')));
    expect(getCastTarget()).toBeNull();
  });

  it('counts on from the last report while it plays', () => {
    const at = { reported: 60, playing: true, since: 1000, now: 6000, pending: null, duration: 600 };
    expect(remotePosition(at)).toBe(65);
    expect(remotePosition({ ...at, playing: false })).toBe(60);
    expect(remotePosition({ ...at, pending: { seek: 200, until: 7000 } })).toBe(200);
    expect(remotePosition({ ...at, pending: { seek: 200, until: 5000 } })).toBe(65);
    expect(remotePosition({ ...at, reported: 599 })).toBe(600);
    // Without a known length there is no end to stop at.
    expect(remotePosition({ ...at, duration: 0 })).toBe(65);
  });
});
