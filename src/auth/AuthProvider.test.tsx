import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticationResult } from '@/api/types';
import { AuthProvider, loadAccounts, useAuth, type StoredSession } from './AuthProvider';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SESSION_KEY = 'jellyfied.session';
const ACCOUNTS_KEY = 'jellyfied.accounts';

const saved = (userId: string, accessToken = `token-${userId}`): StoredSession => ({
  serverUrl: 'http://server:8096',
  serverId: 'server-1',
  serverName: 'Home',
  userId,
  userName: userId,
  accessToken,
});

const loginResult = (userId: string): AuthenticationResult =>
  ({ ServerId: 'server-1', AccessToken: `token-${userId}`, User: { Id: userId, Name: userId } }) as AuthenticationResult;

let host: HTMLDivElement;
let root: Root;
let auth: ReturnType<typeof useAuth>;
let fetchMock: ReturnType<typeof vi.fn>;

function Probe() {
  const value = useAuth();
  useEffect(() => {
    auth = value;
  });
  return null;
}

function mount() {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <Probe />
        </AuthProvider>
      </QueryClientProvider>,
    ),
  );
}

beforeEach(() => {
  localStorage.clear();
  fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('AuthProvider', () => {
  it('is signed out without a saved session', () => {
    mount();
    expect(auth.session).toBeNull();
    expect(auth.api).toBeNull();
    expect(auth.otherAccounts).toEqual([]);
  });

  it('picks up a saved session, with an API client that carries its token', () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(saved('ann')));
    mount();
    expect(auth.session?.userId).toBe('ann');
    expect(auth.api?.accessToken).toBe('token-ann');
    expect(auth.api?.serverUrl).toBe('http://server:8096');
  });

  it('ignores a saved session that is broken or incomplete', () => {
    localStorage.setItem(SESSION_KEY, '{"serverUrl":"http://server:8096"}');
    mount();
    expect(auth.session).toBeNull();
  });

  it('counts a session from before accounts were remembered as the first account', () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(saved('ann')));
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify([saved('bob')]));
    mount();
    expect(auth.otherAccounts.map((a) => a.userId)).toEqual(['bob']);
  });

  it('stores the session and the account after signing in', () => {
    mount();
    act(() => auth.completeLogin('http://server:8096', 'Home', loginResult('ann')));
    expect(auth.session).toMatchObject({ userId: 'ann', userName: 'ann', serverName: 'Home', accessToken: 'token-ann' });
    expect(JSON.parse(localStorage.getItem(SESSION_KEY)!)).toMatchObject({ userId: 'ann' });
    expect(loadAccounts().map((a) => a.userId)).toEqual(['ann']);
    expect(localStorage.getItem('jellyfied.lastServer')).toBe('http://server:8096');
  });

  it('keeps the first account when a second one signs in, and lists it as the other account', () => {
    mount();
    act(() => auth.completeLogin('http://server:8096', 'Home', loginResult('ann')));
    act(() => auth.completeLogin('http://server:8096', 'Home', loginResult('bob')));
    expect(auth.session?.userId).toBe('bob');
    expect(auth.otherAccounts.map((a) => a.userId)).toEqual(['ann']);
    expect(loadAccounts().map((a) => a.userId)).toEqual(['bob', 'ann']);
  });

  it('signs out on the server, forgets the session and the account, and keeps the others', async () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(saved('ann')));
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify([saved('ann'), saved('bob')]));
    mount();
    await act(() => auth.logout());
    expect(fetchMock).toHaveBeenCalledWith('http://server:8096/Sessions/Logout', expect.objectContaining({ method: 'POST' }));
    expect(auth.session).toBeNull();
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(loadAccounts().map((a) => a.userId)).toEqual(['bob']);
  });

  it('still signs out here when the server cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    localStorage.setItem(SESSION_KEY, JSON.stringify(saved('ann')));
    mount();
    await act(() => auth.logout());
    expect(auth.session).toBeNull();
  });

  it('signs out when the server rejects the token, and keeps the account to sign in again', async () => {
    fetchMock.mockImplementation(async () => new Response('', { status: 401 }));
    localStorage.setItem(SESSION_KEY, JSON.stringify(saved('ann')));
    mount();
    await act(async () => {
      await auth.api!.get('/Items').catch(() => {});
    });
    expect(auth.session).toBeNull();
    expect(loadAccounts()).toEqual([{ ...saved('ann'), accessToken: '', expired: true }]);
  });

  it('stays signed in when only one request is turned away and the server still knows the token', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      String(url).includes('/Users/Me') ? new Response('{"Id":"ann"}', { status: 200 }) : new Response('', { status: 401 }),
    );
    localStorage.setItem(SESSION_KEY, JSON.stringify(saved('ann')));
    mount();
    await act(async () => {
      await auth.api!.get('/Items').catch(() => {});
    });
    expect(auth.session?.userId).toBe('ann');
  });

  it('forgets another account and signs it out with its own token', async () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(saved('ann')));
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify([saved('ann'), saved('bob')]));
    mount();
    await act(() => auth.forgetAccount(saved('bob')));
    const [, init] = fetchMock.mock.calls[0] as [string, { headers: Record<string, string> }];
    expect(init.headers.Authorization).toContain('Token="token-bob"');
    expect(auth.otherAccounts).toEqual([]);
    expect(auth.session?.userId).toBe('ann');
  });
});

