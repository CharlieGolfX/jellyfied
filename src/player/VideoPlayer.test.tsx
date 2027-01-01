import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/App';
import { t } from '@/i18n';
import { button, buttons, click, field, fill, press } from '@/test/dom';
import { stubMediaElements } from '@/test/renderHook';
import { renderPage, type FakeServer } from '@/test/renderPage';
import { getActiveVideo } from './activePlayer';
import { clearSleepTimer, getSleepTimer } from './sleepTimer';

/** The video player inside the whole app, against a small server: from a play address to the last second. */

const MINUTE = 600_000_000;
const me = {
  Id: 'user-1',
  Name: 'demo',
  Policy: { IsAdministrator: false, SyncPlayAccess: 'None' },
  Configuration: { OrderedViews: [], EnableNextEpisodeAutoPlay: true },
};
const source = {
  Id: 'source-1',
  Container: 'mkv',
  Protocol: 'File',
  Size: 4_000_000_000,
  Bitrate: 8_000_000,
  SupportsDirectPlay: true,
  DefaultAudioStreamIndex: 1,
  MediaStreams: [
    { Type: 'Video', Index: 0, Codec: 'h264', Width: 1920, Height: 1080, RealFrameRate: 23.976, BitRate: 7_000_000 },
    { Type: 'Audio', Index: 1, Codec: 'aac', Language: 'eng', DisplayTitle: 'English', Channels: 2, SampleRate: 48_000 },
    { Type: 'Audio', Index: 2, Codec: 'ac3', Language: 'nor', DisplayTitle: 'Norwegian', ChannelLayout: '5.1' },
    {
      Type: 'Subtitle',
      Index: 3,
      Codec: 'subrip',
      Language: 'eng',
      DisplayTitle: 'English subs',
      DeliveryMethod: 'External',
      DeliveryUrl: '/subs.vtt',
    },
  ],
};
const film = {
  Id: 'film',
  Name: 'The Film',
  Type: 'Movie',
  MediaType: 'Video',
  ProductionYear: 1999,
  RunTimeTicks: 10 * MINUTE,
  MediaSources: [source],
  Chapters: [
    { StartPositionTicks: 0, Name: 'Opening' },
    { StartPositionTicks: 5 * MINUTE, Name: '' },
  ],
  UserData: { PlaybackPositionTicks: 0 },
};
const episode = (n: number) => ({
  Id: `ep-${n}`,
  Name: `Part ${n}`,
  Type: 'Episode',
  MediaType: 'Video',
  SeriesId: 'show',
  SeriesName: 'The Show',
  SeasonId: 'season',
  ParentIndexNumber: 1,
  IndexNumber: n,
  RunTimeTicks: 10 * MINUTE,
  MediaSources: [source],
  UserData: { PlaybackPositionTicks: 0 },
});
const list = (Items: unknown[]) => ({ Items, TotalRecordCount: Items.length, StartIndex: 0 });

const server: FakeServer = (path, init) => {
  if (path.endsWith('/PlaybackInfo')) return { MediaSources: [source], PlaySessionId: 'play-1' };
  if (init?.method && init.method !== 'GET') return null;
  if (path === '/Users/Me') return me;
  if (path === '/Items/film') return film;
  if (path.startsWith('/Items/ep-')) return episode(Number(path.slice('/Items/ep-'.length)));
  if (path === '/Shows/show/Episodes') return list([episode(1), episode(2)]);
  if (path === '/MediaSegments/film') return list([{ Id: 's', ItemId: 'film', Type: 'Intro', StartTicks: MINUTE, EndTicks: 2 * MINUTE }]);
  if (path.startsWith('/DisplayPreferences')) return { CustomPrefs: {} };
  if (path === '/Sessions' || path === '/Items/Latest' || path === '/SyncPlay/List') return [];
  return list([]);
};

type Page = Awaited<ReturnType<typeof renderPage>>;
let page: Page;
const video = () => document.querySelector<HTMLVideoElement>('[data-testid="video"]')!;
const fire = (type: string) => act(async () => void video().dispatchEvent(new Event(type)));
/** The video has got to `seconds`. */
const reach = async (seconds: number) => {
  video().currentTime = seconds;
  await fire('timeupdate');
};
const testId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const everything = () => document.body.textContent ?? '';
const reports = () => page.requests.filter((r) => r.path.startsWith('/Sessions/Playing')).map((r) => r.path);
const asked = () => page.requests.filter((r) => r.path.endsWith('/PlaybackInfo')).map((r) => r.body as Record<string, unknown>);

