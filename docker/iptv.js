/**
 * IPTV: the administrators' sources and settings, the channel lists and programme guides those
 * sources point at, and a relay for channels a browser can't reach by itself.
 *
 * Channels normally play straight from their broadcaster to the viewer's browser. The relay is for
 * the ones that can't: plain http on an https page, broadcasters without CORS headers, or ones that
 * ask for a certain Referer or User-Agent. It is not an open proxy:
 *
 *   - Someone signed in (and allowed Live TV) asks for a channel, which has to be in one of the
 *     administrators' sources. They get an address signed with a key only this container knows.
 *   - Playlists passed through are rewritten, so everything in them has a signed address too.
 *   - Nothing but signed addresses is fetched, and never one on a private network, unless the
 *     administrator said that the source is on the local network. Channel lists are written by
 *     strangers. Names are resolved by nginx, so the address it really connected to is checked
 *     (`guard`), not just the one that was written down.
 *   - What comes back can't act as a page or script of this site: see `guard`.
 *
 * The same file runs in nginx (see the default export), in the dev server and in the tests.
 */

import crypto from 'crypto';

const MAX_SOURCES = 20;
const MAX_URL = 2000;
/** How long a signed address works: longer than anyone watches one channel in a row. */
const LINK_SECONDS = 24 * 3600;
const MAX_REDIRECTS = 4;
const API = '/jellyfied-api/iptv/';

const DEFAULTS = { enabled: false, allowRelay: true, sources: [] };

