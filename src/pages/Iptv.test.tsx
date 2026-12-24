import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Sidebar } from '@/components/layout/Sidebar';
import { SearchBox } from '@/components/layout/SearchBox';
import { button, buttons, click, field, fill, press } from '@/test/dom';
import { renderPage, type FakeServer } from '@/test/renderPage';
import { act } from 'react';
import AdminRoutes from './admin/AdminRoutes';
import IptvPage from './Iptv';
import IptvWatch from './iptv/IptvWatch';
import { channelId } from '@/iptv/playlist';
import { setIptvRelay } from '@/iptv/relayPref';

const LISTS: Record<string, string> = {
  one: `#EXTM3U
#EXTINF:-1 tvg-id="News.us" group-title="News",Zebra News
https://a.example/news.m3u8
#EXTINF:-1 tvg-id="Cine.es" group-title="Movies",Cine Uno
https://a.example/cine.m3u8`,
  two: `#EXTM3U
#EXTINF:-1 tvg-id="Aqua.es" group-title="Movies",Aqua Films
http://b.example/aqua.m3u8`,
};
let settings: { enabled: boolean; allowRelay: boolean; sources: Record<string, unknown>[] };
let sent: unknown[];

const server: FakeServer = (path, init) => {
  if (path === '/Users/Me') return { Id: 'user-1', Name: 'demo', Policy: { IsAdministrator: true }, Configuration: {} };
  if (path === '/jellyfied-api/iptv/settings') {
    if (init?.method === 'PUT') {
      settings = JSON.parse(String(init.body)) as typeof settings;
      sent.push(settings);
    }
    return settings;
  }
  if (path === '/jellyfied-api/iptv/open') return { url: '/jellyfied-api/iptv/relay?signed' };
  if (path.startsWith('/jellyfied-api/')) return undefined;
  return { Items: [], TotalRecordCount: 0 };
};
const respond = (url: URL) => {
  const id = /\/iptv\/playlist\/(.*)/.exec(url.pathname)?.[1];
  return id && LISTS[id] ? new Response(LISTS[id]) : undefined;
};
const source = (id: string, name: string) => ({
  id,
  name,
  url: `https://${id}.example/list.m3u`,
  guideUrl: '',
  enabled: true,
  local: false,
});
const names = () =>
  [...document.querySelectorAll('[data-testid="iptv-channels"] a')].map((a) => a.querySelector('.font-medium')?.textContent);

