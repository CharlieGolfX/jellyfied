import type { BaseItemDto } from '@/api/types';

/** The kinds of problem the library health page looks for, in the order it shows them. */
export const CHECKS = ['unreadable', 'duplicates', 'unidentified', 'noPoster', 'noBackdrop', 'noOverview', 'noTrickplay'] as const;
export type CheckId = (typeof CHECKS)[number];

/** An item with the library it was found in. */
export interface Found {
  item: BaseItemDto;
  library: string;
}

export type HealthReport = Record<CheckId, Found[][]>;

/** What the checks need of each item, besides what the server always sends. */
export const HEALTH_FIELDS = ['ProviderIds', 'Overview', 'Path', 'Trickplay'];
export const HEALTH_TYPES = ['Movie', 'Series', 'Episode', 'Video', 'MusicVideo'];

const VIDEO = new Set(['Movie', 'Episode', 'Video', 'MusicVideo']);
/** Films and shows: what metadata providers describe and artwork is found for. */
const TITLE = new Set(['Movie', 'Series']);
/** The provider IDs that say an item was identified, and that two items share when they are the same title. */
const IDS = ['Tmdb', 'Imdb', 'Tvdb'];

function providerId(item: BaseItemDto, name: string): string | undefined {
  const ids = item.ProviderIds as Record<string, string | null | undefined> | null | undefined;
  const value = ids?.[name];
  return value ? value : undefined;
}

/** What it is about this item that is wrong, for the single-item checks. */
export function itemProblems(item: BaseItemDto, { trickplay }: { trickplay: boolean }): CheckId[] {
  const found: CheckId[] = [];
  if (VIDEO.has(item.Type ?? '') && !item.RunTimeTicks) found.push('unreadable');
  if (TITLE.has(item.Type ?? '')) {
    if (!IDS.some((id) => providerId(item, id))) found.push('unidentified');
    if (!item.ImageTags?.Primary) found.push('noPoster');
    if (!item.BackdropImageTags?.length) found.push('noBackdrop');
    if (!item.Overview?.trim()) found.push('noOverview');
  }
  // Trickplay is only made for what can be read, and only in libraries that make it.
  if (trickplay && VIDEO.has(item.Type ?? '') && item.RunTimeTicks && !Object.keys(item.Trickplay ?? {}).length) found.push('noTrickplay');
  return found;
}

/**
 * Items that are the same title more than once: films or shows with the same provider ID, and
 * episodes with the same number in the same season of a show.
 */
export function findDuplicates(found: Found[]): Found[][] {
  const groups = new Map<string, Found[]>();
  const add = (key: string, f: Found) => {
    const list = groups.get(key);
    if (list) {
      // The same title can be in several libraries' answers: it is no duplicate of itself.
      if (!list.some((other) => other.item.Id === f.item.Id)) list.push(f);
    } else groups.set(key, [f]);
  };
  for (const f of found) {
    const { item } = f;
    if (TITLE.has(item.Type ?? '')) {
      for (const id of IDS) {
        const value = providerId(item, id);
        if (value) add(`${item.Type}:${id}:${value}`, f);
      }
    } else if (
      item.Type === 'Episode' &&
      item.SeriesId &&
      item.ParentIndexNumber !== undefined &&
      item.ParentIndexNumber !== null &&
      item.IndexNumber !== undefined &&
      item.IndexNumber !== null
    ) {
      add(`Episode:${item.SeriesId}:${item.ParentIndexNumber}:${item.IndexNumber}`, f);
    }
  }
  // One title can share several IDs: keep each set of items once.
  const seen = new Set<string>();
  const out: Found[][] = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const key = list
      .map((f) => f.item.Id)
      .sort()
      .join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(list);
  }
  return out.sort((a, b) => sortName(a[0].item).localeCompare(sortName(b[0].item)));
}

function sortName(item: BaseItemDto): string {
  return item.Type === 'Episode'
    ? `${item.SeriesName ?? ''} ${String(item.ParentIndexNumber ?? 0).padStart(3, '0')} ${String(item.IndexNumber ?? 0).padStart(4, '0')}`
    : (item.Name ?? '');
}

export function emptyReport(): HealthReport {
  return Object.fromEntries(CHECKS.map((c) => [c, []])) as unknown as HealthReport;
}

/**
 * Collects what is found library by library. Every single-item problem is a group of one; the
 * duplicates are worked out at the end, across libraries.
 */
export class HealthCollector {
  private all: Found[] = [];
  private report = emptyReport();

  add(items: BaseItemDto[], library: string, opts: { trickplay: boolean }) {
    for (const item of items) {
      const f = { item, library };
      this.all.push(f);
      for (const problem of itemProblems(item, opts)) this.report[problem].push([f]);
    }
  }

  finish(): HealthReport {
    const report = { ...this.report, duplicates: findDuplicates(this.all) };
    for (const c of CHECKS)
      if (c !== 'duplicates') report[c] = [...report[c]].sort((a, b) => sortName(a[0].item).localeCompare(sortName(b[0].item)));
    return report;
  }
}