function readJson(text) {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

function fail(status, code, error) {
  return { status, body: { code, error } };
}

// ---- Addresses --------------------------------------------------------------

/** An http(s) address as nginx can request it, or null: no fragment, no sign-in, nothing but printable ASCII. */
function cleanUrl(value) {
  let url = String(value || '')
    .trim()
    .replace(/#.*$/, '');
  if (!/^https?:\/\/[^/?@\s\\]+([/?]|$)/i.test(url)) return null;
  // oxlint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(url)) return null;
  try {
    url = url.replace(/[^\u0021-\u007e]+/g, (s) => encodeURIComponent(s));
  } catch {
    return null; // half a surrogate pair
  }
  return url.length <= MAX_URL ? url : null;
}

/** What `ref`, found in the document at `base`, points at; null when that is nothing to fetch. */
function resolveUrl(base, ref) {
  const r = String(ref || '').trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(r)) return cleanUrl(r);
  const m = /^(https?:)\/\/([^/?]+)([^?]*)/i.exec(base);
  if (!m) return null;
  if (r.slice(0, 2) === '//') return cleanUrl(m[1] + r);
  const origin = m[1] + '//' + m[2];
  if (r[0] === '?') return cleanUrl(origin + (m[3] || '/') + r);
  const q = r.search(/[?#]/);
  const path = q < 0 ? r : r.slice(0, q);
  const full = path[0] === '/' ? path : (m[3] || '/').replace(/[^/]*$/, '') + path;
  const out = [];
  const parts = full.split('/').slice(1);
  parts.forEach((part, i) => {
    const last = i === parts.length - 1;
    if (part === '..') out.pop();
    else if (part !== '.') out.push(part);
    if (last && (part === '..' || part === '.')) out.push('');
  });
  return cleanUrl(origin + '/' + out.join('/') + (q < 0 ? '' : r.slice(q)));
}

/**
 * Whether an IP address may be connected to. Never this container itself, nor link-local addresses
 * (cloud metadata services); private networks only for a source marked as local.
 */
function ipAllowed(ip, local) {
  if (ip.indexOf(':') >= 0) return /^[23][0-9a-f]{3}:/i.test(ip) && !/^2002:|^2001:0{0,4}:/i.test(ip);
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !(n >= 0 && n <= 255))) return false;
  if (p[0] === 0 || p[0] === 127 || p[0] >= 224 || (p[0] === 169 && p[1] === 254)) return false;
  const isPrivate =
    p[0] === 10 ||
    (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
    (p[0] === 192 && p[1] === 168) ||
    (p[0] === 100 && p[1] >= 64 && p[1] <= 127) ||
    (p[0] === 198 && (p[1] === 18 || p[1] === 19));
  return local || !isPrivate;
}

/** The early check, for addresses written as numbers. Names are checked once resolved, by `guard`. */
function hostAllowed(url, local) {
  const m = /^https?:\/\/(?:\[([^\]]*)\]|([^/?:]+))/i.exec(url);
  if (!m) return false;
  if (m[1] !== undefined) return ipAllowed(m[1], local);
  const host = m[2].toLowerCase();
  if (/^[\d.]+$/.test(host)) return ipAllowed(host, local);
  return host !== 'localhost' && !host.endsWith('.localhost');
}

/** nginx's $upstream_addr ("1.2.3.4:443, 5.6.7.8:443"): whether each address tried was allowed. */
function upstreamAllowed(addrs, local) {
  return String(addrs || '')
    .split(/\s*[,\s]\s*/)
    .filter((a) => a && a !== ':' && a !== '-')
    .every((a) => ipAllowed(a[0] === '[' ? a.slice(1, a.indexOf(']')) : a.replace(/:\d+$/, ''), local));
}

// ---- Signed addresses -------------------------------------------------------

const encode = (text) => Buffer.from(text, 'utf8').toString('base64url');
const decode = (text) => Buffer.from(String(text || ''), 'base64url').toString('utf8');

/**
 * A relay address, relative to this API. `kind` is "m" for a playlist, which is rewritten, and "d"
 * for data, which is passed on as it comes. The expiry is taken over by everything in a playlist,
 * so a part keeps the same address each time a live playlist is read again.
 */
function link(t, sign) {
  const head = t.headers && (t.headers.ua || t.headers.ref) ? encode(JSON.stringify([t.headers.ua || '', t.headers.ref || ''])) : '';
  const u = encode(t.url);
  const l = t.local ? '1' : '';
  return 'relay?k=' + t.kind + '&e=' + t.exp + '&l=' + l + '&h=' + head + '&u=' + u + '&s=' + sign([t.kind, t.exp, l, head, u].join('|'));
}

function sameText(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** What a signed address stands for, or null when it was made up or is too old. */
function openLink(args, sign, now) {
  const a = {};
  for (const k of ['k', 'e', 'l', 'h', 'u', 's']) a[k] = typeof args[k] === 'string' ? args[k] : '';
  if (!sameText(a.s, sign([a.k, a.e, a.l, a.h, a.u].join('|')))) return null;
  if (!(Number(a.e) * 1000 > now)) return null;
  const h = (a.h && readJson(decode(a.h))) || ['', ''];
  return { kind: a.k, exp: Number(a.e), local: a.l === '1', headers: { ua: h[0], ref: h[1] }, url: decode(a.u) };
}

/** An HLS playlist with every address in it replaced by a signed one. */
function rewrite(text, base, t, sign) {
  const master = text.indexOf('#EXT-X-STREAM-INF') >= 0;
  const to = (ref, kind) => {
    const url = resolveUrl(base, ref);
    return url && hostAllowed(url, t.local) ? link({ kind, url, exp: t.exp, local: t.local, headers: t.headers }, sign) : null;
  };
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '') continue;
    if (line[0] !== '#') {
      // An address that may not be fetched stays in place as one that fails: dropping it would
      // give its tags to the next.
      out.push(to(line, master ? 'm' : 'd') || 'relay?blocked');
    } else if (line.indexOf('#EXT-X-CONTENT-STEERING') === 0) {
      continue; // moves viewers between servers by itself, past the relay
    } else if (line.indexOf('#EXT-X-SERVER-CONTROL') === 0) {
      // Blocking and delta reloads add to the address, which would no longer match its signature.
      out.push(line.replace(/(CAN-BLOCK-RELOAD=YES|CAN-SKIP-UNTIL=[\d.]+|CAN-SKIP-DATERANGES=YES),?/g, '').replace(/[,:]$/, ''));
    } else {
      const kind = /^#EXT-X-(MEDIA|I-FRAME-STREAM-INF|RENDITION-REPORT):/.test(line) ? 'm' : 'd';
      out.push(
        line.replace(/([:,]URI=)"([^"]*)"/, (whole, key, ref) =>
          // Keys of a DRM system and data in the playlist itself are no web addresses.
          /^(?!https?:)[a-z][a-z0-9+.-]*:/i.test(ref) ? whole : key + '"' + (to(ref, kind) || 'relay?blocked') + '"',
        ),
      );
    }
  }
  return out.join('\n') + '\n';
}

// ---- Channel lists ----------------------------------------------------------

/** A header's value as a channel list gives it: one line of printable text. */
const headerValue = (v) =>
  String(v || '')
    .replace(/[^\u0020-\u007e]/g, '')
    .trim()
    .slice(0, 500);

/**
 * The channel at this address in a channel list, as the headers it asks for, or null when the list
 * doesn't have it.
 */
