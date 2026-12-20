import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error -- plain JavaScript for nginx, without type declarations
import iptv from './iptv.js';

const sign = (text: string) => createHmac('sha256', 'key').update(text).digest('base64url').slice(0, 32);
const NOW = 1_800_000_000_000;
const LIST = `#EXTM3U x-tvg-url="https://guide.example/g.xml.gz"
#EXTINF:-1 tvg-id="One.us",One
https://one.example/live.m3u8
#EXTINF:-1 http-user-agent="Agent 1",Two
#EXTVLCOPT:http-referrer=https://two.example/
https://two.example/live.m3u8?a=1
#EXTINF:-1,Router
http://192.168.1.1/admin
`;

let saved: Map<string, string>;
const store = { get: (k: string) => saved.get(k), set: (k: string, v: string) => void saved.set(k, v) };
const USERS: Record<string, unknown> = {
  admin: { Id: 'a', Policy: { IsAdministrator: true } },
  viewer: { Id: 'v', Policy: { EnableLiveTvAccess: true } },
  kid: { Id: 'k', Policy: { EnableLiveTvAccess: false } },
};
const as = (user: string, method: string, path: string, body?: unknown, list: string | null = LIST) =>
  iptv.handle({
    store,
    method,
    path,
    body,
    now: NOW,
    sign,
    fetchList: async () => list,
    jellyfin: { me: async () => USERS[user] ?? null },
  });
const source = { id: 'source1', name: 'Mine', url: 'https://lists.example/secret/list.m3u', guideUrl: '', enabled: true, local: false };
const save = (change = {}, sourceChange = {}) =>
  as('admin', 'PUT', 'settings', { enabled: true, allowRelay: true, sources: [{ ...source, ...sourceChange }], ...change });
const args = (url: string) => Object.fromEntries(new URL(url, 'http://x/').searchParams);

beforeEach(() => void (saved = new Map()));

describe('settings', () => {
  it('start out switched off and without any source', async () => {
    expect((await as('admin', 'GET', 'settings')).body).toEqual({ enabled: false, allowRelay: true, sources: [] });
  });

  it('are changed by administrators only, and viewers do not see the addresses', async () => {
    expect((await as('viewer', 'PUT', 'settings', { sources: [] })).status).toBe(403);
    expect((await save()).status).toBe(200);
    expect((await as('viewer', 'GET', 'settings')).body).toEqual({
      enabled: true,
      allowRelay: true,
      sources: [{ id: 'source1', name: 'Mine', enabled: true }],
    });
  });

  it('look switched off to someone without access to Live TV, who gets no channels either', async () => {
    await save();
    expect((await as('kid', 'GET', 'settings')).body).toMatchObject({ enabled: false, sources: [] });
    expect((await as('kid', 'GET', 'playlist/source1')).status).toBe(403);
    expect((await as('nobody', 'GET', 'playlist/source1')).status).toBe(401);
  });

  it.each(['ftp://x/y', 'javascript:alert(1)', 'https://user:pw@host/x', ''])('refuse the address %j', async (url) => {
    expect((await save({}, { url })).body.code).toBe('badUrl');
  });
});

describe('channel lists and guides', () => {
  it('are there for a source that is in use, and for administrators also before that', async () => {
    await save({ enabled: false });
    expect((await as('viewer', 'GET', 'playlist/source1')).status).toBe(404);
    expect((await as('admin', 'GET', 'playlist/source1')).text).toBe(LIST);
    await save();
    expect((await as('viewer', 'GET', 'playlist/source1')).text).toBe(LIST);
    expect((await as('viewer', 'GET', 'playlist/source1', null, '<html>')).body.code).toBe('notAPlaylist');
  });

  it('take the guide from the settings, or else from the list', async () => {
    await save();
    expect(await as('viewer', 'GET', 'guide/source1')).toEqual({ guide: 'https://guide.example/g.xml.gz', local: false });
    await save({}, { guideUrl: 'https://mine.example/epg' });
    expect(await as('viewer', 'GET', 'guide/source1')).toEqual({ guide: 'https://mine.example/epg', local: true });
  });
});

describe('the relay', () => {
  const open = (url: string) => as('viewer', 'POST', 'open', { source: 'source1', url });
  const relay = (url: string, now = NOW) => iptv.relay({ store, args: args(url), now, sign });

  it('opens a channel of a source, with the headers its list asks for', async () => {
    await save();
    const { body } = await open('https://two.example/live.m3u8?a=1');
    expect(relay(body.url).target).toMatchObject({
      kind: 'm',
      url: 'https://two.example/live.m3u8?a=1',
      headers: { ua: 'Agent 1', ref: 'https://two.example/' },
    });
  });

  it('opens nothing that is not in a source, not even part of an address', async () => {
    await save();
    expect((await open('https://elsewhere.example/')).body.code).toBe('noChannel');
    expect((await open('https://one.example/live')).body.code).toBe('noChannel');
    expect((await open('')).body.code).toBe('noChannel');
  });

  it('stays off private networks, unless the source is on one', async () => {
    await save();
    expect((await open('http://192.168.1.1/admin')).body.code).toBe('privateAddress');
    await save({}, { local: true });
    expect((await open('http://192.168.1.1/admin')).status).toBe(200);
  });

  it('refuses addresses that were changed, are too old, or come while it is switched off', async () => {
    await save();
    const { url } = (await open('https://one.example/live.m3u8')).body;
    expect(relay(url).target).toBeTruthy();
    expect(relay(url.replace('&l=', '&l=1')).body.code).toBe('badLink');
    expect(relay(url.replace('k=m', 'k=d')).body.code).toBe('badLink');
    expect(relay(url, NOW + 25 * 3600_000).body.code).toBe('badLink');
    await save({ allowRelay: false });
    expect(relay(url).body.code).toBe('relayOff');
    expect((await open('https://one.example/live.m3u8')).body.code).toBe('relayOff');
  });
});

