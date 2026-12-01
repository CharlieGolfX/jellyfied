import { beforeEach, describe, expect, it } from 'vitest';
import type { BaseItemDto } from '@/api/types';
import type { DayItem, Playtime } from './playtime';
import { wrapped } from './wrapped';
import { SAMPLES, sampleYear } from './wrappedSample';
import { hasEnough, markWrappedSeen, wrappedSeen, wrappedYear } from './wrappedSeason';

const hour = 36_000_000_000;
const film = (id: string, fields: Partial<BaseItemDto> = {}) =>
  ({ Id: id, Name: id.toUpperCase(), Type: 'Movie', RunTimeTicks: hour, ...fields }) as BaseItemDto;
const episode = (id: string, show: string) =>
  ({ Id: id, Name: id, Type: 'Episode', SeriesId: show, SeriesName: `Show ${show}`, RunTimeTicks: hour / 2 }) as BaseItemDto;
const catalogue = (...list: BaseItemDto[]) => new Map(list.map((i) => [i.Id, i]));

function year(days: Record<string, Record<string, DayItem>>, items: Map<string, BaseItemDto>, since = '2026-01-01') {
  const playtime: Playtime = { version: 2, since, days: {} };
  for (const [day, i] of Object.entries(days)) {
    playtime.days[day] = { v: Object.values(i).reduce((sum, x) => sum + x[0], 0), a: 0, i };
  }
  return wrapped({ playtime, items, seriesGenres: new Map([['s1', ['Crime']]]) }, 2026);
}
const whole: DayItem = [3600, 1, 3600];
const half: DayItem = [1800, 1, 1800];

