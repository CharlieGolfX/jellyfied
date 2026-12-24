import { act, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderPage, type FakeServer } from '@/test/renderPage';
import { getWatchlist, setWatchlist } from '@/lib/watchlist';
import { useWatchlistItems } from './useWatchlistItems';

const onServer: Record<string, object> = {
  film: { Id: 'film', Name: 'Film', Type: 'Movie', UserData: { Played: false } },
  show: { Id: 'show', Name: 'Show', Type: 'Series', UserData: { Played: false, UnplayedItemCount: 4 } },
  seen: { Id: 'seen', Name: 'Seen', Type: 'Movie', UserData: { Played: true } },
};
const server: FakeServer = (path, _init, url) => {
  if (path === '/Users/Me') return { Id: 'user-1', Name: 'demo', Policy: {}, Configuration: {} };
  if (path === '/Items') {
    const ids = (url.searchParams.get('ids') ?? '').split(',');
    const Items = ids.flatMap((id) => (onServer[id] ? [onServer[id]] : []));
    return { Items, TotalRecordCount: Items.length, StartIndex: 0 };
  }
  return undefined;
};

let shown: string[] | undefined;
function Probe() {
  const items = useWatchlistItems().items;
  useEffect(() => {
    shown = items?.map((i) => i.Id);
  });
  return null;
}

beforeEach(() => {
  shown = undefined;
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  setWatchlist([]);
});

describe('the Play later row', () => {
  it('shows the list in its order, and takes off what has been watched or is gone', async () => {
    setWatchlist(['show', 'seen', 'deleted', 'film']);
    const page = await renderPage(<Probe />, { server });
    await page.settle();
    expect(shown).toEqual(['show', 'film']);
    expect(getWatchlist()).toEqual(['show', 'film']);
    page.unmount();
  });

  it('looks a long list up in parts, and takes nothing off when one of them fails', async () => {
    const ids = Array.from({ length: 190 }, (_, i) => `film-${i}`);
    setWatchlist(ids);
    let broken = true;
    const page = await renderPage(<Probe />, {
      server: (path, init, url) => {
        if (path !== '/Items') return server(path, init, url);
        const asked = url.searchParams.get('ids')!.split(',');
        expect(asked.length).toBeLessThanOrEqual(100);
        if (broken && asked.includes('film-189')) throw new TypeError('offline');
        const Items = asked.map((Id) => ({ Id, Type: 'Movie', UserData: { Played: false } }));
        return { Items, TotalRecordCount: Items.length };
      },
    });
    await page.settle();
    expect(getWatchlist()).toEqual(ids);
    broken = false;
    await act(() => page.client.invalidateQueries());
    await page.until(() => expect(shown).toEqual(ids));
    expect(getWatchlist()).toEqual(ids);
    page.unmount();
  });

  it('asks the server for nothing when the list is empty', async () => {
    const page = await renderPage(<Probe />, { server });
    await page.settle();
    expect(shown).toEqual([]);
    expect(page.requests.some((r) => r.path === '/Items')).toBe(false);
    page.unmount();
  });
});
