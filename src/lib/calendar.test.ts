import { describe, expect, it } from 'vitest';
import type { BaseItemDto } from '@/api/types';
import { airDay, inLibrary, localDay, missingByShow, upcomingByDay } from './calendar';

const ep = (id: string, over: Partial<BaseItemDto>): BaseItemDto =>
  ({
    Id: id,
    Type: 'Episode',
    SeriesId: 'show-a',
    SeriesName: 'Alpha',
    ParentIndexNumber: 1,
    IndexNumber: 1,
    LocationType: 'Virtual',
    ...over,
  }) as BaseItemDto;

// Noon local time, so a day either side stays the same day whatever the time zone.
const now = new Date(2026, 11, 21, 12, 0, 0);

describe('airDay', () => {
  it('keeps a day without a time as that day, wherever you are', () => {
    expect(airDay('2026-12-24T00:00:00.0000000Z')).toBe('2026-12-24');
    expect(airDay('2026-12-24')).toBe('2026-12-24');
  });

  it('puts a time of its own on the local day', () => {
    const at = new Date(2026, 11, 24, 21, 30);
    expect(airDay(at.toISOString())).toBe(localDay(at));
  });
});

describe('inLibrary', () => {
  it('is true for a file and false for a placeholder', () => {
    expect(inLibrary(ep('1', { LocationType: 'FileSystem' }))).toBe(true);
    expect(inLibrary(ep('1', { LocationType: 'Virtual' }))).toBe(false);
  });
});

describe('upcomingByDay', () => {
  const list = [
    ep('later', { PremiereDate: '2026-12-30T00:00:00Z', IndexNumber: 3 }),
    ep('today-b', { PremiereDate: '2026-12-21T00:00:00Z', SeriesId: 'show-b', SeriesName: 'Beta' }),
    ep('today-a', { PremiereDate: '2026-12-21T00:00:00Z' }),
    ep('past', { PremiereDate: '2026-12-20T00:00:00Z' }),
    ep('far', { PremiereDate: '2027-03-01T00:00:00Z' }),
    ep('undated', {}),
  ];

  it('groups by day from today to the end of the window, in order', () => {
    const days = upcomingByDay(list, { now, days: 28 });
    expect(days.map((d) => d.day)).toEqual(['2026-12-21', '2026-12-30']);
    expect(days[0].episodes.map((e) => e.Id)).toEqual(['today-a', 'today-b']);
  });

  it('keeps only the shows asked for', () => {
    const days = upcomingByDay(list, { now, days: 28, series: new Set(['show-b']) });
    expect(days.flatMap((d) => d.episodes.map((e) => e.Id))).toEqual(['today-b']);
  });
});

describe('missingByShow', () => {
  const list = [
    ep('a2', { PremiereDate: '2020-01-08T00:00:00Z', IndexNumber: 2 }),
    ep('a1', { PremiereDate: '2020-01-01T00:00:00Z', IndexNumber: 1 }),
    ep('a-s2', { PremiereDate: '2021-01-01T00:00:00Z', ParentIndexNumber: 2 }),
    ep('a-special', { PremiereDate: '2020-06-01T00:00:00Z', ParentIndexNumber: 0 }),
    ep('a-have', { PremiereDate: '2020-01-15T00:00:00Z', IndexNumber: 3, LocationType: 'FileSystem' }),
    ep('a-today', { PremiereDate: '2026-12-21T00:00:00Z', IndexNumber: 9 }),
    ep('b1', { PremiereDate: '2019-01-01T00:00:00Z', SeriesId: 'show-b', SeriesName: 'Beta' }),
  ];

  it('groups aired placeholders by show and season, without specials, files or what airs today', () => {
    const shows = missingByShow(list, { now });
    expect(shows.map((s) => [s.name, s.count])).toEqual([
      ['Alpha', 3],
      ['Beta', 1],
    ]);
    expect(shows[0].seasons.map((s) => [s.season, s.episodes.map((e) => e.Id)])).toEqual([
      [1, ['a1', 'a2']],
      [2, ['a-s2']],
    ]);
  });

  it('adds specials when asked, and keeps to the shows asked for', () => {
    const shows = missingByShow(list, { now, specials: true, series: new Set(['show-a']) });
    expect(shows).toHaveLength(1);
    expect(shows[0].seasons[0]).toMatchObject({ season: 0 });
    expect(shows[0].count).toBe(4);
  });
});