describe('wrapped', () => {
  it('counts that year only, and ranks by time played', () => {
    const w = year(
      {
        '2025-12-31': { a: whole },
        '2026-01-01': { a: whole },
        '2026-06-01': { b: [5000, 1, 5000], e1: half },
        '2027-01-01': { a: whole },
      },
      catalogue(
        film('a', { Genres: ['Drama'], ProductionYear: 1994 }),
        film('b', { Genres: ['Drama'], ProductionYear: 1999 }),
        episode('e1', 's1'),
      ),
    );
    expect(w.seconds).toBe(10_400);
    expect(w.topFilms.map((f) => f.name)).toEqual(['B', 'A']);
    expect(w.topShows).toEqual([{ id: 's1', name: 'Show s1', seconds: 1800, count: 1 }]);
    expect([w.films, w.episodes, w.shows]).toEqual([2, 1, 1]);
    expect(w.genres.map((g) => g.name)).toEqual(['Drama', 'Crime']);
    expect(w.decade).toEqual({ start: 1990, share: 1 });
    expect(w.months[5]).toBe(6800);
    expect(w.busiestDay?.date).toEqual(new Date(2026, 5, 1));
    expect(w.since).toBeNull();
  });

  it('says from when it was measured, if not from the start of the year', () => {
    expect(year({ '2026-10-21': { a: whole } }, catalogue(film('a')), '2026-10-21').since).toEqual(new Date(2026, 9, 21));
    expect(year({ '2026-10-21': { a: whole } }, catalogue(film('a')), '2025-03-01').since).toBeNull();
  });

  it('finds the longest run of days, across the change to summer time', () => {
    const days = ['2026-03-27', '2026-03-28', '2026-03-29', '2026-03-30', '2026-04-02', '2026-04-03'];
    const w = year(Object.fromEntries(days.map((d) => [d, { a: whole }])), catalogue(film('a')));
    expect([w.streak, w.daysActive]).toEqual([4, 6]);
  });

  it('finds the biggest binge and what was watched again', () => {
    const eps = Array.from({ length: 7 }, (_, i) => episode(`e${i}`, 's1'));
    const w = year(
      { '2026-02-01': { a: whole }, '2026-02-02': { a: whole }, '2026-05-05': Object.fromEntries(eps.map((e) => [e.Id, half])) },
      catalogue(film('a'), ...eps),
    );
    expect(w.binge).toEqual({ id: 's1', name: 'Show s1', episodes: 7, date: new Date(2026, 4, 5) });
    expect(w.rewatched).toMatchObject({ id: 'a', count: 2 });
    expect(w.persona).toBe('binger');
  });

  it('does not take an episode seen twice in a year for two', () => {
    const w = year({ '2026-02-01': { e1: half }, '2026-02-05': { e1: half } }, catalogue(episode('e1', 's1')));
    expect([w.episodes, w.topShows[0].count]).toEqual([1, 1]);
  });

  it('names the weekday, the share of weekends and the active days', () => {
    // A Saturday, a Sunday and a Monday; four minutes don't make a day active, five do.
    const w = year({ '2026-02-07': { a: whole }, '2026-02-08': { a: [300, 0] }, '2026-02-09': { a: [240, 0] } }, catalogue(film('a')));
    expect([w.weekday, w.daysActive, w.streak]).toEqual([6, 2, 2]);
    expect(w.weekendShare).toBeCloseTo(3900 / 4140);
  });

  it('a binge is three episodes of one show on one day, the first day with the most', () => {
    const eps = Array.from({ length: 8 }, (_, i) => episode(`e${i}`, i < 4 ? 's1' : 's2'));
    const on = (...ids: number[]) => Object.fromEntries(ids.map((i) => [`e${i}`, half]));
    expect(year({ '2026-02-01': on(0, 1, 4, 5) }, catalogue(...eps)).binge).toBeNull();
    expect(year({ '2026-02-01': on(0, 1, 2), '2026-03-01': on(4, 5, 6) }, catalogue(...eps)).binge).toMatchObject({
      id: 's1',
      episodes: 3,
    });
    expect(year({ '2026-02-01': on(0, 1, 2), '2026-03-01': on(4, 5, 6, 7) }, catalogue(...eps)).binge).toMatchObject({
      id: 's2',
      episodes: 4,
    });
  });

  it('ranks what was seen again by how often, then by time, and genres by time', () => {
    const again = (n: number, s = 3600): DayItem => [s * n, n, s * n];
    const w = year(
      { '2026-02-02': { a: again(2, 9000), b: again(3), c: again(3, 3000), d: again(1, 99_000) } },
      catalogue(
        film('a', { RunTimeTicks: 90_000_000_000, Genres: ['Drama'] }),
        film('b', { Genres: ['Comedy'] }),
        film('c', { RunTimeTicks: 30_000_000_000, Genres: ['Comedy'] }),
        film('d', { RunTimeTicks: 990_000_000_000, Genres: ['Horror'] }),
      ),
    );
    expect(w.rewatched).toMatchObject({ id: 'b', count: 3 });
    expect(w.genres.map((g) => g.name)).toEqual(['Horror', 'Comedy', 'Drama']);
    expect(w.genres.reduce((sum, g) => sum + g.share, 0)).toBeCloseTo(1);
  });

  it('ignores an episode without its show', () => {
    const w = year({ '2026-02-02': { e: half } }, catalogue({ Id: 'e', Type: 'Episode', Name: 'Lost' } as BaseItemDto));
    expect([w.episodes, w.shows, w.topShows]).toEqual([0, 0, []]);
  });

  describe('what kind of viewer', () => {
    /** `n` days in a row from the 2nd of February, a Monday, with an hour each of the titles given. */
    const run = (n: number, ...ids: string[]) =>
      Object.fromEntries(
        Array.from({ length: n }, (_, i) => {
          const d = new Date(2026, 1, 2 + i);
          const key = `2026-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
          return [key, Object.fromEntries(ids.map((id) => [id, [3600, 0, 0] as DayItem]))];
        }),
      );
    const shared = catalogue(film('a'), film('b'), episode('e1', 's1'), episode('e2', 's2'));

    it('a binger from six episodes in a day, before anything else', () => {
      const eps = Array.from({ length: 6 }, (_, i) => episode(`e${i}`, 's1'));
      const day = (n: number) => ({ '2026-02-02': Object.fromEntries(eps.slice(0, n).map((e) => [e.Id, half])) });
      expect(year(day(6), catalogue(...eps)).persona).toBe('binger');
      expect(year(day(5), catalogue(...eps)).persona).not.toBe('binger');
    });

    it('a rewatcher from the third time', () => {
      expect(year({ '2026-02-02': { a: [10_800, 3, 10_800] } }, shared).persona).toBe('rewatcher');
      expect(year({ '2026-02-02': { a: [7200, 2, 7200] } }, shared).persona).not.toBe('rewatcher');
    });

    it('a regular from 21 days in a row', () => {
      expect(year(run(21, 'a'), shared).persona).toBe('regular');
      expect(year(run(20, 'a'), shared).persona).not.toBe('regular');
    });

    it('a weekender with 55% on weekends, over at least four days', () => {
      const days = { '2026-02-07': { a: [5500, 0, 0] }, '2026-02-09': { a: [1500, 0, 0] }, '2026-02-10': { a: [1500, 0, 0] } } as Record<
        string,
        Record<string, DayItem>
      >;
      expect(year({ ...days, '2026-02-11': { a: [1500, 0, 0] } }, shared).persona).toBe('weekender');
      expect(year({ ...days, '2026-02-11': { a: [1600, 0, 0] } }, shared).persona).not.toBe('weekender');
      expect(year(days, shared).persona).not.toBe('weekender');
    });

    it('a film buff from 65% films, a series fan from 85% shows', () => {
      const split = (films: number, shows: number) => year({ '2026-02-02': { a: [films, 0, 0], e1: [shows, 0, 0] } }, shared).persona;
      expect(split(6500, 3500)).toBe('filmBuff');
      expect(split(6400, 3600)).toBe('allRounder');
      expect(split(1500, 8500)).toBe('seriesFan');
      expect(split(1600, 8400)).toBe('allRounder');
    });

    it('an explorer with seven genres of at least 5%', () => {
      const genres = (n: number) => ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].slice(0, n);
      const of = (n: number) =>
        year({ '2026-02-02': { a: [5000, 0, 0], e1: [5000, 0, 0] } }, catalogue(film('a', { Genres: genres(n) }), episode('e1', 's3')))
          .persona;
      expect(of(7)).toBe('explorer');
      expect(of(6)).toBe('allRounder');
    });
  });

  it('copes with nothing, and with titles that are gone from the server', () => {
    const none = year({}, catalogue());
    expect([none.enough, none.seconds, none.weekday, none.busiestDay, none.persona]).toEqual([false, 0, null, null, 'allRounder']);
    const gone = year({ '2026-02-01': { gone: whole } }, catalogue());
    expect([gone.enough, gone.seconds, gone.topFilms]).toEqual([true, 3600, []]);
  });
});

describe('the sample years', () => {
  it.each(SAMPLES)('%s is the same each time, with or without titles in the library', (sample) => {
    const a = sampleYear(sample, 2026, [], []);
    expect(sampleYear(sample, 2026, [], []).data).toEqual(a.data);
    expect(a.data.enough).toBe(sample !== 'little');
    const own = sampleYear(sample, 2026, [film('mine')], []);
    expect(own.data.topFilms.some((f) => f.name === 'MINE')).toBe(sample !== 'shows' && sample !== 'noArt');
  });

  it('show what they are for', () => {
    expect(sampleYear('binge', 2026, [], []).data.persona).toBe('binger');
    expect(sampleYear('films', 2026, [], []).data.topShows).toEqual([]);
    expect(sampleYear('shows', 2026, [], []).data.topFilms).toEqual([]);
    expect(sampleYear('full', 2026, [], []).data.songPlays).toBeGreaterThan(0);
  });
});

describe('the season', () => {
  beforeEach(() => localStorage.clear());

  it('is December, and January for the year before', () => {
    expect(wrappedYear(new Date(2026, 10, 30))).toBeNull();
    expect(wrappedYear(new Date(2026, 11, 1))).toBe(2026);
    expect(wrappedYear(new Date(2027, 0, 31))).toBe(2026);
    expect(wrappedYear(new Date(2027, 1, 1))).toBeNull();
  });

  it('takes an hour of video that year, and an invitation is shown until seen', () => {
    const playtime: Playtime = { version: 2, days: { '2025-12-31': { v: 9000, a: 0 }, '2026-01-01': { v: 3599, a: 9000 } } };
    expect(hasEnough(playtime, 2026)).toBe(false);
    expect(hasEnough(playtime, 2025)).toBe(true);
    expect(hasEnough({ version: 2, days: { '2026-01-01': { v: 3600, a: 0 } } }, 2026)).toBe(true);
    markWrappedSeen('u1', 2026);
    expect([wrappedSeen('u1', 2026), wrappedSeen('u1', 2027), wrappedSeen('u2', 2026)]).toEqual([true, false, false]);
  });
});
