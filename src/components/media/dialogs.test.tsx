import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BaseItemDto } from '@/api/types';
import { button, buttons, click, field, fill, submit } from '@/test/dom';
import { renderPage, type FakeServer } from '@/test/renderPage';
import { AddToCollectionDialog } from './AddToCollection';
import { BulkBar } from './BulkBar';
import { DownloadAllDialog } from './DownloadAllDialog';
import { AddToPlaylistDialog, EditPlaylistDialog } from './Playlists';
import { SelectionProvider, useSelection } from './selection';

const list = (Items: unknown[]) => ({ Items, TotalRecordCount: Items.length, StartIndex: 0 });
const item = (Id: string, Type = 'Movie') =>
  ({ Id, Name: `Title ${Id}`, Type, MediaType: 'Video', UserData: { Played: false } }) as BaseItemDto;
let policy: object;
let refuse: (method: string, path: string) => boolean;
const server: FakeServer = (path, init, url) => {
  const method = init?.method ?? 'GET';
  if (method !== 'GET') return refuse(method, path) ? undefined : null;
  if (path === '/Users/Me') return { Id: 'user-1', Name: 'demo', Policy: policy, Configuration: {} };
  if (url.searchParams.get('includeItemTypes') === 'Playlist') return list([{ Id: 'pl', Name: 'Evening', ChildCount: 3 }]);
  if (url.searchParams.get('includeItemTypes') === 'BoxSet') return list([{ Id: 'set', Name: 'Classics' }]);
  if (path === '/Playlists/pl') return { OpenAccess: true };
  if (path === '/Items' && url.searchParams.get('parentId') === 'season')
    return list([
      { Id: 'f1', Name: 'One', CanDownload: true, MediaSources: [{ Size: 1024 }] },
      { Id: 'f2', Name: 'Two', CanDownload: false },
      { Id: 'f3', Name: 'Three', CanDownload: true, MediaSources: [{ Size: 1024 }] },
    ]);
  return list([]);
};
type Page = Awaited<ReturnType<typeof renderPage>>;
const changes = (page: Page) =>
  page.requests
    .filter((r) => r.method !== 'GET' && !r.path.startsWith('/Sessions') && !r.path.startsWith('/DisplayPreferences'))
    .map((r) => `${r.method} ${r.path}`);
const queryOf = (path: string) => {
  const call = vi.mocked(fetch).mock.calls.findLast(([url, init]) => new URL(String(url)).pathname === path && init?.method !== 'GET');
  return Object.fromEntries(new URL(String(call![0])).searchParams);
};
const shown = () => document.body.textContent!;

