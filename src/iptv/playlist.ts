import { currentLanguage } from '@/i18n';

/** A channel of an IPTV source, as its channel list (M3U) describes it. */
export interface IptvChannel {
  /** Made from the address, so it stays the same from one visit to the next. */
  id: string;
  sourceId: string;
  url: string;
  name: string;
  logo?: string;
  /** Its id in programme guides. */
  guideId?: string;
  /** Two letters, upper case. */
  country?: string;
  categories: string[];
  /** As written in the list: "1080p". */
  quality?: string;
  /** Only to be seen from some countries. */
  geoBlocked: boolean;
  /** Not on the air around the clock. */
  notAlways: boolean;
  /** Asks for a certain Referer or User-Agent, which a browser can't send: often only works through the server. */
  needsHeaders: boolean;
}

/** A short, stable id for an address (53-bit cyrb53). */
export function channelId(url: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < url.length; i++) {
    const c = url.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** Formats no browser plays, with or without hls.js: MPEG-DASH and Flash video. */
const UNPLAYABLE = /\.(mpd|flv|f4m)$/i;

/** Two-letter codes lists use that are not the ones browsers know a country by. */
const COUNTRY_ALIASES: Record<string, string> = { UK: 'GB' };

function countryOf(attr: string | undefined, guideId: string): string | undefined {
  const code = (/^[a-z]{2}\b/i.exec(attr ?? '')?.[0] ?? /\.([a-z]{2})(?:@|$)/.exec(guideId)?.[1])?.toUpperCase();
  return code ? (COUNTRY_ALIASES[code] ?? code) : undefined;
}

/** Reads a channel list. Channels in a format browsers can't play are left out. */
export function parsePlaylist(text: string, sourceId: string): IptvChannel[] {
  const channels: IptvChannel[] = [];
  let info: string | null = null;
  let group = '';
  let options = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF')) {
      info = line;
      group = '';
      options = false;
    } else if (line.startsWith('#EXTGRP:')) group = line.slice(8).trim();
    else if (/^#EXTVLCOPT:http-(user-agent|referr?er)=/i.test(line)) options = true;
    else if (!line.startsWith('#')) {
      if (info !== null && /^https?:\/\//i.test(line) && !UNPLAYABLE.test(line.split(/[?#]/)[0])) {
        const host = hostOf(line);
        // An address that isn't one can't be played, and must not take the rest of the list with it.
        if (host !== null) channels.push(describe(line, host, info, group, options, sourceId));
      }
      info = null;
    }
  }
  return channels;
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

function describe(url: string, host: string, info: string, group: string, options: boolean, sourceId: string): IptvChannel {
  const attrs: Record<string, string> = {};
  for (const [, key, value] of info.matchAll(/([\w-]+)="([^"]*)"/g)) attrs[key.toLowerCase()] = value;
  // The name comes after the first comma behind the attributes, which can have commas themselves.
  const lastAttr = /^.*[\w-]+="[^"]*"/.exec(info)?.[0].length ?? 0;
  const comma = info.indexOf(',', lastAttr);
  const full = (comma < 0 ? '' : info.slice(comma + 1)).trim();
  const quality = /\((\d{3,4}[pi])\)/.exec(full)?.[1];
  const name = full
    .replace(/\s*\(\d{3,4}[pi]\)/, '')
    .replace(/\s*\[(Geo-blocked|Not 24\/7)\]/gi, '')
    .trim();
  const guideId = attrs['tvg-id'] ?? '';
  return {
    id: channelId(url),
    sourceId,
    url,
    name: name || attrs['tvg-name'] || host,
    logo: /^https?:\/\//i.test(attrs['tvg-logo'] ?? '') ? attrs['tvg-logo'] : undefined,
    guideId: guideId || undefined,
    country: countryOf(attrs['tvg-country'], guideId),
    categories: (attrs['group-title'] || group)
      .split(';')
      .map((c) => c.trim())
      .filter((c) => c && c !== 'Undefined'),
    quality,
    geoBlocked: /\[Geo-blocked\]/i.test(full),
    notAlways: /\[Not 24\/7\]/i.test(full),
    needsHeaders: options || Boolean(attrs['http-user-agent'] || attrs['http-referrer'] || attrs['http-referer']),
  };
}

/** All sources' channels as one list, by name. An address that is in several counts once. */
export function mergeChannels(lists: IptvChannel[][]): IptvChannel[] {
  const byUrl = new Map<string, IptvChannel>();
  for (const list of lists) for (const c of list) if (!byUrl.has(c.url)) byUrl.set(c.url, c);
  const order = new Intl.Collator(currentLanguage(), { numeric: true, sensitivity: 'base' });
  return [...byUrl.values()].sort((a, b) => order.compare(a.name, b.name));
}

let regions: Intl.DisplayNames | null = null;
export function countryName(code: string): string {
  try {
    regions ??= new Intl.DisplayNames([currentLanguage()], { type: 'region' });
    return regions.of(code) ?? code;
  } catch {
    return code;
  }
}

export interface ChannelFilter {
  query: string;
  category: string;
  country: string;
}

export function readFilter(params: URLSearchParams): ChannelFilter {
  return { query: params.get('q') ?? '', category: params.get('category') ?? '', country: params.get('country') ?? '' };
}

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Names without accents or capitals, worked out once per channel: there can be many thousands. */
const folded = new WeakMap<IptvChannel, string>();
function foldedName(c: IptvChannel): string {
  let name = folded.get(c);
  if (name === undefined) folded.set(c, (name = fold(c.name)));
  return name;
}

/**
 * The channels that fit, in the order they came, except that with a search those whose name
 * starts with it go first. Every word has to be in the name, the country or a category.
 */
export function filterChannels(channels: IptvChannel[], filter: ChannelFilter): IptvChannel[] {
  const query = fold(filter.query.trim());
  const words = query.split(/\s+/).filter(Boolean);
  const countries = new Map<string, string>();
  const about = (c: IptvChannel) => {
    const code = c.country ?? '';
    let country = countries.get(code);
    if (country === undefined) countries.set(code, (country = code ? fold(countryName(code)) : ''));
    return `${foldedName(c)} ${country} ${fold(c.categories.join(' '))}`;
  };
  const found = channels.filter((c) => {
    if (filter.category && !c.categories.includes(filter.category)) return false;
    if (filter.country && c.country !== filter.country) return false;
    if (!words.length) return true;
    const text = about(c);
    return words.every((w) => text.includes(w));
  });
  if (!words.length) return found;
  const rank = (c: IptvChannel) => {
    const name = foldedName(c);
    return name.startsWith(query) ? 0 : words.every((w) => name.includes(w)) ? 1 : 2;
  };
  return found
    .map((c) => [rank(c), c] as const)
    .sort((a, b) => a[0] - b[0])
    .map(([, c]) => c);
}

/** What the filters can be set to, with how many channels each has. */
export function filterOptions(channels: IptvChannel[]) {
  const count = (values: string[]) => {
    const counts = new Map<string, number>();
    for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
    return [...counts];
  };
  const order = new Intl.Collator(currentLanguage());
  return {
    categories: count(channels.flatMap((c) => c.categories))
      .map(([value, n]) => ({ value, label: value, n }))
      .sort((a, b) => order.compare(a.label, b.label)),
    countries: count(channels.flatMap((c) => c.country ?? []))
      .map(([value, n]) => ({ value, label: countryName(value), n }))
      .sort((a, b) => order.compare(a.label, b.label)),
  };
}
