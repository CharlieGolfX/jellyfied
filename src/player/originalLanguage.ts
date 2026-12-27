import { useCallback, useMemo } from 'react';
import { useCultures, useItem } from '@/api/queries';
import type { BaseItemDto, CultureDto, MediaSourceInfo, MediaStream, UserConfiguration } from '@/api/types';
import { useCurrentUser } from '@/auth/AuthProvider';

/**
 * What Jellyfin 12 calls "the language a film or show was made in" where a preferred language is
 * asked for. For audio the server picks the track itself. For subtitles it takes this for a
 * language that no track has, so the track is picked here.
 */
export const ORIGINAL_LANGUAGE = 'OriginalLanguage';

const same = (a: string | null | undefined, b: string | null | undefined) => Boolean(a) && a?.toLowerCase() === b?.toLowerCase();

/** The codes a track in this language may carry (German: ger, deu, de). Three-letter ones first. */
export function languageCodes(language: string, cultures: CultureDto[]): string[] {
  const known = cultures.find(
    (c) =>
      same(c.DisplayName, language) ||
      same(c.Name, language) ||
      same(c.TwoLetterISOLanguageName, language) ||
      c.ThreeLetterISOLanguageNames?.some((code) => same(code, language)),
  );
  if (!known) return [language];
  return [...new Set([...(known.ThreeLetterISOLanguageNames ?? []), known.Name, known.TwoLetterISOLanguageName].filter(Boolean))];
}

const UNKNOWN_LANGUAGES = ['und', 'unknown', 'undetermined', 'mul', 'zxx'];

/** The subtitles the server would show for a preferred language, or undefined for none. */
function subtitleFor(streams: MediaStream[], codes: string[], mode: UserConfiguration['SubtitleMode'], audio: MediaStream | undefined) {
  const wanted = (s: MediaStream | undefined) => codes.some((code) => same(code, s?.Language));
  const unknown = (s: MediaStream) => !s.Language || UNKNOWN_LANGUAGES.includes(s.Language.toLowerCase());
  /** What comes first in the list counts most. */
  const best = (candidates: MediaStream[], ...rules: ((s: MediaStream) => unknown)[]) => {
    const rank = (s: MediaStream) => rules.reduce((sum, rule) => sum * 2 + (rule(s) ? 1 : 0), 0);
    return candidates.reduce<MediaStream | undefined>((top, s) => (top && rank(top) >= rank(s) ? top : s), undefined);
  };
  const subtitles = streams.filter((s) => s.Type === 'Subtitle');
  const external = (s: MediaStream) => s.IsExternal;
  const byDefault = (s: MediaStream) => s.IsDefault;
  const forced = () =>
    best(
      subtitles.filter((s) => s.IsForced && (wanted(s) || unknown(s))),
      wanted,
      external,
      byDefault,
    );
  switch (mode) {
    case 'None':
      return undefined;
    case 'OnlyForced':
      return forced();
    case 'Smart':
      return wanted(audio) ? forced() : best(subtitles.filter(wanted), external, byDefault, (s) => !s.IsForced);
    case 'Always':
      return (
        best(
          subtitles.filter((s) => wanted(s) && !s.IsForced),
          external,
          byDefault,
        ) ?? forced()
      );
    default:
      return best(
        subtitles.filter((s) => s.IsExternal || s.IsDefault || s.IsForced),
        external,
        byDefault,
        (s) => wanted(s) && !s.IsForced,
        wanted,
        (s) => s.IsForced && unknown(s),
        (s) => s.IsForced,
      );
  }
}

/**
 * The subtitle track to start with when the original language is preferred: its index, -1 for
 * none, or undefined to leave it to the server.
 */
export function originalSubtitle({
  streams,
  serverDefault,
  mode,
  audioIndex,
  codes,
}: {
  streams: MediaStream[];
  /** The track the server picked. */
  serverDefault: number | null | undefined;
  mode: UserConfiguration['SubtitleMode'];
  audioIndex: number | null | undefined;
  /** The codes of the original language, if it is known. */
  codes: string[] | undefined;
}): number | undefined {
  if (mode === 'None') return undefined;
  const audio = streams.filter((s) => s.Type === 'Audio');
  const marked = audio.find((s) => s.IsOriginal)?.Language;
  const original = codes ?? (marked ? [marked] : undefined);
  if (!original) return undefined;
  const playing = audio.find((s) => s.Index === audioIndex) ?? audio[0];
  // The server found no track in a language called "OriginalLanguage". If it still picked another
  // one than that leads to, it is the one that was chosen the last time this video was played.
  const unaware = subtitleFor(streams, [ORIGINAL_LANGUAGE], mode, playing);
  if ((serverDefault ?? undefined) !== unaware?.Index) return undefined;
  return subtitleFor(streams, original, mode, playing)?.Index ?? -1;
}

/** The codes of the language an item was made in; an episode's is usually only known for its show. */
export function useOriginalLanguage(item: BaseItemDto | undefined, enabled: boolean) {
  const cultures = useCultures(enabled);
  const show = useItem(enabled && item?.Type === 'Episode' && !item.OriginalLanguage ? (item.SeriesId ?? undefined) : undefined);
  const language = enabled ? item?.OriginalLanguage || show.data?.OriginalLanguage : undefined;
  const known = cultures.data;
  const codes = useMemo(() => (language ? languageCodes(language, known ?? []) : undefined), [language, known]);
  return { codes, loading: cultures.isLoading || show.isLoading };
}

/**
 * The subtitles to start an item with where the server can't tell: when the account prefers them in
 * the original language. `pick` returns undefined to leave it to the server. Wait for the item and for `ready`.
 */
export function usePreferredSubtitle(item: BaseItemDto | undefined) {
  const user = useCurrentUser();
  const configuration = user.data?.Configuration;
  const enabled = configuration?.SubtitleLanguagePreference === ORIGINAL_LANGUAGE;
  const mode = configuration?.SubtitleMode ?? 'Default';
  const { codes, loading } = useOriginalLanguage(item, enabled);
  const pick = useCallback(
    (source: MediaSourceInfo | undefined, audioIndex: number | null | undefined) =>
      enabled && source
        ? originalSubtitle({
            streams: source.MediaStreams ?? [],
            serverDefault: source.DefaultSubtitleStreamIndex,
            mode,
            audioIndex: audioIndex ?? source.DefaultAudioStreamIndex,
            codes,
          })
        : undefined,
    [enabled, mode, codes],
  );
  return { pick, ready: !user.isLoading && !loading };
}
