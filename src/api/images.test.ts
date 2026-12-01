import { describe, expect, it } from 'vitest';
import { JellyfinApi } from './client';
import { backdropSrc, blurHashOf, cardImage, cardSrcSet, defaultShape, logoSrc } from './images';
import type { BaseItemDto } from './types';

const api = new JellyfinApi('http://jellyfin.test');
const item = {
  Id: 'movie-1',
  Type: 'Movie',
  ImageTags: { Primary: 'tag-1' },
  ImageBlurHashes: { Primary: { 'tag-1': 'L00000fQfQfQfQfQfQfQfQfQfQfQ' } },
} as unknown as BaseItemDto;

describe('cardSrcSet', () => {
  it('offers the image in several widths and says how wide the card is', () => {
    const { srcSet, sizes } = cardSrcSet(api, cardImage(item, 'poster'), 'poster', 1);
    const candidates = srcSet!.split(', ');
    expect(candidates.map((c) => c.split(' ')[1])).toEqual(['240w', '360w', '540w', '720w']);
    expect(candidates[0]).toContain('/Items/movie-1/Images/Primary?tag=tag-1&maxWidth=240');
    expect(sizes).toBe('170px');
  });

  it('follows the poster size setting', () => {
    expect(cardSrcSet(api, cardImage(item, 'poster'), 'poster', 1.5).sizes).toBe('255px');
  });

  it('is empty without an image', () => {
    expect(cardSrcSet(api, null, 'poster')).toEqual({});
  });
});

describe('cardImage', () => {
  const own = { ImageTags: { Primary: 'p', Thumb: 't' }, BackdropImageTags: ['b'] };
  const parents = {
    SeriesId: 'show',
    SeriesPrimaryImageTag: 'sp',
    ParentPrimaryImageItemId: 'parent',
    ParentPrimaryImageTag: 'pp',
    ParentThumbItemId: 'parent',
    ParentThumbImageTag: 'pt',
    ParentBackdropItemId: 'parent',
    ParentBackdropImageTags: ['pb'],
  };
  const pick = (Type: string, shape: 'poster' | 'landscape' | 'square', fields: object) => {
    const ref = cardImage({ Id: 'x', Type, ...fields } as unknown as BaseItemDto, shape);
    return ref && `${ref.itemId} ${ref.type} ${ref.tag}`;
  };

  it.each(['Episode', 'Video', 'Photo', 'MusicVideo'])('of a wide %s is its own picture', (type) => {
    expect(pick(type, 'landscape', { ...own, ...parents })).toBe('x Primary p');
    expect(pick(type, 'landscape', { ...own, ImageTags: { Thumb: 't' } })).toBe('x Thumb t');
    expect(pick(type, 'landscape', { BackdropImageTags: ['b'] })).toBe('x Backdrop b');
  });

  it('of a wide film or show is a thumbnail or backdrop before the poster', () => {
    expect(pick('Movie', 'landscape', own)).toBe('x Thumb t');
    expect(pick('Movie', 'landscape', { ...own, ImageTags: { Primary: 'p' } })).toBe('x Backdrop b');
    expect(pick('Movie', 'landscape', { ImageTags: { Primary: 'p' } })).toBe('x Primary p');
    expect(pick('Season', 'landscape', parents)).toBe('parent Thumb pt');
    expect(pick('Season', 'landscape', { ...parents, ParentThumbItemId: undefined })).toBe('parent Backdrop pb');
  });

  it("of an episode as a poster is its show's", () => {
    expect(pick('Episode', 'poster', { ...own, ...parents })).toBe('show Primary sp');
    expect(pick('Episode', 'poster', { ...own, ...parents, SeriesId: undefined })).toBe('parent Primary pp');
    expect(pick('Episode', 'poster', own)).toBe('x Primary p');
    expect(pick('Episode', 'square', { ...own, ...parents })).toBe('x Primary p');
  });

  it("of a season is its own, or its show's", () => {
    expect(pick('Season', 'poster', { ...own, ...parents })).toBe('x Primary p');
    expect(pick('Season', 'poster', parents)).toBe('show Primary sp');
  });

  it("of a song is its album's, and a square never shows a wide picture", () => {
    expect(pick('Audio', 'square', { AlbumId: 'album', AlbumPrimaryImageTag: 'ap' })).toBe('album Primary ap');
    expect(pick('MusicAlbum', 'square', { ImageTags: { Thumb: 't' } })).toBeNull();
    expect(pick('Movie', 'poster', { ImageTags: { Thumb: 't' } })).toBe('x Thumb t');
  });

  it('is none when an id comes without a tag, or the other way round', () => {
    const halves = [
      {
        SeriesId: 'show',
        ParentPrimaryImageItemId: 'parent',
        AlbumId: 'album',
        ParentThumbItemId: 'parent',
        ParentBackdropItemId: 'parent',
      },
      {
        SeriesPrimaryImageTag: 'a',
        ParentPrimaryImageTag: 'b',
        AlbumPrimaryImageTag: 'c',
        ParentThumbImageTag: 'd',
        ParentBackdropImageTags: ['e'],
      },
      { ParentBackdropItemId: 'parent', ParentBackdropImageTags: [] },
    ];
    for (const half of halves)
      for (const shape of ['poster', 'landscape', 'square'] as const)
        for (const type of ['Movie', 'Episode', 'Season', 'Audio']) expect(pick(type, shape, half)).toBeNull();
  });
});

