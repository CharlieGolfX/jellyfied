import { act, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n';
import { button, buttons, click, field, fill } from '@/test/dom';
import { fakeSocket } from '@/test/fakeSocket';
import { stubMediaElements } from '@/test/renderHook';
import { renderPage, SERVER, type FakeServer } from '@/test/renderPage';
import { useAudioPlayer } from './AudioPlayerProvider';
import { inviteName } from './syncplayInviteList';
import { SyncPlayInvites } from './SyncPlayInvites';
import { SyncPlayPicker } from './SyncPlayPicker';
import type { PickerState } from './syncplayPickerApi';
import { setPickerOpen } from './syncplayPickerApi';
import { SyncPlayButton } from './SyncPlayProvider';

/** Watching together, as the user sees it: the menu, the invitations and the picker. */

const live = vi.hoisted(() => ({ socket: null as unknown }));
vi.mock('@/realtime/RealtimeProvider', () => ({
  RealtimeProvider: ({ children }: { children: unknown }) => children,
  useSocket: () => live.socket,
}));
vi.mock('@/config', async (original) => ({
  ...(await original<typeof import('@/config')>()),
  runtimeConfig: { serverUrl: 'https://media.example', lockServer: true },
}));

const ID = 'aaaaaaaabbbbccccddddeeeeeeeeeeee';
const group = { GroupId: ID, GroupName: 'Movie night', State: 'Idle', Participants: ['demo', 'bob'] };
const users = [
  { Id: 'user-1', Name: 'demo' },
  { Id: 'user-2', Name: 'bob' },
];
const film = { Id: 'film', Name: 'The Film', Type: 'Movie', MediaType: 'Video', ProductionYear: 1999, RunTimeTicks: 6e10 };
const show = { Id: 'show', Name: 'The Show', Type: 'Series', ProductionYear: 2001 };
const song = (Id: string) => ({ Id, Name: `Song ${Id}`, Type: 'Audio', MediaType: 'Audio', RunTimeTicks: 1.8e9 });
const all = [film, show, song('s1'), song('s2')];

let groups: (typeof group)[];
let access: string;
let picker: PickerState | null;
/** What was asked of the picker, and what it answers with next. */
let actions: { action: string; [key: string]: unknown }[];
let socket: ReturnType<typeof fakeSocket>;
let page: Awaited<ReturnType<typeof renderPage>>;
let audio: ReturnType<typeof useAudioPlayer>;
let location: ReturnType<typeof useLocation>;

const server: FakeServer = (path, init, url) => {
  if (path.startsWith('/jellyfied-api/syncplay/')) {
    if (!picker) return undefined;
    if (init?.method === 'POST') {
      const action = JSON.parse(String(init.body)) as (typeof actions)[number];
      actions.push(action);
      return { ...picker, now: Date.now(), go: action.action === 'start' };
    }
    return { ...picker, now: Date.now() };
  }
  if (init?.method && init.method !== 'GET') return null;
  if (path === '/Users/Me') return { ...users[0], Policy: { SyncPlayAccess: access }, Configuration: {} };
  if (path === '/Users') return users;
  if (path === '/SyncPlay/List') return groups;
  if (path === `/SyncPlay/${ID}`) return group;
  if (path === '/Items/film') return film;
  if (path === '/Items' && url.searchParams.has('ids')) {
    const ids = url.searchParams.getAll('ids').flatMap((v) => v.split(','));
    return { Items: all.filter((i) => ids.includes(i.Id)), TotalRecordCount: ids.length };
  }
  if (path === '/Items' && url.searchParams.get('searchTerm')) return { Items: [show], TotalRecordCount: 1 };
  return { Items: [], TotalRecordCount: 0 };
};

function Everything() {
  const heard = useAudioPlayer();
  const here = useLocation();
  useEffect(() => {
    audio = heard;
    location = here;
  });
  return (
    <>
      <SyncPlayButton />
      <SyncPlayInvites />
      <SyncPlayPicker />
    </>
  );
}
const open = async () => (page = await renderPage(<Everything />, { path: '/start', server }));
const update = async (Type: string, Data?: unknown) => {
  await socket.send('SyncPlayGroupUpdate', { GroupId: ID, Type, Data });
  await page.settle();
};
const menu = () => click(button(t('player.syncPlayProvider.title')));
const sent = (path: string) => page.requests.filter((r) => r.method === 'POST' && r.path === path).map((r) => r.body);
const testId = (id: string) => document.querySelector(`[data-testid="${id}"]`);
const everything = () => document.body.textContent ?? '';
const queue = (ids: string[], patch: object = {}) => ({
  Reason: 'NewPlaylist',
  LastUpdate: new Date().toISOString(),
  Playlist: ids.map((ItemId, i) => ({ ItemId, PlaylistItemId: `entry-${i}` })),
  PlayingItemIndex: 0,
  StartPositionTicks: 50_000_000,
  IsPlaying: false,
  ShuffleMode: 'Sorted',
  RepeatMode: 'RepeatNone',
  ...patch,
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  stubMediaElements();
  // Tabs of one browser tell each other about the group; the tests are tabs of their own.
  vi.stubGlobal('BroadcastChannel', undefined);
  groups = [];
  access = 'CreateAndJoinGroups';
  picker = null;
  actions = [];
  socket = fakeSocket();
  live.socket = socket.socket;
});
afterEach(() => {
  page.unmount();
  setPickerOpen(false);
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('the SyncPlay menu', () => {
  it('is not there for those who may not use it', async () => {
    access = 'None';
    await open();
    expect(buttons(t('player.syncPlayProvider.title'))).toEqual([]);
  });

  it('lists the groups and joins one', async () => {
    groups = [group];
    await open();
    await menu();
    await page.settle();
    expect(testId('syncplay-group')?.textContent).toContain('demo, bob');
    await click(testId('syncplay-group')!);
    expect(sent('/SyncPlay/Join')).toEqual([{ GroupId: ID }]);
    await update('GroupJoined', group);
    expect(testId('syncplay-group-name')?.textContent).toBe('Movie night');
    expect(testId('syncplay-participants')?.textContent).toBe('demobob');
    expect(testId('syncplay-state')?.textContent).toContain(t('player.syncPlayProvider.nothingPlaying'));
  });

  it('only joins, for those who may not make groups', async () => {
    access = 'JoinGroups';
    await open();
    await menu();
    await page.settle();
    expect(buttons(t('player.syncPlayProvider.createGroup'))).toEqual([]);
    expect(everything()).toContain(t('player.syncPlayProvider.noGroupsToJoinYet'));
  });

  it('makes a group for everyone', async () => {
    await open();
    await menu();
    await click(button(t('player.syncPlayProvider.createGroup')));
    await click(button(t('player.syncPlayProvider.create')));
    expect(sent('/SyncPlay/New')).toEqual([{ GroupName: "demo's group" }]);
  });

  it('makes a group for the people picked, and not before anyone is', async () => {
    await open();
    await menu();
    await click(button(t('player.syncPlayProvider.createGroup')));
    await click(button(t('player.syncPlayProvider.onlyPeopleIInvite')));
    await page.settle();
    const create = button(t('player.syncPlayProvider.create')) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    const people = [...document.querySelectorAll('[role="checkbox"]')];
    // Everyone but oneself.
    expect(people).toHaveLength(1);
    await click(people[0]);
    await click(create);
    expect(sent('/SyncPlay/New')).toEqual([{ GroupName: inviteName("demo's group", 'user-1', ['user-2']) }]);
  });

  it('leaves the group', async () => {
    await open();
    await update('GroupJoined', group);
    await menu();
    await click(button(t('player.syncPlayProvider.leaveGroup')));
    expect(sent('/SyncPlay/Leave')).toHaveLength(1);
    await update('GroupLeft');
    await menu();
    expect(testId('syncplay-group-name')).toBeNull();
  });

  it('says who comes and goes', async () => {
    await open();
    await update('GroupJoined', group);
    await update('UserJoined', 'carol');
    await update('UserLeft', 'bob');
    expect(everything()).toContain(t('player.syncPlay.joined', { user: 'carol' }));
    expect(everything()).toContain(t('player.syncPlay.left', { user: 'bob' }));
  });

  it('closes with Escape', async () => {
    await open();
    await menu();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await page.settle();
    expect(testId('syncplay-menu')).toBeNull();
  });
});

describe('what the group plays', () => {
  it('opens here: a film in the video player, at the group’s position', async () => {
    await open();
    await update('GroupJoined', group);
    await update('PlayQueue', queue(['film', 'show']));
    expect(location.pathname).toBe('/play/film');
    expect(location.state).toMatchObject({ queue: ['film', 'show'], startPositionTicks: 50_000_000, syncPlaylistItemId: 'entry-0' });
  });

  it('opens here: songs in the music player, whose queue then follows the group’s', async () => {
    await open();
    await update('GroupJoined', group);
    await update('PlayQueue', queue(['s1']));
    expect(audio.inGroup).toBe(true);
    expect(audio.current?.Id).toBe('s1');
    await update('PlayQueue', queue(['s1', 's2'], { Reason: 'Queue' }));
    expect(audio.queue.map((i) => i.Id)).toEqual(['s1', 's2']);
    // Out of the group, the music goes on as this browser's own.
    await update('GroupLeft');
    expect(audio.inGroup).toBe(false);
    expect(audio.current?.Id).toBe('s1');
  });

  it('opens here: the right copy of a film that is in the queue twice', async () => {
    await open();
    await update('GroupJoined', group);
    await update('PlayQueue', queue(['film', 'show', 'film'], { PlayingItemIndex: 2 }));
    expect(location.state).toMatchObject({ queueIndex: 2 });
  });

  it('counts songs by their place in a queue that has videos as well, or a song twice', async () => {
    await open();
    await update('GroupJoined', group);
    await update('PlayQueue', queue(['film', 's1', 's2', 's1'], { PlayingItemIndex: 3 }));
    expect(audio.queue.map((i) => i.Id)).toEqual(['s1', 's2', 's1']);
    expect(audio.index).toBe(2);
    act(() => audio.jumpTo(1));
    act(() => audio.removeAt(0));
    expect(sent('/SyncPlay/SetPlaylistItem')).toEqual([{ PlaylistItemId: 'entry-2' }]);
    expect(sent('/SyncPlay/RemoveFromPlaylist')).toEqual([{ PlaylistItemIds: ['entry-1'] }]);
  });
});

describe('an invitation', () => {
  const invited = { ...group, GroupName: inviteName('Movie night', 'user-2', ['user-1']), Participants: ['bob'] };

  it('is shown with who sent it, and joins', async () => {
    groups = [invited];
    await open();
    await page.settle();
    expect(everything()).toContain(t('player.syncPlayInvites.invitedBy', { name: 'bob' }));
    expect(everything()).toContain('Movie night');
    await click(button(t('player.syncPlayInvites.join')));
    await page.settle();
    expect(sent('/SyncPlay/Join')).toEqual([{ GroupId: ID }]);
    expect(buttons(t('player.syncPlayInvites.join'))).toEqual([]);
  });

  it('is asked about once, also after a reload', async () => {
    groups = [invited];
    await open();
    await page.settle();
    await click(button(t('player.syncPlayInvites.decline')));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    page.unmount();
    await open();
    await page.settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(sent('/SyncPlay/Join')).toEqual([]);
  });

  it('is not shown to anyone else', async () => {
    groups = [{ ...invited, GroupName: inviteName('Movie night', 'user-2', ['user-3']) }];
    await open();
    await page.settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await menu();
    await page.settle();
    expect(testId('syncplay-group')).toBeNull();
  });
});

describe('the picker', () => {
  const state = (patch: Partial<PickerState> = {}): PickerState => ({
    now: 0,
    round: 1,
    me: 'demo',
    host: 'demo',
    claimed: true,
    participants: [
      { name: 'demo', ready: false },
      { name: 'bob', ready: true },
    ],
    suggestions: [
      { id: 'film', by: 'demo', votes: 1, voters: ['bob'], mine: true, voted: false },
      { id: 'show', by: 'bob', votes: 0, voters: [], mine: false, voted: false },
    ],
    spin: null,
    closed: null,
    clockOffset: 0,
    ...patch,
  });
  const openPicker = async (patch: Partial<PickerState> = {}) => {
    picker = state(patch);
    await open();
    await update('GroupJoined', group);
    await menu();
    await click([...document.querySelectorAll('button')].find((b) => b.textContent!.startsWith(t('player.picker.open')))!);
    await page.settle();
  };

  it('is not offered where the container has none', async () => {
    await open();
    await update('GroupJoined', group);
    await menu();
    expect(everything()).not.toContain(t('player.picker.open'));
  });

  it('shows what was suggested, by whom, and takes votes for what others suggested', async () => {
    await openPicker();
    const rows = [...document.querySelectorAll('[data-testid="picker-suggestion"]')];
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining(`The Film1999${t('player.picker.yourSuggestion')}`),
      expect.stringContaining(`The Show`),
    ]);
    expect(rows[1].textContent).toContain(t('player.picker.suggestedBy', { name: 'bob' }));
    expect((button(t('player.picker.cantVoteOwn')) as HTMLButtonElement).disabled).toBe(true);
    await click(button(t('player.picker.vote')));
    await click(button(t('player.picker.remove')));
    await click(button(t('player.picker.ready')));
    await click(button(t('player.picker.spinNow')));
    await page.settle();
    expect(actions).toEqual([
      { action: 'vote', itemId: 'show', on: true },
      { action: 'unsuggest', itemId: 'film' },
      { action: 'ready', on: true },
      { action: 'spin' },
    ]);
  });

  it('leaves spinning to the host', async () => {
    await openPicker({ host: 'bob' });
    expect(buttons(t('player.picker.spinNow'))).toEqual([]);
    expect(everything()).toContain(t('player.picker.hostCanSpin', { name: 'bob' }));
  });

  it('finds something to suggest', async () => {
    await openPicker({ suggestions: [] });
    await fill(field(t('player.picker.add')), 'show');
    await page.until(() => expect(everything()).toContain('The Show'));
    const found = [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent!.includes('The Show'))!;
    await click(found);
    await page.settle();
    expect(actions).toEqual([{ action: 'suggest', itemId: 'show' }]);
  });

  it('opens by itself when the wheel spins, shows the winner and starts it for the group', async () => {
    // Close to the end of the spin, so the test need not wait for all of it.
    const spin = {
      round: 7,
      at: Date.now() - 9_000,
      by: null,
      winner: 'film',
      entries: [
        { id: 'film', weight: 2 },
        { id: 'show', weight: 1 },
      ],
      offset: 0.5,
      turns: 5,
    };
    picker = state({ spin });
    await open();
    await update('GroupJoined', group);
    await page.until(() => expect(testId('picker-winner')?.textContent).toBe('The Film'));
    await page.until(() => expect(actions).toContainEqual({ action: 'start', round: 7 }));
    await page.until(() => expect(sent('/SyncPlay/SetNewQueue')).toHaveLength(1));
    expect(sent('/SyncPlay/SetNewQueue')[0]).toMatchObject({ PlayingQueue: ['film'], PlayingItemPosition: 0 });
    // A reload does not spin it again.
    expect(testId('picker-winner')).toBeNull();
  });

  it('claims a group for whoever made it', async () => {
    picker = state({ claimed: false, participants: [{ name: 'demo', ready: false }] });
    await open();
    await update('GroupJoined', group);
    expect(actions).toEqual([{ action: 'claim' }]);
  });

  it('lets the host delete the group for everyone', async () => {
    picker = state();
    await open();
    await update('GroupJoined', group);
    await menu();
    await click(button(t('player.syncPlayProvider.deleteGroup')));
    // The menu made way for the question.
    await click(button(t('player.syncPlayProvider.deleteGroup')));
    await page.settle();
    expect(actions).toEqual([{ action: 'close' }]);
    expect(sent('/SyncPlay/Leave')).toHaveLength(1);
  });

  it('leaves a group someone else deleted, once', async () => {
    picker = state({ closed: 'bob', host: 'bob' });
    await open();
    await update('GroupJoined', group);
    await page.settle();
    expect(sent('/SyncPlay/Leave')).toHaveLength(1);
    expect(everything()).toContain(t('player.picker.deletedBy', { name: 'bob' }));
  });
});

describe('a lost connection', () => {
  it('joins the group again after the connection was lost', async () => {
    await open();
    await update('GroupJoined', group);
    // The server takes a member out as soon as the connection drops, and says nothing when it is back.
    await socket.open();
    await page.settle();
    expect(sent('/SyncPlay/Join')).toEqual([{ GroupId: ID }]);
  });
});

it('uses the address of the fake server', () => {
  // The picker only answers for the server the container proxies: keep the mock above in step.
  expect(SERVER).toBe('https://media.example');
});
