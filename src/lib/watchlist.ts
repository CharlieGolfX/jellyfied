import { useSyncExternalStore } from 'react';
import type { BaseItemDto } from '@/api/types';
import { onPrefPulled, prefChanged } from './prefsBus';
import { readString, writeJson } from '@/lib/storage';

/**
 * "Play later": films, shows and episodes put aside to watch, newest first. Kept with the other
 * preferences that follow the account (see prefsSync), so only Jellyfied sees it and it doesn't
 * show up as a playlist in other Jellyfin apps. What has been watched leaves it by itself.
 */
const KEY = 'jellyfied.watchlist';
/** Enough for anyone's evenings, and small enough to stay one stored preference. */
export const WATCHLIST_MAX = 200;

const TYPES = new Set(['Movie', 'Series', 'Season', 'Episode', 'Video', 'MusicVideo']);

export function supportsWatchlist(item: Pick<BaseItemDto, 'Type'>): boolean {
  return TYPES.has(item.Type);
}

/** Watched all the way through: a film or episode played, a show or season with nothing left. */
export function isFinished(item: Pick<BaseItemDto, 'UserData'> & Partial<Pick<BaseItemDto, 'Type'>>): boolean {
  return Boolean(item.UserData?.Played);
}

export function parseWatchlist(raw: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((x): x is string => typeof x === 'string'))];
  } catch {
    return [];
  }
}

let current = parseWatchlist(readString(KEY));
const listeners = new Set<() => void>();

export function getWatchlist(): string[] {
  return current;
}

export function setWatchlist(ids: string[]) {
  current = ids.slice(0, WATCHLIST_MAX);
  writeJson(KEY, current);
  listeners.forEach((l) => l());
  prefChanged(KEY);
}

export function addToWatchlist(id: string) {
  setWatchlist([id, ...current.filter((x) => x !== id)]);
}

export function removeFromWatchlist(id: string) {
  if (current.includes(id)) setWatchlist(current.filter((x) => x !== id));
}

/** Takes off what no longer belongs there (watched, or gone from the server). */
export function pruneWatchlist(ids: string[]) {
  const drop = new Set(ids);
  if (current.some((x) => drop.has(x))) setWatchlist(current.filter((x) => !drop.has(x)));
}

onPrefPulled(KEY, () => {
  current = parseWatchlist(readString(KEY));
  listeners.forEach((l) => l());
});

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useWatchlist(): string[] {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => [],
  );
}

export function useOnWatchlist(id: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => current.includes(id),
    () => false,
  );
}
