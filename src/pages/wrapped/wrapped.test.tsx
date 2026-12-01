import { useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { button, buttons, click, press } from '@/test/dom';
import { renderPage, type FakeServer } from '@/test/renderPage';
import type { Wrapped, WrappedYear } from '@/lib/wrapped';
import { sampleYear } from '@/lib/wrappedSample';
import { headliner, posterText, totals, wrapText } from './poster';
import WrappedPage from './WrappedPage';

describe('the poster', () => {
  const year = (data: Partial<Wrapped>) =>
    ({ ...sampleYear('full', 2026, [], []), data: { ...sampleYear('full', 2026, [], []).data, ...data } }) as WrappedYear;
  const title = (id: string, seconds: number) => ({ id, name: id.toUpperCase(), seconds, count: 1 });

  it('is of the film or show with the most time', () => {
    expect(headliner(year({ topFilms: [title('f', 10)], topShows: [title('s', 9)] }))?.id).toBe('f');
    expect(headliner(year({ topFilms: [title('f', 9)], topShows: [title('s', 10)] }))?.id).toBe('s');
    expect(headliner(year({ topFilms: [], topShows: [title('s', 1)] }))?.id).toBe('s');
    expect(headliner(year({ topFilms: [title('f', 1)], topShows: [] }))?.id).toBe('f');
    expect(headliner(year({ topFilms: [], topShows: [] }))).toBeUndefined();
  });

  it('says how much, without what there was none of', () => {
    expect(totals(year({ seconds: 3600 * 312, films: 1, episodes: 1234 }))).toBe('312 hours. 1 film. 1,234 episodes');
    expect(totals(year({ seconds: 3600, films: 0, episodes: 0 }))).toBe('1 hour');
  });

  it('is described in words with its names', () => {
    const text = posterText(year({ topFilms: ['a', 'b', 'c', 'd'].map((id) => title(id, 1)), topShows: [], genres: [] }), 'Ann');
    expect(text).toContain('Ann');
    expect(text).toContain('2026');
    expect(text).toContain('A, B, and C');
    expect(text).not.toContain('D');
  });

  it('breaks lines between words, and never in one', () => {
    const measure = (s: string) => s.length;
    expect(wrapText('one two three', 7, measure)).toEqual(['one two', 'three']);
    expect(wrapText('incomprehensibilities', 5, measure)).toEqual(['incomprehensibilities']);
    expect(wrapText('a incomprehensibilities b', 5, measure)).toEqual(['a', 'incomprehensibilities', 'b']);
    expect(wrapText('', 5, measure)).toEqual([]);
  });
});

describe('the year in review', () => {
  let admin: boolean;
  let seconds: number;
  const film = { Id: 'film', Name: 'The Mock Movie', Type: 'Movie', RunTimeTicks: 72_000_000_000, Genres: ['Drama'], ProductionYear: 1994 };
  const server: FakeServer = (path, init) => {
    if ((init?.method ?? 'GET') !== 'GET') return null;
    if (path === '/Users/Me') return { Id: 'user-1', Name: 'demo', Policy: { IsAdministrator: admin }, Configuration: {} };
    if (path.startsWith('/DisplayPreferences/'))
      return {
        CustomPrefs: {
          playtime: JSON.stringify({
            version: 2,
            since: '2026-01-01',
            days: { '2026-06-01': { v: seconds, a: 0, i: { film: [seconds, 1, seconds] } } },
          }),
        },
      };
    if (path === '/Items') return { Items: [film], TotalRecordCount: 1 };
    return { Items: [], TotalRecordCount: 0 };
  };
  function Where() {
    return <output>{useLocation().pathname}</output>;
  }
  const open = async (search = '') => {
    const page = await renderPage(
      <>
        <WrappedPage />
        <Where />
      </>,
      { path: `/wrapped${search}`, server },
    );
    await page.settle();
    return page;
  };
  const story = () => document.querySelector('[data-testid="wrapped"]');
  const where = () => document.querySelector('output')!.textContent;
  const seen = () => localStorage.getItem('jellyfied.wrapped.seen.user-1');

  beforeEach(() => {
    localStorage.clear();
    admin = false;
    seconds = 7200;
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 5, 12) });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('opens in December, and counts as seen then', async () => {
    const page = await open();
    expect(story()).not.toBeNull();
    expect(page.text()).toContain('2026');
    expect(seen()).toBe('2026');
    page.unmount();
  });

  it('is of the year before in January', async () => {
    vi.setSystemTime(new Date(2027, 0, 20));
    const page = await open();
    expect(page.text()).toContain('2026');
    expect(seen()).toBe('2026');
    page.unmount();
  });

  it('is closed the rest of the year, also with the address for testing', async () => {
    vi.setSystemTime(new Date(2026, 6, 1));
    for (const search of ['', '?debug=full']) {
      const page = await open(search);
      expect(story()).toBeNull();
      expect(seen()).toBeNull();
      await click(button('Close'));
      expect(where()).toBe('/');
      page.unmount();
      document.body.replaceChildren();
    }
  });

  it('says so when there is too little to tell', async () => {
    seconds = 3599;
    const page = await open();
    expect(story()).toBeNull();
    expect(page.text()).not.toBe('/wrapped');
    expect(seen()).toBeNull();
    page.unmount();
  });

  it('is gone through a slide at a time, with the buttons or the arrow keys, to both ends', async () => {
    const page = await open();
    const slide = () => /(\d+)\D+(\d+)/.exec(document.querySelector('[aria-live="polite"]')!.textContent!)!.slice(1).map(Number);
    const [first, total] = slide();
    expect(first).toBe(1);
    expect((button('Back') as HTMLButtonElement).disabled).toBe(true);
    press('ArrowLeft');
    expect(slide()[0]).toBe(1);
    await click(button('Next'));
    press('ArrowRight');
    expect(slide()[0]).toBe(3);
    press('ArrowLeft', document.body, { altKey: true });
    expect(slide()[0]).toBe(3);
    for (let i = 0; i < total + 2; i++) press('ArrowRight');
    expect(slide()[0]).toBe(total);
    expect((button('Next') as HTMLButtonElement).disabled).toBe(true);
    press('Escape');
    expect(where()).toBe('/');
    page.unmount();
  });

  it('can be tried by administrators at any time, with a made-up year, without counting as seen', async () => {
    vi.setSystemTime(new Date(2026, 6, 1));
    admin = true;
    const page = await open('?debug=full&year=2025');
    expect(story()).not.toBeNull();
    expect(page.text()).toContain('2025');
    expect(seen()).toBeNull();
    press('Escape');
    expect(where()).toBe('/admin/debug');
    page.unmount();
  });

  it('can be tried by administrators with their own year, and an address that makes no sense is this year', async () => {
    vi.setSystemTime(new Date(2026, 6, 1));
    admin = true;
    const page = await open('?debug=own&year=99999');
    expect(page.text()).toContain('2026');
    expect(buttons('Next')).toHaveLength(1);
    page.unmount();
  });
});
