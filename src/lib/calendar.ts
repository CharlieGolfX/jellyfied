import type { BaseItemDto } from '@/api/types';
import { MIDNIGHT } from '@/lib/format';

/** How far ahead the Upcoming tab looks. */
export const UPCOMING_DAYS = 28;

const pad = (n: number) => String(n).padStart(2, '0');

/** A local day as YYYY-MM-DD. */
export function localDay(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * The day an episode airs, as YYYY-MM-DD. Most air dates are a day without a time, stored as
 * midnight UTC: that day, wherever you are. One with a time of its own falls on the local day.
 */
export function airDay(iso: string): string {
  if (MIDNIGHT.test(iso)) return iso.slice(0, 10);
  return localDay(new Date(iso));
}

/** In the library (a file), rather than a placeholder Jellyfin made from the show's metadata. */
export function inLibrary(episode: BaseItemDto): boolean {
  return episode.LocationType !== 'Virtual';
}

const byEpisode = (a: BaseItemDto, b: BaseItemDto) =>
  (a.ParentIndexNumber ?? 0) - (b.ParentIndexNumber ?? 0) || (a.IndexNumber ?? 0) - (b.IndexNumber ?? 0);

export interface AirDay {
  day: string;
  episodes: BaseItemDto[];
}

/**
 * Episodes that air from today to `days` ahead, by day, of the shows in `series` (every show
 * without it).
 */
export function upcomingByDay(
  episodes: BaseItemDto[],
  { now, days = UPCOMING_DAYS, series }: { now: Date; days?: number; series?: Set<string> },
): AirDay[] {
  const first = localDay(now);
  const last = localDay(new Date(now.getTime() + days * 86_400_000));
  const map = new Map<string, BaseItemDto[]>();
  for (const e of episodes) {
    if (!e.PremiereDate || (series && !series.has(e.SeriesId ?? ''))) continue;
    const day = airDay(e.PremiereDate);
    if (day < first || day > last) continue;
    const list = map.get(day);
    if (list) list.push(e);
    else map.set(day, [e]);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, list]) => ({
      day,
      episodes: list.sort(
        (a, b) =>
          (a.PremiereDate ?? '').localeCompare(b.PremiereDate ?? '') ||
          (a.SeriesName ?? '').localeCompare(b.SeriesName ?? '') ||
          byEpisode(a, b),
      ),
    }));
}

export interface MissingSeason {
  /** The season's number, null when it has none. */
  season: number | null;
  episodes: BaseItemDto[];
}

export interface MissingShow {
  seriesId: string;
  name: string;
  /** An episode of the show, for its poster. */
  item: BaseItemDto;
  count: number;
  seasons: MissingSeason[];
}

/**
 * Episodes that aired before today and are not in the library, by show and season. Specials
 * (season 0) only with `specials`.
 */
export function missingByShow(
  episodes: BaseItemDto[],
  { now, series, specials = false }: { now: Date; series?: Set<string>; specials?: boolean },
): MissingShow[] {
  const today = localDay(now);
  const shows = new Map<string, MissingShow>();
  for (const e of episodes) {
    if (inLibrary(e) || !e.SeriesId || !e.PremiereDate) continue;
    if (series && !series.has(e.SeriesId)) continue;
    if (!specials && e.ParentIndexNumber === 0) continue;
    if (airDay(e.PremiereDate) >= today) continue;
    let show = shows.get(e.SeriesId);
    if (!show) {
      show = { seriesId: e.SeriesId, name: e.SeriesName ?? '', item: e, count: 0, seasons: [] };
      shows.set(e.SeriesId, show);
    }
    const number = e.ParentIndexNumber ?? null;
    let season = show.seasons.find((s) => s.season === number);
    if (!season) {
      season = { season: number, episodes: [] };
      show.seasons.push(season);
    }
    season.episodes.push(e);
    show.count++;
  }
  for (const show of shows.values()) {
    show.seasons.sort((a, b) => (a.season ?? -1) - (b.season ?? -1));
    for (const s of show.seasons) s.episodes.sort(byEpisode);
  }
  return [...shows.values()].sort((a, b) => a.name.localeCompare(b.name));
}
