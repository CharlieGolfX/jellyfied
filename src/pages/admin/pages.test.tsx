import { afterEach, describe, expect, it, vi } from 'vitest';
import { button, click, fill } from '@/test/dom';
import { renderPage, type FakeServer } from '@/test/renderPage';
import AdminRoutes from './AdminRoutes';
import { getExcludedLibraries, setLibraryCounted } from './countedLibraries';

/** Every dashboard page renders against a small server, without crashing or failing to load. */

const admin = {
  Id: 'user-1',
  Name: 'demo',
  HasPassword: true,
  Policy: { IsAdministrator: true, EnableAllFolders: true, EnabledFolders: [], AuthenticationProviderId: 'Default' },
  Configuration: { OrderedViews: [] },
};
const viewer = { ...admin, Id: 'user-2', Name: 'viewer', Policy: { ...admin.Policy, IsAdministrator: false } };
const day = '2026-01-15T20:00:00.0000000Z';

const answers: Record<string, unknown> = {
  '/Users/Me': admin,
  '/Users': [admin, viewer],
  '/Users/user-2': viewer,
  '/System/Info': {
    ServerName: 'Mock Server',
    Version: '10.11.0',
    Id: 'server-1',
    OperatingSystem: 'Linux',
    LocalAddress: 'http://10.0.0.2:8096',
  },
  '/System/Info/Public': { ServerName: 'Mock Server', Version: '10.11.0', Id: 'server-1' },
  '/System/Info/Storage': {},
  '/System/Configuration': { ServerName: 'Mock Server', UICulture: 'en-US', MetadataCountryCode: 'US', PreferredMetadataLanguage: 'en' },
  '/System/Configuration/metadata': { UseFileCreationTimeForDateAdded: true },
  '/System/Configuration/xbmcmetadata': { UserId: null, ReleaseDateFormat: 'yyyy-MM-dd' },
  '/System/Configuration/encoding': {
    HardwareAccelerationType: 'vaapi',
    VaapiDevice: '/dev/dri/mock',
    EncodingThreadCount: -1,
    NotShown: 'kept',
  },
  '/System/Configuration/network': { LocalNetworkSubnets: [], KnownProxies: [], InternalHttpPort: 8096 },
  '/Branding/Configuration': { LoginDisclaimer: 'Private server', CustomCss: '' },
  '/Localization/Cultures': [
    { Name: 'English', DisplayName: 'English', TwoLetterISOLanguageName: 'en', ThreeLetterISOLanguageNames: ['eng'] },
  ],
  '/Localization/Countries': [{ Name: 'US', DisplayName: 'United States', TwoLetterISORegionName: 'US' }],
  '/Localization/Options': [{ Name: 'English', Value: 'en-US' }],
  '/Localization/ParentalRatings': [{ Name: 'PG-13', Value: 13 }],
  '/Library/VirtualFolders': [
    { Name: 'Movies', CollectionType: 'movies', ItemId: 'lib-1', Locations: ['/media/movies'], LibraryOptions: {}, RefreshStatus: 'Idle' },
  ],
  '/Library/MediaFolders': { Items: [{ Id: 'lib-1', Name: 'Movies', CollectionType: 'movies' }], TotalRecordCount: 1 },
  '/Items/Counts': { MovieCount: 1, SeriesCount: 0, EpisodeCount: 0 },
  '/ScheduledTasks': [
    { Id: 'task-1', Name: 'Scan media library', Category: 'Library', Key: 'RefreshLibrary', State: 'Idle', Triggers: [] },
  ],
  '/Sessions': [],
  '/Devices': {
    Items: [{ Id: 'dev-1', Name: 'Firefox', AppName: 'Jellyfied', LastUserName: 'demo', LastUserId: 'user-1', DateLastActivity: day }],
    TotalRecordCount: 1,
  },
  '/Plugins': [{ Id: 'plugin-1', Name: 'Mock Plugin', Version: '1.0.0.0', Status: 'Active', CanUninstall: true }],
  '/Packages': [],
  '/Repositories': [{ Name: 'Jellyfin Stable', Url: 'https://repo.jellyfin.org/files/plugin/manifest.json', Enabled: true }],
  '/web/ConfigurationPages': [],
  '/Auth/Keys': { Items: [{ AccessToken: 'abc', AppName: 'Mock key', DateCreated: day }], TotalRecordCount: 1 },
  '/System/Logs': [{ Name: 'log_20260115.log', DateModified: day, DateCreated: day, Size: 2048 }],
  '/System/ActivityLog/Entries': {
    Items: [{ Id: 1, Name: 'demo signed in', Date: day, Severity: 'Information', Type: 'SessionStarted', UserId: 'user-1' }],
    TotalRecordCount: 1,
  },
  '/Backup': [
    {
      ServerVersion: '10.11.0',
      DateCreated: day,
      Path: '/config/backups/mock-backup.zip',
      Options: { Metadata: true, Trickplay: false, Subtitles: false, Database: true },
    },
  ],
  '/Environment/Drives': [],
};

