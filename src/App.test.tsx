import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/App';
import { t } from '@/i18n';
import { button, buttons, click, field, fill, submit } from '@/test/dom';
import { stubMediaElements } from '@/test/renderHook';
import { renderPage, type FakeServer } from '@/test/renderPage';

/** The app around the pages: signing in, finding one's way, and switching accounts. */

let admin: boolean;
let configuration: Record<string, unknown>;
const libraries = [
  { Id: 'films', Name: 'Films', Type: 'CollectionFolder', CollectionType: 'movies', IsFolder: true },
  { Id: 'shows', Name: 'Shows', Type: 'CollectionFolder', CollectionType: 'tvshows', IsFolder: true },
];
const film = { Id: 'film', Name: 'The Film', Type: 'Movie', MediaType: 'Video', UserData: {} };
const server: FakeServer = (path, init) => {
  if (path === '/Users/Configuration') {
    configuration = JSON.parse(String(init!.body)) as typeof configuration;
    return null;
  }
  if (init?.method && init.method !== 'GET') return null;
  if (path === '/Users/Me') return { Id: 'user-1', Name: 'demo', Policy: { IsAdministrator: admin }, Configuration: configuration };
  if (path === '/UserViews') return { Items: libraries, TotalRecordCount: 2 };
  if (path === '/Items/film') return film;
  if (/^\/Items\/film\/(SpecialFeatures|LocalTrailers)$/.test(path)) return [];
  if (
    path === '/Items/Latest' ||
    path === '/Sessions' ||
    path === '/SyncPlay/List' ||
    path === '/Localization/Cultures' ||
    path === '/ScheduledTasks'
  )
    return [];
  if (path.startsWith('/DisplayPreferences')) return { CustomPrefs: {} };
  return { Items: [], TotalRecordCount: 0 };
};

let page: Awaited<ReturnType<typeof renderPage>>;
let wide: boolean;
const open = async (path = '/', signedIn = true) => {
  page = await renderPage(<App />, { path, server, signedIn });
};
const text = () => document.body.textContent ?? '';
const link = (name: string) => [...document.querySelectorAll('nav a')].find((a) => a.textContent === name)!;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  stubMediaElements();
  admin = false;
  wide = true;
  configuration = { OrderedViews: [], SubtitleMode: 'Default' };
  Element.prototype.scrollTo ??= () => {};
  window.matchMedia = (query: string) =>
    ({ matches: wide, media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList;
});
afterEach(() => {
  page.unmount();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, 'matchMedia');
});

describe('the app', () => {
  it('asks to sign in first', async () => {
    await open('/item/film', false);
    expect(document.querySelector('nav')).toBeNull();
    expect(page.requests.some((r) => r.path === '/Items/film')).toBe(false);
    expect(page.container.querySelector('input')).not.toBeNull();
  });

  it('shows the libraries, and goes to one', async () => {
    await open();
    expect(page.crashes).toEqual([]);
    await click(link('Shows'));
    await page.settle();
    expect(link('Shows').className).toContain('font-semibold');
    expect(link(t('common.home')).className).not.toContain('font-semibold');
  });

  it.each([
    ['/favorites', t('favorites.noFavoritesYet')],
    ['/calendar', t('calendar.title')],
    ['/settings', t('settings.playback')],
    ['/item/film', 'The Film'],
    ['/nowhere/at/all', t('notFound.pageNotFound')],
  ])('opens %s', async (path, shows) => {
    await open(path);
    await page.until(() => expect(text()).toContain(shows));
    expect(page.crashes).toEqual([]);
  });

  it('shows the dashboard to administrators only', async () => {
    await open();
    expect(link(t('nav.dashboard'))).toBeUndefined();
    page.unmount();
    admin = true;
    await open();
    expect(link(t('nav.dashboard'))).toBeDefined();
  });

  it('narrows the sidebar on a wide screen and remembers it, and opens it as a drawer on a small one', async () => {
    await open();
    await click(button(t('nav.toggleSidebar')));
    expect(localStorage.getItem('jellyfied.sidebarCollapsed')).toBe('1');
    expect(document.querySelectorAll('nav')).toHaveLength(1);
    wide = false;
    await click(button(t('nav.toggleSidebar')));
    expect(document.querySelectorAll('nav')).toHaveLength(2);
    // Going somewhere puts the drawer away.
    await click([...document.querySelectorAll('nav')][1].querySelector('a[href="/favorites"]')!);
    await page.settle();
    expect(document.querySelectorAll('nav')).toHaveLength(1);
  });

  it('keeps the order libraries are dragged into, along with the other preferences', async () => {
    await open();
    const row = (name: string) => link(name).closest('[draggable="true"]')!;
    const drag = (type: string, on: Element) =>
      act(async () => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.assign(event, { dataTransfer: { setData: () => {}, effectAllowed: '', dropEffect: '' } });
        on.dispatchEvent(event);
      });
    const [films, shows] = [row('Films'), row('Shows')];
    await drag('dragstart', films);
    await drag('dragover', shows);
    await drag('drop', shows);
    await drag('dragend', films);
    await page.settle();
    expect(configuration).toEqual({ OrderedViews: ['shows', 'films'], SubtitleMode: 'Default' });
  });

  it('signs out', async () => {
    await open();
    await click(button(t('userMenu.open')));
    await click(button(t('userMenu.signOut')));
    await page.settle();
    expect(localStorage.getItem('jellyfied.session')).toBeNull();
    expect(document.querySelector('nav')).toBeNull();
  });
});

