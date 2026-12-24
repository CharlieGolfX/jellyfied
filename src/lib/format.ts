import type { BaseItemDto } from '@/api/types';
import { hourCycleOption } from '@/lib/timeFormat';
import { currentLanguage, t } from '@/i18n';

export const TICKS_PER_SECOND = 10_000_000;

export function ticksToSeconds(ticks?: number | null): number {
  return ticks ? ticks / TICKS_PER_SECOND : 0;
}

export function secondsToTicks(seconds: number): number {
  return Math.round(seconds * TICKS_PER_SECOND);
}

/** 3725 -> "1:02:05", 65 -> "1:05" */
export function formatClock(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) totalSeconds = 0;
  const s = Math.floor(totalSeconds % 60);
  const m = Math.floor((totalSeconds / 60) % 60);
  const h = Math.floor(totalSeconds / 3600);
  const ss = String(s).padStart(2, '0');
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
  return `${m}:${ss}`;
}

/** "1,234" or "1.234": a number the way the interface language writes it. */
export function formatNumber(n: number, opts?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(currentLanguage(), opts).format(n);
}

type DurationUnit = 'second' | 'minute' | 'hour';
/** "52 min", "1 hr": a number with a short unit, in the interface language. */
const withUnit = (n: number, unit: DurationUnit, opts?: Intl.NumberFormatOptions) =>
  formatNumber(n, { style: 'unit', unit, unitDisplay: 'short', ...opts });

/** Minutes -> "1 hr 52 min" */
function hoursAndMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h && m) return `${withUnit(h, 'hour')} ${withUnit(m, 'minute')}`;
  return h ? withUnit(h, 'hour') : withUnit(m, 'minute');
}

/** Ticks -> "1 hr 52 min" */
export function formatRuntime(ticks?: number | null): string {
  if (!ticks) return '';
  const minutes = Math.round(ticks / TICKS_PER_SECOND / 60);
  if (minutes < 1) return t('format.lessThan', { time: withUnit(1, 'minute') });
  return hoursAndMinutes(minutes);
}

/** How long something took, from seconds: "40 sec", "12 min", "1.5 hr". */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  // By what it rounds to: 59.7 seconds is a minute, not 60 seconds.
  if (Math.round(seconds) < 60) return withUnit(Math.round(seconds), 'second');
  if (Math.round(seconds / 60) < 60) return withUnit(Math.round(seconds / 60), 'minute');
  return withUnit(seconds / 3600, 'hour', { maximumFractionDigits: 1 });
}

export function formatRemaining(item: BaseItemDto): string {
  const total = item.RunTimeTicks ?? 0;
  const pos = item.UserData?.PlaybackPositionTicks ?? 0;
  if (!total || !pos) return '';
  const minutes = Math.max(1, Math.round((total - pos) / TICKS_PER_SECOND / 60));
  return t('format.timeLeft', { time: hoursAndMinutes(minutes) });
}

export function formatBytes(bytes?: number | null, decimals = 1): string {
  if (bytes === undefined || bytes === null || bytes < 0) return '—';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const digits = i === 0 ? 0 : decimals;
  return `${formatNumber(bytes / 1024 ** i, { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${units[i]}`;
}

export function formatBitrate(bps?: number | null): string {
  if (!bps) return '';
  if (bps >= 1_000_000) return `${formatNumber(bps / 1_000_000, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} Mbps`;
  return `${formatNumber(Math.round(bps / 1000))} kbps`;
}

export function formatDate(iso?: string | null, opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }): string {
  if (!iso) return '';
  const d = new Date(iso);
  // Exactly zero (1 January 1970) is how a missing date is stored for some files.
  if (Number.isNaN(d.getTime()) || d.getTime() === 0 || d.getFullYear() < 1900) return '';
  return d.toLocaleDateString(currentLanguage(), opts);
}

/** How the server stores a day without a time: midnight, in UTC. */
export const MIDNIGHT = /^\d{4}-\d{2}-\d{2}(T00:00:00(\.0+)?(Z|\+00:00)?)?$/;

/**
 * A day without a time of its own, such as a birthday or an air date: the same day everywhere. As a
 * moment, it would be the evening before in the Americas.
 */