describe('the larger pictures of an item', () => {
  it('are its backdrop or thumbnail, and its logo, or those of what it belongs to', () => {
    const of = (fields: object) => ({ Id: 'x', Type: 'Movie', ...fields }) as unknown as BaseItemDto;
    expect(backdropSrc(api, of({ BackdropImageTags: ['b'] }), 100)).toContain('/Items/x/Images/Backdrop?tag=b&maxWidth=100');
    expect(backdropSrc(api, of({ ImageTags: { Thumb: 't' } }))).toContain('/Items/x/Images/Thumb?tag=t');
    expect(backdropSrc(api, of({}))).toBeUndefined();
    expect(backdropSrc(api, undefined)).toBeUndefined();
    expect(logoSrc(api, of({ ImageTags: { Logo: 'l' } }))).toContain('/Items/x/Images/Logo?tag=l');
    expect(logoSrc(api, of({ ParentLogoItemId: 'show', ParentLogoImageTag: 'sl' }))).toContain('/Items/show/Images/Logo?tag=sl');
    expect(logoSrc(api, of({ ParentLogoItemId: 'show' }))).toBeUndefined();
  });
});

describe('defaultShape', () => {
  it.each([
    ['Movie', 'poster'],
    ['Episode', 'landscape'],
    ['TvChannel', 'landscape'],
    ['MusicAlbum', 'square'],
    ['Playlist', 'square'],
  ])('%s: %s', (Type, shape) => expect(defaultShape({ Id: 'x', Type } as BaseItemDto)).toBe(shape));

  it("a folder's follows its picture", () => {
    const folder = (PrimaryImageAspectRatio?: number) => defaultShape({ Id: 'x', Type: 'Folder', PrimaryImageAspectRatio } as BaseItemDto);
    expect([folder(1.78), folder(1.2), folder(0.67), folder()]).toEqual(['landscape', 'poster', 'poster', 'poster']);
  });
});

describe('blurHashOf', () => {
  it('finds the hash that belongs to the image', () => {
    expect(blurHashOf(item, cardImage(item, 'poster'))).toBe('L00000fQfQfQfQfQfQfQfQfQfQfQ');
    expect(blurHashOf(item, null)).toBeUndefined();
    expect(blurHashOf({ ...item, ImageBlurHashes: undefined }, cardImage(item, 'poster'))).toBeUndefined();
  });
});
