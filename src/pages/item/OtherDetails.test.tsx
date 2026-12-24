import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n';
import { button, buttons, click, press } from '@/test/dom';
import { renderPage, type FakeServer } from '@/test/renderPage';
import ItemPage from './ItemPage';

/** Pages of people, collections, categories and photos. */

const user = { Played: false, IsFavorite: false };
const items: Record<string, { Id: string; [key: string]: unknown }> = {
  ada: {
    Id: 'ada',
    Name: 'Ada Actor',
    Type: 'Person',
    PremiereDate: '1950-04-01T00:00:00Z',
    EndDate: '2010-05-02T00:00:00Z',
    UserData: user,
  },
  saga: { Id: 'saga', Name: 'The Saga', Type: 'BoxSet', IsFolder: true, UserData: user },
  empty: { Id: 'empty', Name: 'Nothing Yet', Type: 'BoxSet', IsFolder: true, UserData: user },
  drama: { Id: 'drama', Name: 'Drama', Type: 'Genre' },
  acme: { Id: 'acme', Name: 'Acme Pictures', Type: 'Studio' },
  p1: { Id: 'p1', Name: 'Beach', Type: 'Photo', ParentId: 'album' },
  p2: { Id: 'p2', Name: 'Harbour', Type: 'Photo', ParentId: 'album' },
  p3: { Id: 'p3', Name: 'Mountain', Type: 'Photo', ParentId: 'album' },
  album: { Id: 'album', Name: 'Holiday', Type: 'PhotoAlbum', IsFolder: true },
};
const film = { Id: 'film', Name: 'The Film', Type: 'Movie', MediaType: 'Video', UserData: user };
const list = (Items: unknown[]) => ({ Items, TotalRecordCount: Items.length, StartIndex: 0 });
const server: FakeServer = (path, _init, url) => {
  const q = url.searchParams;
  if (path === '/Users/Me') return { Id: 'user-1', Name: 'demo', Policy: {}, Configuration: {} };
  if (path.startsWith('/Items/') && items[path.slice(7)]) return items[path.slice(7)];
  if (path !== '/Items') return list([]);
  if (q.get('parentId') === 'album') return list([items.p1, items.p2, items.p3].slice(0, Number(q.get('limit') ?? 9)));
  if (q.get('parentId') === 'saga') return list([film]);
  if (q.get('personIds') === 'ada') return q.get('includeItemTypes') === 'Movie' ? list([film]) : list([]);
  if (q.get('genreIds') === 'drama' || q.get('studioIds') === 'acme') return list([film]);
  return list([]);
};

let page: Awaited<ReturnType<typeof renderPage>>;
let address: string;
function Page() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    address = pathname + search;
  });
  return <ItemPage />;
}
const open = async (path: string) => (page = await renderPage(<Page />, { path: `/item/${path}`, route: '/item/:id', server }));

beforeEach(() => localStorage.clear());
afterEach(() => {
  page.unmount();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('other pages about an item', () => {
  it('a person, with their dates and films', async () => {
    await open('ada');
    expect(page.text()).toContain('1950');
    expect(page.text()).toContain('2010');
    expect(page.text()).toContain(t('item.otherDetails.titlesInLibrary', { count: 1, n: '1' }));
    expect(page.text()).toContain('The Film');
  });

  it('a collection, also one with nothing in it', async () => {
    await open('saga');
    expect(page.text()).toContain('The Film');
    page.unmount();
    await open('empty');
    expect(page.text()).toContain(t('item.otherDetails.thisCollectionIsEmpty'));
  });

  it.each([
    ['drama', t('item.otherDetails.genre')],
    ['acme', t('item.otherDetails.studio')],
  ])('%s, with everything in it', async (id, kind) => {
    await open(id);
    expect(page.text()).toContain(kind);
    expect(page.text()).toContain('The Film');
  });
});

describe('looking at photos', () => {
  it('goes from one to the next with the buttons and the arrow keys, and stops at the ends', async () => {
    await open('p1');
    expect(page.text()).toContain(t('item.otherDetails.positionOf', { position: 1, total: 3 }));
    expect(buttons(t('common.previous'))).toEqual([]);
    await click(button(t('common.next')));
    await page.settle();
    expect(page.text()).toContain('Harbour');
    press('ArrowRight', document.body);
    await page.settle();
    expect(page.text()).toContain('Mountain');
    press('ArrowRight', document.body);
    await page.settle();
    expect(address).toBe('/item/p3');
    press('ArrowLeft', document.body);
    await page.settle();
    expect(address).toBe('/item/p2');
  });

  it('starts and pauses a slideshow, which begins again after the last one', async () => {
    await open('p3');
    press(' ', document.body);
    await page.settle();
    expect(address).toBe('/item/p3?slideshow=1');
    expect(buttons(t('item.otherDetails.pauseSlideshow'))).toHaveLength(1);
    await vi.waitFor(() => expect(address).toBe('/item/p1?slideshow=1'), { timeout: 8000 });
    await page.settle();
    await click(button(t('item.otherDetails.pauseSlideshow')));
    expect(address).toBe('/item/p1');
  }, 15_000);

  it('offers a slideshow of an album', async () => {
    await open('album');
    const start = [...document.querySelectorAll('a')].find((a) => a.textContent!.includes(t('item.otherDetails.slideshow')))!;
    expect(start.getAttribute('href')).toBe('/item/p1?slideshow=1');
  });
});
