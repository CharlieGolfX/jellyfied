import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPrefs, onPrefPulled, prefChanged } from './prefsBus';
import { forgetLocalPrefs, PrefsSync, setPrefsSyncEnabled } from './prefsSync';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const auth = vi.hoisted(() => ({ api: {} as Record<string, unknown>, userId: 'u1' }));
vi.mock('@/auth/AuthProvider', () => ({ useApi: () => auth.api, useSession: () => ({ userId: auth.userId }) }));

const THEME = 'jellyfied.theme';
let root: Root;
let account: Record<string, string | null>;
let get: ReturnType<typeof vi.fn>;
let post: ReturnType<typeof vi.fn>;

const render = () => act(async () => root.render(<PrefsSync />));
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
/** The user chooses a value. */
const choose = (key: string, value: string) => {
  localStorage.setItem(key, value);
  prefChanged(key);
};
const show = (state: 'visible' | 'hidden') => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  return act(async () => void document.dispatchEvent(new Event('visibilitychange')));
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  account = {};
  get = vi.fn(async () => ({ Id: 'usersettings', SortBy: 'SortName', CustomPrefs: { ...account } }));
  post = vi.fn(async (_path: string, dto: { CustomPrefs: Record<string, string> }) => {
    account = dto.CustomPrefs;
  });
  auth.api = { getInBackground: get, post };
  auth.userId = 'u1';
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => root.unmount());
  setPrefsSyncEnabled(true);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('preferences kept with the account', () => {
  it('are taken from it, and whoever uses them is told', async () => {
    account = { [THEME]: 'from-account', skipForwardLength: '30000' };
    const told = vi.fn();
    onPrefPulled(THEME, told);
    await render();
    expect(localStorage.getItem(THEME)).toBe('from-account');
    expect(localStorage.getItem('skipForwardLength')).toBeNull();
    expect(told).toHaveBeenCalledOnce();
    await pass(5000);
    expect(post).not.toHaveBeenCalled();
  });

  it('are sent to it a moment after the last change, along with everything else stored there', async () => {
    account = { skipForwardLength: '30000' };
    await render();
    choose(THEME, 'one');
    await pass(1000);
    choose(THEME, 'two');
    await pass(1000);
    expect(post).not.toHaveBeenCalled();
    await pass(500);
    expect(post).toHaveBeenCalledExactlyOnceWith(
      '/DisplayPreferences/usersettings',
      { Id: 'usersettings', SortBy: 'SortName', CustomPrefs: { skipForwardLength: '30000', [THEME]: 'two' } },
      { userId: 'u1', client: 'jellyfied' },
    );
  });

  it('are not sent for what belongs to this device', async () => {
    await render();
    choose('jellyfied.cardScale', '1.5');
    await pass(5000);
    expect(post).not.toHaveBeenCalled();
  });

  it('are removed there when they are removed here', async () => {
    account = { [THEME]: 'x', 'jellyfied.language': 'nb' };
    await render();
    localStorage.removeItem('jellyfied.language');
    prefChanged('jellyfied.language');
    await pass(1500);
    expect(account).toEqual({ [THEME]: 'x' });
  });

  it('are sent straight away before the page is reloaded', async () => {
    await render();
    choose(THEME, 'new');
    await flushPrefs();
    expect(account[THEME]).toBe('new');
    await pass(5000);
    expect(post).toHaveBeenCalledOnce();
  });

  it('are looked up again when coming back to the tab after a while, not every time', async () => {
    await render();
    account = { [THEME]: 'changed-elsewhere' };
    await show('hidden');
    await pass(4 * 60_000);
    await show('visible');
    expect(get).toHaveBeenCalledOnce();
    await show('hidden');
    await pass(2 * 60_000);
    await show('visible');
    expect(get).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem(THEME)).toBe('changed-elsewhere');
  });

  it('stay as they are while the account is being asked, if the user changes one in the meantime', async () => {
    account = { [THEME]: 'old' };
    await render();
    let answer = () => {};
    get.mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve({ Id: 'usersettings', CustomPrefs: { [THEME]: 'old' } }))),
    );
    await pass(6 * 60_000);
    await show('visible');
    choose(THEME, 'just-chosen');
    await act(async () => answer());
    expect(localStorage.getItem(THEME)).toBe('just-chosen');
    await pass(1500);
    expect(account[THEME]).toBe('just-chosen');
  });

  it('chosen before the account first answered are sent to it afterwards', async () => {
    let answer = () => {};
    get.mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve({ Id: 'usersettings', CustomPrefs: { [THEME]: 'old' } }))),
    );
    await render();
    choose(THEME, 'just-chosen');
    await pass(3000);
    await act(async () => answer());
    await pass(1500);
    expect(localStorage.getItem(THEME)).toBe('just-chosen');
    expect(account[THEME]).toBe('just-chosen');
  });

  it('stay in this browser when the account cannot be reached', async () => {
    get.mockRejectedValue(new Error('offline'));
    localStorage.setItem(THEME, 'mine');
    await render();
    choose(THEME, 'newer');
    await pass(5000);
    expect(localStorage.getItem(THEME)).toBe('newer');
    expect(post).not.toHaveBeenCalled();
  });

  it('that could not be sent go along with the next change', async () => {
    await render();
    post.mockRejectedValueOnce(new Error('offline'));
    choose(THEME, 'lost');
    await pass(1500);
    expect(account).toEqual({});
    choose('jellyfied.home', '{}');
    await pass(1500);
    expect(account).toEqual({ [THEME]: 'lost', 'jellyfied.home': '{}' });
  });

  it('are left alone when the user turns it off, and picked up when it is on again', async () => {
    setPrefsSyncEnabled(false);
    account = { [THEME]: 'from-account' };
    await render();
    choose(THEME, 'local');
    await pass(5000);
    expect(get).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    expect(localStorage.getItem('jellyfied.syncPrefs')).toBe('off');
    await act(async () => setPrefsSyncEnabled(true));
    expect(localStorage.getItem(THEME)).toBe('from-account');
    expect(localStorage.getItem('jellyfied.syncPrefs')).toBeNull();
  });

  it('of one user are never sent to the account of the next', async () => {
    await render();
    choose(THEME, 'of-u1');
    auth.userId = 'u2';
    account = {};
    await render();
    await pass(5000);
    expect(localStorage.getItem(THEME)).toBeNull();
    expect(account).toEqual({});
    // And what was put aside goes when the account is forgotten.
    expect(localStorage.getItem('jellyfied.prefsOf.u1')).toContain('of-u1');
    forgetLocalPrefs('u1');
    expect(localStorage.getItem('jellyfied.prefsOf.u1')).toBeNull();
  });
});