describe('an account with a PIN', () => {
  const session = () => JSON.parse(localStorage.getItem('jellyfied.session')!) as { userId: string; accessToken: string };
  const protect = async (pin: string) => {
    await fill(field(t('settings.pin')), pin);
    await fill(field(t('settings.repeatThePin')), pin);
    await submit(document.querySelector('[data-testid="account-pin"]')!);
    await page.until(() => expect(buttons(t('settings.removePin'))).toHaveLength(1));
  };

  it('is asked for it before switching to it, and not for anyone else', async () => {
    const other = { serverUrl: 'https://media.example', accessToken: 'other-token', userId: 'user-2', userName: 'bob' };
    localStorage.setItem('jellyfied.accounts', JSON.stringify([other]));
    await open('/settings');
    await page.until(() => expect(document.querySelector('[data-testid="account-pin"]')).not.toBeNull());
    await protect('2468');

    await click(button(t('userMenu.open')));
    await click(button(t('userMenu.switchTo', { name: 'bob' })));
    await page.settle();
    expect(session().userId).toBe('user-2');

    // Switching loads the app anew, as that account.
    page.unmount();
    page = await renderPage(<App />, { server, signedIn: false });
    // Back to the first: with a wrong PIN, then with the right one.
    await click(button(t('userMenu.open')));
    // By its start: the name depends on what the first account was called when it signed in.
    const back = t('userMenu.switchTo', { name: '' });
    await click([...document.querySelectorAll('button')].find((b) => b.textContent!.startsWith(back))!);
    const pin = () => field(t('auth.pinPrompt.pin'));
    await fill(pin(), '1111');
    await submit(document.querySelector('[data-testid="pin-prompt"]')!);
    await page.until(() => expect(text()).toContain(t('auth.pin.wrong', { count: 4 })));
    expect(session().userId).toBe('user-2');
    await fill(pin(), '24x68');
    await submit(document.querySelector('[data-testid="pin-prompt"]')!);
    await page.until(() => expect(session()).toMatchObject({ userId: 'user-1', accessToken: 'token' }));
  });

  it('takes the PIN to remove it', async () => {
    await open('/settings');
    await page.until(() => expect(document.querySelector('[data-testid="account-pin"]')).not.toBeNull());
    await fill(field(t('settings.pin')), '2468');
    await fill(field(t('settings.repeatThePin')), '2469');
    expect(text()).toContain(t('settings.pinMismatch'));
    await protect('2468');
    await fill(field(t('settings.currentPin')), '9999');
    await click(button(t('settings.removePin')));
    await page.until(() => expect(text()).toContain(t('settings.pinWrong')));
    expect(buttons(t('settings.removePin'))).toHaveLength(1);
    await fill(field(t('settings.currentPin')), '2468');
    await click(button(t('settings.removePin')));
    await page.until(() => expect(buttons(t('settings.removePin'))).toHaveLength(0));
  });
});

describe('saving preferences', () => {
  it('saving the playback preferences leaves the order of the libraries alone', async () => {
    await open('/settings');
    await page.until(() => expect(text()).toContain(t('settings.playback')));
    // The sidebar, or another device, changes the order while the settings are open.
    configuration = { ...configuration, OrderedViews: ['shows', 'films'] };
    await click(button(t('common.save')));
    await page.settle();
    expect(configuration.OrderedViews).toEqual(['shows', 'films']);
  });
});
