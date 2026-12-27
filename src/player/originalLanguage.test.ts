import { describe, expect, it } from 'vitest';
import type { CultureDto, MediaStream } from '@/api/types';
import { languageCodes, originalSubtitle } from './originalLanguage';

const culture = (Name: string, DisplayName: string, two: string, three: string[]): CultureDto => ({
  Name,
  DisplayName,
  TwoLetterISOLanguageName: two,
  ThreeLetterISOLanguageName: three[0],
  ThreeLetterISOLanguageNames: three,
});
const cultures = [
  culture('en', 'English', 'en', ['eng']),
  culture('de', 'German', 'de', ['ger', 'deu']),
  culture('ja', 'Japanese', 'ja', ['jpn']),
];

const audio = (Index: number, Language: string, patch: Partial<MediaStream> = {}): MediaStream => ({
  Type: 'Audio',
  Index,
  Language,
  ...patch,
});
const sub = (Index: number, Language: string | undefined, patch: Partial<MediaStream> = {}): MediaStream => ({
  Type: 'Subtitle',
  Index,
  Language,
  ...patch,
});

describe('languageCodes', () => {
  it('finds every code a track in that language may carry', () => {
    expect(languageCodes('de', cultures)).toEqual(['ger', 'deu', 'de']);
    expect(languageCodes('German', cultures)).toEqual(['ger', 'deu', 'de']);
    expect(languageCodes('DEU', cultures)).toEqual(['ger', 'deu', 'de']);
  });

  it('keeps a code the server has no language for', () => {
    expect(languageCodes('cn', cultures)).toEqual(['cn']);
  });
});

describe('originalSubtitle', () => {
  const streams = [audio(1, 'jpn'), audio(2, 'eng'), sub(3, 'eng'), sub(4, 'jpn'), sub(5, 'jpn', { IsForced: true })];
  const pick = (patch: Partial<Parameters<typeof originalSubtitle>[0]> = {}) =>
    originalSubtitle({ streams, serverDefault: undefined, mode: 'Always', audioIndex: 1, codes: ['jpn', 'ja'], ...patch });

  it('always: shows the full subtitles in the original language', () => {
    expect(pick()).toBe(4);
  });

  it('always: shows none when there are none in the original language', () => {
    expect(pick({ streams: [audio(1, 'jpn'), sub(3, 'eng')] })).toBe(-1);
  });

  it('always: falls back to the forced ones, also those without a language', () => {
    expect(pick({ streams: [audio(1, 'jpn'), sub(3, 'eng'), sub(5, 'jpn', { IsForced: true })] })).toBe(5);
    expect(pick({ streams: [audio(1, 'jpn'), sub(6, 'und', { IsForced: true })], serverDefault: 6 })).toBe(6);
  });

  it('only forced: shows just the forced ones', () => {
    expect(pick({ mode: 'OnlyForced' })).toBe(5);
  });

  it('smart: shows them in full only with audio in another language', () => {
    expect(pick({ mode: 'Smart', audioIndex: 2 })).toBe(4);
    expect(pick({ mode: 'Smart', audioIndex: 1 })).toBe(5);
  });

  it("default: goes by the file's own flags, then by language", () => {
    const flagged = [sub(3, 'eng', { IsDefault: true }), sub(4, 'jpn', { IsDefault: true }), sub(5, 'jpn')];
    expect(pick({ mode: 'Default', streams: flagged, serverDefault: 3 })).toBe(4);
    expect(pick({ mode: 'Default', streams: [sub(4, 'jpn')] })).toBe(-1);
  });

  it('never: leaves it to the server', () => {
    expect(pick({ mode: 'None' })).toBeUndefined();
  });

  it('leaves it to the server when the original language is not known', () => {
    expect(pick({ codes: undefined })).toBeUndefined();
  });

  it('goes by the audio track marked as the original when the item has no original language', () => {
    expect(
      pick({ codes: undefined, streams: [audio(1, 'eng'), audio(2, 'jpn', { IsOriginal: true }), sub(3, 'eng'), sub(4, 'jpn')] }),
    ).toBe(4);
  });

  it('keeps what the server remembers for this video', () => {
    // English was picked by hand, or subtitles were turned off, the last time it played.
    expect(pick({ serverDefault: 3 })).toBeUndefined();
    expect(pick({ serverDefault: -1 })).toBeUndefined();
  });
});
