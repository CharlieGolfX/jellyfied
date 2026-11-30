import type { JellyfinApi } from '@/api/client';
import type { BaseItemDto, ItemsResult } from '@/api/types';
import { dayOf, type DayItem, type Playtime } from './playtime';
import { wrapped, type WrappedYear } from './wrapped';

/**
 * Made-up years for trying the year in review (Server dashboard > Debug), played from the library's
 * own titles so that it looks like the real thing. Nothing here is saved or counted anywhere.
 */

export const SAMPLES = ['full', 'binge', 'films', 'shows', 'noArt', 'little'] as const;
export type Sample = (typeof SAMPLES)[number];

const HOUR = 3600;
const ticks = (seconds: number) => seconds * 10_000_000;
const GENRES = ['Drama', 'Comedy', 'Science Fiction', 'Crime', 'Adventure', 'Animation', 'Horror', 'Documentary'];

/** The same numbers every time, so that two looks at a sample can be compared. */
function numbers(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const madeUp = (type: 'Movie' | 'Series', count: number): BaseItemDto[] =>
  Array.from({ length: count }, (_, i) => ({
    Id: `sample-${type}-${i}`,
    Name: type === 'Movie' ? `Sample Film ${i + 1}` : `Sample Show ${i + 1}`,
    Type: type,
    ProductionYear: 1984 + i * 5,
    Genres: [GENRES[i % GENRES.length], GENRES[(i + 3) % GENRES.length]],
  })) as BaseItemDto[];

/** A made-up year with these films and shows. */
export function sampleYear(sample: Sample, year: number, films: BaseItemDto[], shows: BaseItemDto[]): WrappedYear {
  const random = numbers(year);
  const movies = films.length && sample !== 'noArt' ? films : madeUp('Movie', 8);
  const series = shows.length && sample !== 'noArt' ? shows : madeUp('Series', 6);
  const items = new Map<string, BaseItemDto>();
  for (const m of movies) items.set(m.Id, { ...m, RunTimeTicks: m.RunTimeTicks ?? ticks(2 * HOUR) });
  const next = new Map<string, number>();
  const days: Playtime['days'] = {};

  const play = (date: Date, id: string, seconds: number) => {
    const day = (days[dayOf(date)] ??= { v: 0, a: 0, i: {} });
    const item: DayItem = day.i![id] ?? [0, 0, 0];
    day.i![id] = [item[0] + seconds, item[1] + 1, (item[2] ?? 0) + seconds];
    day.v += seconds;
  };
  const watchFilm = (date: Date, film: BaseItemDto) => play(date, film.Id, (items.get(film.Id)!.RunTimeTicks ?? 0) / 10_000_000);
  const watchEpisode = (date: Date, show: BaseItemDto) => {
    const n = (next.get(show.Id) ?? 0) + 1;
    next.set(show.Id, n);
    const id = `${show.Id}-episode-${n}`;
    items.set(id, {
      Id: id,
      Name: `Episode ${n}`,
      Type: 'Episode',
      SeriesId: show.Id,
      SeriesName: show.Name,
      ProductionYear: show.ProductionYear,
      RunTimeTicks: ticks(45 * 60),
    } as BaseItemDto);
    play(date, id, 45 * 60);
  };
  /** Earlier ones more often, so that there are favourites. */
  const pick = (list: BaseItemDto[]) => list[Math.floor(random() ** 1.4 * list.length)];

  if (sample === 'little') {
    play(new Date(year, 2, 14), movies[0].Id, 20 * 60);
  } else {
    for (const date = new Date(year, 0, 1); date.getFullYear() === year; date.setDate(date.getDate() + 1)) {
      const evening = random();
      if (sample !== 'shows' && evening < (sample === 'films' ? 0.35 : 0.16)) watchFilm(date, pick(movies));
      if (sample !== 'films' && evening > 0.5) for (let i = 0; i <= random() * 2; i++) watchEpisode(date, pick(series));
      if (sample === 'full' && random() < 0.5) {
        const day = (days[dayOf(date)] ??= { v: 0, a: 0, i: {} });
        day.a += 40 * 60;
        day.ap = (day.ap ?? 0) + 11;
      }
    }
    if (sample === 'binge') for (let i = 0; i < 9; i++) watchEpisode(new Date(year, 10, 14), series[0]);
  }

  const source = {
    playtime: { version: 2 as const, since: `${year}-01-01`, days },
    items,
    seriesGenres: new Map(series.map((s) => [s.Id, s.Genres ?? []])),
  };
  const art = sample === 'noArt' ? [] : [...movies, ...series];
  return { data: wrapped(source, year), art: new Map(art.map((i) => [i.Id, i])) };
}

export async function loadSample(
  api: JellyfinApi,
  userId: string,
  sample: Sample,
  year: number,
  signal?: AbortSignal,
): Promise<WrappedYear> {
  const some = async (type: string, limit: number) =>
    (
      await api.get<ItemsResult>(
        '/Items',
        {
          userId,
          includeItemTypes: type,
          recursive: true,
          sortBy: 'CommunityRating',
          sortOrder: 'Descending',
          limit,
          fields: 'Genres',
          imageTypes: 'Primary',
        },
        signal,
      )
    ).Items;
  const [films, shows] = await Promise.all([some('Movie', 14), some('Series', 8)]);
  return sampleYear(sample, year, films, shows);
}