beforeEach(() => {
  localStorage.clear();
  setIptvRelay(false);
  sent = [];
  settings = { enabled: true, allowRelay: true, sources: [source('one', 'First'), source('two', 'Second')] };
  // The guide is read in a worker, which jsdom doesn't have.
  vi.stubGlobal(
    'Worker',
    class {
      postMessage() {}
      terminate() {}
    },
  );
  // Nor does it have text tracks one can listen to.
  vi.spyOn(HTMLMediaElement.prototype, 'textTracks', 'get').mockImplementation(
    () => Object.assign(new EventTarget(), { length: 0 }) as unknown as TextTrackList,
  );
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('the IPTV page', () => {
  it('shows the channels of all sources in one list, and searches and filters them', async () => {
    const page = await renderPage(<IptvPage />, { path: '/iptv', server, respond });
    expect(names()).toEqual(['Aqua Films', 'Cine Uno', 'Zebra News']);
    await fill(field('Search channels'), 'cine');
    await page.settle();
    expect(names()).toEqual(['Cine Uno']);
    await fill(field('Search channels'), '');
    await fill(field<HTMLSelectElement>('Category'), 'News');
    await page.settle();
    expect(names()).toEqual(['Zebra News']);
    expect(page.crashes).toEqual([]);
    page.unmount();
  });

  it('reads another guide right away when its address is changed', async () => {
    const read: string[] = [];
    vi.stubGlobal(
      'Worker',
      class {
        onmessage?: (e: { data: object }) => void;
        postMessage({ url }: { url: string }) {
          read.push(url.split('/').at(-1)!);
          queueMicrotask(() => this.onmessage?.({ data: { guide: new Map() } }));
        }
        terminate() {}
      },
    );
    const page = await renderPage(<IptvPage />, { path: '/iptv', server, respond });
    expect(read.toSorted()).toEqual(['one', 'two']);
    settings = {
      ...settings,
      sources: settings.sources.map((s) => (s.id === 'two' ? { ...s, guideUrl: 'https://guide.example/x.xml' } : s)),
    };
    await act(async () => void (await page.client.invalidateQueries({ queryKey: ['iptv', 'settings'] })));
    await page.settle();
    expect(read.slice(2)).toEqual(['two']);
    page.unmount();
  });

  it('keeps the other channels when a source fails, and says which one did', async () => {
    settings.sources.push(source('gone', 'Broken'));
    const page = await renderPage(<IptvPage />, { path: '/iptv', server, respond });
    // A failed source is tried once more first.
    await act(async () => new Promise((r) => setTimeout(r, 1100)));
    await page.settle();
    expect(names()).toHaveLength(3);
    expect(page.text()).toContain('Broken');
    page.unmount();
  });

  it('says so when it is switched off', async () => {
    settings.enabled = false;
    const page = await renderPage(<IptvPage />, { path: '/iptv', server, respond });
    expect(page.text()).toContain('IPTV is switched off');
    page.unmount();
  });
});

describe('finding IPTV', () => {
  it('is in the sidebar only while it is on', async () => {
    let page = await renderPage(<Sidebar collapsed={false} />, { server, respond });
    expect(buttons('IPTV')).toHaveLength(1);
    page.unmount();
    settings.enabled = false;
    page = await renderPage(<Sidebar collapsed={false} />, { server, respond });
    expect(buttons('IPTV')).toHaveLength(0);
    page.unmount();
  });

  it('works from the search box too', async () => {
    const page = await renderPage(<SearchBox />, { server, respond });
    act(() => field('Search').focus());
    await fill(field('Search'), 'zebra');
    await act(async () => new Promise((r) => setTimeout(r, 270)));
    await page.settle();
    expect(page.text()).toContain('Zebra News');
    page.unmount();
  });
});

describe('watching a channel', () => {
  const watch = (url: string) =>
    renderPage(<IptvWatch />, { path: `/iptv/watch/${channelId(url)}?category=Movies`, route: '/iptv/watch/:id', server, respond });
  const opened = (page: Awaited<ReturnType<typeof watch>>) => page.requests.filter((r) => r.path === '/jellyfied-api/iptv/open');

  // jsdom has no Media Source Extensions, so the address goes straight to the video element.
  it('goes straight to the broadcaster, and to the next channel of the list it came from', async () => {
    const page = await watch('http://b.example/aqua.m3u8');
    const src = () => page.container.querySelector('video')!.getAttribute('src');
    expect(src()).toBe('http://b.example/aqua.m3u8');
    expect(opened(page)).toHaveLength(0);
    press('n', document.body);
    await page.settle();
    expect(page.text()).toContain('Cine Uno');
    expect(src()).toBe('https://a.example/cine.m3u8');
    // News isn't in the category: round again.
    await click(button('Next channel'));
    await page.settle();
    expect(page.text()).toContain('Aqua Films');
    page.unmount();
  });

  it('offers the server when a channel fails, for that channel only', async () => {
    const page = await watch('https://a.example/cine.m3u8');
    await act(async () => void page.container.querySelector('video')!.dispatchEvent(new Event('error')));
    expect(page.container.querySelector('[role="alert"]')?.textContent).toContain('can’t be played');
    await click(button('Try through the server'));
    await page.settle();
    expect(opened(page).map((r) => r.body)).toEqual([{ source: 'one', url: 'https://a.example/cine.m3u8' }]);
    expect(page.container.querySelector('video')!.src).toContain('/jellyfied-api/iptv/relay?signed');
    press('n', document.body);
    await page.settle();
    expect(opened(page)).toHaveLength(1);
    page.unmount();
  });

  it('always goes through the server for who chose that, unless it is not allowed', async () => {
    setIptvRelay(true);
    let page = await watch('https://a.example/cine.m3u8');
    expect(opened(page)).toHaveLength(1);
    page.unmount();
    settings.allowRelay = false;
    page = await watch('https://a.example/cine.m3u8');
    expect(opened(page)).toHaveLength(0);
    page.unmount();
  });
});

describe('the IPTV settings', () => {
  it('add a source and save it with the others', async () => {
    settings.sources = [source('one', 'First')];
    const page = await renderPage(<AdminRoutes />, { path: '/admin/iptv', route: '/admin/*', server, respond });
    expect(page.text()).toContain('2 channels');
    await click(button('Add source'));
    const added = page.container.querySelectorAll('[data-testid="iptv-source"]')[1];
    await fill(field('Name', added), 'Mine');
    await fill(field('Channel list address (M3U)', added), 'https://mine.example/list.m3u');
    await click(button('Save changes'));
    await page.settle();
    expect(sent).toHaveLength(1);
    expect(settings.sources.map((s) => [s.name, s.url])).toEqual([
      ['First', 'https://one.example/list.m3u'],
      ['Mine', 'https://mine.example/list.m3u'],
    ]);
    page.unmount();
  });

  it('explain what is missing without the container', async () => {
    const page = await renderPage(<AdminRoutes />, {
      path: '/admin/iptv',
      route: '/admin/*',
      server: (path, init, url) => (path.startsWith('/jellyfied-api/') ? undefined : server(path, init, url)),
    });
    expect(page.text()).toContain('JELLYFIN_URL');
    page.unmount();
  });
});
