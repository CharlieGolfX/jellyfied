import { afterEach, describe, expect, it, vi } from 'vitest';
import { button, buttons, click, field, fill, submit } from '@/test/dom';
import { renderPage, type FakeServer } from '@/test/renderPage';
import AdminRoutes from './admin/AdminRoutes';
import { PasswordCard } from './settings/PasswordCard';

const admin = {
  Id: 'user-1',
  Name: 'demo',
  HasPassword: true,
  Policy: { IsAdministrator: true, EnableAllFolders: false, EnabledFolders: ['lib-1'], EnableContentDeletion: true },
  Configuration: {},
};
const viewer = { ...admin, Id: 'user-2', Name: 'viewer', Policy: { ...admin.Policy, IsAdministrator: false } };
const server: FakeServer = (path, init) => {
  if ((init?.method ?? 'GET') !== 'GET') return null;
  if (path === '/Users/Me' || path === '/Users/user-1') return admin;
  if (path === '/Users/user-2') return viewer;
  if (path === '/Users') return [admin, viewer];
  if (path === '/Library/MediaFolders')
    return {
      Items: [
        { Id: 'lib-1', Name: 'Films' },
        { Id: 'lib-2', Name: 'Shows' },
      ],
      TotalRecordCount: 2,
    };
  return { Items: [], TotalRecordCount: 0 };
};
const passwordFields = () => [...document.querySelectorAll<HTMLInputElement>('input[type="password"]')];
const sent = (page: Awaited<ReturnType<typeof renderPage>>, path: string) =>
  page.requests.filter((r) => r.method === 'POST' && r.path === path).map((r) => r.body);

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("changing one's password", () => {
  const open = (hasPassword = true) => renderPage(<PasswordCard hasPassword={hasPassword} />, { server });

  it('takes the current one, and the new one twice', async () => {
    const page = await open();
    const [current, next, confirm] = passwordFields();
    await fill(current, 'old');
    await fill(next, 'new');
    await fill(confirm, 'new');
    await submit(document.querySelector('form')!);
    await page.settle();
    expect(sent(page, '/Users/Password')).toEqual([{ CurrentPw: 'old', NewPw: 'new' }]);
    expect(passwordFields().map((f) => f.value)).toEqual(['', '', '']);
    page.unmount();
  });

  it.each(['different', ''])('is not done while the second one is "%s"', async (second) => {
    const page = await open();
    const [current, next, confirm] = passwordFields();
    await fill(current, 'old');
    await fill(next, 'new');
    await fill(confirm, second);
    await submit(document.querySelector('form')!);
    await page.settle();
    expect(sent(page, '/Users/Password')).toEqual([]);
    page.unmount();
  });

  it('keeps what was typed when the server refuses', async () => {
    const page = await renderPage(<PasswordCard hasPassword />, {
      server: (path, init, url) => (path === '/Users/Password' ? undefined : server(path, init, url)),
    });
    const [current, next, confirm] = passwordFields();
    await fill(current, 'wrong');
    await fill(next, 'new');
    await fill(confirm, 'new');
    await submit(document.querySelector('form')!);
    await page.settle();
    expect(passwordFields().map((f) => f.value)).toEqual(['wrong', 'new', 'new']);
    expect(buttons('Dismiss')).toHaveLength(1);
    page.unmount();
  });

  it('of an account without one asks for no current one', async () => {
    const page = await open(false);
    expect(passwordFields()).toHaveLength(2);
    await submit(document.querySelector('form')!);
    expect((button('Update password') as HTMLButtonElement).disabled).toBe(true);
    page.unmount();
  });
});

describe('an administrator editing a user', () => {
  const open = (id = 'user-2') => renderPage(<AdminRoutes />, { path: `/admin/users/${id}`, route: '/admin/*', server });

  it('sets a password only when it is typed the same twice', async () => {
    const page = await open();
    await click(button('Password'));
    const [next, confirm] = passwordFields();
    await fill(next, 'new');
    await submit(next.closest('form')!);
    await fill(confirm, 'other');
    await submit(next.closest('form')!);
    expect(sent(page, '/Users/Password')).toEqual([]);
    await fill(confirm, 'new');
    await submit(next.closest('form')!);
    await page.settle();
    expect(sent(page, '/Users/Password')).toEqual([{ NewPw: 'new' }]);
    page.unmount();
  });

  it('changes the name on its own request, and only when it changed', async () => {
    const page = await open();
    await click(button('Save changes'));
    await page.settle();
    expect(sent(page, '/Users')).toEqual([]);
    expect(sent(page, '/Users/user-2/Policy')).toEqual([viewer.Policy]);
    await fill(field('Username'), ' Viewer 2 ');
    await click(button('Save changes'));
    await page.settle();
    expect(sent(page, '/Users')).toEqual([{ ...viewer, Name: 'Viewer 2' }]);
    page.unmount();
  });

  it('gives and takes access to libraries', async () => {
    const page = await open();
    await click(button('Access'));
    const box = (name: string) =>
      [...document.querySelectorAll('label')].find((l) => l.textContent === name)!.querySelector<HTMLInputElement>('input')!;
    expect([box('Films').checked, box('Shows').checked]).toEqual([true, false]);
    await click(box('Films'));
    await click(box('Shows'));
    await click(button('Save changes'));
    await page.settle();
    expect(sent(page, '/Users/user-2/Policy')).toEqual([{ ...viewer.Policy, EnabledFolders: ['lib-2'] }]);
    page.unmount();
  });

  it('is asked before deleting one, and cannot delete or lock out themselves', async () => {
    const page = await open();
    await click(button('Delete'));
    expect(page.requests.some((r) => r.method === 'DELETE')).toBe(false);
    await click(button('Delete user', document.querySelector('[role="dialog"]')!));
    await page.settle();
    expect(page.requests.filter((r) => r.method === 'DELETE').map((r) => r.path)).toEqual(['/Users/user-2']);
    page.unmount();
    document.body.replaceChildren();
    const self = await open('user-1');
    expect(buttons('Delete')).toEqual([]);
    page.unmount();
    self.unmount();
  });
});