async function open(id: string, answers: FakeServer = server) {
  // Leaving the player looks at the browser's own address, which the tests' router leaves alone.
  window.history.replaceState(null, '', `/play/${id}`);
  page = await renderPage(<App />, { path: `/play/${id}`, server: answers });
  await page.until(() => expect(asked()).toHaveLength(1));
  await fire('playing');
  return page;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  stubMediaElements();
  URL.createObjectURL = () => 'blob:subtitles';
  URL.revokeObjectURL = () => {};
  Element.prototype.scrollTo ??= () => {};
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  page.unmount();
  window.history.replaceState(null, '', '/');
  clearSleepTimer();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('the video player', () => {
  it('plays what the address says, tells the server, and names the tab after it', async () => {
    await open('film');
    expect(page.crashes).toEqual([]);
    expect(video().getAttribute('src')).toContain('/Videos/film/stream');
    expect(everything()).toContain('The Film');
    expect(everything()).toContain('1999');
    expect(document.title).toContain('The Film');
    expect(reports()).toEqual(['/Sessions/Playing']);
    expect(getActiveVideo()?.itemId).toBe('film');
  });

  it('says why when the item cannot be loaded, and goes back from there', async () => {
    page = await renderPage(<App />, {
      path: '/play/gone',
      server: (path, init, url) => (path === '/Items/gone' ? undefined : server(path, init, url)),
    });
    await page.until(() => expect(buttons(t('player.videoPlayer.goBack'))).toHaveLength(1));
    await click(button(t('player.videoPlayer.goBack')));
    await page.settle();
    expect(video()).toBeNull();
  });

  it('pauses, skips and seeks with its buttons, never past either end', async () => {
    await open('film');
    await click(button(t('common.pause')));
    expect(video().paused).toBe(true);
    await fire('pause');
    await click(button(t('common.play')));
    expect(video().paused).toBe(false);

    await reach(100);
    await click(button(t('player.video.playerBars.backSeconds', { back: 10 })));
    expect(video().currentTime).toBe(90);
    await click(button(t('player.video.playerBars.forwardSeconds', { forward: 30 })));
    expect(video().currentTime).toBe(120);
    await reach(3);
    await click(button(t('player.video.playerBars.backSeconds', { back: 10 })));
    expect(video().currentTime).toBe(0);
  });

  it('keeps the volume for the next video, and turning it unmutes', async () => {
    await open('film');
    await click(button(t('player.video.playerBars.mute')));
    expect(video().muted).toBe(true);
    await fill(field(t('player.video.playerBars.volume')), '0.4');
    expect([video().muted, video().volume]).toEqual([false, 0.4]);
    expect(localStorage.getItem('jellyfied.volume')).toBe('0.4');
  });

  it('offers to skip the intro while it runs', async () => {
    await open('film');
    expect(everything()).not.toContain(t('player.video.shared.skipIntro'));
    await reach(61);
    await click(button(t('player.video.shared.skipIntro')));
    expect(video().currentTime).toBe(120);
  });

  it('goes to a chapter, numbering those without a name', async () => {
    await open('film');
    await click(button(t('player.video.menus.chapters')));
    expect(everything()).toContain('Opening');
    const second = [...document.querySelectorAll('button')].find((b) =>
      b.textContent!.startsWith(t('player.chapterNumber', { number: 2 })),
    )!;
    await click(second);
    expect(video().currentTime).toBe(300);
    expect(everything()).not.toContain('Opening');
  });

  it('switches audio track at the same position', async () => {
    await open('film');
    await reach(42);
    await click(button(t('player.video.menus.settings')));
    await click(button('Norwegian'));
    await page.settle();
    expect(asked()).toHaveLength(2);
    expect(asked()[1]).toMatchObject({ AudioStreamIndex: 2, StartTimeTicks: 420_000_000 });
  });

  it('shows text subtitles, shifts them in time and switches them off', async () => {
    await open('film', (path, init, url) => (path === '/subs.vtt' ? null : server(path, init, url)));
    await click(button(t('common.subtitles')));
    await click(button('English subs'));
    await page.settle();
    expect(page.requests.some((r) => r.path === '/subs.vtt')).toBe(true);
    // Another menu closes this one; the chosen track is still marked.
    await click(button(t('common.subtitles')));
    await click(button(t('player.video.menus.showSubtitlesLater')));
    expect(testId('subtitle-delay')?.textContent).toContain('0.1');
    await click(button(t('common.reset')));
    expect(testId('subtitle-delay')?.textContent).not.toContain('0.1');
    await click(button(t('common.none')));
    await page.settle();
    expect(video().querySelector('track')).toBeNull();
    // The same stream did for all of it.
    expect(asked()).toHaveLength(1);
  });

  it('plays faster, and says so', async () => {
    await open('film');
    await click(button(t('player.video.menus.settings')));
    await click(button('1.5×'));
    expect([video().playbackRate, video().defaultPlaybackRate]).toEqual([1.5, 1.5]);
    await click(button(t('player.video.menus.normal')));
    expect(video().playbackRate).toBe(1);
  });

  it('fills the screen, zooms, and goes back to the normal picture', async () => {
    await open('film');
    await click(button(t('player.video.menus.picture')));
    await fill(field(t('player.video.menus.zoom')), '1.5');
    expect(testId('picture-zoom')?.textContent).toBe('150%');
    await click(button('4:3'));
    await click(button(t('player.video.menus.resetPicture')));
    expect(testId('picture-zoom')?.textContent).toBe('100%');
    expect(buttons(t('player.video.menus.resetPicture'))).toEqual([]);
  });

  it('shows what is being played, and how', async () => {
    await open('film');
    await click(button(t('player.video.menus.settings')));
    await click(button(t('player.video.menus.playbackInfo')));
    const info = testId('playback-info')!.textContent!;
    expect(info).toContain(t('player.playbackInfo.directPlay'));
    expect(info).toContain('1920×1080');
    expect(info).toContain('23.976 fps');
    expect(info).toContain('48 kHz');
    expect(info).toContain('MKV');
    await click(button(t('player.playbackInfo.closePlaybackInfo')));
    expect(testId('playback-info')).toBeNull();
  });

  it('stops for good, and tells the server', async () => {
    await open('film');
    await click(button(t('common.stopPlayback')));
    await page.settle();
    expect(video()).toBeNull();
    expect(getActiveVideo()).toBeNull();
    expect(reports().filter((path) => path.endsWith('/Stopped'))).toHaveLength(1);
  });

  it('tells the server where it was stopped', async () => {
    await open('film');
    await reach(77);
    await click(button(t('common.stopPlayback')));
    await page.settle();
    const stopped = page.requests.find((r) => r.path === '/Sessions/Playing/Stopped')?.body;
    expect(stopped).toMatchObject({ ItemId: 'film', PositionTicks: 770_000_000 });
  });

  it('plays on when loading its details again fails', async () => {
    let down = false;
    await open('film', (path, init, url) => (down && path === '/Items/film' ? undefined : server(path, init, url)));
    const element = video();
    down = true;
    // Marking it as a favourite elsewhere, say: everything about the item is asked for again.
    await act(async () => void (await page.client.invalidateQueries()));
    await page.settle();
    expect(video()).toBe(element);
  });

  it('carries on in the corner when left, and comes back full screen', async () => {
    await open('film');
    const element = video();
    await reach(50);
    await click(button(t('player.video.playerBars.minimizePlayer')));
    await page.settle();
    // The same element: the playback was never interrupted.
    expect(video()).toBe(element);
    expect(reports()).not.toContain('/Sessions/Playing/Stopped');
    expect(buttons(t('player.video.playerBars.fullScreen'))).toEqual([]);
    await click(button(t('player.video.miniOverlay.expandPlayer')));
    expect(video()).toBe(element);
    expect(buttons(t('player.video.playerBars.fullScreen'))).toHaveLength(1);
  });

  it('closes when a film is over', async () => {
    await open('film');
    await fire('ended');
    await page.settle();
    expect(video()).toBeNull();
  });

  it('can be asked to try again after an error', async () => {
    let refuse = true;
    page = await renderPage(<App />, {
      path: '/play/film',
      server: (path, init, url) =>
        path.endsWith('/PlaybackInfo') && refuse ? { MediaSources: [], ErrorCode: 'NotAllowed' } : server(path, init, url),
    });
    await page.until(() => expect(buttons(t('player.videoPlayer.retry'))).toHaveLength(1));
    refuse = false;
    await click(button(t('player.videoPlayer.retry')));
    await page.settle();
    expect(buttons(t('player.videoPlayer.retry'))).toEqual([]);
    expect(video().getAttribute('src')).toContain('/Videos/film/stream');
  });

  it('answers to the keyboard', async () => {
    await open('film');
    await reach(100);
    press('ArrowRight', document.body);
    expect(video().currentTime).toBe(130);
    press('m', document.body);
    expect(video().muted).toBe(true);
    press(' ', document.body);
    expect(video().paused).toBe(true);
  });
});

describe('subtitles in the original language', () => {
  const japanese = { Type: 'Subtitle', Index: 4, Codec: 'subrip', Language: 'jpn', DeliveryMethod: 'External', DeliveryUrl: '/jpn.vtt' };
  const both = { ...source, MediaStreams: [...source.MediaStreams, japanese] };
  const preferring =
    (show: object | undefined): FakeServer =>
    (path, init, url) => {
      if (path.endsWith('/PlaybackInfo')) return { MediaSources: [both], PlaySessionId: 'play-1' };
      if (path === '/Users/Me')
        return { ...me, Configuration: { ...me.Configuration, SubtitleMode: 'Always', SubtitleLanguagePreference: 'OriginalLanguage' } };
      if (path === '/Localization/Cultures')
        return [{ Name: 'ja', DisplayName: 'Japanese', TwoLetterISOLanguageName: 'ja', ThreeLetterISOLanguageNames: ['jpn'] }];
      if (path === '/Items/ep-1') return { ...episode(1), MediaSources: [both] };
      if (path === '/Items/show') return show;
      return server(path, init, url);
    };

  it("are shown for an episode by its show's language", async () => {
    await open('ep-1', preferring({ Id: 'show', Type: 'Series', OriginalLanguage: 'ja' }));
    expect(asked()[0].SubtitleStreamIndex).toBe(4);
  });

  it('are left to the server when the language cannot be found out', async () => {
    await open('ep-1', preferring(undefined));
    expect(asked()[0].SubtitleStreamIndex).toBeUndefined();
  });
});

describe('the next episode', () => {
  it('is announced near the end and starts by itself', async () => {
    await open('ep-1');
    await page.settle();
    await reach(500);
    expect(everything()).not.toContain('Part 2');
    await reach(580);
    expect(everything()).toContain(t('player.video.upNextCard.upNextInS', { seconds: 20 }));
    await fire('ended');
    await page.until(() => expect(getActiveVideo()?.itemId).toBe('ep-2'));
    expect(asked()).toHaveLength(2);
    // Started without a page to choose tracks on, so the player has to name them itself.
    expect(asked()[1]).toMatchObject({ MediaSourceId: 'source-1', AudioStreamIndex: 1 });
    expect(everything()).toContain('Part 2');
  });

  it('does not start once it was cancelled', async () => {
    await open('ep-1');
    await page.settle();
    await reach(580);
    await click(button(t('common.cancel')));
    expect(everything()).not.toContain(t('player.video.upNextCard.playNow'));
    await fire('ended');
    await page.settle();
    expect(video()).toBeNull();
  });

  it('waits to be asked for when the account says so', async () => {
    const manual = { ...me, Configuration: { ...me.Configuration, EnableNextEpisodeAutoPlay: false } };
    await open('ep-1', (path, init, url) => (path === '/Users/Me' ? manual : server(path, init, url)));
    await page.settle();
    await reach(580);
    expect(everything()).toContain(t('player.video.upNextCard.upNext'));
    await fire('ended');
    await page.settle();
    expect(video()).toBeNull();
  });

  it('does not start when the sleep timer is set to the end of this one', async () => {
    await open('ep-1');
    await page.settle();
    await click(button(t('player.video.menus.settings')));
    await click(button(t('player.video.menus.endOfVideo')));
    expect(getSleepTimer().endOfVideo).toBe(true);
    await fire('ended');
    await page.settle();
    expect(video()).toBeNull();
    expect(getSleepTimer().endOfVideo).toBe(false);
  });

  it('can be started right away', async () => {
    await open('ep-1');
    await page.settle();
    await click(button(t('common.next')));
    await page.until(() => expect(getActiveVideo()?.itemId).toBe('ep-2'));
  });
});
