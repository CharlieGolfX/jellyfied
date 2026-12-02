import { useSyncExternalStore } from 'react';
import type { JellyfinApi } from '@/api/client';
import type { ItemCounts, ItemsResult, VirtualFolderInfo } from '@/api/types';
import { onPrefPulled, prefChanged } from '@/lib/prefsBus';
import { readString, writeJson } from '@/lib/storage';

/**
 * Which libraries the dashboard's numbers (films, shows, episodes, songs, and the storage of each
 * library) take in. The libraries left out are kept, not the ones counted, so a library added later
 * counts until it is left out too. Follows the administrator's account (see prefsSync).
 */
const KEY = 'jellyfied.dashboardLibraries';

export function parseExcluded(raw: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(parsed) ? [...new Set(parsed.filter((x): x is string => typeof x === 'string'))] : [];
  } catch {
    return [];
  }
}

let excluded = parseExcluded(readString(KEY));
const listeners = new Set<() => void>();

export function getExcludedLibraries(): string[] {
  return excluded;
}

export function setLibraryCounted(id: string, counted: boolean) {
  const next = counted ? excluded.filter((x) => x !== id) : [...excluded.filter((x) => x !== id), id];
  excluded = next;
  writeJson(KEY, next.length ? next : null);
  listeners.forEach((l) => l());
  prefChanged(KEY);
}

onPrefPulled(KEY, () => {
  excluded = parseExcluded(readString(KEY));
  listeners.forEach((l) => l());
});

export function useExcludedLibraries(): string[] {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => excluded,
    () => [],
  );
}

/** Whether a library is left out; ids are compared the way the server may write them, with or without dashes. */
export function isExcluded(excludedIds: string[], id: string): boolean {
  const norm = (x: string) => x.replaceAll('-', '').toLowerCase();
  return excludedIds.some((x) => norm(x) === norm(id));
}

const ALL_TYPES = ['Movie', 'Series', 'Episode', 'Audio'];

/** The kinds of item counted that a library of this type can hold. */
export function countTypesFor(collectionType: string | null | undefined): string[] {
  switch (collectionType) {
    case 'movies':
      return ['Movie'];
    case 'tvshows':
      return ['Series', 'Episode'];
    case 'music':
      return ['Audio'];
    case undefined:
    case null:
    case '':
    case 'mixed':
      return ALL_TYPES;
    default:
      return [];
  }
}

const FIELD: Record<string, keyof ItemCounts> = {
  Movie: 'MovieCount',
  Series: 'SeriesCount',
  Episode: 'EpisodeCount',
  Audio: 'SongCount',
};

export type LibraryCounts = Pick<ItemCounts, 'MovieCount' | 'SeriesCount' | 'EpisodeCount' | 'SongCount'>;

/**
 * Films, shows, episodes and songs in the given libraries. Jellyfin's own counts cover the whole
 * server, so each library is counted on its own (only the number is asked for, not the items).
 */
export async function countLibraries(
  api: JellyfinApi,
  libraries: Pick<VirtualFolderInfo, 'ItemId' | 'Name' | 'CollectionType'>[],
): Promise<LibraryCounts> {
  const counts: LibraryCounts = { MovieCount: 0, SeriesCount: 0, EpisodeCount: 0, SongCount: 0 };
  await Promise.all(
    libraries.flatMap((lib) =>
      countTypesFor(lib.CollectionType).map(async (type) => {
        const result = await api.get<ItemsResult>('/Items', {
          userId: api.userId,
          parentId: lib.ItemId,
          recursive: true,
          includeItemTypes: type,
          isMissing: false,
          limit: 0,
          enableTotalRecordCount: true,
          enableImages: false,
          enableUserData: false,
        });
        const field = FIELD[type] as keyof LibraryCounts;
        counts[field] = (counts[field] ?? 0) + (result.TotalRecordCount ?? 0);
      }),
    ),
  );
  return counts;
}
