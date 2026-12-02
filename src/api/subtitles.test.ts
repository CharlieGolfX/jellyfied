import { describe, expect, it, vi } from 'vitest';
import type { JellyfinApi } from './client';
import { currentSubtitleKeys, downloadSubtitle, searchSubtitles, sortSubtitleResults, waitForNewSubtitle } from './subtitles';

function fakeApi(get: (path: string, query?: unknown) => Promise<unknown>) {
  return { userId: 'user-1', get: vi.fn(get), post: vi.fn(() => Promise.resolve()) } as unknown as JellyfinApi & {
    get: ReturnType<typeof vi.fn>;
    post: ReturnType<typeof vi.fn>;
  };
}

describe('searchSubtitles', () => {
  it("asks the server's subtitle providers for the item in a language, best matches first", async () => {
    const api = fakeApi(() =>
      Promise.resolve([
        { Id: 'a', DownloadCount: 10 },
        { Id: 'b', DownloadCount: 500 },
        { Id: 'c', DownloadCount: 1, IsHashMatch: true },
      ]),
    );
    const results = await searchSubtitles(api, 'item 1', 'nor');
    expect(api.get).toHaveBeenCalledWith('/Items/item%201/RemoteSearch/Subtitles/nor', { isPerfectMatch: false }, undefined);
    expect(results.map((r) => r.Id)).toEqual(['c', 'b', 'a']);
  });
});

describe('sortSubtitleResults', () => {
  it('puts machine translations last', () => {
    const sorted = sortSubtitleResults([
      { Id: 'mt', DownloadCount: 900, MachineTranslated: true },
      { Id: 'human', DownloadCount: 3 },
    ]);
    expect(sorted.map((r) => r.Id)).toEqual(['human', 'mt']);
  });
});

describe('downloadSubtitle', () => {
  it('has the server download the chosen subtitle next to the video', async () => {
    const api = fakeApi(() => Promise.resolve());
    await downloadSubtitle(api, 'item-1', 'open/subs 42');
    expect(api.post).toHaveBeenCalledWith('/Items/item-1/RemoteSearch/Subtitles/open%2Fsubs%2042');
  });
});

describe('waitForNewSubtitle', () => {
  const embedded = { Type: 'Subtitle', Index: 1 };
  const sub = (Index: number, Path: string) => ({ Type: 'Subtitle', Index, Path });
  const item = (...subs: object[]) => ({ Id: 'item-1', MediaStreams: [{ Type: 'Video', Index: 0 }, ...subs] });

  it('finds the subtitle track the server added after the download', async () => {
    const before = item(embedded, sub(2, '/m/film.nor.srt'));
    const responses = [before, before, item(embedded, sub(2, '/m/film.nor.srt'), sub(3, '/m/film.swe.srt'))];
    const api = fakeApi(() => Promise.resolve(responses.shift()));
    const found = await waitForNewSubtitle(api, 'item-1', ['#1', '/m/film.nor.srt'], { interval: 0, tries: 5 });
    expect(found?.Index).toBe(3);
    expect(api.get).toHaveBeenCalledTimes(3);
  });

  it('knows the new file when it takes the index of one that was there before', async () => {
    const api = fakeApi(() => Promise.resolve(item(embedded, sub(2, '/m/film.dan.srt'), sub(3, '/m/film.nor.srt'))));
    const found = await waitForNewSubtitle(api, 'item-1', ['#1', '/m/film.nor.srt'], { interval: 0, tries: 1 });
    expect(found?.Path).toBe('/m/film.dan.srt');
  });

  it('lists what is there now', async () => {
    const api = fakeApi(() => Promise.resolve(item(embedded, sub(2, '/m/film.nor.srt'))));
    expect(await currentSubtitleKeys(api, 'item-1')).toEqual(['#1', '/m/film.nor.srt']);
  });

  it('gives up after a number of tries', async () => {
    const api = fakeApi(() => Promise.resolve(item(embedded)));
    expect(await waitForNewSubtitle(api, 'item-1', ['#1'], { interval: 0, tries: 3 })).toBeNull();
    expect(api.get).toHaveBeenCalledTimes(3);
  });

  it('stops when asked to', async () => {
    const api = fakeApi(() => Promise.resolve(item(embedded)));
    const abort = new AbortController();
    abort.abort();
    expect(await waitForNewSubtitle(api, 'item-1', ['#1'], { interval: 0, tries: 3, signal: abort.signal })).toBeNull();
    expect(api.get).not.toHaveBeenCalled();
  });
});
