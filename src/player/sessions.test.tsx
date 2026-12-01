import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordPlaytime } from '@/lib/playtime';
import { PlaytimeSync } from './PlaytimeSync';
import { isPlayPath, useVideoSession, VideoSessionProvider } from './VideoSession';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const m = vi.hoisted(() => ({
  session: { userId: 'u1' } as { userId: string } | null,
  api: {} as Record<string, unknown>,
  supported: false,
  shareDaily: vi.fn(async () => undefined),
}));
vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: m.session }), useApi: () => m.api, useSession: () => m.session }));
vi.mock('./syncplayPickerApi', () => ({ usePickerSupported: () => m.supported }));
vi.mock('@/lib/statsCompare', () => ({ shareDaily: m.shareDaily }));

let root: Root;
beforeEach(() => {
  m.session = { userId: 'u1' };
  root = createRoot(document.createElement('div'));
});
afterEach(() => act(() => root.unmount()));

describe('the video that plays', () => {
  let video: ReturnType<typeof useVideoSession>;
  let path: string;
  let navigate: ReturnType<typeof useNavigate>;
  function Use() {
    const [v, l, n] = [useVideoSession(), useLocation(), useNavigate()];
    useEffect(() => {
      video = v;
      path = l.pathname;
      navigate = n;
    });
    return null;
  }
  const render = () =>
    act(() =>
      root.render(
        <MemoryRouter>
          <VideoSessionProvider>
            <Use />
          </VideoSessionProvider>
        </MemoryRouter>,
      ),
    );

  it('keeps playing when its page is opened again, and starts over for a new request', () => {
    render();
    act(() => video.start('film', { token: 'one' }));
    const first = video.session;
    expect(first).toEqual({ itemId: 'film', state: { token: 'one' }, key: 'one' });
    act(() => video.start('film'));
    act(() => video.start('film', { token: 'one' }));
    expect(video.session).toBe(first);
    act(() => video.start('film', { token: 'two' }));
    expect(video.session?.key).toBe('two');
    act(() => video.start('other'));
    expect(video.session?.itemId).toBe('other');
    expect(video.session?.key).not.toBe('two');
  });

  it('is small anywhere but on its page, and ends with signing out', () => {
    render();
    act(() => video.start('film'));
    expect(video.mode).toBe('mini');
    act(() => video.expand());
    expect([path, video.mode]).toEqual(['/play/film', 'full']);
    act(() => void navigate('/'));
    expect(video.mode).toBe('mini');
    m.session = null;
    render();
    expect(video.session).toBeNull();
  });

  it('is closed for good', () => {
    render();
    act(() => video.start('film'));
    act(() => video.close());
    expect(video.session).toBeNull();
    act(() => video.expand());
    expect(path).toBe('/');
  });

  it('is on a page that begins with /play/', () => {
    expect([isPlayPath('/play/x'), isPlayPath('/player/x'), isPlayPath('/item/play')]).toEqual([true, false, false]);
  });
});

describe('saving the time played', () => {
  let stored: Record<string, string>;
  let get: ReturnType<typeof vi.fn>;
  let post: ReturnType<typeof vi.fn>;
  const render = () => act(async () => root.render(<PlaytimeSync />));
  const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const tab = (state: 'visible' | 'hidden') => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
    return act(async () => void document.dispatchEvent(new Event('visibilitychange')));
  };
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    stored = {};
    m.supported = false;
    m.shareDaily.mockClear();
    get = vi.fn(async () => ({ CustomPrefs: stored }));
    post = vi.fn(async (_path: string, dto: { CustomPrefs: typeof stored }) => void (stored = dto.CustomPrefs));
    m.api = { getInBackground: get, post };
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('asks the server nothing while nothing is played', async () => {
    await render();
    await pass(10 * 60_000);
    await tab('hidden');
    expect(get).not.toHaveBeenCalled();
  });

  it('happens every two minutes, and when the tab is put away', async () => {
    await render();
    recordPlaytime('u1', 'film', 'video', 60, 60);
    await pass(2 * 60_000 - 1);
    expect(post).not.toHaveBeenCalled();
    await pass(1);
    expect(post).toHaveBeenCalledOnce();
    await pass(30_000);
    recordPlaytime('u1', 'film', 'video', 30, 30);
    await tab('visible');
    expect(post).toHaveBeenCalledOnce();
    await tab('hidden');
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('keeps it for later when the server is out of reach', async () => {
    recordPlaytime('u1', 'film', 'video', 60, 60);
    get.mockRejectedValueOnce(new Error('offline'));
    await render();
    expect(post).not.toHaveBeenCalled();
    await pass(2 * 60_000);
    expect(stored.playtime).toContain('"film":[60,0,60]');
  });

  it('shares the summary only where there is something to compare with', async () => {
    await render();
    expect(m.shareDaily).not.toHaveBeenCalled();
    m.supported = true;
    await render();
    expect(m.shareDaily).toHaveBeenCalledExactlyOnceWith(m.api, 'u1');
  });

  it('stops with signing out', async () => {
    await render();
    await act(async () => root.render(null));
    recordPlaytime('u1', 'film', 'video', 60, 60);
    await pass(10 * 60_000);
    expect(post).not.toHaveBeenCalled();
  });
});
