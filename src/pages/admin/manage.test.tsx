import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDeviceId } from '@/api/device';
import { t } from '@/i18n';
import { button, buttons, click, field, fill } from '@/test/dom';
import { renderPage, type FakeServer } from '@/test/renderPage';
import AdminRoutes from './AdminRoutes';

/** Changing things in the server dashboard: libraries, plugins and users. */

const me = { Id: 'user-1', Name: 'demo', Policy: { IsAdministrator: true }, Configuration: {} };
let viewer: { Id: string; Name: string; Policy: Record<string, unknown>; [key: string]: unknown };
let libraries: object[];
let plugins: object[];
/** The devices that were signed out. */
let removed: string[];
/** One that can't be signed out. */
let stuck: string;
const packages = [
  {
    guid: 'NEW-1',
    name: 'New Plugin',
    description: 'Does things',
    category: 'General',
    versions: [{ version: '2.0', repositoryUrl: 'https://repo.example' }],
  },
  { guid: 'plug-1', name: 'Mine', description: 'Already here', versions: [{ version: '1.0' }] },
];

const server: FakeServer = (path, init, url) => {
  if (path === '/Users/New') return { Id: 'user-2', Name: 'Newcomer' };
  if (init?.method === 'DELETE' && path === '/Devices') {
    if (url.searchParams.get('id') === stuck) return undefined;
    removed.push(url.searchParams.get('id')!);
  }
  if (init?.method && init.method !== 'GET') return null;
  const answers: Record<string, unknown> = {
    '/Users/Me': me,
    '/Users': [me, viewer],
    '/Users/user-1': me,
    '/Users/user-2': viewer,
    '/Library/VirtualFolders': libraries,
    '/Library/MediaFolders': { Items: [{ Id: 'lib-1', Name: 'Films' }], TotalRecordCount: 1 },
    '/Plugins': plugins,
    '/Packages': packages,
    '/Repositories': [{ Name: 'Stable', Url: 'https://stable.example/manifest.json', Enabled: true }],
    '/web/ConfigurationPages': [{ Name: 'mine config', PluginId: 'plug1' }],
    '/Localization/ParentalRatings': [
      { Name: 'PG-13', RatingScore: { score: 13 } },
      { Name: '12', RatingScore: { score: 13 } },
      { Name: 'R', RatingScore: { score: 17, subScore: 1 } },
    ],
    '/Environment/Drives': [{ Name: '/media', Path: '/media', Type: 'Directory' }],
    '/Environment/DirectoryContents': [{ Name: 'films', Path: `${url.searchParams.get('path')}/films`, Type: 'Directory' }],
    '/Devices': {
      Items: [
        { Id: 'tv', Name: 'Television', LastUserId: 'user-2', LastUserName: 'viewer', DateLastActivity: '2026-01-01T00:00:00Z' },
        { Id: 'phone', Name: 'Phone', LastUserId: 'user-1', LastUserName: 'demo', DateLastActivity: '2026-02-01T00:00:00Z' },
        { Id: getDeviceId(), Name: 'Browser', LastUserId: 'user-1', LastUserName: 'demo', DateLastActivity: '2026-03-01T00:00:00Z' },
      ],
      TotalRecordCount: 3,
    },
    '/Auth/Keys': { Items: [{ AccessToken: 'key-1', AppName: 'Radarr', DateCreated: '2026-01-01T00:00:00Z' }], TotalRecordCount: 1 },
    '/Backup': [
      { Path: '/backups/old.zip', DateCreated: '2026-01-01T00:00:00Z', Options: {} },
      { Path: '/backups/new.zip', DateCreated: '2026-02-01T00:00:00Z', Options: { Metadata: true } },
    ],
    '/Sessions': [
      {
        Id: 's1',
        UserId: 'user-2',
        UserName: 'viewer',
        Client: 'Jellyfied',
        DeviceName: 'Television',
        SupportsRemoteControl: true,
        NowPlayingItem: { Id: 'film', Name: 'The Film', Type: 'Movie', RunTimeTicks: 72_000_000_000 },
        PlayState: { PositionTicks: 36_000_000_000, IsPaused: false, PlayMethod: 'Transcode' },
        TranscodingInfo: { VideoCodec: 'h264', AudioCodec: 'aac', IsVideoDirect: false, IsAudioDirect: true, Bitrate: 4_000_000 },
      },
    ],
    '/ScheduledTasks': [],
    '/System/Info': { ServerName: 'Home', Version: '12.4.0', CanSelfRestart: true },
  };
  return path in answers ? answers[path] : { Items: [], TotalRecordCount: 0 };
};

