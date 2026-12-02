import { useSyncExternalStore } from 'react';
import type { BaseItemDto } from '@/api/types';
import { onPrefPulled, prefChanged } from './prefsBus';
import { readString, writeString } from '@/lib/storage';

/**
 * Notifications about new media in the user's favorites: new episodes of favorite shows (one
 * notification per show) and new albums by favorite artists. When the bell was last opened is
 * kept with the account (see prefsSync), so what was read on one device is read on all of them.
 */
export interface MediaNotification {
  key: string;
  /** What it opens. */
  itemId: string;
  kind: 'episodes' | 'album';
  title: string;
  /** The newest episode, for a single one. */
  episode?: BaseItemDto;
  artist?: string;
  /** How many new episodes. */
  count: number;
  /** When the newest of them arrived. */
  date: string;
  /** For the picture. */
  item: BaseItemDto;
}

const KEY = 'jellyfied.notificationsSeen';
/** Before the bell has ever been opened, what arrived in these last days counts as new. */
const FIRST_DAYS = 3;
/** How far back the bell looks. */
export const NOTIFICATION_DAYS = 30;

export function buildNotifications(episodes: BaseItemDto[], albums: BaseItemDto[], favoriteSeries: Set<string>): MediaNotification[] {
  const bySeries = new Map<string, MediaNotification>();
  for (const e of episodes) {
    if (!e.SeriesId || !favoriteSeries.has(e.SeriesId) || e.UserData?.Played || !e.DateCreated) continue;
    const n = bySeries.get(e.SeriesId);
    if (!n) {
      bySeries.set(e.SeriesId, {
        key: `series:${e.SeriesId}`,
        itemId: e.SeriesId,
        kind: 'episodes',
        title: e.SeriesName ?? '',
        episode: e,
        count: 1,
        date: e.DateCreated,
        item: e,
      });
    } else {
      n.count++;
      if (e.DateCreated > n.date) Object.assign(n, { date: e.DateCreated, episode: e, item: e });
    }
  }
  const fromAlbums: MediaNotification[] = albums
    .filter((a) => a.DateCreated)
    .map((a) => ({
      key: `album:${a.Id}`,
      itemId: a.Id,
      kind: 'album',
      title: a.Name ?? '',
      artist: a.AlbumArtist ?? a.Artists?.[0] ?? undefined,
      count: 1,
      date: a.DateCreated!,
      item: a,
    }));
  return [...bySeries.values(), ...fromAlbums].sort((a, b) => b.date.localeCompare(a.date));
}

/** When the bell counts from: when it was last opened, or a few days back at first. */
export function seenSince(seen: string | null, now = new Date()): string {
  return seen ?? new Date(now.getTime() - FIRST_DAYS * 86_400_000).toISOString();
}

export function unreadCount(list: MediaNotification[], since: string): number {
  const from = Date.parse(since);
  return list.filter((n) => Date.parse(n.date) > from).length;
}

let seen = readString(KEY);
const listeners = new Set<() => void>();

export function getNotificationsSeen(): string | null {
  return seen;
}

export function markNotificationsSeen(now = new Date()) {
  seen = now.toISOString();
  writeString(KEY, seen);
  listeners.forEach((l) => l());
  prefChanged(KEY);
}

onPrefPulled(KEY, () => {
  seen = readString(KEY);
  listeners.forEach((l) => l());
});

export function useNotificationsSeen(): string | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => seen,
    () => null,
  );
}
