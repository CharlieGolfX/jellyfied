import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MEDIA } from '@/api/queries';
import { LiveUpdates, REFRESH_DELAY } from './LiveUpdates';
import { useServerFeed } from './useServerFeed';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The realtime connection, with the test as the server. */
const socket = vi.hoisted(() => {
  const handlers = new Map<string, (data: unknown) => void>();
  const opened = new Set<() => void>();
  const s = {
    isOpen: true,
    sent: [] as [string, string | undefined][],
    on: (type: string, handler: (data: unknown) => void) => {
      handlers.set(type, handler);
      return () => handlers.delete(type);
    },
    onOpen: (handler: () => void) => {
      opened.add(handler);
      if (s.isOpen) handler();
      return () => opened.delete(handler);
    },
    send: (type: string, data?: string) => void s.sent.push([type, data]),
    says: (type: string, data?: unknown) => handlers.get(type)?.(data),
    reconnect: () => opened.forEach((h) => h()),
    listening: () => handlers.size + opened.size,
  };
  return s;
});
vi.mock('./RealtimeProvider', () => ({ useSocket: () => socket }));

let client: QueryClient;
let root: Root;
const render = (element: React.ReactNode) => act(() => root.render(<QueryClientProvider client={client}>{element}</QueryClientProvider>));

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-05-05T12:00:00Z') });
  socket.sent = [];
  socket.isOpen = true;
  client = new QueryClient();
  root = createRoot(document.createElement('div'));
});
afterEach(() => {
  act(() => root.unmount());
  client.clear();
  vi.useRealTimers();
});

describe('what changes on the server', () => {
  const key = [MEDIA, 'items', 'x'];
  const refreshed = vi.fn();
  beforeEach(() => {
    refreshed.mockReset();
    vi.spyOn(client, 'invalidateQueries').mockImplementation(async (filters) => void refreshed(filters));
    render(<LiveUpdates />);
  });

  it('in the library is fetched once, a moment after the first of a run of changes', () => {
    for (let i = 0; i < 5; i++) socket.says('LibraryChanged');
    vi.advanceTimersByTime(REFRESH_DELAY - 1);
    expect(refreshed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(refreshed).toHaveBeenCalledExactlyOnceWith({ queryKey: [MEDIA] });
    socket.says('LibraryChanged');
    vi.advanceTimersByTime(REFRESH_DELAY);
    expect(refreshed).toHaveBeenCalledTimes(2);
  });

  it("in a title's user data shows at once, without fetching every list", () => {
    client.setQueryData(key, { Items: [{ Id: 'aabb', UserData: { Played: false, IsFavorite: true } }] });
    socket.says('UserDataChanged', { UserDataList: [{ ItemId: 'AA-BB', Played: true }] });
    expect(client.getQueryData(key)).toEqual({ Items: [{ Id: 'aabb', UserData: { Played: true, IsFavorite: true } }] });
    expect(refreshed).toHaveBeenCalledExactlyOnceWith({ queryKey: [MEDIA], refetchType: 'none' });
  });

  it('while the connection was down is caught up on, but the first connection is no reason to', () => {
    vi.advanceTimersByTime(60_000);
    expect(refreshed).not.toHaveBeenCalled();
    socket.reconnect();
    vi.advanceTimersByTime(REFRESH_DELAY);
    expect(refreshed).toHaveBeenCalledOnce();
  });

  it('is no longer listened to after signing out', () => {
    socket.says('LibraryChanged');
    act(() => root.render(null));
    vi.advanceTimersByTime(60_000);
    expect(refreshed).not.toHaveBeenCalled();
    expect(socket.listening()).toBe(0);
  });
});

describe('the feeds of the server dashboard', () => {
  let connected: () => boolean = () => false;
  function Feed({ name }: { name: 'Sessions' | 'ScheduledTasksInfo' }) {
    const isOpen = useServerFeed(name);
    useEffect(() => {
      connected = isOpen;
    });
    return null;
  }

  it('run while something shows them', () => {
    render(<Feed name="Sessions" />);
    expect(socket.sent).toEqual([['SessionsStart', '0,1500']]);
    expect(connected()).toBe(true);
    socket.isOpen = false;
    expect(connected()).toBe(false);
    // They are asked for again on a new connection.
    socket.reconnect();
    expect(socket.sent).toHaveLength(2);
    render(null);
    expect(socket.sent.at(-1)).toEqual(['SessionsStop', undefined]);
    expect(socket.listening()).toBe(0);
  });

  it('only have the sessions that were active lately', () => {
    render(<Feed name="Sessions" />);
    socket.says('Sessions', [
      { Id: 'now', LastActivityDate: '2026-05-05T11:59:00Z' },
      { Id: 'just', LastActivityDate: '2026-05-05T11:44:00Z' },
      { Id: 'old', LastActivityDate: '2026-05-05T11:43:59Z' },
      { Id: 'never' },
    ]);
    expect(client.getQueryData<{ Id: string }[]>(['admin', 'sessions'])!.map((s) => s.Id)).toEqual(['now', 'just']);
  });

  it('leave out hidden tasks, and whatever is not a list', () => {
    render(<Feed name="ScheduledTasksInfo" />);
    socket.says('ScheduledTasksInfo', [{ Id: 'a' }, { Id: 'b', IsHidden: true }]);
    socket.says('ScheduledTasksInfo', null);
    expect(client.getQueryData(['admin', 'tasks'])).toEqual([{ Id: 'a' }]);
  });
});
