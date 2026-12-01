import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_VERSION } from '@/config';
import { button, click, press } from '@/test/dom';
import { renderPage } from '@/test/renderPage';
import { ServerStatusButton } from './ServerStatusButton';

let world: { version: string; restart: boolean; sessions: unknown[]; tasks: unknown[]; releases: Record<string, string | null> };
let github: string[];
const open = async () => {
  const page = await renderPage(<ServerStatusButton />, {
    server: (path) => {
      if (path === '/Users/Me') return { Id: 'user-1', Name: 'demo', Policy: { IsAdministrator: true }, Configuration: {} };
      if (path === '/System/Info') return { Version: world.version, HasPendingRestart: world.restart };
      if (path === '/Sessions') return world.sessions;
      if (path === '/ScheduledTasks') return world.tasks;
      return [];
    },
    respond: (url) => {
      if (url.hostname !== 'api.github.com') return undefined;
      const repo = url.pathname.split('/').slice(2, 4).join('/');
      github.push(repo);
      const version = world.releases[repo];
      return version ? Response.json({ tag_name: version, html_url: `https://example.com/${repo}` }) : new Response('', { status: 403 });
    },
  });
  await page.settle();
  await click(button('Server status'));
  return page;
};
const links = () => [...document.querySelectorAll<HTMLAnchorElement>('a[target="_blank"]')].map((a) => a.getAttribute('href'));

beforeEach(() => {
  localStorage.clear();
  github = [];
  world = {
    version: '10.11.0',
    restart: false,
    sessions: [],
    tasks: [],
    releases: { 'jellyfin/jellyfin': 'v10.11.0', 'CharlieGolfX/jellyfied': `v${APP_VERSION}` },
  };
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('the server status menu', () => {
  it('says so when there is nothing to say', async () => {
    const page = await open();
    expect(page.text()).toContain('Nothing is playing right now');
    expect(page.text()).toContain(`Jellyfin 10.11.0 · Jellyfied ${APP_VERSION}`);
    expect(links()).toEqual([]);
    page.unmount();
  });

  it('offers newer versions, of each', async () => {
    world.releases = { 'jellyfin/jellyfin': 'v10.11.10', 'CharlieGolfX/jellyfied': 'v99.0.0' };
    const page = await open();
    expect(links()).toEqual(['https://example.com/jellyfin/jellyfin', 'https://example.com/CharlieGolfX/jellyfied']);
    expect(page.text()).toContain('10.11.10');
    page.unmount();
  });

  it('asks for releases once, not on every page load', async () => {
    (await open()).unmount();
    (await open()).unmount();
    expect(github.sort()).toEqual(['CharlieGolfX/jellyfied', 'jellyfin/jellyfin']);
  });

  it('leaves GitHub alone for an hour after it refused', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    world.releases = {};
    const first = await open();
    expect(links()).toEqual([]);
    first.unmount();
    (await open()).unmount();
    expect(github).toHaveLength(2);
    vi.setSystemTime(Date.now() + 61 * 60_000);
    world.releases = { 'jellyfin/jellyfin': 'v11.0.0' };
    const later = await open();
    expect(links()).toEqual(['https://example.com/jellyfin/jellyfin']);
    later.unmount();
  });

  it('is not confused by something else stored in its place', async () => {
    localStorage.setItem('jellyfied.latestRelease.jellyfin/jellyfin', '"text"');
    const page = await open();
    expect(page.crashes).toEqual([]);
    expect(github).toContain('jellyfin/jellyfin');
    page.unmount();
  });

  it('shows what is playing, for whom, and what is running', async () => {
    world.sessions = [
      {
        Id: 's1',
        UserName: 'ann',
        DeviceName: 'TV',
        NowPlayingItem: {
          Id: 'ep',
          Name: 'Pilot',
          Type: 'Episode',
          SeriesName: 'Show',
          ParentIndexNumber: 1,
          IndexNumber: 2,
          RunTimeTicks: 100,
        },
        PlayState: { PositionTicks: 25, PlayMethod: 'Transcode' },
      },
      { Id: 's2', UserName: 'bob', DeviceName: 'Phone' },
    ];
    world.tasks = [
      { Id: 't1', Key: 'RefreshLibrary', Name: 'Scan', State: 'Running', CurrentProgressPercentage: 41.6 },
      { Id: 't2', Key: 'Other', Name: 'Sleeping task', State: 'Idle' },
    ];
    const page = await open();
    expect(page.text()).toContain('Show');
    expect(page.text()).toContain('S1 · E2 · Pilot');
    expect(page.text()).toContain('ann · TV');
    expect(page.text()).not.toContain('bob');
    expect(page.text()).toContain('42%');
    expect(page.text()).not.toContain('Sleeping task');
    page.unmount();
  });

  it('closes with Escape', async () => {
    const page = await open();
    press('Escape');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    page.unmount();
  });
});
