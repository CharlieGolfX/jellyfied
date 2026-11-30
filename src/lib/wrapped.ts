import type { JellyfinApi } from '@/api/client';
import type { BaseItemDto, ItemsResult } from '@/api/types';
import { parseDay } from './playtime';
import { loadStatsSource, type StatsSource } from './statsCompare';
import { playsByDay } from './watchStats';
import { ENOUGH_SECONDS } from './wrappedSeason';

/** A user's year in review, worked out from the same measured playtime as Your stats (see playtime.ts). */

export interface TopTitle {
  id: string;
  name: string;
  seconds: number;
  /** Times a film was played through, or different episodes of a show. */
  count: number;
}

/** What kind of viewer the year shows, by the first of these that fits. */
export type Persona = 'binger' | 'rewatcher' | 'regular' | 'weekender' | 'filmBuff' | 'seriesFan' | 'explorer' | 'allRounder';

export interface Wrapped {
  year: number;
  /** When measuring started, if that was after the year did. */
  since: Date | null;
  enough: boolean;
  /** Seconds of video and of music played. */
  seconds: number;
  musicSeconds: number;
  songPlays: number;
  /** Different films and episodes played through, and the shows those belong to. */
  films: number;
  episodes: number;
  shows: number;
  /** By time played, most first. */
  topShows: TopTitle[];
  topFilms: TopTitle[];
  /** By time played, most first; `share` of the time of everything with a genre. A title counts towards each of its genres. */
  genres: { name: string; seconds: number; share: number }[];
  /** Seconds of video per month, January first. */
  months: number[];
  busiestDay: { date: Date; seconds: number } | null;
  /** The weekday with the most video: 0 is Sunday. */
  weekday: number | null;
  /** Share of the video played on Saturdays and Sundays. */
  weekendShare: number;
  daysActive: number;
  /** The most days in a row with video. */
  streak: number;
  /** The most different episodes of a show played through on one day, from three. */
  binge: { id: string; name: string; episodes: number; date: Date } | null;
  /** The film played through most often, from twice. */
  rewatched: TopTitle | null;
  /** The decade of the films and shows played most, by time. */
  decade: { start: number; share: number } | null;
  persona: Persona;
}

const DAY = 86_400_000;
/** Days in a row count the days on which at least this many seconds were played. */
const ACTIVE_SECONDS = 300;
const add = <K>(map: Map<K, number>, key: K, n: number) => map.set(key, (map.get(key) ?? 0) + n);
const largest = <K>(map: Map<K, number>) => [...map].sort((a, b) => b[1] - a[1])[0] as [K, number] | undefined;
const byTime = (a: TopTitle, b: TopTitle) => b.seconds - a.seconds || a.name.localeCompare(b.name);

