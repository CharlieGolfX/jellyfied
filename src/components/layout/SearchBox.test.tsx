import { useLocation } from 'react-router-dom';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { button, click, field, fill, press } from '@/test/dom';
import { renderPage, type FakeServer } from '@/test/renderPage';
import { SearchBox } from './SearchBox';

const list = (Items: unknown[]) => ({ Items, TotalRecordCount: Items.length, StartIndex: 0 });
const server: FakeServer = (path, _init, url) => {
  const term = url.searchParams.get('searchTerm');
  if (path === '/Users/Me') return { Id: 'user-1', Name: 'demo', Policy: {}, Configuration: {} };
  if (path === '/Items' && term) {
    if (term === 'none') return list([]);
    return list([
      { Id: 'film', Name: 'Alien', Type: 'Movie', ProductionYear: 1979 },
      { Id: 'ep', Name: 'Pilot', Type: 'Episode', SeriesName: 'Show', ParentIndexNumber: 1, IndexNumber: 2 },
    ]);
  }
  if (path === '/Persons') return list(term === 'none' ? [] : [{ Id: 'person', Name: 'Ada Actor', Type: 'Person' }]);
  return list([]);
};
function Where() {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
}
const where = () => document.querySelector('output')!.textContent;
const box = () => field('Search');
/** Until the box has noticed that the typing stopped, and what it asked for is there. */
const wait = async () => {
  for (const ms of [270, 10, 10, 10, 10]) await act(async () => new Promise((r) => setTimeout(r, ms)));
};

const open = async () => {
  const page = await renderPage(
    <>
      <SearchBox />
      <Where />
    </>,
    { server },
  );
  act(() => box().focus());
  return page;
};
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the search box', () => {
  it('suggests titles and people once there are two letters, and asks once for what was typed', async () => {
    const page = await open();
    await fill(box(), 'a');
    await wait();
    expect(page.text()).not.toContain('Alien');
    await fill(box(), 'al');
    await fill(box(), 'ali');
    await wait();
    expect(page.text()).toContain('Alien');
    expect(page.text()).toContain('Movie · 1979');
    expect(page.text()).toContain('Episode · Show S1 · E2');
    expect(page.text()).toContain('Ada Actor');
    expect(page.requests.filter((r) => r.path === '/Persons')).toHaveLength(1);
    page.unmount();
  });

  it('says so when there is nothing', async () => {
    const page = await open();
    await fill(box(), 'none');
    await wait();
    expect(page.text()).toContain('none');
    expect(page.text()).not.toContain('Alien');
    page.unmount();
  });

  it('opens the suggestion picked with the arrow keys or the mouse', async () => {
    const page = await open();
    await fill(box(), 'ali');
    await wait();
    for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'Enter']) press(key, box());
    expect(where()).toBe('/item/ep');
    await fill(box(), 'alie');
    await wait();
    await click([...document.querySelectorAll('button')].find((b) => b.textContent!.startsWith('Alien'))!);
    expect(where()).toBe('/item/film');
    page.unmount();
  });

  it('searches for what was typed with Enter', async () => {
    const page = await open();
    await fill(box(), '  ');
    press('Enter', box());
    expect(where()).toBe('/');
    await fill(box(), ' tom & jerry ');
    press('Enter', box());
    expect(where()).toBe('/search?q=tom%20%26%20jerry');
    page.unmount();
  });

  it('searches for what was typed after a suggestion was highlighted, not for that suggestion', async () => {
    const page = await open();
    await fill(box(), 'ali');
    await wait();
    press('ArrowDown', box());
    await fill(box(), 'ali baba');
    press('Enter', box());
    expect(where()).toBe('/search?q=ali%20baba');
    page.unmount();
  });

  it('closes with Escape and with a press elsewhere, and is emptied by its button', async () => {
    const page = await open();
    await fill(box(), 'ali');
    await wait();
    press('Escape', box());
    expect(page.text()).not.toContain('Alien');
    act(() => box().focus());
    expect(page.text()).toContain('Alien');
    act(() => void document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    expect(page.text()).not.toContain('Alien');
    await click(button('Clear search', page.container));
    expect(box().value).toBe('');
    page.unmount();
  });
});