beforeEach(() => {
  policy = { IsAdministrator: false };
  refuse = () => false;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('adding to a playlist', () => {
  it('adds all the items to the one picked', async () => {
    const onClose = vi.fn();
    const page = await renderPage(<AddToPlaylistDialog item={[item('a'), item('b')]} onClose={onClose} />, { server });
    await click(button('Evening3'));
    await page.settle();
    expect(changes(page)).toEqual(['POST /Playlists/pl/Items']);
    expect(queryOf('/Playlists/pl/Items')).toMatchObject({ ids: 'a,b', userId: 'user-1' });
    expect(onClose).toHaveBeenCalledOnce();
    page.unmount();
  });

  it.each([
    ['Audio', ['Audio', 'MusicAlbum']],
    ['Video', ['Audio', 'Movie']],
  ])('a new one is for %s when it begins with %s', async (MediaType, types) => {
    const page = await renderPage(<AddToPlaylistDialog item={types.map((t, i) => item(`i${i}`, t))} onClose={() => {}} />, { server });
    const name = field('New playlist name');
    await submit(name.closest('form')!);
    expect(changes(page)).toEqual([]);
    await fill(name, '  Mine ');
    await submit(name.closest('form')!);
    await page.settle();
    expect(page.requests.find((r) => r.path === '/Playlists')!.body).toEqual({
      Name: 'Mine',
      Ids: ['i0', 'i1'],
      UserId: 'user-1',
      MediaType,
      IsPublic: false,
    });
    page.unmount();
  });

  it('stays open when the server refuses', async () => {
    refuse = () => true;
    const onClose = vi.fn();
    const page = await renderPage(<AddToPlaylistDialog item={item('a')} onClose={onClose} />, { server });
    await click(button('Evening3'));
    await page.settle();
    expect(onClose).not.toHaveBeenCalled();
    expect(buttons('Dismiss')).toHaveLength(1);
    page.unmount();
  });
});

describe('editing a playlist', () => {
  it('keeps who can see it unless that is changed', async () => {
    const page = await renderPage(<EditPlaylistDialog playlist={{ ...item('pl', 'Playlist'), Name: 'Evening' }} onClose={() => {}} />, {
      server,
    });
    await fill(document.querySelector<HTMLInputElement>('input[maxlength="200"]')!, ' Night ');
    await click(button('Save'));
    await page.settle();
    expect(page.requests.find((r) => r.method === 'POST' && r.path === '/Playlists/pl')!.body).toEqual({ Name: 'Night', IsPublic: true });
    page.unmount();
  });

  it('is not saved without a name', async () => {
    const page = await renderPage(<EditPlaylistDialog playlist={{ ...item('pl', 'Playlist'), Name: 'Evening' }} onClose={() => {}} />, {
      server,
    });
    await fill(document.querySelector<HTMLInputElement>('input[maxlength="200"]')!, '  ');
    await click(button('Save'));
    await submit(document.querySelector('form')!);
    expect(changes(page)).toEqual([]);
    page.unmount();
  });
});

describe('adding to a collection', () => {
  it('makes a big new one in parts, as the server refuses a very long address', async () => {
    const items = Array.from({ length: 250 }, (_, i) => item(`i${i}`));
    const sent: string[][] = [];
    const page = await renderPage(<AddToCollectionDialog item={items} onClose={vi.fn()} />, {
      server: (path, init, url) => {
        if (init?.method === 'POST' && path.startsWith('/Collections')) {
          sent.push([path, ...url.searchParams.get('ids')!.split(',')]);
          return path === '/Collections' ? { Id: 'new' } : null;
        }
        return server(path, init, url);
      },
    });
    await fill(field('New collection name'), 'Everything');
    await submit(document.querySelector('form')!);
    await page.settle();
    expect(sent.map(([path, ...ids]) => [path, ids.length])).toEqual([
      ['/Collections', 100],
      ['/Collections/new/Items', 100],
      ['/Collections/new/Items', 50],
    ]);
    expect(sent.flatMap(([, ...ids]) => ids)).toEqual(items.map((i) => i.Id));
    page.unmount();
  });

  it('adds to the one picked, or makes one', async () => {
    const page = await renderPage(<AddToCollectionDialog item={[item('a'), item('b')]} onClose={() => {}} />, { server });
    await click(button('Classics'));
    await page.settle();
    expect(queryOf('/Collections/set/Items')).toEqual({ ids: 'a,b' });
    const name = field('New collection name');
    await fill(name, 'Noir');
    await submit(name.closest('form')!);
    await page.settle();
    expect(queryOf('/Collections')).toEqual({ name: 'Noir', ids: 'a,b' });
    page.unmount();
  });
});

describe('downloading everything in a season', () => {
  it('starts one file after the other, only those that may be downloaded, and stops when closed', async () => {
    const started: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      started.push(new URL(this.href).pathname);
    });
    const page = await renderPage(<DownloadAllDialog item={item('season', 'Season')} open onClose={() => {}} />, { server });
    expect(shown()).toContain('2');
    vi.useFakeTimers();
    const go = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((b) => b.textContent!.startsWith('Download'))!;
    await click(go);
    expect(started).toEqual(['/Items/f1/Download']);
    await act(async () => void vi.advanceTimersByTime(1499));
    expect(started).toHaveLength(1);
    await act(async () => void vi.advanceTimersByTime(1));
    expect(started).toEqual(['/Items/f1/Download', '/Items/f3/Download']);
    await act(async () => void vi.advanceTimersByTime(10_000));
    expect(started).toHaveLength(2);
    page.unmount();
  });

  it('starts no more once it is closed', async () => {
    const started = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const page = await renderPage(<DownloadAllDialog item={item('season', 'Season')} open onClose={() => {}} />, { server });
    vi.useFakeTimers();
    await click([...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((b) => b.textContent!.startsWith('Download'))!);
    await click(button('Close'));
    await act(async () => void vi.advanceTimersByTime(10_000));
    expect(started).toHaveBeenCalledOnce();
    page.unmount();
  });
});

describe('the bar for selected items', () => {
  const films = [item('a'), item('b'), item('c')];
  function Pick({ items }: { items: BaseItemDto[] }) {
    const selection = useSelection()!;
    return <button onClick={() => items.forEach((i) => selection.toggle(i))}>pick</button>;
  }
  const open = async (items: BaseItemDto[]) => {
    const page = await renderPage(
      <SelectionProvider>
        <Pick items={items} />
        <BulkBar allItems={films} />
      </SelectionProvider>,
      { server },
    );
    expect(page.container.querySelector('[data-testid="bulk-bar"]')).toBeNull();
    await click(button('pick'));
    return page;
  };
  const bar = () => document.querySelector('[data-testid="bulk-bar"]');

  it('marks them all watched, and is done', async () => {
    const page = await open(films.slice(0, 2));
    await click(button('Watched', bar()!));
    await page.settle();
    expect(changes(page)).toEqual(['POST /UserPlayedItems/a', 'POST /UserPlayedItems/b']);
    expect(bar()).toBeNull();
    page.unmount();
  });

  it('says how many did not work out, next to how many did', async () => {
    refuse = (_method, path) => path.endsWith('/b');
    const page = await open(films);
    await click(button('Unwatched', bar()!));
    await page.settle();
    expect(changes(page)).toEqual(['DELETE /UserPlayedItems/a', 'DELETE /UserPlayedItems/b', 'DELETE /UserPlayedItems/c']);
    expect(buttons('Dismiss')).toHaveLength(2);
    page.unmount();
  });

  it('offers to delete only to those who may, and asks first', async () => {
    let page = await open(films.slice(0, 1));
    expect(buttons('Delete', bar()!)).toEqual([]);
    expect(buttons('Add to collection', bar()!)).toEqual([]);
    page.unmount();
    document.body.replaceChildren();
    policy = { IsAdministrator: false, EnableContentDeletion: true, EnableCollectionManagement: true };
    page = await open(films.slice(0, 1));
    expect(buttons('Add to collection', bar()!)).toHaveLength(1);
    await click(button('Delete', bar()!));
    expect(changes(page)).toEqual([]);
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Title a');
    await click(button('Cancel', dialog));
    expect(changes(page)).toEqual([]);
    await click(button('Delete', bar()!));
    await click(button('Delete', document.querySelector('[role="dialog"]')!));
    await page.settle();
    expect(changes(page)).toEqual(['DELETE /Items/a']);
    page.unmount();
  });

  it('selects everything that is loaded, and nothing again', async () => {
    const page = await open(films.slice(0, 1));
    await click(button('Select all', bar()!));
    expect(bar()!.textContent).toContain('3');
    expect((button('Select all', bar()!) as HTMLButtonElement).disabled).toBe(true);
    await click(button('Clear selection', bar()!));
    expect(bar()).toBeNull();
    page.unmount();
  });
});
