import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPrefs, onPrefPulled, prefChanged } from './prefsBus';
import { forgetLocalPrefs, PrefsSync, setPrefsSyncEnabled } from './prefsSync';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const auth = vi.hoisted(() => ({ api: {} as Record<string, unknown>, userId: 'u1' }));
vi.mock('@/auth/AuthProvider', () => ({ useApi: () => auth.api, useSession: () => ({ userId: auth.userId }) }));

const THEME = 'jellyfied.theme';
const LANGUAGE = 'jellyfied.language';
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
/** The user goes back to the default. */
const remove = (key: string) => {
  localStorage.removeItem(key);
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
    account = { [THEME]: 'x', [LANGUAGE]: 'nb' };
    await render();
    remove(LANGUAGE);
    await pass(1500);
    expect(account).toEqual({ [THEME]: 'x', 'jellyfied.removed': JSON.stringify([LANGUAGE]) });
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

describe('several devices', () => {
  it('a change here does not undo what another device changed since', async () => {
    account = { [THEME]: 'old', 'jellyfied.seekSteps': 'old' };
    await render();
    // Another device picks other skip steps; this one, still open, only changes its theme.
    account = { ...account, 'jellyfied.seekSteps': 'from-the-phone' };
    choose(THEME, 'new');
    await pass(2000);
    expect(account).toEqual({ [THEME]: 'new', 'jellyfied.seekSteps': 'from-the-phone' });
  });

  /** Goes on in another browser of the same user, which has these values stored. */
  const switchDevice = async (values: Record<string, string>) => {
    await act(async () => root.unmount());
    localStorage.clear();
    for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
    root = createRoot(document.createElement('div'));
    await render();
  };

  it('what was removed on one does not come back from another that still has it', async () => {
    account = { [THEME]: 'x', [LANGUAGE]: 'nb' };
    await render();
    remove(LANGUAGE);
    await pass(1500);

    const told = vi.fn();
    const off = onPrefPulled(LANGUAGE, told);
    await switchDevice({ [THEME]: 'x', [LANGUAGE]: 'nb' });
    expect(localStorage.getItem(LANGUAGE)).toBeNull();
    expect(told).toHaveBeenCalledOnce();
    off();
    // Nor along with a later change there.
    choose(THEME, 'y');
    await pass(1500);
    expect(account[THEME]).toBe('y');
    expect(account).not.toHaveProperty([LANGUAGE]);
    await switchDevice({ [LANGUAGE]: 'nb' });
    expect(localStorage.getItem(LANGUAGE)).toBeNull();
  });

  it('what was removed can be chosen again, and reaches the others', async () => {
    account = { [LANGUAGE]: 'nb' };
    await render();
    remove(LANGUAGE);
    await pass(1500);
    choose(LANGUAGE, 'es-ES');
    await pass(1500);
    expect(account).toEqual({ [LANGUAGE]: 'es-ES' });
    await switchDevice({ [LANGUAGE]: 'nb' });
    expect(localStorage.getItem(LANGUAGE)).toBe('es-ES');
  });

  it('a choice made here just now stays when the preference was removed elsewhere before it', async () => {
    account = { [LANGUAGE]: 'nb' };
    await render();
    account = { 'jellyfied.removed': JSON.stringify([LANGUAGE]) };
    choose(LANGUAGE, 'es-ES');
    await pass(1500);
    expect(localStorage.getItem(LANGUAGE)).toBe('es-ES');
    expect(account).toEqual({ [LANGUAGE]: 'es-ES' });
  });

  it('what was removed on several is remembered together', async () => {
    account = { [LANGUAGE]: 'nb', 'jellyfied.normalization': 'off' };
    await render();
    remove(LANGUAGE);
    await pass(1500);
    await switchDevice({ 'jellyfied.normalization': 'off' });
    remove('jellyfied.normalization');
    await pass(1500);
    await switchDevice({ [LANGUAGE]: 'nb', 'jellyfied.normalization': 'off' });
    await pass(1500);
    expect(localStorage.getItem(LANGUAGE)).toBeNull();
    expect(localStorage.getItem('jellyfied.normalization')).toBeNull();
    expect(account).not.toHaveProperty([LANGUAGE]);
    expect(account).not.toHaveProperty(['jellyfied.normalization']);
  });
});

describe('changes that were not sent before the app was closed', () => {
  /** Closes the app and opens it again in the same browser, a moment or a week later. */
  const close = () => act(async () => root.unmount());
  const open = async () => {
    root = createRoot(document.createElement('div'));
    await render();
    await pass(1500);
  };

  it('are kept and sent the next time', async () => {
    account = { [THEME]: 'old', [LANGUAGE]: 'nb' };
    await render();
    choose(THEME, 'new');
    remove(LANGUAGE);
    await close();
    await pass(5000);
    expect(account).toEqual({ [THEME]: 'old', [LANGUAGE]: 'nb' });
    await open();
    expect(localStorage.getItem(THEME)).toBe('new');
    expect(localStorage.getItem(LANGUAGE)).toBeNull();
    expect(account).toEqual({ [THEME]: 'new', 'jellyfied.removed': JSON.stringify([LANGUAGE]) });
  });

  it('are kept when they were made offline', async () => {
    account = { [THEME]: 'old' };
    localStorage.setItem(THEME, 'old');
    get.mockRejectedValue(new Error('offline'));
    await render();
    choose(THEME, 'one');
    await pass(1500);
    choose(THEME, 'two');
    await pass(1500);
    await close();
    get.mockImplementation(async () => ({ CustomPrefs: { ...account } }));
    await open();
    expect(localStorage.getItem(THEME)).toBe('two');
    expect(account).toEqual({ [THEME]: 'two' });
  });

  it('make way for what another device changed since', async () => {
    account = { [THEME]: 'old', [LANGUAGE]: 'nb' };
    await render();
    choose(THEME, 'new');
    choose(LANGUAGE, 'es-ES');
    await close();
    account = { [THEME]: 'from-the-phone', 'jellyfied.removed': JSON.stringify([LANGUAGE]) };
    await open();
    expect(localStorage.getItem(THEME)).toBe('from-the-phone');
    expect(localStorage.getItem(LANGUAGE)).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it('include a second choice made while the first was on its way', async () => {
    account = { [THEME]: 'old' };
    await render();
    let stored = () => {};
    post.mockImplementationOnce((_path: string, dto: { CustomPrefs: Record<string, string> }) => {
      account = dto.CustomPrefs;
      return new Promise<void>((resolve) => (stored = resolve));
    });
    choose(THEME, 'one');
    await pass(1500);
    choose(THEME, 'two');
    await act(async () => stored());
    await close();
    expect(account).toEqual({ [THEME]: 'one' });
    await open();
    expect(account).toEqual({ [THEME]: 'two' });
  });

  it('are not sent again once they have been', async () => {
    await render();
    choose(THEME, 'mine');
    await pass(1500);
    await close();
    account = {};
    localStorage.removeItem(THEME);
    post.mockClear();
    await open();
    expect(post).not.toHaveBeenCalled();
  });

  it('wait for their own user when someone else signs in', async () => {
    const accounts: Record<string, Record<string, string | null>> = { u1: { [THEME]: 'old' }, u2: { [THEME]: 'of-u2' } };
    get.mockImplementation(async (_path: string, query: { userId: string }) => ({ CustomPrefs: { ...accounts[query.userId] } }));
    post.mockImplementation(async (_path: string, dto: { CustomPrefs: Record<string, string> }, query: { userId: string }) => {
      accounts[query.userId] = dto.CustomPrefs;
    });
    await render();
    choose(THEME, 'of-u1');
    auth.userId = 'u2';
    await render();
    await pass(1500);
    expect(accounts).toEqual({ u1: { [THEME]: 'old' }, u2: { [THEME]: 'of-u2' } });
    expect(localStorage.getItem(THEME)).toBe('of-u2');
    auth.userId = 'u1';
    await render();
    await pass(1500);
    expect(accounts).toEqual({ u1: { [THEME]: 'of-u1' }, u2: { [THEME]: 'of-u2' } });
  });

  it('are still marked for their user when the answer comes after someone else signed in', async () => {
    const accounts: Record<string, Record<string, string | null>> = { u1: {}, u2: { [THEME]: 'old-u2' } };
    get.mockImplementation(async (_path: string, query: { userId: string }) => ({ CustomPrefs: { ...accounts[query.userId] } }));
    let stored = () => {};
    post.mockImplementationOnce(() => new Promise<void>((resolve) => (stored = resolve)));
    await render();
    choose(THEME, 'same');
    await pass(1500);
    auth.userId = 'u2';
    await render();
    // The second user happens to choose the same, and closes the app at once.
    choose(THEME, 'same');
    await act(async () => stored());
    await close();
    post.mockImplementation(async (_path: string, dto: { CustomPrefs: Record<string, string> }, query: { userId: string }) => {
      accounts[query.userId] = dto.CustomPrefs;
    });
    await open();
    expect(accounts.u2).toEqual({ [THEME]: 'same' });
  });

  it('are forgotten when syncing is turned off', async () => {
    account = { [THEME]: 'old' };
    await render();
    choose(THEME, 'new');
    await act(async () => setPrefsSyncEnabled(false));
    await act(async () => setPrefsSyncEnabled(true));
    await pass(1500);
    expect(localStorage.getItem(THEME)).toBe('old');
    expect(post).not.toHaveBeenCalled();
  });

  it('are forgotten too when one was still on its way as syncing was turned off', async () => {
    account = { [THEME]: 'old' };
    await render();
    let stored = () => {};
    post.mockImplementationOnce((_path: string, dto: { CustomPrefs: Record<string, string> }) => {
      account = dto.CustomPrefs;
      return new Promise<void>((resolve) => (stored = resolve));
    });
    choose(THEME, 'one');
    await pass(1500);
    choose(THEME, 'two');
    await act(async () => setPrefsSyncEnabled(false));
    await act(async () => stored());
    await act(async () => setPrefsSyncEnabled(true));
    await pass(1500);
    expect(localStorage.getItem(THEME)).toBe('one');
    expect(account).toEqual({ [THEME]: 'one' });
  });

  it.each(['{broken', 'null', '["jellyfied.theme"]', '{"jellyfied.theme":1}', '{"other":"x"}'])(
    'are none when the list reads %s',
    async (list) => {
      account = { [THEME]: 'from-account' };
      localStorage.setItem('jellyfied.prefsUnsent', list);
      localStorage.setItem(THEME, 'local');
      await open();
      expect(localStorage.getItem(THEME)).toBe('from-account');
      expect(post).not.toHaveBeenCalled();
    },
  );
});
