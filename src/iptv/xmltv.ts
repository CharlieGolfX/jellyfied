/** A programme in a guide: when it starts and ends (milliseconds), and its title. */
export interface Programme {
  start: number;
  stop: number;
  title: string;
}

/** Programmes by the guide's channel id, each list in order. */
export type Guide = Map<string, Programme[]>;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function unescape(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (whole, hex?: string, dec?: string, name?: string) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** "20261220183000 +0100" in milliseconds; without an offset it is UTC. NaN when it isn't a time. */
export function xmltvTime(text: string): number {
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?\s*(?:([+-])(\d\d):?(\d\d))?/.exec(text.trim());
  if (!m) return NaN;
  const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0));
  return utc - (m[7] ? (m[7] === '-' ? -1 : 1) * (Number(m[8]) * 60 + Number(m[9])) * 60_000 : 0);
}

const END = '</programme>';

/** How long the last programme of a channel is taken to be, when the guide doesn't say. */
const UNKNOWN_LENGTH = 2 * 3600_000;

/**
 * Reads an XMLTV guide piece by piece and keeps only the wanted channels' programmes that are on
 * between `from` and `to`: a guide can be far larger than what is needed of it.
 */
export function guideReader(wanted: Set<string>, from: number, to: number) {
  const guide: Guide = new Map();
  let rest = '';
  const take = (entry: string) => {
    const head = entry.slice(0, entry.indexOf('>'));
    const channel = unescape(/\schannel="([^"]*)"/.exec(head)?.[1] ?? '');
    if (!wanted.has(channel)) return;
    const start = xmltvTime(/\sstart="([^"]*)"/.exec(head)?.[1] ?? '');
    const stop = xmltvTime(/\sstop="([^"]*)"/.exec(head)?.[1] ?? '');
    // The end may be left out: it is where the next programme starts, which `done` fills in.
    if (!(start < to) || stop <= from) return;
    const title = /<title[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/.exec(entry)?.[1];
    if (!title) return;
    let list = guide.get(channel);
    if (!list) guide.set(channel, (list = []));
    list.push({ start, stop, title: unescape(title).trim() });
  };
  return {
    push(chunk: string) {
      rest += chunk;
      let at = 0;
      for (;;) {
        const start = rest.indexOf('<programme', at);
        const end = start < 0 ? -1 : rest.indexOf(END, start);
        if (end < 0) {
          // Keeps what could be the beginning of the next programme.
          rest = start < 0 ? rest.slice(Math.max(at, rest.length - 10)) : rest.slice(start);
          return;
        }
        take(rest.slice(start, end));
        at = end + END.length;
      }
    },
    done(): Guide {
      for (const [channel, list] of guide) {
        list.sort((a, b) => a.start - b.start);
        list.forEach((p, i) => {
          if (Number.isNaN(p.stop)) p.stop = list[i + 1]?.start ?? p.start + UNKNOWN_LENGTH;
        });
        const on = list.filter((p) => p.stop > from);
        if (on.length) guide.set(channel, on);
        else guide.delete(channel);
      }
      return guide;
    },
  };
}

/** What is on now and what comes after it. */
export function nowAndNext(programmes: Programme[] | undefined, now: number): { now?: Programme; next?: Programme } {
  if (!programmes) return {};
  return { now: programmes.find((p) => p.start <= now && p.stop > now), next: programmes.find((p) => p.start > now) };
}

/** The ids a guide may list a channel under: as the channel list has it, and without its feed ("BBCOne.uk@HD"). */
export function guideIds(id: string): string[] {
  const base = id.split('@')[0];
  return base && base !== id ? [id, base] : [id];
}