function findChannel(text, url) {
  for (let at = text.indexOf(url); at >= 0; at = text.indexOf(url, at + 1)) {
    const start = text.lastIndexOf('\n', at) + 1;
    let end = text.indexOf('\n', at);
    if (end < 0) end = text.length;
    if (text.slice(start, end).trim() !== url) continue;
    const before = text.slice(Math.max(0, start - 8000), start);
    const about = before.slice(Math.max(0, before.lastIndexOf('#EXTINF')));
    const pick = (re) => headerValue((re.exec(about) || [])[1]);
    return {
      ua: pick(/#EXTVLCOPT:http-user-agent=([^\r\n]*)/i) || pick(/http-user-agent="([^"]*)"/i),
      ref: pick(/#EXTVLCOPT:http-referr?er=([^\r\n]*)/i) || pick(/http-referr?er="([^"]*)"/i),
    };
  }
  return null;
}

/** The programme guide a channel list names in its first line. */
function guideOf(text) {
  const first = text.slice(0, 4000).split('\n')[0];
  const m = /^\uFEFF?#EXTM3U.*?(?:x-tvg-url|url-tvg|tvg-url)="([^",]+)/i.exec(first);
  return m ? cleanUrl(m[1]) : null;
}

// ---- Settings ---------------------------------------------------------------

function settings(store) {
  const saved = readJson(store.get('settings'));
  return saved && Array.isArray(saved.sources) ? saved : DEFAULTS;
}

/** Settings as sent by an administrator, checked; or the refusal. */
function checkSettings(body) {
  if (!body || !Array.isArray(body.sources)) return fail(400, 'invalid', 'No settings');
  if (body.sources.length > MAX_SOURCES) return fail(400, 'tooMany', 'Too many sources');
  const ids = [];
  const sources = [];
  for (const s of body.sources) {
    const id = String((s && s.id) || '');
    if (!/^[0-9a-z]{6,40}$/.test(id) || ids.indexOf(id) >= 0) return fail(400, 'invalid', 'Bad source id');
    ids.push(id);
    const url = cleanUrl(s.url);
    const guideUrl = s.guideUrl ? cleanUrl(s.guideUrl) : '';
    if (!url || guideUrl === null) return fail(400, 'badUrl', 'Not an http(s) address');
    sources.push({
      id,
      name: String(s.name || '')
        .trim()
        .slice(0, 100),
      url,
      guideUrl,
      enabled: s.enabled !== false,
      local: s.local === true,
    });
  }
  return { value: { enabled: body.enabled === true, allowRelay: body.allowRelay !== false, sources } };
}

// ---- Requests ---------------------------------------------------------------

/**
 * Answers one request to the API, other than the relay itself.
 *   fetchList(url): the text of a channel list (cached for a while), or null.
 *   sign(text): its signature.
 * A guide is answered with `guide`: the address to pass on.
 */
async function handle(opts) {
  const store = opts.store;
  const me = await opts.jellyfin.me();
  if (!me || !me.Id) return fail(401, 'notSignedIn', 'Not signed in');
  const rights = me.Policy || {};
  const admin = Boolean(rights.IsAdministrator);
  const all = settings(store);
  const parts = String(opts.path || '').split('/');
  const what = parts[0];

  if (what === 'settings') {
    if (opts.method === 'PUT') {
      if (!admin) return fail(403, 'notAdmin', 'Only administrators can change this');
      const checked = checkSettings(opts.body);
      if (!checked.value) return checked;
      store.set('settings', JSON.stringify(checked.value));
      return { status: 200, body: checked.value };
    }
    if (opts.method !== 'GET') return fail(405, 'method', 'GET or PUT');
    if (admin) return { status: 200, body: all };
    // Addresses of sources can hold someone's subscription, so only administrators see them.
    const open = all.enabled && rights.EnableLiveTvAccess !== false;
    return {
      status: 200,
      body: {
        enabled: open,
        allowRelay: all.allowRelay,
        sources: open ? all.sources.filter((s) => s.enabled).map((s) => ({ id: s.id, name: s.name, enabled: true })) : [],
      },
    };
  }

  if (!admin && rights.EnableLiveTvAccess === false) return fail(403, 'noLiveTv', 'No access to Live TV');
  const id = what === 'open' ? (opts.body || {}).source : parts[1];
  const source = all.sources.find((s) => s.id === id);
  // Administrators can try out a source before switching it on.
  if (!source || (!admin && !(all.enabled && source.enabled))) return fail(404, 'noSource', 'No such source');

  if (what === 'playlist' && opts.method === 'GET') {
    const text = await opts.fetchList(source.url);
    if (text === null) return fail(502, 'sourceFailed', 'The source did not answer');
    if (!/^\uFEFF?\s*#EXTM3U|^\s*#EXTINF/.test(text)) return fail(502, 'notAPlaylist', 'Not a channel list');
    return { status: 200, text };
  }

  if (what === 'guide' && opts.method === 'GET') {
    if (source.guideUrl) return { guide: source.guideUrl, local: true };
    const url = guideOf((await opts.fetchList(source.url)) || '');
    if (!url || !hostAllowed(url, source.local)) return fail(404, 'noGuide', 'No programme guide');
    return { guide: url, local: source.local };
  }

  if (what === 'open' && opts.method === 'POST') {
    if (!all.enabled || !all.allowRelay) return fail(403, 'relayOff', 'Streaming through the server is switched off');
    const wanted = String((opts.body || {}).url || '');
    const text = wanted && wanted.indexOf('\n') < 0 ? await opts.fetchList(source.url) : null;
    const headers = text === null ? null : findChannel(text, wanted);
    const url = cleanUrl(wanted);
    if (!headers || !url) return fail(404, 'noChannel', 'No such channel');
    if (!hostAllowed(url, source.local)) return fail(403, 'privateAddress', 'On a private network');
    const exp = Math.floor(opts.now / 1000) + LINK_SECONDS;
    return { status: 200, body: { url: API + link({ kind: 'm', url, exp, local: source.local, headers }, opts.sign) } };
  }
  return fail(404, 'notFound', 'Not found');
}

/** What a relay request may fetch, or the refusal. */
function relay(opts) {
  const all = settings(opts.store);
  if (!all.enabled || !all.allowRelay) return fail(403, 'relayOff', 'Streaming through the server is switched off');
  const t = openLink(opts.args, opts.sign, opts.now);
  if (!t) return fail(403, 'badLink', 'Not a valid address');
  if (!hostAllowed(t.url, t.local)) return fail(403, 'privateAddress', 'On a private network');
  return { target: t };
}

// ---- nginx -----------------------------------------------------------------

const signer = (r) => {
  const key = r.variables.jellyfied_iptv_key;
  return (text) => crypto.createHmac('sha256', key).update(text).digest('base64url').slice(0, 32);
};

function point(r, t) {
  r.variables.iptv_url = t.url;
  r.variables.iptv_local = t.local ? '1' : '';
  r.variables.iptv_agent = headerValue((t.headers && t.headers.ua) || r.headersIn['User-Agent'] || 'Mozilla/5.0');
  r.variables.iptv_referer = headerValue(t.headers && t.headers.ref);
}

/** Reads a text with a subrequest, so that it never reaches the browser by itself. */
async function read(r, location, t) {
  point(r, t);
  try {
    const reply = await r.subrequest(location, { method: 'GET' });
    return { status: reply.status, text: reply.status === 200 ? reply.responseText : '', location: reply.headersOut.Location };
  } catch {
    return { status: 0, text: '' }; // larger than the buffer
  }
}

async function fetchList(r, url) {
  // Typed in by an administrator, so it may be anywhere but in this container.
  const t = { url, local: true };
  for (let i = 0; i <= MAX_REDIRECTS && t.url && hostAllowed(t.url, true); i++) {
    const res = await read(r, '/_jellyfied_iptv_list', t);
    if (res.status >= 300 && res.status < 400 && res.location) t.url = resolveUrl(t.url, res.location);
    else return res.status === 200 ? res.text : null;
  }
  return null;
}

function send(r, result) {
  r.headersOut['Cache-Control'] = 'no-store';
  if (result.text !== undefined) {
    r.headersOut['Content-Type'] = 'text/plain; charset=utf-8';
    r.return(200, result.text);
  } else {
    r.headersOut['Content-Type'] = 'application/json';
    r.return(result.status, JSON.stringify(result.body));
  }
}

async function serve(r) {
  const dict = ngx.shared.jellyfied_iptv;
  let result;
  try {
    result = await handle({
      store: { get: (k) => dict.get(k), set: (k, v) => dict.set(k, v) },
      method: r.method,
      path: r.uri.slice(API.length),
      body: r.method === 'GET' ? null : readJson(r.requestText),
      now: Date.now(),
      sign: signer(r),
      fetchList: (url) => fetchList(r, url),
      jellyfin: {
        me: async () => {
          const reply = await r.subrequest('/_jellyfied_jellyfin/Users/Me', { method: 'GET' });
          return reply.status === 200 ? readJson(reply.responseText) : null;
        },
      },
    });
    if (result.guide) {
      point(r, { url: result.guide, local: result.local });
      r.variables.iptv_next = '/_jellyfied_iptv_guide';
      r.internalRedirect('/_jellyfied_iptv_guide');
      return;
    }
  } catch (e) {
    r.error('iptv: ' + e);
    result = fail(500, 'failed', 'Something went wrong');
  }
  send(r, result);
}

function serveRelay(r) {
  const dict = ngx.shared.jellyfied_iptv;
  let result;
  try {
    result = relay({ store: { get: (k) => dict.get(k) }, args: r.args, now: Date.now(), sign: signer(r) });
  } catch (e) {
    r.error('iptv relay: ' + e);
    result = fail(500, 'failed', 'Something went wrong');
  }
  if (!result.target) return send(r, result);
  const t = result.target;
  point(r, t);
  // For `guardBody`, which rewrites playlists.
  r.variables.iptv_link = t.kind === 'm' ? JSON.stringify({ exp: t.exp, local: t.local, headers: t.headers }) : '';
  r.variables.iptv_next = '/_jellyfied_iptv_stream';
  r.internalRedirect('/_jellyfied_iptv_stream');
}

/** Follows a redirect of a guide or of data, after checking where it goes. */
function follow(r) {
  const url = resolveUrl(r.variables.iptv_url, r.variables.upstream_http_location);
  if (!url || !hostAllowed(url, r.variables.iptv_local === '1')) return r.return(502);
  r.variables.iptv_url = url;
  r.internalRedirect(r.variables.iptv_next);
}

/** "1" when nginx connected to an address it may not read from, for keeping that out of the cache. */
function blocked(r) {
  return upstreamAllowed(r.variables.upstream_addr, r.variables.iptv_local === '1') ? '' : '1';
}

const KEPT_HEADERS = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'content-encoding', 'last-modified', 'etag'];

/**
 * The headers of everything fetched for IPTV. A reply from a private address is refused (the body
 * is dropped by `guardBody`), and the others keep only what a player needs: no cookies, and a type
 * that no browser shows as a page or runs as a script.
 */
function guard(r) {
  const redirect = r.headersOut.Location;
  for (const name in r.headersOut) if (KEPT_HEADERS.indexOf(name.toLowerCase()) < 0) delete r.headersOut[name];
  if (blocked(r)) {
    r.status = 403;
    for (const name in r.headersOut) delete r.headersOut[name];
    r.headersOut['Content-Type'] = 'application/octet-stream';
    return;
  }
  // Followed by `fetchList`; it never reaches the browser.
  if (redirect && r.status >= 300 && r.status < 400) r.headersOut.Location = redirect;
  // Its length isn't known before it is rewritten.
  if (r.variables.iptv_link) delete r.headersOut['Content-Length'];
  if (!/^(video|audio)\/[\w.+-]+$/i.test(String(r.headersOut['Content-Type'] || '')))
    r.headersOut['Content-Type'] = 'application/octet-stream';
}

/** The largest playlist that is rewritten. */
const MAX_PLAYLIST = 4 * 1024 * 1024;

/**
 * The body that goes with `guard`. What was asked for as a playlist and starts like one is collected
 * and sent on rewritten; anything else (a channel can also be one endless file) goes by as it is.
 */
function guardBody(r, data, flags) {
  if (blocked(r)) {
    r.sendBuffer('', { last: flags.last });
    return;
  }
  if (r.variables.iptv_link) {
    // Kept in hex: a chunk can end in the middle of a letter.
    const hex = (r.variables.iptv_text || '') + Buffer.from(data).toString('hex');
    const mark = '234558544d3355'; // #EXTM3U
    const start = hex.replace(/^efbbbf/, '').slice(0, mark.length);
    if (start === mark || (!flags.last && mark.indexOf(start) === 0)) {
      r.variables.iptv_text = hex.length > 2 * MAX_PLAYLIST ? mark : hex;
      if (flags.last) {
        const target = readJson(r.variables.iptv_link);
        const text = Buffer.from(r.variables.iptv_text, 'hex').toString('utf8');
        r.sendBuffer(rewrite(text, r.variables.iptv_url, target, signer(r)), flags);
      }
      return;
    }
  }
  r.sendBuffer(data, flags);
  r.done(); // the rest goes by without being looked at
}

/**
 * What the Content-Security-Policy allows on top of this site, while IPTV is on: channels play
 * straight from their broadcasters, whose addresses are anybody's guess.
 */
function policy() {
  return settings({ get: (k) => ngx.shared.jellyfied_iptv.get(k) }).enabled ? ' http: https:' : '';
}

export default {
  handle,
  relay,
  rewrite,
  link,
  openLink,
  resolveUrl,
  cleanUrl,
  hostAllowed,
  upstreamAllowed,
  findChannel,
  guideOf,
  serve,
  serveRelay,
  follow,
  blocked,
  guard,
  guardBody,
  policy,
};
