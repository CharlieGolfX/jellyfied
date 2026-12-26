// Starts the Jellyfied image against a stand-in Jellyfin server and checks what it serves:
// the site, its headers, the reverse proxy (including a WebSocket), and serving under a base path.
//
//   node docker/test-container.mjs [image]      (default image: jellyfied:ci)
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import http from 'node:http';

const image = process.argv[2] ?? 'jellyfied:ci';
const PORT = 18097;
const origin = `http://localhost:${PORT}`;
let failures = 0;

function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${ok || !detail ? '' : `\n        ${detail}`}`);
}

// ---- The stand-in server: answers every request with what it was asked, and accepts WebSockets.
// With the token "member", it is a user who is in every SyncPlay group, for the picker.
const MEMBER = { Id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', Name: 'tester' };
// With the token "admin", an administrator.
const ADMIN = { Id: 'cccccccccccccccccccccccccccccccc', Name: 'boss', Policy: { IsAdministrator: true } };
// For IPTV, also a channel list, a guide and a broadcaster, under /tv/.
const HOST = { tv: '' };
const tvRequests = [];
function broadcaster(req, res) {
  tvRequests.push({ url: req.url, headers: req.headers });
  const base = `http://${HOST.tv}/tv`;
  const reply = (type, body, headers = {}) => res.writeHead(200, { 'Content-Type': type, ...headers }).end(body);
  switch (req.url) {
    case '/tv/list.m3u':
      return reply(
        'audio/x-mpegurl',
        `#EXTM3U x-tvg-url="${base}/guide.xml"\n#EXTINF:-1 http-user-agent="Set Top",One\n${base}/one\n#EXTINF:-1,Page\n${base}/page\n#EXTINF:-1,Endless\n${base}/endless\n`,
      );
    case '/tv/guide.xml':
      return reply('text/xml', '<tv></tv>');
    case '/tv/one':
      return res.writeHead(302, { Location: 'deep/one.m3u8' }).end();
    case '/tv/deep/one.m3u8':
      return reply('application/vnd.apple.mpegurl', '#EXTM3U\n#EXTINF:4,\npart.ts\n');
    case '/tv/deep/part.ts':
      return reply('video/mp2t', 'PARTPART', { 'X-Accel-Redirect': '/_jellyfied_jellyfin/Users/Me', 'Set-Cookie': 'a=b' });
    case '/tv/page':
      return reply('text/html', '<script>alert(1)</script>', { 'Set-Cookie': 'a=b' });
    case '/tv/endless': {
      res.writeHead(200, { 'Content-Type': 'video/mp2t' });
      const timer = setInterval(() => res.write(Buffer.alloc(200_000, 71)), 20);
      return req.on('close', () => clearInterval(timer));
    }
    default:
      return res.writeHead(404).end();
  }
}
// The connections the requests came in on, and how often to hang up on /Unsteady before answering.
const connections = new Set();
let hangUps = 0;
const upstream = http.createServer((req, res) => {
  if (req.url.startsWith('/tv/')) return broadcaster(req, res);
  connections.add(req.socket);
  if (req.url === '/Unsteady' && hangUps-- > 0) return req.socket.destroy();
  res.writeHead(200, { 'Content-Type': 'application/json' });
  if ((req.headers.authorization ?? '').includes('Token="admin"') && req.url === '/Users/Me') return res.end(JSON.stringify(ADMIN));
  if ((req.headers.authorization ?? '').includes('Token="member"')) {
    if (req.url === '/Users/Me') return res.end(JSON.stringify(MEMBER));
    if (req.url.startsWith('/SyncPlay/')) return res.end(JSON.stringify({ Participants: [MEMBER.Name] }));
  }
  res.end(JSON.stringify({ url: req.url, host: req.headers.host, forwardedFor: req.headers['x-forwarded-for'] ?? null }));
});
upstream.on('upgrade', (req, socket) => {
  const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  // One unmasked text frame carrying the path that reached the server.
  const text = Buffer.from(req.url);
  socket.write(Buffer.concat([Buffer.from([0x81, text.length]), text]));
  // Hang up afterwards: nginx writes its log line for a WebSocket when the connection ends.
  setTimeout(() => socket.end(), 200);
});
await new Promise((resolve) => upstream.listen(0, '0.0.0.0', resolve));
const upstreamPort = upstream.address().port;

const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim();

