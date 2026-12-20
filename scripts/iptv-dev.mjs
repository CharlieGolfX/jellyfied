// IPTV for the dev server: what the container does with njs (docker/iptv.js), with the same code,
// the settings in this process's memory, and Node fetching what nginx would. Meant for development
// only: unlike nginx, it doesn't check which address a name turned out to be.
import { createHmac, randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import iptv from '../docker/iptv.js';

const API = '/jellyfied-api/iptv/';

export function iptvDevServer(target) {
  const map = new Map();
  const store = { get: (k) => map.get(k), set: (k, v) => void map.set(k, v) };
  const key = randomBytes(32);
  const sign = (text) => createHmac('sha256', key).update(text).digest('base64url').slice(0, 32);
  const lists = new Map();
  const fetchList = async (url) => {
    if (!lists.has(url)) {
      const res = await fetch(url).catch(() => null);
      if (!res?.ok) return null;
      lists.set(url, await res.text());
    }
    return lists.get(url);
  };

  return async (req, res) => {
    const send = (status, body, type = 'application/json') => {
      res.statusCode = status;
      res.setHeader('Content-Type', type);
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
    const pass = async (reply) => {
      res.statusCode = reply.status;
      res.setHeader('Content-Type', /^(video|audio)\//.exec(reply.headers.get('content-type') ?? '')?.input ?? 'application/octet-stream');
      if (reply.headers.get('content-range')) res.setHeader('Content-Range', reply.headers.get('content-range'));
      if (!reply.body) return res.end();
      const body = Readable.fromWeb(reply.body);
      body.on('error', () => res.destroy());
      res.on('close', () => body.destroy());
      body.pipe(res);
    };
    try {
      if (!target) return send(404, { code: 'notAvailable', error: 'Not available' });
      const url = new URL(req.url.replace(/^\//, ''), `http://x${API}`);
      if (url.pathname === `${API}relay`) {
        const { target: t, status, body } = iptv.relay({ store, args: Object.fromEntries(url.searchParams), now: Date.now(), sign });
        if (!t) return send(status, body);
        const headers = { 'User-Agent': t.headers.ua || req.headers['user-agent'] || '' };
        if (t.headers.ref) headers.Referer = t.headers.ref;
        if (req.headers.range) headers.Range = req.headers.range;
        const reply = await fetch(t.url, { headers });
        const isList =
          t.kind === 'm' && (/mpegurl/i.test(reply.headers.get('content-type') ?? '') || /\.m3u8?$/i.test(new URL(reply.url).pathname));
        if (!isList) return await pass(reply);
        return send(reply.status, iptv.rewrite(await reply.text(), reply.url, t, sign), 'application/vnd.apple.mpegurl');
      }
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const result = await iptv.handle({
        store,
        method: req.method,
        path: url.pathname.slice(API.length),
        body: raw ? JSON.parse(raw) : null,
        now: Date.now(),
        sign,
        fetchList,
        jellyfin: {
          me: async () => {
            const r = await fetch(`${target.replace(/\/+$/, '')}/Users/Me`, {
              headers: { Authorization: req.headers.authorization ?? '' },
            });
            return r.ok ? r.json() : null;
          },
        },
      });
      if (result.guide) return await pass(await fetch(result.guide));
      if (result.text !== undefined) return send(200, result.text, 'text/plain; charset=utf-8');
      send(result.status, result.body);
    } catch {
      if (!res.headersSent) send(500, { code: 'failed', error: 'Failed' });
    }
  };
}