describe('the saved accounts', () => {
  const store = (...accounts: unknown[]) => localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  const listed = () => loadAccounts().map((a) => a.userId);
  /** Where the page is sent; jsdom can't go anywhere. */
  let assigned: string[];
  beforeEach(() => {
    assigned = [];
    const { href, origin, protocol, pathname } = window.location;
    vi.stubGlobal('location', { href, origin, protocol, pathname, assign: (url: string) => assigned.push(url) });
  });

  it('are those with a way to sign in, on a server, of a user', () => {
    store(
      saved('ok'),
      { ...saved('pin'), accessToken: '', sealed: true },
      { ...saved('again'), accessToken: '', expired: true },
      { ...saved('no-token'), accessToken: '' },
      { ...saved('no-server'), serverUrl: '' },
      { ...saved('x'), userId: '' },
      null,
      'text',
    );
    mount();
    expect(listed()).toEqual(['ok', 'pin', 'again']);
  });

  it('of one user on two servers are two accounts', () => {
    store(saved('ann'), { ...saved('ann'), serverUrl: 'http://other:8096' });
    localStorage.setItem(SESSION_KEY, JSON.stringify(saved('ann')));
    mount();
    expect(auth.otherAccounts.map((a) => a.serverUrl)).toEqual(['http://other:8096']);
  });

  it('are switched to with a reload, as a session with its token in the clear', () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(saved('ann')));
    mount();
    auth.switchAccount({ ...saved('bob'), accessToken: '', sealed: true }, 'unlocked');
    expect(assigned).toEqual(['/']);
    expect(JSON.parse(localStorage.getItem(SESSION_KEY)!)).toEqual({ ...saved('bob'), accessToken: 'unlocked' });
  });

  it('stay locked without the PIN', () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(saved('ann')));
    mount();
    auth.switchAccount({ ...saved('bob'), accessToken: '', sealed: true });
    expect(assigned).toEqual([]);
    expect(JSON.parse(localStorage.getItem(SESSION_KEY)!)).toMatchObject({ userId: 'ann' });
  });

  it('that ran out are signed in to again with the password', () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(saved('ann')));
    mount();
    auth.switchAccount({ ...saved('bo b'), accessToken: '', expired: true });
    expect(assigned).toEqual(['/login?user=bo%20b']);
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(localStorage.getItem('jellyfied.lastServer')).toBe('http://server:8096');
  });

  it('are kept when another one is added', () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(saved('ann')));
    mount();
    auth.addAccount();
    expect(assigned).toEqual(['/login']);
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(listed()).toEqual(['ann']);
  });

  it('are not left for a page that would come back as the old account, when storage refuses', () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(saved('ann')));
    mount();
    const refuse = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    const spies = (['setItem', 'removeItem'] as const).map((name) => vi.spyOn(Storage.prototype, name).mockImplementation(refuse));
    auth.switchAccount(saved('bob'));
    auth.switchAccount({ ...saved('bob'), accessToken: '', expired: true });
    auth.addAccount();
    spies.forEach((s) => s.mockRestore());
    expect(assigned).toEqual([]);
  });

  it('are locked away by a PIN and freed without one, while the session goes on', async () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(saved('ann')));
    mount();
    await act(() => auth.protectAccount('1234'));
    expect(loadAccounts()).toEqual([{ ...saved('ann'), accessToken: '', sealed: true }]);
    expect(localStorage.getItem(ACCOUNTS_KEY)).not.toContain('token-ann');
    expect(auth.session?.accessToken).toBe('token-ann');
    await act(() => auth.protectAccount(null));
    expect(loadAccounts()[0]).toMatchObject({ accessToken: 'token-ann' });
  });

  it('stay when the server is only out of reach, and the token is not asked about twice at once', async () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(saved('ann')));
    let asked = 0;
    fetchMock.mockImplementation(async (url: string) => {
      if (!String(url).includes('/Users/Me')) return new Response('', { status: 401 });
      asked++;
      throw new TypeError('offline');
    });
    mount();
    await act(async () => void (await Promise.allSettled([auth.api!.get('/a'), auth.api!.get('/b')])));
    expect(auth.session?.userId).toBe('ann');
    expect(asked).toBe(1);
  });

  it('that a PIN locked away are forgotten without asking the server, which would need the token', async () => {
    store({ ...saved('pin'), accessToken: '', sealed: true });
    mount();
    await act(() => auth.forgetAccount(loadAccounts()[0]));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(listed()).toEqual([]);
  });
});

describe('several tabs', () => {
  const store = (...accounts: unknown[]) => localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));

  it('keeps accounts that were added in another tab', () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(saved('ann')));
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify([saved('ann')]));
    mount();
    // Bob signs in in another tab.
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify([saved('bob'), saved('ann')]));
    window.dispatchEvent(new StorageEvent('storage', { key: ACCOUNTS_KEY }));
    act(() => auth.completeLogin('http://server:8096', 'Home', loginResult('cat')));
    expect(loadAccounts().map((a) => a.userId)).toContain('bob');
  });

  it('does not bring back a sign-in that another tab locked away with a PIN', () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(saved('ann')));
    store(saved('ann'), saved('bob'));
    mount();
    store(saved('ann'), { ...saved('bob'), accessToken: '', sealed: true });
    act(() => auth.completeLogin('http://server:8096', 'Home', loginResult('cat')));
    expect(localStorage.getItem(ACCOUNTS_KEY)).not.toContain('token-bob');
  });

  it('shows accounts another tab added or removed', () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(saved('ann')));
    store(saved('ann'));
    mount();
    store(saved('ann'), saved('bob'));
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key: ACCOUNTS_KEY })));
    expect(auth.otherAccounts.map((a) => a.userId)).toEqual(['bob']);
  });
});