type Page = Awaited<ReturnType<typeof renderPage>>;
let page: Page;
const open = async (path: string) => (page = await renderPage(<AdminRoutes />, { path: `/admin/${path}`, route: '/admin/*', server }));
const changes = () => page.requests.filter((r) => r.method !== 'GET').map((r) => `${r.method} ${r.path}`);
const sent = (path: string) =>
  page.requests.find((r) => r.method === 'POST' && r.path === path)?.body as Record<string, unknown> | undefined;
const dialog = () => document.querySelector('[role="dialog"]')!;
const text = () => document.body.textContent ?? '';

beforeEach(() => {
  removed = [];
  stuck = '';
  viewer = {
    Id: 'user-2',
    Name: 'viewer',
    HasPassword: true,
    Policy: { IsAdministrator: false, EnableAllFolders: true, EnabledFolders: [], EnableMediaPlayback: true },
  };
  libraries = [{ Name: 'Films', CollectionType: 'movies', ItemId: 'lib-1', Locations: ['/media/films'], LibraryOptions: {} }];
  plugins = [
    { Id: 'plug-1', Name: 'Mine', Version: '1.0', Status: 'Active', CanUninstall: true },
    { Id: 'plug-2', Name: 'Off', Version: '3.0', Status: 'Disabled', CanUninstall: false },
  ];
});
afterEach(() => {
  page.unmount();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('managing libraries', () => {
  const action = async (name: string) => {
    await click(button(t('admin.libraries.libraryActions')));
    await click(button(name));
    await page.settle();
  };

  it('scans all, one, or fetches everything anew', async () => {
    await open('libraries');
    await click(button(t('admin.libraries.scanAll')));
    await action(t('admin.libraries.scanLibraryFiles'));
    await action(t('admin.libraries.replaceAllMetadata'));
    expect(changes()).toEqual(['POST /Library/Refresh', 'POST /Items/lib-1/Refresh', 'POST /Items/lib-1/Refresh']);
  });

  it('adds one, with a folder found on the server', async () => {
    await open('libraries');
    await click(button(t('admin.libraries.addLibrary')));
    const create = () => button(t('admin.libraries.addLibrary'), dialog()) as HTMLButtonElement;
    await fill(field(t('admin.libraries.contentType')), 'tvshows');
    // The kind names it, until it is given a name.
    expect(field(t('common.name')).value).toBe(t('admin.libraries.shows'));
    expect(create().disabled).toBe(true);
    await click(button(t('admin.libraries.browseForFolder')));
    await page.settle();
    await click([...dialog().querySelectorAll('button')].find((b) => b.textContent!.includes('/media'))!);
    await page.settle();
    await click([...dialog().querySelectorAll('button')].find((b) => b.textContent!.includes('films'))!);
    await click(button(t('admin.folderPicker.select')));
    await click(create());
    await page.settle();
    expect(sent('/Library/VirtualFolders')).toMatchObject({ LibraryOptions: { PathInfos: [{ Path: '/media/films' }] } });
  });

  it('renames one', async () => {
    await open('libraries');
    await action(t('admin.libraries.rename'));
    await fill(dialog().querySelector('input')!, 'Movies');
    await click([...dialog().querySelectorAll('button')].at(-1)!);
    await page.settle();
    expect(changes()).toEqual(['POST /Library/VirtualFolders/Name']);
  });

  it('removes one only after asking', async () => {
    await open('libraries');
    await action(t('admin.libraries.removeLibrary'));
    expect(changes()).toEqual([]);
    expect(dialog().textContent).toContain('Films');
    await click(button(t('admin.libraries.removeLabel')));
    await page.settle();
    expect(changes()).toEqual(['DELETE /Library/VirtualFolders']);
  });

  it('asks before taking a folder out of a library', async () => {
    await open('libraries');
    await click(button(t('admin.libraries.removeLocation', { loc: '/media/films' })));
    await page.settle();
    expect(changes()).toEqual([]);
    expect(dialog().textContent).toContain('/media/films');
    await click(button(t('admin.libraries.removeLabel'), dialog()));
    await page.settle();
    expect(changes()).toEqual(['DELETE /Library/VirtualFolders/Paths']);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});

describe('managing plugins', () => {
  it('switches them on and off, and removes one after asking', async () => {
    await open('plugins');
    await click(button(t('admin.plugins.disable')));
    await page.settle();
    await click(button(t('admin.plugins.enable')));
    await page.settle();
    // The other one came with the server.
    expect(buttons(t('admin.plugins.uninstall'))).toHaveLength(1);
    await click(button(t('admin.plugins.uninstall')));
    await click(button(t('admin.plugins.uninstall'), dialog()));
    await page.settle();
    expect(changes()).toEqual(['POST /Plugins/plug-1/1.0/Disable', 'POST /Plugins/plug-2/3.0/Enable', 'DELETE /Plugins/plug-1/1.0']);
  });

  it('opens the settings page of a plugin in Jellyfin’s own interface', async () => {
    const opened = vi.fn();
    vi.stubGlobal('open', opened);
    await open('plugins');
    await click(button(t('admin.plugins.configure')));
    expect(opened.mock.calls[0][0]).toBe('https://media.example/web/#/configurationpage?name=mine%20config');
  });

  it('finds and installs one from the catalogue', async () => {
    await open('plugins');
    await click(button(t('admin.plugins.tab.catalog')));
    await page.settle();
    // The last one: the tab is called that too.
    expect((buttons(t('admin.plugins.installed')).at(-1) as HTMLButtonElement).disabled).toBe(true);
    await fill(field(t('admin.plugins.filterPlugins')), 'things');
    expect(text()).not.toContain('Already here');
    await click(button(t('admin.plugins.install', { version: '2.0' })));
    await page.settle();
    expect(changes()).toEqual(['POST /Packages/Installed/New%20Plugin']);
  });

  it('saves repositories once they are complete', async () => {
    await open('plugins');
    await click(button(t('admin.plugins.tab.repositories')));
    await page.settle();
    await click(button(t('admin.plugins.addRepository')));
    const save = () => button(t('admin.plugins.saveRepositories')) as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    const added = document.querySelectorAll('[data-testid="repository"]')[1];
    await fill(field(t('common.name'), added), ' Mine ');
    await fill(field(t('admin.plugins.addressOfItsManifest'), added), 'https://mine.example/manifest.json');
    await click(save());
    await page.settle();
    expect(sent('/Repositories')).toEqual([
      { Name: 'Stable', Url: 'https://stable.example/manifest.json', Enabled: true },
      { Name: 'Mine', Url: 'https://mine.example/manifest.json', Enabled: true },
    ]);
  });
});

describe('managing a user', () => {
  const tab = (name: 'access' | 'parental' | 'password') => click(button(t(`admin.userEdit.tab.${name}`)));
  const save = async () => {
    await click(button(t('common.saveChanges')));
    await page.settle();
    return sent('/Users/user-2/Policy');
  };

  it('gives a new name and other rights', async () => {
    await open('users/user-2');
    await fill(field(t('admin.userEdit.username')), 'Vera');
    await fill(field(t('admin.userEdit.remoteBitrateLimitMbps')), '8');
    expect(await save()).toMatchObject({ RemoteClientBitrateLimit: 8_000_000, EnableMediaPlayback: true });
    expect(sent('/Users')).toMatchObject({ Name: 'Vera' });
  });

  it('keeps what is being filled in when the user is loaded again', async () => {
    await open('users/user-2');
    await fill(field(t('admin.userEdit.username')), 'Vera');
    viewer = { ...viewer, Policy: { ...viewer.Policy, EnableMediaPlayback: false } };
    await act(async () => void (await page.client.invalidateQueries({ queryKey: ['admin', 'user'] })));
    await page.settle();
    expect(field(t('admin.userEdit.username')).value).toBe('Vera');
    // What was not touched here is what the server has now.
    expect(await save()).toMatchObject({ EnableMediaPlayback: false });
  });

  it('lets a number be emptied to write another', async () => {
    await open('users/user-2');
    const sessions = () => field(t('admin.userEdit.maxActiveSessions'));
    await fill(sessions(), '3');
    await fill(sessions(), '');
    expect(sessions().value).toBe('');
    // Left empty, the number that was there comes back.
    act(() => void sessions().dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    expect(sessions().value).toBe('3');
  });

  it('removes a password only after asking', async () => {
    await open('users/user-2');
    await tab('password');
    await click(button(t('admin.userEdit.removePassword')));
    expect(changes()).toEqual([]);
    await click(button(t('admin.userEdit.removePassword'), dialog()));
    await page.settle();
    expect(sent('/Users/Password')).toEqual({ ResetPassword: true });
  });

  it('limits what may be seen', async () => {
    await open('users/user-2');
    await tab('parental');
    await page.settle();
    const rating = field<HTMLSelectElement>(t('admin.parentalControls.highestAllowedRating'));
    expect([...rating.options].map((o) => o.textContent)).toEqual([t('admin.parentalControls.noLimit'), 'PG-13 / 12', 'R']);
    await fill(rating, '17:1');
    await fill(field(t('admin.parentalControls.blockedTags')), 'horror, gore');
    await click(document.querySelector('input[type="checkbox"]')!);
    expect(await save()).toMatchObject({
      MaxParentalRating: 17,
      MaxParentalSubRating: 1,
      BlockedTags: ['horror', 'gore'],
      BlockUnratedItems: ['Movie'],
    });
  });

  it('deletes one only after asking, and never oneself', async () => {
    await open('users/user-2');
    await click(button(t('common.delete')));
    expect(changes()).toEqual([]);
    await click([...dialog().querySelectorAll('button')].at(-1)!);
    await page.settle();
    expect(changes()).toEqual(['DELETE /Users/user-2']);
    page.unmount();
    await open('users/user-1');
    expect(buttons(t('common.saveChanges'))).toHaveLength(1);
    expect(buttons(t('common.delete'))).toEqual([]);
  });

  it('moving the start of an access time past its end moves the end along', async () => {
    viewer.Policy.AccessSchedules = [{ DayOfWeek: 'Everyday', StartHour: 8, EndHour: 20 }];
    await open('users/user-2');
    await click(button(t('admin.userEdit.tab.parental')));
    await page.settle();
    await fill(field(t('admin.parentalControls.from')), '22');
    await click(button(t('common.saveChanges')));
    await page.settle();
    const [schedule] = sent('/Users/user-2/Policy')!.AccessSchedules as { StartHour: number; EndHour: number }[];
    expect(schedule.EndHour).toBeGreaterThan(schedule.StartHour);
  });
});

describe('adding a user', () => {
  it('goes on to their settings', async () => {
    await open('users');
    await click(button(t('admin.users.addUser')));
    await fill(field(t('admin.users.username')), ' Newcomer ');
    await fill(field(t('common.password')), 'secret');
    await click(button(t('common.create')));
    await page.until(() => expect(text()).toContain(t('admin.userEdit.allUsers')));
    expect(sent('/Users/New')).toEqual({ Name: 'Newcomer', Password: 'secret' });
  });
});

describe('API keys', () => {
  it('are made, copied, and revoked after asking', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    await open('apikeys');
    await click(button(t('admin.apiKeys.copyKey')));
    expect(writeText).toHaveBeenCalledWith('key-1');
    await click(button(t('admin.apiKeys.newKey')));
    await fill(field(t('admin.apiKeys.appName')), 'Sonarr');
    await click(button(t('common.create')));
    await page.settle();
    await click(button(t('admin.apiKeys.revokeKey')));
    expect(changes()).toEqual(['POST /Auth/Keys']);
    await click(button(t('admin.apiKeys.revoke'), dialog()));
    await page.settle();
    expect(changes()).toEqual(['POST /Auth/Keys', 'DELETE /Auth/Keys/key-1']);
  });
});

describe('devices', () => {
  it('are signed out one at a time, but not this one', async () => {
    await open('devices');
    const remove = buttons(t('admin.devices.removeDevice')) as HTMLButtonElement[];
    // The last used comes first.
    expect(remove.map((b) => b.disabled)).toEqual([true, false, false]);
    await click(remove[1]);
    expect(removed).toEqual([]);
    await click(button(t('admin.devices.signOut')));
    await page.settle();
    expect(removed).toEqual(['phone']);
  });

  it('are signed out all at once, except this one', async () => {
    await open('devices');
    await click(button(t('admin.devices.signOutAllOthers')));
    await click(button(t('admin.devices.signOut')));
    await page.settle();
    expect(removed.toSorted()).toEqual(['phone', 'tv']);
  });

  it('are signed out even when one of them fails, which is said', async () => {
    stuck = 'phone';
    await open('devices');
    await click(button(t('admin.devices.signOutAllOthers')));
    await click(button(t('admin.devices.signOut')));
    await page.settle();
    expect(removed).toEqual(['tv']);
    expect(text()).toContain(t('admin.devices.notSignedOut', { count: 1, total: 2 }));
    expect(page.requests.filter((r) => r.method === 'GET' && r.path === '/Devices')).toHaveLength(2);
  });

  it('are signed out for one user', async () => {
    await open('devices');
    await click(button(t('admin.devices.signOutUser')));
    await click([...dialog().querySelectorAll('button')].find((b) => b.textContent!.startsWith('viewer'))!);
    await click(button(t('admin.devices.signOut')));
    await page.settle();
    expect(removed).toEqual(['tv']);
  });
});

describe('backups', () => {
  it('are made with what is ticked, and restored after asking', async () => {
    await open('backups');
    await click(button(t('admin.backups.createBackup')));
    await click(dialog().querySelector('input[type="checkbox"]')!);
    await click(button(t('admin.backups.createBackup'), dialog()));
    await page.settle();
    expect(sent('/Backup/Create')).toEqual({ Database: true, Metadata: true, Subtitles: false, Trickplay: false });
    // The newest first, by the name of its file.
    await click(button(t('admin.backups.restore')));
    expect(sent('/Backup/Restore')).toBeUndefined();
    await click(button(t('admin.backups.restoreAndRestart')));
    await page.settle();
    expect(sent('/Backup/Restore')).toEqual({ ArchiveFileName: 'new.zip' });
  });
});

describe('the playback settings', () => {
  it('say so when a part of them cannot be loaded, and try again', async () => {
    const fails = { now: true };
    page = await renderPage(<AdminRoutes />, {
      path: '/admin/playback',
      route: '/admin/*',
      server: (path, init, url) => {
        if (path === '/System/Configuration/encoding') return { HardwareAccelerationType: 'none', H264Crf: 23 };
        if (path === '/System/Configuration') return fails.now ? undefined : { MinResumePct: 5 };
        return server(path, init, url);
      },
    });
    fails.now = false;
    await click(button(t('ui.states.tryAgain')));
    await page.settle();
    expect(field(t('admin.playback.minimumResume')).value).toBe('5');
  });
});

describe('the dashboard', () => {
  it('shows what is playing, and pauses it, stops it or sends a message', async () => {
    await open('');
    expect(text()).toContain(t('admin.dashboard.nowPlayingCount', { count: 1 }));
    expect(text()).toContain('The Film');
    expect(text()).toContain(t('admin.dashboard.video', { codec: 'H264' }));
    const titled = (title: string) => document.querySelector(`button[title="${title}"]`)!;
    await click(titled(t('common.pause')));
    await click(titled(t('common.stopPlayback')));
    await click(titled(t('admin.dashboard.sendMessage')));
    await fill(field(t('admin.dashboard.messageLabel')), 'Dinner');
    await click(button(t('admin.dashboard.send')));
    await page.settle();
    expect(changes()).toEqual(['POST /Sessions/s1/Playing/PlayPause', 'POST /Sessions/s1/Playing/Stop', 'POST /Sessions/s1/Message']);
    expect(sent('/Sessions/s1/Message')).toMatchObject({ Text: 'Dinner' });
  });

  it.each([
    [t('admin.dashboard.restart'), '/System/Restart'],
    [t('admin.dashboard.shutDown'), '/System/Shutdown'],
  ])('asks before "%s"', async (label, path) => {
    await open('');
    await click(button(label));
    expect(changes()).toEqual([]);
    await click([...dialog().querySelectorAll('button')].at(-1)!);
    await page.settle();
    expect(changes()).toEqual([`POST ${path}`]);
  });
});
