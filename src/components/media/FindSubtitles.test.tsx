import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { button, click, field } from '@/test/dom';
import { renderPage, type FakeServer } from '@/test/renderPage';
import { act } from 'react';
import FindSubtitlesDialog from './FindSubtitles';
import { supportsSubtitleSearch } from './subtitleSearch';

const found = [
  { Id: 'os-1', Name: 'Film.2020.1080p.WEB', ProviderName: 'Open Subtitles', Format: 'srt', DownloadCount: 120 },
  { Id: 'os-2', Name: 'Film.2020.BluRay', ProviderName: 'Open Subtitles', Format: 'srt', DownloadCount: 4, IsHashMatch: true },
];
let subtitlePreference: string | null;
let streams: object[];
const server: FakeServer = (path, init) => {
  if (init?.method === 'POST') {
    // The server adds the file to the video once it has it.
    streams = [...streams, { Type: 'Subtitle', Index: 3, Path: '/m/film.nor.srt' }];
    return null;
  }
  if (path === '/Users/Me')
    return { Id: 'user-1', Name: 'demo', Policy: {}, Configuration: { SubtitleLanguagePreference: subtitlePreference } };
  if (path === '/Localization/Cultures')
    return [
      { DisplayName: 'English', ThreeLetterISOLanguageName: 'eng' },
      {
        DisplayName: 'Norwegian',
        TwoLetterISOLanguageName: 'no',
        ThreeLetterISOLanguageName: 'nor',
        ThreeLetterISOLanguageNames: ['nor'],
      },
    ];
  if (path.startsWith('/Items/film/RemoteSearch/Subtitles/nor')) return found;
  if (path.startsWith('/Items/film/RemoteSearch/Subtitles/')) return [];
  if (path === '/Items/film') return { Id: 'film', Type: 'Movie', OriginalLanguage: 'no', MediaStreams: streams };
  return undefined;
};
const shown = () => document.body.textContent!;

beforeEach(() => {
  subtitlePreference = 'nor';
  streams = [{ Type: 'Subtitle', Index: 2, IsExternal: false }];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  document.body.replaceChildren();
});

describe('finding subtitles', () => {
  it("searches in the account's subtitle language, with exact matches for the file first", async () => {
    const page = await renderPage(<FindSubtitlesDialog item={{ Id: 'film', Name: 'Film' }} onClose={() => {}} />, { server });
    await page.settle();
    expect((field('Language') as HTMLSelectElement).value).toBe('nor');
    const names = [...document.querySelectorAll('[aria-label="Subtitles found"] > li > div > div:first-child')].map((n) => n.textContent);
    expect(names).toEqual(['Film.2020.BluRay', 'Film.2020.1080p.WEB']);
    expect(shown()).toContain('Matches this file');
    expect(shown()).toContain('120 downloads');
    page.unmount();
  });

  it('searches in the language the film was made in when that is preferred', async () => {
    subtitlePreference = 'OriginalLanguage';
    const page = await renderPage(<FindSubtitlesDialog item={{ Id: 'film', Name: 'Film' }} onClose={() => {}} />, { server });
    await page.settle();
    expect((field('Language') as HTMLSelectElement).value).toBe('nor');
    const searches = page.requests.filter((r) => r.path.includes('/RemoteSearch/')).map((r) => r.path);
    expect(searches).toEqual(['/Items/film/RemoteSearch/Subtitles/nor']);
    page.unmount();
  });

  it('searches again in the language picked, and remembers it', async () => {
    const page = await renderPage(<FindSubtitlesDialog item={{ Id: 'film', Name: 'Film' }} onClose={() => {}} />, { server });
    await page.settle();
    const select = field('Language') as HTMLSelectElement;
    await act(async () => {
      select.value = 'eng';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.settle();
    expect(page.requests.some((r) => r.path === '/Items/film/RemoteSearch/Subtitles/eng')).toBe(true);
    expect(shown()).toContain('No subtitles found');
    expect(localStorage.getItem('jellyfied.subtitleSearchLanguage')).toBe('eng');
    page.unmount();
  });

  it('downloads the one picked, and hands over the track the server added for it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onAdded = vi.fn();
    const onClose = vi.fn();
    const page = await renderPage(<FindSubtitlesDialog item={{ Id: 'film', Name: 'Film' }} onClose={onClose} onAdded={onAdded} />, {
      server,
    });
    await page.settle();
    await click(button('Download Film.2020.BluRay'));
    await page.settle();
    expect(page.requests.filter((r) => r.method === 'POST').map((r) => r.path)).toEqual(['/Items/film/RemoteSearch/Subtitles/os-2']);
    expect((button('Download Film.2020.BluRay') as HTMLButtonElement).disabled).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(onAdded).toHaveBeenCalledWith(expect.objectContaining({ Index: 3, Path: '/m/film.nor.srt' }));
    page.unmount();
  });

  it('closes on download when asked to', async () => {
    const onClose = vi.fn();
    const onDownloaded = vi.fn();
    const page = await renderPage(
      <FindSubtitlesDialog item={{ Id: 'film', Name: 'Film' }} onClose={onClose} onDownloaded={onDownloaded} closeOnDownload />,
      { server },
    );
    await page.settle();
    await click(button('Download Film.2020.1080p.WEB'));
    await page.settle();
    expect(onDownloaded).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
    page.unmount();
  });
});

describe('supportsSubtitleSearch', () => {
  it('is for videos with a file', () => {
    expect(supportsSubtitleSearch({ Type: 'Movie' })).toBe(true);
    expect(supportsSubtitleSearch({ Type: 'Episode' })).toBe(true);
    expect(supportsSubtitleSearch({ Type: 'Episode', LocationType: 'Virtual' })).toBe(false);
    expect(supportsSubtitleSearch({ Type: 'Series', IsFolder: true })).toBe(false);
    expect(supportsSubtitleSearch({ Type: 'Audio' })).toBe(false);
  });
});
