import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderPage, type FakeServer } from '@/test/renderPage';
import LibraryHealthPage from './LibraryHealth';

const me = { Id: 'user-1', Name: 'admin', Policy: { IsAdministrator: true }, Configuration: { OrderedViews: [] } };
const list = (xs: unknown[]) => ({ Items: xs, TotalRecordCount: xs.length, StartIndex: 0 });
const movie = (id: string, over: Record<string, unknown> = {}) => ({
  Id: id,
  Name: id,
  Type: 'Movie',
  RunTimeTicks: 1,
  ProviderIds: { Tmdb: id },
  ImageTags: { Primary: 'p' },
  BackdropImageTags: ['b'],
  Overview: 'About',
  Trickplay: { s: {} },
  Path: `/media/${id}.mkv`,
  ...over,
});
const movies = [movie('Good'), movie('Broken', { RunTimeTicks: null }), movie('No Poster', { ImageTags: {} })];

const server: FakeServer = (path, init, url) => {
  if (init?.method === 'POST') return null;
  if (path === '/Users/Me') return me;
  if (path.startsWith('/DisplayPreferences')) return { CustomPrefs: {} };
  if (path === '/Library/VirtualFolders')
    return [
      { Name: 'Films', ItemId: 'lib-films', CollectionType: 'movies', LibraryOptions: { EnableTrickplayImageExtraction: true } },
      { Name: 'Music', ItemId: 'lib-music', CollectionType: 'music' },
    ];
  if (path === '/Items' && url.searchParams.get('parentId') === 'lib-films') {
    return url.searchParams.get('limit') === '0' ? { Items: [], TotalRecordCount: movies.length } : list(movies);
  }
  return list([]);
};

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const button = (container: HTMLElement, text: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;

describe('library health', () => {
  it('checks the video libraries and lists what it found', async () => {
    const page = await renderPage(<LibraryHealthPage />, { path: '/admin/health', server });
    expect(page.text()).toContain('Not checked yet');
    act(() => button(page.container, 'Check libraries').click());
    await page.settle();
    expect(page.crashes).toEqual([]);
    expect(page.text()).toContain('3 items checked');
    const unreadable = page.container.querySelector('[data-testid="health-unreadable"]')!;
    expect(unreadable.textContent).toContain('1');
    act(() => (unreadable.querySelector('button') as HTMLButtonElement).click());
    expect(unreadable.textContent).toContain('Broken');
    expect(unreadable.textContent).toContain('/media/Broken.mkv');

    act(() => button(unreadable as HTMLElement, 'Refresh').click());
    await page.settle();
    expect(page.requests.some((r) => r.method === 'POST' && r.path === '/Items/Broken/Refresh')).toBe(true);
    expect(unreadable.textContent).toContain('Queued');
    page.unmount();
  });

  it('skips a library the account may not open, and says so', async () => {
    // Jellyfin answers 401 there, the same as when the session has ended.
    const page = await renderPage(<LibraryHealthPage />, {
      path: '/admin/health',
      server: (path, init, url) => {
        if (path === '/Library/VirtualFolders')
          return [
            { Name: 'Private', ItemId: 'lib-private', CollectionType: 'homevideos' },
            { Name: 'Films', ItemId: 'lib-films', CollectionType: 'movies' },
          ];
        return server(path, init, url);
      },
      respond: (url) => (url.searchParams.get('parentId') === 'lib-private' ? new Response('"Not permitted"', { status: 401 }) : undefined),
    });
    act(() => button(page.container, 'Check').click());
    await page.settle();
    expect(page.text()).not.toContain('session has expired');
    expect(page.text()).toContain('3 items checked');
    expect(page.text()).toContain('1 library was not checked');
    page.unmount();
  });

  it('still says when the check fails for another reason', async () => {
    const page = await renderPage(<LibraryHealthPage />, {
      path: '/admin/health',
      server,
      respond: (url) =>
        url.searchParams.get('parentId') === 'lib-films' ? new Response('"Database is locked"', { status: 500 }) : undefined,
    });
    act(() => button(page.container, 'Check').click());
    await page.settle();
    expect(page.text()).toContain('Database is locked');
    page.unmount();
  });

  it('stops checking when the page is left', async () => {
    let answer = () => {};
    const page = await renderPage(<LibraryHealthPage />, { path: '/admin/health', server });
    const ask = vi.mocked(fetch).getMockImplementation()!;
    let signal: AbortSignal | null | undefined;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      signal = init?.signal;
      await new Promise<void>((done) => (answer = done));
      return ask(input, init);
    });
    act(() => button(page.container, 'Check').click());
    await page.settle();
    expect(signal?.aborted).toBe(false);
    page.unmount();
    expect(signal?.aborted).toBe(true);
    answer();
  });
});
