import { ApiError, type JellyfinApi } from '@/api/client';
import type { BaseItemDto, ItemsResult } from '@/api/types';
import { appPath } from './basePath';
import type { Playtime } from './playtime';

/**
 * Libraries an administrator leaves out of everyone's Your stats and year in review (a children's
 * library, home videos), while the server dashboard still counts them. The choice has to be the
 * same for every user, so Jellyfied's container keeps it (docker/stats-compare.js); without the
 * container nothing is left out.
 *
 * Playtime keeps video per title, so the titles of those libraries are taken out, also for what
 * was played before. Music is only kept as a daily total, so music libraries can't be left out.
 */

const URL_PATH = '/jellyfied-api/stats/settings';

/** Kinds of library whose plays the stats know title by title. Collections and playlists hold no files of their own. */
export function countsInStats(collectionType: string | null | undefined): boolean {
  return !['music', 'books', 'photos', 'boxsets', 'playlists', 'livetv', 'folders'].includes(collectionType ?? '');
}

async function call(api: JellyfinApi, method: 'GET' | 'PUT', body?: unknown): Promise<string[]> {
  const init: RequestInit = {
    method,
    headers: { Authorization: api.authorizationHeader(), 'Content-Type': 'application/json', Accept: 'application/json' },
  };
  if (body !== undefined) init.body = JSON.stringify(body);
  const res = await fetch(appPath(URL_PATH), init);
  type Reply = { excludedLibraries?: unknown; error?: string };
  const data = await (res.json() as Promise<Reply>).catch((): Reply | null => null); // not the container answering
  if (!res.ok || !data || !Array.isArray(data.excludedLibraries)) {
    throw new ApiError(res.ok ? 404 : res.status, data?.error ?? 'Not available');
  }
  return data.excludedLibraries.filter((x): x is string => typeof x === 'string');
}

/** The libraries left out, and whether the container is there to keep such a choice at all. */
export async function readExcludedLibraries(api: JellyfinApi): Promise<{ available: boolean; excluded: string[] }> {
  try {
    return { available: true, excluded: await call(api, 'GET') };
  } catch {
    return { available: false, excluded: [] };
  }
}

export function saveExcludedLibraries(api: JellyfinApi, ids: string[]): Promise<string[]> {
  return call(api, 'PUT', { excludedLibraries: ids });
}

const PAGE = 200;
/** Titles (or shows) looked up one by one at most. */
const MAX_LOOKUPS = 200;
/** Enough for a library someone has played ten thousand things from in a year. */
const MAX_PAGES = 50;

/**
 * Which of the played titles are in the given libraries. Jellyfin can't be asked whether given items
 * are in a library (it ignores the library when ids are given), so each library's items are gone
 * through by when they were last played, newest first, until the plays are older than `since` (the
 * oldest day of the playtime kept). A title whose last play the server no longer knows (marked
 * unplayed since) can't be found that way, so for those the libraries they sit in are asked for,
 * once per show for episodes. Libraries the user can't open are skipped.
 */
export async function playedInLibraries(
  api: JellyfinApi,
  userId: string,
  libraries: string[],
  played: Map<string, BaseItemDto>,
  since: string,
  signal?: AbortSignal,
): Promise<Set<string>> {
  const norm = (id: string) => id.replaceAll('-', '').toLowerCase();
  const left = new Set(libraries.map(norm));
  const found = new Set<string>();
  // Only libraries this user can open: Jellyfin answers a search in any other one with 401, as if the
  // session had ended, and nothing from them can be in the stats anyway.
  const views = await api.get<ItemsResult>('/UserViews', { userId }, signal);
  const visible = new Set(views.Items.map((v) => norm(v.Id)));
  for (const parentId of libraries.filter((id) => visible.has(norm(id)))) {
    for (let page = 0; page < MAX_PAGES; page++) {
      const result = await api.get<ItemsResult>(
        '/Items',
        {
          userId,
          parentId,
          recursive: true,
          includeItemTypes: ['Movie', 'Episode', 'Video', 'MusicVideo'],
          sortBy: 'DatePlayed',
          sortOrder: 'Descending',
          startIndex: page * PAGE,
          limit: PAGE,
          enableImages: false,
        },
        signal,
      );
      let done = result.Items.length < PAGE;
      for (const item of result.Items) {
        const last = item.UserData?.LastPlayedDate;
        if (!last || last < since) {
          done = true;
          break;
        }
        if (played.has(item.Id)) found.add(item.Id);
      }
      if (done) break;
    }
  }

  // Titles the search above could have missed: ask where they are, a show once for its episodes.
  const unsure = [...played.values()].filter((item) => {
    const last = item.UserData?.LastPlayedDate;
    return !found.has(item.Id) && (!last || last < since);
  });
  const byOwner = new Map<string, string[]>();
  for (const item of unsure) {
    const owner = item.SeriesId ?? item.Id;
    byOwner.set(owner, [...(byOwner.get(owner) ?? []), item.Id]);
  }
  for (const [owner, ids] of [...byOwner].slice(0, MAX_LOOKUPS)) {
    const ancestors = await api.get<BaseItemDto[]>(`/Items/${owner}/Ancestors`, { userId }, signal).catch(() => []);
    if (ancestors.some((a) => left.has(norm(a.Id)))) ids.forEach((id) => found.add(id));
  }
  return found;
}

/** The playtime without these titles: their time comes off each day's video total. A copy; music stays. */
export function excludeFromPlaytime(playtime: Playtime, ids: Set<string>): Playtime {
  const days: Playtime['days'] = {};
  for (const [day, totals] of Object.entries(playtime.days)) {
    if (!totals.i || !Object.keys(totals.i).some((id) => ids.has(id))) {
      days[day] = totals;
      continue;
    }
    const kept: NonNullable<typeof totals.i> = {};
    let removed = 0;
    for (const [id, entry] of Object.entries(totals.i)) {
      if (ids.has(id)) removed += entry[0];
      else kept[id] = entry;
    }
    days[day] = { ...totals, v: Math.max(0, totals.v - removed), i: kept };
  }
  return { ...playtime, days };
}