async function withContainer(env, run, hosts = []) {
  const name = `jellyfied-test-${process.pid}`;
  spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
  docker(
    'run',
    '-d',
    '--name',
    name,
    '-p',
    `${PORT}:80`,
    '--add-host',
    'host.docker.internal:host-gateway',
    ...hosts.flatMap((host) => ['--add-host', host]),
    ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
    image,
  );
  try {
    let up = false;
    for (let i = 0; i < 40 && !up; i++) {
      up = await fetch(`${origin}/healthz`).then(
        (r) => r.ok,
        () => false,
      );
      if (!up) await new Promise((r) => setTimeout(r, 500));
    }
    check('the container starts and answers its health check', up);
    if (up) await run(name);
    if (failures) console.log(spawnSync('docker', ['logs', name], { encoding: 'utf8' }).stdout.split('\n').slice(-30).join('\n'));
  } finally {
    spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
  }
}

const text = (path, init) => fetch(origin + path, init).then((r) => r.text());

function webSocketPath(path) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://localhost:${PORT}${path}`);
    const timer = setTimeout(() => resolve(null), 5000);
    ws.addEventListener('message', (e) => {
      clearTimeout(timer);
      resolve(String(e.data));
      ws.close();
    });
    ws.addEventListener('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
  });
}

console.log(`\n${image}: at the root, proxying a server that lives under /base`);
await withContainer({ JELLYFIN_URL: `http://host.docker.internal:${upstreamPort}/base` }, async (name) => {
  check('nginx does not run as root', docker('exec', name, 'id', '-u') !== '0');

  const home = await fetch(`${origin}/`);
  const page = await home.text();
  check('serves the app', page.includes('<div id="root">') && page.includes('<base href="/"'));
  const csp = home.headers.get('content-security-policy') ?? '';
  check(
    'sends a Content-Security-Policy without inline styles or scripts',
    csp.includes("script-src 'self'") && !/style-src[^;]*unsafe-inline/.test(csp),
    csp,
  );
  check(
    'keeps API calls and media to its own address when it proxies a locked server',
    /connect-src 'self'[^;*]*;/.test(csp) && /media-src 'self'[^;*]*;/.test(csp),
    csp,
  );
  check(
    'forbids framing and type sniffing',
    home.headers.get('x-frame-options') === 'DENY' && home.headers.get('x-content-type-options') === 'nosniff',
  );
  check('client-side routes get the app too', (await text('/library/some-id')).includes('<div id="root">'));
  check('config.js points the browser at the proxy', (await text('/config.js')).includes('serverUrl: "/jellyfin"'));

  const asset = /assets\/index-[\w-]+\.js/.exec(page)?.[0];
  const js = await fetch(`${origin}/${asset}`, { headers: { 'Accept-Encoding': 'gzip' } });
  check(
    'build assets are cached forever and sent precompressed',
    (js.headers.get('cache-control') ?? '').includes('immutable') && js.headers.get('content-encoding') === 'gzip',
  );
  check('the precompressed file is in the image', docker('exec', name, 'sh', '-c', `ls /usr/share/nginx/html/${asset}.gz`).endsWith('.gz'));
  check('a missing asset is a 404, not the app', (await fetch(`${origin}/assets/nope.js`)).status === 404);

  const proxied = await fetch(`${origin}/jellyfin/System/Info/Public?x=1`).then(
    (r) => r.json(),
    () => null,
  );
  check('the proxy forwards to the server, under its base path', proxied?.url === '/base/System/Info/Public?x=1', JSON.stringify(proxied));
  check('the proxy passes the client address on', Boolean(proxied?.forwardedFor));
  // The SyncPlay picker (njs) asks the server who is calling; this server knows nobody.
  const picker = await fetch(`${origin}/jellyfied-api/syncplay/aaaaaaaabbbbccccddddeeeeeeeeeeee`, {
    headers: { Authorization: 'MediaBrowser Token="t"' },
  });
  check(
    'the SyncPlay picker runs, and turns away a caller the server does not know',
    picker.status === 401 && (await picker.json()).code === 'notSignedIn',
  );
  const burst = await Promise.all(
    Array.from({ length: 80 }, () => fetch(`${origin}/jellyfied-api/syncplay/aaaaaaaabbbbccccddddeeeeeeeeeeee`).then((r) => r.status)),
  );
  check('the SyncPlay picker turns away a flood of requests from one address', burst.includes(429), burst.join(' '));
  const forwardedFor = (header) =>
    fetch(`${origin}/jellyfin/Users/Me`, { headers: { 'X-Forwarded-For': header } }).then(
      (r) => r.json().then((j) => j.forwardedFor),
      () => null,
    );
  const viaTunnel = await forwardedFor('203.0.113.7');
  check("behind a proxy, the server is told the visitor's address, not the proxy's", viaTunnel === '203.0.113.7', viaTunnel);
  const viaTwo = await forwardedFor('198.51.100.4, 203.0.113.7, 10.0.0.3');
  check('an address the visitor made up is not believed', viaTwo === '203.0.113.7', viaTwo);
  const encoded = await fetch(`${origin}/jellyfin/Items/a%20b%2Fc`).then(
    (r) => r.json(),
    () => null,
  );
  check('encoded characters in a path reach the server unchanged', encoded?.url === '/base/Items/a%20b%2Fc', JSON.stringify(encoded));
  check(
    'WebSockets go through the proxy',
    (await webSocketPath('/jellyfin/socket?ApiKey=secret-token&deviceId=d')) === '/base/socket?ApiKey=secret-token&deviceId=d',
  );

  // The line for a WebSocket is written when it closes.
  await new Promise((r) => setTimeout(r, 1500));
  const logs = spawnSync('docker', ['logs', name], { encoding: 'utf8' });
  const log = logs.stdout + logs.stderr;
  check('access tokens are kept out of the access log', log.includes('ApiKey=***') && !log.includes('secret-token'));
});