describe('rewriting a playlist', () => {
  const target = { exp: NOW / 1000 + 60, local: false, headers: { ua: 'A', ref: '' } };
  const rewrite = (text: string) =>
    iptv.rewrite(text, 'https://cdn.example/a/b/list.m3u8?x=1', target, sign).trim().split('\n') as string[];
  const opened = (link: string) => iptv.openLink(args(link), sign, NOW);
  const uri = (line: string) => /URI="([^"]*)"/.exec(line)![1];

  it('signs the qualities and tracks of a master playlist as playlists', () => {
    const lines = rewrite(
      '#EXTM3U\n#EXT-X-MEDIA:TYPE=SUBTITLES,NAME="Français",URI="../subs.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=1\n/hd.m3u8\n#EXT-X-CONTENT-STEERING:SERVER-URI="x"',
    );
    expect(lines).toHaveLength(4);
    expect(lines[1]).toContain('NAME="Français"');
    expect(opened(uri(lines[1]))).toMatchObject({ kind: 'm', url: 'https://cdn.example/a/subs.m3u8', headers: { ua: 'A' } });
    expect(opened(lines[3])).toMatchObject({ kind: 'm', url: 'https://cdn.example/hd.m3u8' });
  });

  it('signs parts and keys as data, the same way each time', () => {
    const text =
      '#EXTM3U\n#EXT-X-SERVER-CONTROL:CAN-BLOCK-RELOAD=YES,PART-HOLD-BACK=1\n#EXT-X-KEY:METHOD=AES-128,URI="k.bin"\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://drm"\n#EXTINF:4,\nseg 1.ts?t=2';
    const lines = rewrite(text);
    expect(lines[1]).toBe('#EXT-X-SERVER-CONTROL:PART-HOLD-BACK=1');
    expect(opened(uri(lines[2]))).toMatchObject({ kind: 'd', url: 'https://cdn.example/a/b/k.bin' });
    expect(uri(lines[3])).toBe('skd://drm');
    expect(opened(lines[5])).toMatchObject({ kind: 'd', url: 'https://cdn.example/a/b/seg%201.ts?t=2' });
    expect(rewrite(text)).toEqual(lines);
  });

  it('leaves no way to a private address', () => {
    const lines = rewrite('#EXTM3U\n#EXTINF:4,\nhttp://127.0.0.1/x\n#EXTINF:4,\nhttp://10.0.0.1/x');
    expect(lines.filter((l) => l[0] !== '#')).toEqual(['relay?blocked', 'relay?blocked']);
  });
});

describe('addresses', () => {
  it.each([
    ['https://h.example/a/b.m3u8', '../c.ts', 'https://h.example/c.ts'],
    ['https://h.example/a/b.m3u8?q=/x/', 'c.ts', 'https://h.example/a/c.ts'],
    ['https://h.example', 'c.ts', 'https://h.example/c.ts'],
    ['https://h.example/a/b', '//o.example/c', 'https://o.example/c'],
    ['https://h.example/a/b', '?z=1', 'https://h.example/a/b?z=1'],
    ['https://h.example/a/b', 'file:///etc/passwd', null],
  ])('from %s, %s is %s', (base, ref, result) => expect(iptv.resolveUrl(base, ref)).toBe(result));

  it('knows public from private ones, also after a name was looked up', () => {
    for (const host of [
      '127.0.0.1',
      '10.1.2.3',
      '172.20.0.1',
      '192.168.0.1',
      '169.254.169.254',
      '100.64.0.1',
      '[::1]',
      '[fd00::1]',
      'localhost',
      '0.0.0.0',
    ])
      expect(iptv.hostAllowed(`http://${host}/`, false), host).toBe(false);
    for (const host of ['127.0.0.1', '169.254.169.254', '[::1]', 'localhost'])
      expect(iptv.hostAllowed(`http://${host}/`, true), host).toBe(false);
    expect(iptv.hostAllowed('http://192.168.0.1:81/', true)).toBe(true);
    expect(iptv.hostAllowed('https://example.com/', false)).toBe(true);
    expect(iptv.upstreamAllowed('93.184.216.34:443', false)).toBe(true);
    expect(iptv.upstreamAllowed('93.184.216.34:443, 172.17.0.1:80', false)).toBe(false);
    expect(iptv.upstreamAllowed('', false)).toBe(true);
  });
});
