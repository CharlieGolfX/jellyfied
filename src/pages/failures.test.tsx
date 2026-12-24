import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BaseItemDto } from '@/api/types';
import { SearchBox } from '@/components/layout/SearchBox';
import { t } from '@/i18n';
import { button, click, field, fill } from '@/test/dom';
import { renderPage, type FakeServer } from '@/test/renderPage';
import FavoritesPage from './Favorites';
import { Recommended } from './library/Recommended';

/** What pages say when the server doesn't answer: that it went wrong, not that there is nothing. */

const list = (Items: unknown[]) => ({ Items, TotalRecordCount: Items.length, StartIndex: 0 });
const film = { Id: 'film', Name: 'The Film', Type: 'Movie', MediaType: 'Video', UserData: { Played: false, IsFavorite: true } };
/** Requests that fail, by a piece of their address. */
let broken: RegExp | null;
const server: FakeServer = (path, _init, url) => {
  if (path === '/Users/Me') return { Id: 'user-1', Name: 'demo', Policy: {}, Configuration: {} };
  if (broken?.test(path + url.search)) return undefined;
  if (path === '/Items/Latest') return [film];
  if (path === '/Items' && /Movie|limit=1&/.test(url.search)) return list([film]);
  return list([]);
};

let page: Awaited<ReturnType<typeof renderPage>>;
const retry = async () => {
  broken = null;
  await click(button(t('ui.states.tryAgain')));
  await page.settle();
};

beforeEach(() => localStorage.clear());
afterEach(() => {
  page.unmount();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('favorites', () => {
  it('are not said to be none when they could not be loaded', async () => {
    broken = /Items|Persons/;
    page = await renderPage(<FavoritesPage />, { server });
    expect(page.text()).not.toContain(t('favorites.noFavoritesYet'));
    await retry();
    expect(page.text()).toContain('The Film');
  });

  it('say which part is missing', async () => {
    broken = /Persons/;
    page = await renderPage(<FavoritesPage />, { server });
    expect(page.text()).toContain('The Film');
    expect(page.text()).toContain(t('favorites.people'));
    await retry();
    expect(page.text()).not.toContain(t('favorites.people'));
  });
});

describe('the recommendations of a library', () => {
  const library = { Id: 'films', Name: 'Films', Type: 'CollectionFolder', CollectionType: 'movies' } as BaseItemDto;

  it('do not call it empty when they could not be loaded', async () => {
    broken = /./;
    page = await renderPage(<Recommended library={library} />, { server });
    expect(page.text()).not.toContain(t('library.recommended.thisLibraryIsEmpty'));
    await retry();
    expect(page.text()).toContain('The Film');
  });

  it('show the rest when some of it failed', async () => {
    broken = /Random/;
    page = await renderPage(<Recommended library={library} />, { server });
    expect(page.text()).toContain('The Film');
    expect(page.text()).not.toContain(t('library.recommended.randomPicks'));
    await retry();
    expect(page.text()).toContain(t('library.recommended.randomPicks'));
  });
});

describe('the search box', () => {
  it('says that the search failed', async () => {
    broken = /searchTerm/;
    page = await renderPage(<SearchBox />, { server });
    field(t('common.search')).focus();
    await fill(field(t('common.search')), 'film');
    await page.until(() => expect(page.text()).toContain(t('layout.searchBox.failed')));
  });
});
