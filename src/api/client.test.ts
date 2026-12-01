import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, buildQuery, JellyfinApi } from './client';

afterEach(() => vi.unstubAllGlobals());

const respond = (status: number, body = '', statusText = '') =>
  vi.fn(async () => new Response(status === 204 ? null : body, { status, statusText }));

describe('buildQuery', () => {
  it('leaves out empty values and joins lists', () => {
    expect(buildQuery({ a: 1, b: undefined, c: null, d: '', e: ['x', 'y'], f: [], g: false })).toBe('?a=1&e=x%2Cy&g=false');
    expect(buildQuery({})).toBe('');
    expect(buildQuery()).toBe('');
  });
});

describe('JellyfinApi', () => {
  it('builds URLs under the server address, with or without a trailing slash', () => {
    const api = new JellyfinApi('/jellyfin/', 'tok', 'user');
    expect(api.url('Items')).toBe('/jellyfin/Items');
    expect(api.url('/Items', { limit: 5 })).toBe('/jellyfin/Items?limit=5');
  });

  it('only puts the token in the URL when asked to (media elements)', () => {
    const api = new JellyfinApi('http://host:8096', 'tok');
    expect(api.url('/Videos/1/stream', { static: true })).not.toContain('tok');
    expect(api.url('/Videos/1/stream', { static: true }, true)).toBe('http://host:8096/Videos/1/stream?static=true&ApiKey=tok');
  });

  it('identifies itself and sends the token in the Authorization header', () => {
    const header = new JellyfinApi('', 'tok').authorizationHeader();
    expect(header).toMatch(/^MediaBrowser Client="Jellyfied", Device="[^"]*", DeviceId="[^"]+", Version="[^"]+", Token="tok"$/);
    expect(new JellyfinApi('').authorizationHeader()).not.toContain('Token=');
  });

  it('parses JSON and treats an empty answer as nothing', async () => {
    const api = new JellyfinApi('/jellyfin', 'tok');
    vi.stubGlobal('fetch', respond(200, '{"Name":"x"}'));
    await expect(api.get('/Items/1')).resolves.toEqual({ Name: 'x' });
    vi.stubGlobal('fetch', respond(204));
    await expect(api.post('/Sessions/Logout')).resolves.toBeUndefined();
  });

  it('sends JSON bodies and the query string', async () => {
    const fetchMock = respond(200, '{}');
    vi.stubGlobal('fetch', fetchMock);
    await new JellyfinApi('/jellyfin', 'tok').post('/Users/Configuration', { a: 1 }, { userId: 'u' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/jellyfin/Users/Configuration?userId=u');
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"a":1}');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });

  it('signs the user out when the session is rejected', async () => {
    const api = new JellyfinApi('/jellyfin', 'tok');
    api.onUnauthorized = vi.fn();
    vi.stubGlobal('fetch', respond(401));
    await expect(api.get('/Users/Me')).rejects.toMatchObject({
      status: 401,
      message: 'Your session has expired or the credentials are invalid.',
    });
    expect(api.onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('does not sign anyone out for a failed login', async () => {
    const api = new JellyfinApi('/jellyfin');
    api.onUnauthorized = vi.fn();
    vi.stubGlobal('fetch', respond(401));
    await expect(api.post('/Users/AuthenticateByName', {})).rejects.toBeInstanceOf(ApiError);
    expect(api.onUnauthorized).not.toHaveBeenCalled();
  });

  it('uses the server’s own error message when there is one', async () => {
    vi.stubGlobal('fetch', respond(400, '{"title":"Name is required"}'));
    await expect(new JellyfinApi('', 'tok').post('/Collections')).rejects.toMatchObject({ status: 400, message: 'Name is required' });
  });

  it.each([
    ['plain text', 'Disk is full', 'Disk is full'],
    ['a JSON text', '"Disk is full"', 'Disk is full'],
    ['details', '{"detail":"Disk is full"}', 'Disk is full'],
    ['an older form', '{"Message":"Disk is full"}', 'Disk is full'],
    ['nothing useful', '{"odd":1}', 'Server Error'],
    ['null', 'null', 'Server Error'],
    ['nothing', '', 'Server Error'],
    ['a whole page', `<html>${'x'.repeat(400)}</html>`, 'Server Error'],
  ])('reports an error with %s in it', async (_what, body, message) => {
    vi.stubGlobal('fetch', respond(500, body, 'Server Error'));
    await expect(new JellyfinApi('', 'tok').get('/x')).rejects.toMatchObject({ status: 500, message });
  });

  it('always has something to say about an error', async () => {
    vi.stubGlobal('fetch', respond(502));
    await expect(new JellyfinApi('', 'tok').get('/x')).rejects.toMatchObject({ message: expect.stringContaining('502') });
    vi.stubGlobal('fetch', respond(403, '{"title":"Forbidden"}'));
    await expect(new JellyfinApi('', 'tok').get('/x')).rejects.toMatchObject({ message: expect.stringContaining('permission') });
  });

  it('lets a request that was called off fail as that', async () => {
    const aborted = new DOMException('called off', 'AbortError');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(aborted));
    await expect(new JellyfinApi('', 'tok').get('/x')).rejects.toBe(aborted);
  });

  it('asks for text as text, and gives way where nobody waits', async () => {
    const fetchMock = respond(200, '{"not":"parsed"}');
    vi.stubGlobal('fetch', fetchMock);
    const api = new JellyfinApi('', 'tok');
    const init = () => (fetchMock.mock.calls.at(-1) as unknown as [string, RequestInit])[1];
    await expect(api.request('GET', '/log', { responseType: 'text' })).resolves.toBe('{"not":"parsed"}');
    expect((init().headers as Record<string, string>).Accept).toContain('text/plain');
    expect(init().priority).toBe('high');
    await api.getInBackground('/x');
    expect((init().headers as Record<string, string>).Accept).toBe('application/json');
    expect(init().priority).toBe('low');
  });

  it('builds image addresses, without the token', () => {
    const api = new JellyfinApi('/jf', 'tok');
    expect(api.imageUrl('i')).toBe('/jf/Items/i/Images/Primary?quality=90');
    expect(api.imageUrl('i', 'Backdrop', { index: 0, tag: 'a', maxWidth: 300, quality: 50 })).toBe(
      '/jf/Items/i/Images/Backdrop/0?tag=a&maxWidth=300&quality=50',
    );
    expect(api.userImageUrl('u', null)).toBe('/jf/UserImage?userId=u&maxWidth=160&quality=90');
    expect(api.userImageUrl('u', 't1', 64)).toBe('/jf/UserImage?userId=u&tag=t1&maxWidth=64&quality=90');
  });

  it('reports an unreachable server as status 0', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))),
    );
    await expect(new JellyfinApi('', 'tok').get('/System/Info')).rejects.toMatchObject({ status: 0 });
  });
});
