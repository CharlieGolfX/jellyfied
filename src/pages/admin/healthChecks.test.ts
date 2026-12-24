import { describe, expect, it } from 'vitest';
import type { BaseItemDto } from '@/api/types';
import { findDuplicates, HealthCollector, itemProblems, type Found } from './healthChecks';

const good = {
  RunTimeTicks: 60_000_000_000,
  ProviderIds: { Tmdb: '1' },
  ImageTags: { Primary: 'p' },
  BackdropImageTags: ['b'],
  Overview: 'About it',
  Trickplay: { source: { 320: {} } },
};
const item = (id: string, over: Partial<BaseItemDto> = {}): BaseItemDto =>
  ({ Id: id, Name: id, Type: 'Movie', ...good, ...over }) as BaseItemDto;
const found = (i: BaseItemDto, library = 'Films'): Found => ({ item: i, library });

describe('itemProblems', () => {
  it('finds nothing wrong with a complete film', () => {
    expect(itemProblems(item('ok'), { trickplay: true })).toEqual([]);
  });

  it('finds what a film is missing', () => {
    const bare = item('bare', { ProviderIds: {}, ImageTags: {}, BackdropImageTags: [], Overview: ' ', Trickplay: {} });
    expect(itemProblems(bare, { trickplay: true })).toEqual(['unidentified', 'noPoster', 'noBackdrop', 'noOverview', 'noTrickplay']);
  });

  it('counts a video without a duration as unreadable, and asks no trickplay of it', () => {
    expect(itemProblems(item('broken', { RunTimeTicks: undefined, Trickplay: {} }), { trickplay: true })).toEqual(['unreadable']);
  });

  it('only asks for trickplay in libraries that make it', () => {
    expect(itemProblems(item('x', { Trickplay: undefined }), { trickplay: false })).toEqual([]);
  });

  it('asks no metadata or artwork of an episode, and no duration of a show', () => {
    expect(itemProblems(item('ep', { Type: 'Episode', ProviderIds: {}, ImageTags: {}, Overview: '' }), { trickplay: false })).toEqual([]);
    expect(itemProblems(item('show', { Type: 'Series', RunTimeTicks: undefined }), { trickplay: true })).toEqual([]);
  });
});

describe('findDuplicates', () => {
  it('groups films with a shared ID once, even when they share several', () => {
    const a = found(item('a', { ProviderIds: { Tmdb: '7', Imdb: 'tt7' } }));
    const b = found(item('b', { ProviderIds: { Tmdb: '7', Imdb: 'tt7' } }), 'Other films');
    const c = found(item('c', { ProviderIds: { Tmdb: '8' } }));
    const groups = findDuplicates([a, b, c]);
    expect(groups.map((g) => g.map((f) => f.item.Id))).toEqual([['a', 'b']]);
  });

  it('does not take a show for a film with the same number', () => {
    const film = found(item('film', { ProviderIds: { Tmdb: '9' } }));
    const show = found(item('show', { Type: 'Series', ProviderIds: { Tmdb: '9' } }));
    expect(findDuplicates([film, show])).toEqual([]);
  });

  it('groups episodes with the same number in the same season of a show', () => {
    const ep = (id: string, series: string, season: number, index: number) =>
      found(item(id, { Type: 'Episode', SeriesId: series, ParentIndexNumber: season, IndexNumber: index, ProviderIds: {} }), 'Shows');
    const groups = findDuplicates([ep('e1', 's', 1, 1), ep('e1b', 's', 1, 1), ep('e2', 's', 1, 2), ep('o1', 'other', 1, 1)]);
    expect(groups.map((g) => g.map((f) => f.item.Id))).toEqual([['e1', 'e1b']]);
  });
});

describe('HealthCollector', () => {
  it('puts each problem in its list and the duplicates across libraries', () => {
    const c = new HealthCollector();
    c.add([item('Zulu', { ImageTags: {} }), item('Alpha', { ImageTags: {} })], 'Films', { trickplay: false });
    c.add([item('Copy', { ProviderIds: { Tmdb: '1' } })], 'Kids', { trickplay: false });
    const report = c.finish();
    expect(report.noPoster.map(([f]) => f.item.Id)).toEqual(['Alpha', 'Zulu']);
    expect(report.duplicates).toHaveLength(1);
    expect(report.duplicates[0].map((f) => f.library)).toEqual(['Films', 'Films', 'Kids']);
    expect(report.unreadable).toEqual([]);
  });
});

describe('known problems', () => {
  it('does not take an item that is in two libraries for a duplicate of itself', () => {
    expect(findDuplicates([found(item('a')), found(item('a'), 'All films')])).toEqual([]);
  });
});