export function formatDay(iso?: string | null, opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }): string {
  if (!iso) return '';
  if (!MIDNIGHT.test(iso)) return formatDate(iso, opts);
  const d = new Date(iso.slice(0, 10));
  // Year 1 is how a missing date is stored.
  if (Number.isNaN(d.getTime()) || d.getUTCFullYear() <= 1) return '';
  return d.toLocaleDateString(currentLanguage(), { ...opts, timeZone: 'UTC' });
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  // Exactly zero (1 January 1970) is how a missing date is stored for some files.
  if (Number.isNaN(d.getTime()) || d.getTime() === 0 || d.getFullYear() < 1900) return '';
  return d.toLocaleString(currentLanguage(), { dateStyle: 'medium', timeStyle: 'short', ...hourCycleOption() });
}

export function formatRelative(iso?: string | null): string {
  if (!iso) return t('format.never');
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()) || d.getFullYear() < 1900) return t('format.never');
  const diff = (Date.now() - d.getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(currentLanguage(), { numeric: 'auto' });
  if (Math.abs(diff) < 60) return t('format.justNow');
  if (Math.abs(diff) < 3600) return rtf.format(-Math.round(diff / 60), 'minute');
  if (Math.abs(diff) < 86400) return rtf.format(-Math.round(diff / 3600), 'hour');
  if (Math.abs(diff) < 86400 * 30) return rtf.format(-Math.round(diff / 86400), 'day');
  if (Math.abs(diff) < 86400 * 365) return rtf.format(-Math.round(diff / (86400 * 30)), 'month');
  return rtf.format(-Math.round(diff / (86400 * 365)), 'year');
}

export function pad2(n?: number | null): string {
  return n === undefined || n === null ? '' : String(n).padStart(2, '0');
}

/** "S1 · E4" style label for episodes. */
export function episodeLabel(item: BaseItemDto, long = false): string {
  if (item.Type !== 'Episode') return '';
  const s = item.ParentIndexNumber;
  const e = item.IndexNumber;
  const eEnd = item.IndexNumberEnd;
  if (long) {
    const parts: string[] = [];
    if (s !== undefined && s !== null) parts.push(s === 0 ? t('format.special') : t('format.season', { number: s }));
    if (e !== undefined && e !== null) parts.push(t('format.episode', { number: eEnd ? `${e}–${eEnd}` : e }));
    return parts.join(' · ');
  }
  const parts: string[] = [];
  if (s !== undefined && s !== null) parts.push(`S${s}`);
  if (e !== undefined && e !== null) parts.push(`E${e}${eEnd ? `-${eEnd}` : ''}`);
  return parts.join(' · ');
}

export function yearRange(item: BaseItemDto): string {
  if (!item.ProductionYear) return '';
  if (item.Type === 'Series') {
    // A day without a time (see formatDay): its year is the same everywhere.
    const end = item.EndDate
      ? MIDNIGHT.test(item.EndDate)
        ? Number(item.EndDate.slice(0, 4))
        : new Date(item.EndDate).getFullYear()
      : null;
    if (item.Status === 'Continuing') return t('format.yearToPresent', { year: item.ProductionYear });
    if (end && end !== item.ProductionYear) return `${item.ProductionYear} – ${end}`;
  }
  return String(item.ProductionYear);
}

/** The things that are counted somewhere in the interface; each has its wording under "count" in the language files. */
export type CountKind =
  'item' | 'artist' | 'track' | 'title' | 'album' | 'show' | 'collection' | 'episode' | 'episodeTitle' | 'seasonTitle';

/** "1 item", "2,340 items": a number with the word for what it counts, in the right form for the number. */
export function plural(n: number, kind: CountKind): string {
  return t(`count.${kind}`, { count: n, n: formatNumber(n) });
}

export function playedPercent(item: BaseItemDto): number {
  const pct = item.UserData?.PlayedPercentage;
  if (pct) return Math.min(100, Math.max(0, pct));
  const total = item.RunTimeTicks ?? 0;
  const pos = item.UserData?.PlaybackPositionTicks ?? 0;
  return total && pos ? Math.min(100, (pos / total) * 100) : 0;
}