export function wrapped(source: StatsSource, year: number): Wrapped {
  const { playtime, items, seriesGenres } = source;
  const days = Object.keys(playtime.days)
    .filter((day) => day.startsWith(`${year}-`))
    .sort();
  const plays = playsByDay(playtime, items);

  let seconds = 0;
  let musicSeconds = 0;
  let songPlays = 0;
  let weekend = 0;
  let busiestDay: Wrapped['busiestDay'] = null;
  let binge: Wrapped['binge'] = null;
  let streak = 0;
  let run = 0;
  let lastActive = 0;
  let daysActive = 0;
  const months = Array.from({ length: 12 }, () => 0);
  const weekdays = new Map<number, number>();
  const films = new Map<string, TopTitle>();
  const shows = new Map<string, TopTitle>();
  const episodesPlayed = new Set<string>();
  const showsPlayed = new Set<string>();
  const genres = new Map<string, number>();
  const decades = new Map<number, number>();

  for (const day of days) {
    const total = playtime.days[day];
    const date = parseDay(day);
    seconds += total.v;
    musicSeconds += total.a;
    songPlays += total.ap ?? 0;
    months[date.getMonth()] += total.v;
    if (total.v > 0) add(weekdays, date.getDay(), total.v);
    if (date.getDay() % 6 === 0) weekend += total.v;
    if (total.v > (busiestDay?.seconds ?? 0)) busiestDay = { date, seconds: total.v };
    if (total.v >= ACTIVE_SECONDS) {
      daysActive++;
      // Rounded, as the day the clocks change is an hour shorter or longer.
      run = lastActive && Math.round((date.getTime() - lastActive) / DAY) === 1 ? run + 1 : 1;
      lastActive = date.getTime();
      streak = Math.max(streak, run);
    }

    const today = new Map<string, { name: string; episodes: number }>();
    for (const [id, [s]] of Object.entries(total.i ?? {})) {
      const item = items.get(id);
      if (!item) continue;
      const played = plays.get(id)?.get(day) ?? 0;
      if (item.Type === 'Movie') {
        const film = films.get(id) ?? { id, name: item.Name ?? '', seconds: 0, count: 0 };
        films.set(id, film);
        film.seconds += s;
        film.count += played;
      } else if (item.Type === 'Episode' && item.SeriesId) {
        const show = shows.get(item.SeriesId) ?? { id: item.SeriesId, name: item.SeriesName ?? '', seconds: 0, count: 0 };
        shows.set(item.SeriesId, show);
        show.seconds += s;
        if (played) {
          showsPlayed.add(item.SeriesId);
          if (!episodesPlayed.has(id)) show.count++;
          episodesPlayed.add(id);
          const sofar = today.get(item.SeriesId) ?? { name: show.name, episodes: 0 };
          today.set(item.SeriesId, { ...sofar, episodes: sofar.episodes + 1 });
        }
      }
      const names = item.Genres?.length ? item.Genres : item.SeriesId ? (seriesGenres.get(item.SeriesId) ?? []) : [];
      for (const name of names) add(genres, name, s);
      if (item.ProductionYear) add(decades, Math.floor(item.ProductionYear / 10) * 10, s);
    }
    for (const [id, { name, episodes }] of today) {
      if (episodes >= 3 && episodes > (binge?.episodes ?? 0)) binge = { id, name, episodes, date };
    }
  }

  const genreTotal = [...genres.values()].reduce((sum, s) => sum + s, 0);
  const decadeTotal = [...decades.values()].reduce((sum, s) => sum + s, 0);
  const decade = largest(decades);
  const topFilms = [...films.values()].sort(byTime);
  const topShows = [...shows.values()].sort(byTime);
  const filmSeconds = topFilms.reduce((sum, f) => sum + f.seconds, 0);
  const showSeconds = topShows.reduce((sum, f) => sum + f.seconds, 0);
  const rewatched = topFilms.filter((f) => f.count > 1).sort((a, b) => b.count - a.count || byTime(a, b))[0] ?? null;
  const since =
    playtime.since && playtime.since > `${year}-01-01` && playtime.since.startsWith(`${year}-`) ? parseDay(playtime.since) : null;

  const result: Omit<Wrapped, 'persona'> = {
    year,
    since,
    enough: seconds >= ENOUGH_SECONDS,
    seconds,
    musicSeconds,
    songPlays,
    films: topFilms.filter((f) => f.count > 0).length,
    episodes: episodesPlayed.size,
    shows: showsPlayed.size,
    topShows: topShows.slice(0, 5),
    topFilms: topFilms.slice(0, 5),
    genres: [...genres]
      .map(([name, s]) => ({ name, seconds: s, share: genreTotal ? s / genreTotal : 0 }))
      .sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name)),
    months,
    busiestDay,
    weekday: largest(weekdays)?.[0] ?? null,
    weekendShare: seconds ? weekend / seconds : 0,
    daysActive,
    streak,
    binge,
    rewatched,
    decade: decade && decadeTotal ? { start: decade[0], share: decade[1] / decadeTotal } : null,
  };
  return { ...result, persona: persona(result, filmSeconds, showSeconds) };
}

function persona(w: Omit<Wrapped, 'persona'>, filmSeconds: number, showSeconds: number): Persona {
  const titled = filmSeconds + showSeconds;
  if ((w.binge?.episodes ?? 0) >= 6) return 'binger';
  if ((w.rewatched?.count ?? 0) >= 3) return 'rewatcher';
  if (w.streak >= 21) return 'regular';
  if (w.weekendShare >= 0.55 && w.daysActive >= 4) return 'weekender';
  if (titled && filmSeconds / titled >= 0.65) return 'filmBuff';
  if (titled && showSeconds / titled >= 0.85) return 'seriesFan';
  if (w.genres.filter((g) => g.share >= 0.05).length >= 7) return 'explorer';
  return 'allRounder';
}

/** A year with the pictures it is shown with: the films and shows it names, by id. */
export interface WrappedYear {
  data: Wrapped;
  art: Map<string, BaseItemDto>;
}

export async function loadWrapped(api: JellyfinApi, userId: string, year: number, signal?: AbortSignal): Promise<WrappedYear> {
  const data = wrapped(await loadStatsSource(api, userId, signal), year);
  const ids = [
    ...new Set([...data.topShows, ...data.topFilms, ...(data.rewatched ? [data.rewatched] : [])].map((x) => x.id)),
    ...(data.binge && !data.topShows.some((s) => s.id === data.binge!.id) ? [data.binge.id] : []),
  ];
  if (!ids.length) return { data, art: new Map() };
  const found = await api.get<ItemsResult>('/Items', { userId, ids: ids.join(',') }, signal);
  return { data, art: new Map(found.Items.map((i) => [i.Id, i])) };
}
