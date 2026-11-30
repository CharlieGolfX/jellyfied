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
    markWrappedSeen('u1', 2026);
    expect([wrappedSeen('u1', 2026), wrappedSeen('u1', 2027), wrappedSeen('u2', 2026)]).toEqual([true, false, false]);
  });
});
