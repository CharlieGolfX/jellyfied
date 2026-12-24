import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localDay } from '@/lib/calendar';
import { renderPage, type FakeServer } from '@/test/renderPage';
import CalendarPage from './Calendar';

const me = { Id: 'user-1', Name: 'demo', Policy: { IsAdministrator: false }, Configuration: { OrderedViews: [] } };
const list = (xs: unknown[]) => ({ Items: xs, TotalRecordCount: xs.length, StartIndex: 0 });
const today = localDay(new Date());

const episode = (id: string, show: string, over: Record<string, unknown>) => ({
  Id: id,
  Name: `Episode ${id}`,
  Type: 'Episode',
  SeriesId: show,
  SeriesName: show === 'fav' ? 'Favorite Show' : 'Other Show',
  ParentIndexNumber: 1,
  IndexNumber: 1,
  LocationType: 'Virtual',
  ...over,
});

const server: FakeServer = (path, _init, url) => {
  if (path === '/Users/Me') return me;
  if (path.startsWith('/DisplayPreferences')) return { CustomPrefs: {} };
  if (path === '/Items' && url.searchParams.get('filters') === 'IsFavorite') return list([{ Id: 'fav', Type: 'Series' }]);
  if (path === '/Shows/Upcoming')
    return list([
      episode('up-1', 'fav', { PremiereDate: `${today}T00:00:00Z`, IndexNumber: 4, LocationType: 'FileSystem' }),
      episode('up-2', 'other', { PremiereDate: `${today}T00:00:00Z` }),
    ]);
  if (path === '/Items' && url.searchParams.get('isMissing') === 'true')
    return list([
      episode('miss-1', 'fav', { PremiereDate: '2020-01-01T00:00:00Z', IndexNumber: 2 }),
      episode('miss-2', 'other', { PremiereDate: '2020-01-01T00:00:00Z', IndexNumber: 5 }),
    ]);
  return list([]);
};

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

describe('calendar', () => {
  it('lists what airs today for favorite shows, with a play button for what is in the library', async () => {
    const page = await renderPage(<CalendarPage />, { path: '/calendar', server });
    expect(page.crashes).toEqual([]);
    expect(page.text()).toContain('Today');
    expect(page.text()).toContain('Favorite Show');
    expect(page.text()).not.toContain('Other Show');
    expect(page.container.querySelector('[aria-label="Play Episode up-1"]')).not.toBeNull();
    page.unmount();
  });

  it('shows every show when switched to All shows, and remembers it', async () => {
    const page = await renderPage(<CalendarPage />, { path: '/calendar', server });
    const all = [...page.container.querySelectorAll('button')].find((b) => b.textContent === 'All shows')!;
    act(() => all.click());
    await page.settle();
    expect(page.text()).toContain('Other Show');
    expect(localStorage.getItem('jellyfied.calendarShows')).toBe('all');
    page.unmount();
  });

  it('lists missing episodes by show', async () => {
    const page = await renderPage(<CalendarPage />, { path: '/calendar?tab=missing', server });
    expect(page.crashes).toEqual([]);
    expect(page.text()).toContain('Favorite Show');
    expect(page.text()).toContain('Season 1: E2');
    expect(page.text()).toContain('1 missing episode');
    expect(page.text()).not.toContain('Other Show');
    page.unmount();
  });

  it('lists all missing episodes, however many there are', async () => {
    const all = Array.from({ length: 3001 }, (_, i) =>
      episode(`miss-${i}`, 'fav', { PremiereDate: '2020-01-01T00:00:00Z', IndexNumber: i + 1 }),
    );
    const page = await renderPage(<CalendarPage />, {
      path: '/calendar?tab=missing',
      server: (path, init, url) => {
        if (url.searchParams.get('isMissing') !== 'true') return server(path, init, url);
        const start = Number(url.searchParams.get('startIndex') ?? 0);
        return { ...list(all.slice(start, start + Number(url.searchParams.get('limit')))), TotalRecordCount: all.length };
      },
    });
    expect(page.text()).toContain('E3001');
    page.unmount();
  });
});