console.log(`\n${image}: the connections to the server`);
let gatewayAddress = '';
await withContainer({ JELLYFIN_URL: `http://host.docker.internal:${upstreamPort}` }, async (name) => {
  gatewayAddress = docker('exec', name, 'sh', '-c', "awk '/host.docker.internal/ && $1 !~ /:/ { print $1; exit }' /etc/hosts");
  // One connection to nginx, so that one of its workers gets all requests: each keeps its own.
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  const get = (path) =>
    new Promise((resolve) => {
      http.get(`${origin}${path}`, { agent }, (res) => res.resume().on('end', () => resolve(res.statusCode))).on('error', () => resolve(0));
    });
  connections.clear();
  for (let i = 0; i < 10; i++) await get('/jellyfin/System/Info/Public');
  check('requests share a connection to the server', connections.size === 1, `10 requests used ${connections.size} connections`);
  hangUps = 2;
  const unsteady = await get('/jellyfin/Unsteady');
  check('a request is tried again when its connection breaks', unsteady === 200, `status ${unsteady}`);
  agent.destroy();
});
// 192.0.2.1 is reserved for documentation: nothing answers there, not even to refuse.
await withContainer(
  { JELLYFIN_URL: `http://jellyfin.test:${upstreamPort}` },
  async () => {
    const started = Date.now();
    const statuses = await Promise.all(
      Array.from({ length: 4 }, () =>
        fetch(`${origin}/jellyfin/System/Info/Public`, { signal: AbortSignal.timeout(15_000) }).then(
          (r) => r.status,
          () => 'no answer',
        ),
      ),
    );
    check(
      'a connection that hangs is given up on within seconds',
      statuses.every((s) => s === 200),
      `${statuses.join(' ')} after ${Date.now() - started} ms`,
    );
  },
  ['jellyfin.test:192.0.2.1', `jellyfin.test:${gatewayAddress}`],
);

