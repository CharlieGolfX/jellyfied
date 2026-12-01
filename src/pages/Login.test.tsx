import { act } from 'react';
import { useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { button, buttons, click, field, fill, press, submit } from '@/test/dom';
import { renderPage, type FakeServer } from '@/test/renderPage';

const config = vi.hoisted(() => ({ serverUrl: 'https://media.example', lockServer: true }));
vi.mock('@/config', async (original) => ({ ...(await original<typeof import('@/config')>()), runtimeConfig: config }));
const { default: LoginPage } = await import('./Login');

const demo = { Id: 'u-demo', Name: 'demo', HasPassword: true, Policy: {}, Configuration: {} };
let world: {
  up: boolean;
  isJellyfin: boolean;
  users: { Id: string; Name: string; HasPassword: boolean }[];
  quickConnect: boolean;
  approved: boolean;
  wizardDone: boolean;
};

const server: FakeServer = (path, init) => {
  if (!world.up) return undefined;
  if (path === '/System/Info/Public')
    return world.isJellyfin ? { Id: 's1', ServerName: 'Home', Version: '10.11.0', StartupWizardCompleted: world.wizardDone } : { hello: 1 };
  if (path === '/Users/Public') return world.users;
  if (path === '/QuickConnect/Enabled') return world.quickConnect;
  if (path === '/QuickConnect/Initiate') return { Code: '123456', Secret: 'sec', Authenticated: false };
  if (path === '/QuickConnect/Connect') return { Code: '123456', Secret: 'sec', Authenticated: world.approved };
  if (path === '/Users/AuthenticateWithQuickConnect') return { User: demo, AccessToken: 'qc-token', ServerId: 's1' };
  if (path === '/Users/AuthenticateByName') {
    const body = JSON.parse(String(init!.body)) as { Username: string; Pw: string };
    return body.Pw === 'secret' || body.Username === 'kids'
      ? { User: { ...demo, Name: body.Username }, AccessToken: 'token', ServerId: 's1' }
      : undefined;
  }
  return [];
};
function Where() {
  return <output>{useLocation().pathname}</output>;
}
const session = () => JSON.parse(localStorage.getItem('jellyfied.session') ?? 'null') as { accessToken: string; userName: string } | null;
const open = async () =>
  renderPage(
    <>
      <LoginPage />
      <Where />
    </>,
    { path: '/login', server, signedIn: false },
  );

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  Object.assign(config, { serverUrl: 'https://media.example', lockServer: true });
  world = { up: true, isJellyfin: true, users: [], quickConnect: false, approved: false, wizardDone: true };
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('signing in', () => {
  it('with a name and password', async () => {
    const page = await open();
    expect(page.text()).toContain('Home');
    await fill(field('Username'), ' demo ');
    await fill(field('Password'), 'secret');
    await submit(document.querySelector('form')!);
    await page.settle();
    expect(page.requests.find((r) => r.path === '/Users/AuthenticateByName')!.body).toEqual({ Username: 'demo', Pw: 'secret' });
    expect(session()).toMatchObject({ accessToken: 'token', userName: 'demo' });
    expect(document.querySelector('output')!.textContent).toBe('/');
    page.unmount();
  });

  it('says what is wrong, and can be tried again', async () => {
    const page = await open();
    await fill(field('Username'), 'demo');
    await fill(field('Password'), 'wrong');
    await submit(document.querySelector('form')!);
    await page.settle();
    expect(page.container.querySelector('.text-danger')).not.toBeNull();
    expect(session()).toBeNull();
    await fill(field('Password'), 'secret');
    await submit(document.querySelector('form')!);
    await page.settle();
    expect(session()).not.toBeNull();
    page.unmount();
  });

  it('is not sent without a name', async () => {
    const page = await open();
    await fill(field('Username'), '  ');
    await submit(document.querySelector('form')!);
    expect(page.requests.some((r) => r.path === '/Users/AuthenticateByName')).toBe(false);
    page.unmount();
  });

  it("picks from the server's users: straight in without a password, otherwise asking for it", async () => {
    world.users = [
      { Id: 'u-demo', Name: 'demo', HasPassword: true },
      { Id: 'u-kids', Name: 'kids', HasPassword: false },
    ];
    const page = await open();
    const tile = (name: string) =>
      [...page.container.querySelectorAll('[data-testid="profiles"] button')].find((b) => b.textContent!.endsWith(name))!;
    await click(tile('demo'));
    expect(field('Username').value).toBe('demo');
    await click(button('Back to users'));
    await click(tile('kids'));
    await page.settle();
    expect(session()).toMatchObject({ userName: 'kids' });
    page.unmount();
  });

  it('warns about a server that is not set up', async () => {
    world.wizardDone = false;
    const page = await open();
    expect(page.container.querySelector('.text-star')).not.toBeNull();
    page.unmount();
  });
});

describe('Quick Connect', () => {
  const start = async () => {
    world.quickConnect = true;
    const page = await open();
    vi.useFakeTimers();
    await click(button('Quick Connect'));
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
    return page;
  };
  const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

  it('is only offered by a server that has it', async () => {
    const page = await open();
    expect(buttons('Quick Connect')).toEqual([]);
    page.unmount();
  });

  it('shows a code, and signs in once it is approved', async () => {
    const page = await start();
    expect(page.text()).toContain('123456');
    await pass(3000);
    expect(session()).toBeNull();
    world.approved = true;
    await pass(3000);
    expect(session()).toMatchObject({ accessToken: 'qc-token' });
    page.unmount();
  });

  it('puts up with a dropped connection, not with one that stays away', async () => {
    const page = await start();
    world.up = false;
    await pass(9000);
    expect(page.text()).toContain('123456');
    world.up = true;
    await pass(3000);
    world.up = false;
    await pass(12_000);
    expect(page.text()).not.toContain('123456');
    expect(page.container.querySelector('.text-danger')).not.toBeNull();
    page.unmount();
  });

  it('stops asking when cancelled', async () => {
    const page = await start();
    await click(button('Cancel'));
    const asked = page.requests.length;
    world.approved = true;
    await pass(30_000);
    expect(page.requests.slice(asked).filter((r) => r.path.startsWith('/QuickConnect/Connect'))).toEqual([]);
    expect(session()).toBeNull();
    page.unmount();
  });
});

describe('the server', () => {
  it('that does not answer can be tried again, when it is the only one', async () => {
    world.up = false;
    const page = await open();
    expect(() => field('Server address')).toThrow();
    world.up = true;
    await click(button('Try again'));
    await page.settle();
    expect(field('Username')).toBeTruthy();
    page.unmount();
  });

  it('can be chosen when none is set, and has to be a Jellyfin server', async () => {
    Object.assign(config, { serverUrl: '', lockServer: false });
    world.isJellyfin = false;
    const page = await open();
    const address = () => document.querySelector<HTMLInputElement>('input[inputmode="url"]')!;
    await fill(address(), 'media.example');
    await submit(document.querySelector('form')!);
    await page.settle();
    expect(page.container.querySelector('.text-danger')).not.toBeNull();
    world.isJellyfin = true;
    await submit(document.querySelector('form')!);
    await page.settle();
    expect(page.text()).toContain('Home');
    // And back.
    await click(button('Change server'));
    expect(address().value).toBe('http://media.example');
    page.unmount();
  });

  it('address that is not one is refused without asking anybody', async () => {
    Object.assign(config, { serverUrl: '', lockServer: false });
    const page = await open();
    await fill(document.querySelector<HTMLInputElement>('input[inputmode="url"]')!, 'http://');
    await submit(document.querySelector('form')!);
    expect(page.container.querySelector('.text-danger')).not.toBeNull();
    expect(page.requests).toEqual([]);
    page.unmount();
  });
});

describe('an account that is still signed in', () => {
  const account = {
    serverUrl: 'https://media.example',
    serverId: 's1',
    serverName: 'Home',
    accessToken: 'saved-token',
    userId: 'u-ann',
    userName: 'ann',
  };
  beforeEach(() => localStorage.setItem('jellyfied.accounts', JSON.stringify([account])));

  it('is signed out from its corner', async () => {
    const page = await open();
    expect(buttons('Continue as ann')).toHaveLength(1);
    await click(button('Sign ann out'));
    await page.settle();
    expect(buttons('Continue as ann')).toEqual([]);
    expect(page.requests.some((r) => r.path === '/Sessions/Logout')).toBe(true);
    page.unmount();
  });

  it('asks for its password when its sign-in ran out', async () => {
    localStorage.setItem('jellyfied.accounts', JSON.stringify([{ ...account, expired: true }]));
    const page = await open();
    await click(button('Continue as ann'));
    expect(field('Username').value).toBe('ann');
    press('Escape');
    page.unmount();
  });
});
