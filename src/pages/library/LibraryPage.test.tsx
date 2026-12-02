import { useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { button, buttons, click } from '@/test/dom';
import { renderPage, type FakeServer } from '@/test/renderPage';
import LibraryPage from '../Library';

const list = (Items: unknown[]) => ({ Items, TotalRecordCount: Items.length, StartIndex: 0 });
const titles = ['Alien', 'Brazil'].map((Name) => ({ Id: Name, Name, Type: 'Movie', UserData: {} }));
let type: string | undefined;
/** The queries for the titles of the library, latest last. */
let asked: URLSearchParams[];
const server: FakeServer = (path, _init, url) => {
  if (path === '/Users/Me') return { Id: 'user-1', Name: 'demo', Policy: {}, Configuration: {} };
  if (path === '/Items/lib') return { Id: 'lib', Name: 'My library', Type: 'CollectionFolder', CollectionType: type };
  if (path === '/Items/Filters2')
    return {
      Genres: [
        { Id: 'g1', Name: 'Drama' },
        { Id: 'g2', Name: 'Crime' },
      ],
    };
  if (path === '/Items/Filters') return { Years: [1979, 1985], OfficialRatings: ['R', 'PG, kids'], Tags: ['cult'] };
  if (path === '/Items' && url.searchParams.get('limit') === '100') {
    asked.push(url.searchParams);
    return list(titles);
  }
  return list([]);
};
function Where() {
  return <output>{useLocation().search}</output>;
}
const where = () => document.querySelector('output')!.textContent;
const open = (search = '?tab=library') =>
  renderPage(
    <>
      <LibraryPage />
      <Where />
    </>,
    { path: `/library/lib${search}`, route: '/library/:id', server },
  );
const last = () => Object.fromEntries(asked.at(-1)!);

beforeEach(() => {
  localStorage.clear();
  type = 'movies';
  asked = [];
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('a library', () => {
  it('shows its titles, by name at first', async () => {
    const page = await open();
    expect(page.crashes).toEqual([]);
    expect(page.text()).toContain('Alien');
    expect(last()).toMatchObject({
      parentId: 'lib',
      includeItemTypes: 'Movie',
      sortBy: 'SortName',
      sortOrder: 'Ascending',
      recursive: 'true',
    });
    page.unmount();
  });

  it.each(['movies', 'tvshows', 'music', 'boxsets', 'playlists', 'musicvideos', 'books', 'photos', 'homevideos', 'livetv', undefined])(
    'of %s opens',
    async (collection) => {
      type = collection;
      const page = await open('');
      // Live TV's page is loaded on demand, which can take longer than a fixed wait when the whole suite runs.
      await vi.waitFor(
        async () => {
          await page.settle();
          expect(page.text()).toContain(collection === 'livetv' ? 'Channels' : 'My library');
        },
        { timeout: 5000 },
      );
      expect(page.crashes).toEqual([]);
      expect(page.container.querySelector('.text-danger')).toBeNull();
      page.unmount();
    },
  );

  it('opens the first tab for one it does not have', async () => {
    const page = await open('?tab=albums');
    expect(asked).toEqual([]);
    page.unmount();
  });

  it('is filtered by what the address says: ids and years by comma, names by bar', async () => {
    const page = await open('?tab=library&genre=g1&genre=g2&year=1979&rating=R&rating=PG%2C+kids&tag=cult&filter=IsUnplayed&res=hd');
    expect(last()).toMatchObject({
      genreIds: 'g1,g2',
      years: '1979',
      officialRatings: 'R|PG, kids',
      tags: 'cult',
      filters: 'IsUnplayed',
      isHd: 'true',
      is4K: 'false',
    });
    page.unmount();
  });

  it('keeps the rest of the address when a filter is ticked, and drops all of them at once', async () => {
    const page = await open('?tab=library&year=1979');
    await click(button('Genre'));
    await click([...document.querySelectorAll('[role="menuitemcheckbox"]')].find((m) => m.textContent === 'Crime')!);
    await page.settle();
    expect(where()).toBe('?tab=library&year=1979&genre=g2');
    expect(last()).toMatchObject({ genreIds: 'g2', years: '1979' });
    await click(button('Clear'));
    await page.settle();
    expect(where()).toBe('?tab=library');
    expect(last()).not.toHaveProperty('years');
    page.unmount();
  });

  it('is sorted the way that makes sense for what is picked, and turned around by picking it again', async () => {
    const page = await open();
    const sort = async (from: string, to: string) => {
      await click(button(from));
      await click(button(to, document.querySelector('[role="menu"]')!));
      await page.settle();
    };
    await sort('Title', 'Date Added');
    expect(last()).toMatchObject({ sortBy: 'DateCreated,SortName', sortOrder: 'Descending' });
    await sort('Date Added', 'Date Added');
    expect(last()).toMatchObject({ sortBy: 'DateCreated,SortName', sortOrder: 'Ascending' });
    page.unmount();
  });

  it('only jumps to letters while in alphabetical order', async () => {
    const page = await open();
    expect(buttons('M')).toHaveLength(1);
    page.unmount();
    document.body.replaceChildren();
    const byDate = await open('?tab=library&sort=DateCreated%2CSortName&letter=M');
    expect(buttons('M')).toEqual([]);
    expect(byDate.text()).toContain('Alien');
    byDate.unmount();
  });

  it('says so when it does not exist', async () => {
    const page = await renderPage(<LibraryPage />, {
      path: '/library/nope',
      route: '/library/:id',
      server: (path, init, url) => (path === '/Items/nope' ? undefined : server(path, init, url)),
    });
    expect(page.container.querySelector('.text-danger')).not.toBeNull();
    page.unmount();
  });
});