console.log(`\n${image}: keeping the SyncPlay picker's state and the stats summaries`);
await withContainer({ JELLYFIN_URL: `http://host.docker.internal:${upstreamPort}` }, async (name) => {
  const group = `${origin}/jellyfied-api/syncplay/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb`;
  const headers = { Authorization: 'MediaBrowser Token="member"', 'Content-Type': 'application/json' };
  const claimed = await fetch(group, { method: 'POST', headers, body: JSON.stringify({ action: 'claim' }) }).then((r) => r.json());
  const stats = `${origin}/jellyfied-api/stats`;
  const shared = await fetch(stats, {
    method: 'POST',
    headers,
    body: JSON.stringify({ summaries: { '30d': { video: 3600, genres: { Drama: 3600 } } } }),
  }).then((r) => r.json());
  check(
    'Your stats comparisons take a summary',
    shared.joined === true && shared.enough === false && shared.participants === 1,
    JSON.stringify(shared),
  );
  check(
    'and turn away callers the server does not know',
    (await fetch(stats, { headers: { Authorization: 'MediaBrowser Token="t"' } })).status === 401,
  );
  check('the picker takes a request from a member', claimed.claimed === true, JSON.stringify(claimed));
  const settings = `${origin}/jellyfied-api/stats/settings`;
  const admin = { Authorization: 'MediaBrowser Token="admin"', 'Content-Type': 'application/json' };
  const library = 'dddddddddddddddddddddddddddddddd';
  const notAdmin = await fetch(settings, { method: 'PUT', headers, body: JSON.stringify({ excludedLibraries: [library] }) });
  check('only an administrator can leave libraries out of the stats', notAdmin.status === 403, String(notAdmin.status));
  const saved = await fetch(settings, { method: 'PUT', headers: admin, body: JSON.stringify({ excludedLibraries: [library] }) }).then((r) =>
    r.json(),
  );
  check('an administrator can', saved.excludedLibraries?.[0] === library, JSON.stringify(saved));
  docker('restart', name);
  let after = null;
  for (let i = 0; i < 40 && !after; i++) {
    after = await fetch(group, { headers }).then(
      (r) => (r.ok ? r.json() : null),
      () => null,
    );
    if (!after) await new Promise((r) => setTimeout(r, 500));
  }
  check('what it knew is still there after a restart', after?.claimed === true && after?.host === MEMBER.Name, JSON.stringify(after));
  const statsAfter = await fetch(`${origin}/jellyfied-api/stats?range=30d`, { headers }).then(
    (r) => r.json(),
    () => null,
  );
  check('so are the stats summaries', statsAfter?.joined === true && statsAfter?.participants === 1, JSON.stringify(statsAfter));
  const settingsAfter = await fetch(`${origin}/jellyfied-api/stats/settings`, { headers }).then(
    (r) => r.json(),
    () => null,
  );
  check(
    'and every user reads the libraries left out',
    settingsAfter?.excludedLibraries?.[0] === 'dddddddddddddddddddddddddddddddd',
    JSON.stringify(settingsAfter),
  );
});

console.log(`\n${image}: IPTV`);
await withContainer({ JELLYFIN_URL: `http://host.docker.internal:${upstreamPort}` }, async (name) => {
  const gateway = docker('exec', name, 'sh', '-c', "awk '/host.docker.internal/ && $1 !~ /:/ { print $1; exit }' /etc/hosts");
  HOST.tv = `${gateway}:${upstreamPort}`;
  const api = `${origin}/jellyfied-api/iptv/`;
  const as = (who) => ({ Authorization: `MediaBrowser Token="${who}"`, 'Content-Type': 'application/json' });
  const csp = async () => (await fetch(`${origin}/`)).headers.get('content-security-policy') ?? '';
  const fresh = await fetch(`${api}settings`, { headers: as('admin') }).then((r) => r.json());
  check('IPTV starts switched off, without sources', fresh.enabled === false && fresh.sources.length === 0, JSON.stringify(fresh));
  const save = (who, local) =>
    fetch(`${api}settings`, {
      method: 'PUT',
      headers: as(who),
      body: JSON.stringify({
        enabled: true,
        allowRelay: true,
        sources: [{ id: 'source1', name: 'Test', url: `http://${HOST.tv}/tv/list.m3u`, local }],
      }),
    });
  check('only an administrator can change it', (await save('member', true)).status === 403 && (await save('admin', true)).status === 200);
  check('while it is on, channels may play from other addresses', /connect-src [^;]* https:/.test(await csp()), await csp());

  const list = await fetch(`${api}playlist/source1`, { headers: as('member') });
  check('a channel list goes through to viewers', list.status === 200 && (await list.text()).startsWith('#EXTM3U'));
  check('but not to strangers', (await fetch(`${api}playlist/source1`, { headers: as('t') })).status === 401);
  const guide = await fetch(`${api}guide/source1`, { headers: as('member') });
  check('so does the guide it names', guide.status === 200 && (await guide.text()) === '<tv></tv>');

  const open = (channel) =>
    fetch(`${api}open`, {
      method: 'POST',
      headers: as('member'),
      body: JSON.stringify({ source: 'source1', url: `http://${HOST.tv}/tv/${channel}` }),
    });
  const relay = async (channel) => fetch(origin + (await (await open(channel)).json()).url);
  const playlist = await relay('one').then((r) => r.text());
  const part = playlist.split('\n').find((l) => l.startsWith('relay?'));
  check('the relay follows redirects and rewrites the playlist', Boolean(part), playlist);
  const data = await fetch(new URL(part ?? 'relay', api));
  const body = await data.text();
  check('and passes its parts on', data.status === 200 && body === 'PARTPART', `${data.status} ${body.slice(0, 200)}`);
  const seen = tvRequests.find((r) => r.url === '/tv/deep/part.ts')?.headers ?? {};
  check(
    "the broadcaster gets the list's headers and nothing about the viewer",
    seen['user-agent'] === 'Set Top' && !seen.authorization && !seen['x-forwarded-for'] && !seen.cookie,
    JSON.stringify(seen),
  );
  check('an address that was changed is refused', (await fetch(new URL((part ?? '').replace('k=d', 'k=m'), api))).status === 403);
  check('so is one that is not in a source', (await open('other')).status === 404);
  const html = await relay('page');
  check(
    'a web page comes out as harmless data',
    html.headers.get('content-type') === 'application/octet-stream' &&
      !html.headers.get('set-cookie') &&
      (html.headers.get('content-security-policy') ?? '').includes('sandbox'),
    JSON.stringify([...html.headers]),
  );
  let size = 0;
  for await (const chunk of (await relay('endless')).body) if ((size += chunk.length) > 5_000_000) break;
  check('an endless file is streamed, not collected', size > 5_000_000, String(size));

  await save('admin', false);
  check('a source that is not local has no way to private addresses', (await open('one')).status === 403);
  const log = spawnSync('docker', ['logs', name], { encoding: 'utf8' });
  check('relay addresses stay out of the log', !(log.stdout + log.stderr).includes('/iptv/relay'));
});

