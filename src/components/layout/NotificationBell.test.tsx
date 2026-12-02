import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { button, click } from '@/test/dom';
import { renderPage, type FakeServer } from '@/test/renderPage';
import { getNotificationsSeen } from '@/lib/notifications';
import { NotificationBell } from './NotificationBell';

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const list = (Items: unknown[]) => ({ Items, TotalRecordCount: Items.length, StartIndex: 0 });
let favorites: unknown[];
const server: FakeServer = (path, _init, url) => {
  if (path === '/Users/Me') return { Id: 'user-1', Name: 'demo', Policy: {}, Configuration: {} };
  if (path !== '/Items') return undefined;
  if (url.searchParams.get('filters') === 'IsFavorite') return list(favorites);
  if (url.searchParams.get('includeItemTypes') === 'Episode')
    return list([
      { Id: 'e1', Type: 'Episode', SeriesId: 'show', SeriesName: 'The Show', DateCreated: hoursAgo(2), UserData: { Played: false } },
      { Id: 'e2', Type: 'Episode', SeriesId: 'show', SeriesName: 'The Show', DateCreated: hoursAgo(3), UserData: { Played: false } },
      { Id: 'e3', Type: 'Episode', SeriesId: 'other', SeriesName: 'Not a favorite', DateCreated: hoursAgo(1), UserData: { Played: false } },
    ]);
  if (url.searchParams.get('includeItemTypes') === 'MusicAlbum') {
    expect(url.searchParams.get('artistIds')).toBe('band');
    return list([{ Id: 'a1', Type: 'MusicAlbum', Name: 'Loud Record', AlbumArtist: 'The Band', DateCreated: hoursAgo(30 * 24 - 1) }]);
  }
  return list([]);
};

beforeEach(() => {
  localStorage.clear();
  favorites = [
    { Id: 'show', Type: 'Series' },
    { Id: 'band', Type: 'MusicArtist' },
  ];
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the notification bell', () => {
  it('counts what is new in the favorites, and opening it lists them and marks them read', async () => {
    const page = await renderPage(<NotificationBell />, { server });
    await page.settle();
    // The show's two episodes are one notification; the album is older than a first look goes back.
    expect(page.container.querySelector('[data-testid="notification-count"]')?.textContent).toBe('1');
    await click(button('Notifications, 1 new'));
    const shown = document.body.textContent!;
    expect(shown).toContain('The Show');
    expect(shown).toContain('2 new episodes');
    expect(shown).toContain('Loud Record');
    expect(shown).toContain('New album by The Band');
    expect(shown).not.toContain('Not a favorite');
    expect(getNotificationsSeen()).not.toBeNull();
    expect(page.container.querySelector('[data-testid="notification-count"]')).toBeNull();
    page.unmount();
  });

  it('asks for nothing new when there are no favorites', async () => {
    favorites = [];
    const page = await renderPage(<NotificationBell />, { server });
    await page.settle();
    await click(button('Notifications'));
    expect(document.body.textContent).toContain('Nothing new in the last month');
    expect(page.requests.filter((r) => r.path === '/Items')).toHaveLength(1);
    page.unmount();
  });
});