const server: FakeServer = (path, init) => {
  if (init?.method && init.method !== 'GET') return null;
  if (path in answers) return answers[path];
  return { Items: [], TotalRecordCount: 0 };
};

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('the server dashboard', () => {
  const pages: [path: string, shows: string][] = [
    ['/admin', 'Mock Server'],
    ['/admin/general', 'United States'],
    ['/admin/users', 'viewer'],
    ['/admin/users/user-2', 'viewer'],
    ['/admin/libraries', '/media/movies'],
    ['/admin/metadata', 'yyyy-MM-dd'],
    ['/admin/branding', 'Private server'],
    ['/admin/backups', 'mock-backup.zip'],
    ['/admin/playback', '/dev/dri/mock'],
    ['/admin/network', '8096'],
    ['/admin/tasks', 'Scan media library'],
    ['/admin/activity', 'demo signed in'],
    ['/admin/devices', 'Firefox'],
    ['/admin/plugins', 'Mock Plugin'],
    ['/admin/apikeys', 'Mock key'],
    ['/admin/logs', 'log_20260115.log'],
    ['/admin/debug', 'Year in review'],
  ];

  it.each(pages)('%s renders', async (path, shows) => {
    const page = await renderPage(<AdminRoutes />, { path, route: '/admin/*', server });
    expect(page.crashes).toEqual([]);
    expect(page.container.querySelector('.text-danger')).toBeNull();
    const fields = [...page.container.querySelectorAll('input, textarea')].map((f) => (f as HTMLInputElement).value);
    expect([page.text(), ...fields].join(' ')).toContain(shows);
    page.unmount();
  });

  it('names the system from the log where the server no longer reports it', async () => {
    const page = await renderPage(<AdminRoutes />, {
      path: '/admin',
      route: '/admin/*',
      server: (path, init, url) =>
        path === '/System/Info'
          ? { ...(answers[path] as object), OperatingSystem: '', SystemArchitecture: 'X64', ProgramDataPath: '/var/lib/jellyfin' }
          : server(path, init, url),
      respond: (url) =>
        url.pathname === '/System/Logs/Log'
          ? new Response('[x] [INF] [9] Main: Operating system: "macOS 26.6.2"\n[x] [INF] [9] Main: Architecture: Arm64\n')
          : undefined,
    });
    await page.settle();
    expect(page.text()).toContain('macOS 26.6.2');
    expect(page.text()).toContain('Arm64');
    expect(page.text()).not.toContain('X64');
    page.unmount();
  });

  it('counts only the libraries chosen, in the numbers and the storage', async () => {
    const libraries = [
      { Name: 'Films', CollectionType: 'movies', ItemId: 'films', Locations: [], LibraryOptions: {} },
      { Name: 'Kids', CollectionType: 'movies', ItemId: 'kids', Locations: [], LibraryOptions: {} },
    ];
    const storage = {
      Libraries: [
        { Id: 'films', Name: 'Films', Folders: [{ Path: '/media/films', FreeSpace: 10, UsedSpace: 5 }] },
        { Id: 'kids', Name: 'Kids', Folders: [{ Path: '/media/kids', FreeSpace: 10, UsedSpace: 5 }] },
      ],
    };
    const page = await renderPage(<AdminRoutes />, {
      path: '/admin',
      route: '/admin/*',
      server: (path, init, url) => {
        if (path === '/Library/VirtualFolders') return libraries;
        if (path === '/System/Info/Storage') return storage;
        if (path === '/Items/Counts') return { MovieCount: 999 };
        if (path === '/Items' && url.searchParams.get('limit') === '0')
          return { Items: [], TotalRecordCount: url.searchParams.get('parentId') === 'films' ? 42 : 7 };
        return server(path, init, url);
      },
    });
    await page.settle();
    expect(page.text()).toContain('999');
    await click(button('Libraries counted'));
    await click(page.container.ownerDocument.querySelector<HTMLInputElement>('[role="dialog"] label:nth-of-type(2) input')!);
    await page.settle();
    expect(getExcludedLibraries()).toEqual(['kids']);
    expect(page.text()).toContain('Counting 1 of 2 libraries');
    expect(page.text()).toContain('42');
    expect(page.text()).not.toContain('999');
    expect(page.text()).toContain('/media/films');
    expect(page.text()).not.toContain('/media/kids');
    setLibraryCounted('kids', true);
    page.unmount();
  });

  it('still shows the numbers when the library list is not what was expected', async () => {
    const page = await renderPage(<AdminRoutes />, {
      path: '/admin',
      route: '/admin/*',
      server: (path, init, url) =>
        path === '/Library/VirtualFolders' ? { Items: [] } : path === '/Items/Counts' ? { MovieCount: 31 } : server(path, init, url),
    });
    await page.settle();
    expect(page.crashes).toEqual([]);
    expect(page.text()).toContain('31');
    page.unmount();
  });

  it('closes itself to users who are not administrators', async () => {
    const page = await renderPage(<AdminRoutes />, {
      path: '/admin/users',
      route: '/admin/*',
      server: (path, init, url) => (path === '/Users/Me' ? viewer : server(path, init, url)),
    });
    expect(page.text()).not.toContain('viewer');
    expect(page.text()).toContain('Administrator');
    // Nothing of it is even asked for.
    expect(page.requests.some((r) => r.path === '/Users')).toBe(false);
    page.unmount();
  });

  it.each([
    ['/admin/playback', '/dev/dri/mock', '/dev/dri/other', '/System/Configuration/encoding'],
    ['/admin/network', '8096', '8097', '/System/Configuration/network'],
    ['/admin/general', 'Mock Server', 'Renamed', '/System/Configuration'],
  ])('%s saves what was changed along with everything it does not show', async (path, from, to, config) => {
    const page = await renderPage(<AdminRoutes />, { path, route: '/admin/*', server });
    const input = [...page.container.querySelectorAll('input')].find((i) => i.value === from)!;
    await fill(input, to);
    await click(button('Save changes'));
    await page.settle();
    const saved = page.requests.filter((r) => r.method === 'POST' && r.path === config).map((r) => r.body);
    expect(saved).toHaveLength(1);
    const before = answers[config] as Record<string, unknown>;
    const changed = Object.keys(before).filter((k) => JSON.stringify(before[k]) !== JSON.stringify((saved[0] as typeof before)[k]));
    expect(changed).toHaveLength(1);
    expect(String((saved[0] as typeof before)[changed[0]])).toBe(to);
    page.unmount();
  });
});