console.log(`\n${image}: trusting no proxies`);
await withContainer({ JELLYFIN_URL: `http://host.docker.internal:${upstreamPort}`, JELLYFIED_TRUSTED_PROXIES: 'none' }, async () => {
  const seen = await fetch(`${origin}/jellyfin/Users/Me`, { headers: { 'X-Forwarded-For': '203.0.113.7' } }).then(
    (r) => r.json().then((j) => j.forwardedFor),
    () => null,
  );
  check('X-Forwarded-For from the peer is ignored', Boolean(seen) && seen !== '203.0.113.7', seen);
});

console.log(`\n${image}: with a server address for the browser`);
await withContainer(
  { JELLYFIN_URL: `http://host.docker.internal:${upstreamPort}`, JELLYFIN_PUBLIC_URL: 'https://jellyfin.example.com' },
  async () => {
    const csp = (await fetch(`${origin}/`)).headers.get('content-security-policy') ?? '';
    check('lets API calls and media go to the other address', /connect-src \*/.test(csp) && /media-src \*/.test(csp), csp);
  },
);

console.log(`\n${image}: under /jellyfied`);
await withContainer({ JELLYFIN_URL: `http://host.docker.internal:${upstreamPort}`, JELLYFIED_BASE_PATH: '/jellyfied/' }, async () => {
  const page = await text('/jellyfied/');
  check('serves the app under the path, pointing at it', page.includes('<base href="/jellyfied/"'));
  const redirect = await fetch(`${origin}/jellyfied`, { redirect: 'manual' });
  check('adds the trailing slash', redirect.status === 301 && redirect.headers.get('location') === '/jellyfied/');
  check('client-side routes work under the path', (await text('/jellyfied/item/abc')).includes('<div id="root">'));
  check(
    'config.js is served there and names the proxy under the path',
    (await text('/jellyfied/config.js')).includes('serverUrl: "/jellyfied/jellyfin"'),
  );
  const asset = /assets\/index-[\w-]+\.js/.exec(page)?.[0];
  check('build assets are served under the path', (await fetch(`${origin}/jellyfied/${asset}`)).status === 200);
  const proxied = await fetch(`${origin}/jellyfied/jellyfin/Users/Me`).then(
    (r) => r.json(),
    () => null,
  );
  check('the proxy works under the path', proxied?.url === '/Users/Me', JSON.stringify(proxied));
  check('WebSockets work under the path', (await webSocketPath('/jellyfied/jellyfin/socket?deviceId=d')) === '/socket?deviceId=d');
  check(
    'the SyncPlay picker answers under the path',
    (await fetch(`${origin}/jellyfied/jellyfied-api/syncplay/aaaaaaaabbbbccccddddeeeeeeeeeeee`)).status === 401,
  );
});

upstream.close();
upstream.closeAllConnections?.();
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
