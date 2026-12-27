import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BaseItemDto } from '@/api/types';
import { t } from '@/i18n';
import { button, buttons, click } from '@/test/dom';
import { renderPage, type FakeServer } from '@/test/renderPage';
import { ArtistsGrid, GenreGrid } from '@/pages/library/GenreGrid';
import { Guide } from '@/pages/liveTv/Guide';
import { ItemList } from './ItemList';

/** Lists of items other than the grid of posters. */

const film = (Id: string, patch: Partial<BaseItemDto> = {}) =>
  ({
    Id,
    Name: `Film ${Id}`,
    Type: 'Movie',
    MediaType: 'Video',
    ProductionYear: 1999,
    RunTimeTicks: 54_000_000_000,
    CommunityRating: 7.25,
    UserData: { Played: false, PlaybackPositionTicks: 0 },
    ...patch,
  }) as BaseItemDto;

const server: FakeServer = (path, init) => {
  if (path === '/Users/Me') return { Id: 'user-1', Name: 'demo', Policy: {}, Configuration: {} };
  if (init?.method && init.method !== 'GET') return null;
  if (path === '/Genres') return { Items: [{ Id: 'g1', Name: 'Drama' }], TotalRecordCount: 1 };
  if (path === '/MusicGenres') return { Items: [], TotalRecordCount: 0 };
  if (path === '/Artists/AlbumArtists') return { Items: [{ Id: 'a', Name: 'The Band', Type: 'MusicArtist' }], TotalRecordCount: 1 };
  if (path === '/LiveTv/Programs/p1') return programmes[0];
  if (path === '/LiveTv/Programs') return { Items: programmes, TotalRecordCount: programmes.length };
  return { Items: [], TotalRecordCount: 0 };
};
let programmes: object[] = [];

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the list view', () => {
  it('shows what it knows about each item', async () => {
    const show = film('s', { Name: 'A Show', Type: 'Series', IsFolder: true, ChildCount: 3, UserData: { UnplayedItemCount: 4 } as never });
    const page = await renderPage(<ItemList items={[film('a'), show]} />, { server });
    const rows = [...document.querySelectorAll('[data-testid="item-list"] > li')].map((r) => r.textContent);
    expect(rows[0]).toContain('Film a');
    expect(rows[0]).toContain('1999');
    expect(rows[0]).toContain('7.3');
    expect(rows[1]).toContain('A Show');
    expect(rows[1]).toContain('4');
    expect(page.crashes).toEqual([]);
    page.unmount();
  });

  it('marks an item as watched from its row', async () => {
    const page = await renderPage(<ItemList items={[film('a')]} />, { server });
    await click(button(t('common.markAsWatched')));
    await page.settle();
    expect(page.requests.filter((r) => r.method === 'POST').map((r) => r.path)).toEqual(['/UserPlayedItems/a']);
    page.unmount();
  });

  it('asks for more once its end comes into view', async () => {
    let show: (entries: { isIntersecting: boolean }[]) => void = () => {};
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: typeof show) {
          show = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    const more = vi.fn();
    const page = await renderPage(<ItemList items={[film('a')]} hasMore onLoadMore={more} />, { server });
    show([{ isIntersecting: false }]);
    expect(more).not.toHaveBeenCalled();
    show([{ isIntersecting: true }]);
    expect(more).toHaveBeenCalledOnce();
    page.unmount();
  });
});

describe('the categories and artists of a library', () => {
  const library = (CollectionType: string) => ({ Id: 'lib', Name: 'Library', CollectionType }) as BaseItemDto;

  it('lists categories, and says so when there are none', async () => {
    let page = await renderPage(<GenreGrid library={library('movies')} />, { server });
    expect(buttons('Drama')).toHaveLength(1);
    await click(button('Drama'));
    expect(page.crashes).toEqual([]);
    page.unmount();
    page = await renderPage(<GenreGrid library={library('music')} />, { server });
    expect(page.text()).toContain(t('library.genreGrid.noCategories'));
    page.unmount();
  });

  it('lists artists', async () => {
    const page = await renderPage(<ArtistsGrid library={library('music')} />, { server });
    expect(page.text()).toContain('The Band');
    page.unmount();
  });
});

describe('the programme guide', () => {
  const channel = { Id: 'c1', Name: 'Channel One', ChannelNumber: '1', Type: 'TvChannel' } as BaseItemDto;
  const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

  it('shows what is on each channel, and tells more about a programme', async () => {
    programmes = [
      { Id: 'p1', Name: 'The News', ChannelId: 'c1', StartDate: at(-10), EndDate: at(20), Type: 'Program', TimerId: 'timer' },
      { Id: 'p2', Name: 'Elsewhere', ChannelId: 'other', StartDate: at(-10), EndDate: at(20), Type: 'Program' },
    ];
    const page = await renderPage(<Guide channels={[channel]} />, { server });
    expect(page.text()).toContain('Channel One');
    const cells = [...document.querySelectorAll('[role="gridcell"]')];
    expect(cells).toHaveLength(1);
    expect(cells[0].querySelector(`[aria-label="${t('liveTv.willBeRecorded')}"]`)).not.toBeNull();
    await click(cells[0]);
    // Once with what the list has, and again with the programme's own details.
    await page.settle();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('The News');
    page.unmount();
  });

  it('moves through the day and back to now', async () => {
    programmes = [];
    const page = await renderPage(<Guide channels={[channel]} />, { server });
    const asked = () => page.requests.filter((r) => r.path === '/LiveTv/Programs').length;
    const now = () => button(t('liveTv.now')) as HTMLButtonElement;
    expect([asked(), now().disabled]).toEqual([1, true]);
    await click([...document.querySelectorAll('button')].find((b) => b.textContent!.trim() === t('liveTv.later'))!);
    await page.settle();
    expect([asked(), now().disabled]).toEqual([2, false]);
    await click(now());
    expect(now().disabled).toBe(true);
    page.unmount();
  });

  it('says so without channels', async () => {
    const page = await renderPage(<Guide channels={[]} />, { server });
    expect(page.text()).toContain(t('liveTv.noChannels'));
    page.unmount();
  });
});
