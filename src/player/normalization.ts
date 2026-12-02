import { useSyncExternalStore } from 'react';
import type { BaseItemDto } from '@/api/types';
import { onPrefPulled, prefChanged } from '@/lib/prefsBus';
import { readString, writeString } from '@/lib/storage';

/**
 * Volume normalization for music. Jellyfin 10.9+ measures each song's and album's loudness
 * (when the library's LUFS scan is on) and gives the gain, in dB, that brings it to a common
 * level. The music player applies it by lowering the element's volume, so it works without
 * routing the sound through Web Audio (which would stop music on a locked phone). A track
 * quieter than the target is left as it is rather than made louder. Synced with the account.
 */
export type NormalizationMode = 'track' | 'album' | 'off';

const KEY = 'jellyfied.normalization';
/** Lower bound on the gain applied, so a bad value can't silence a song. */
const MIN_GAIN = -30;

export function parseNormalizationMode(raw: string | null): NormalizationMode {
  return raw === 'album' || raw === 'off' ? raw : 'track';
}

/** The gain to apply to `item`, in dB, or undefined for none. */
export function normalizationGain(
  item: Pick<BaseItemDto, 'NormalizationGain'>,
  mode: NormalizationMode,
  albumGain: number | null | undefined,
): number | undefined {
  if (mode === 'off') return undefined;
  if (mode === 'album' && typeof albumGain === 'number') return albumGain;
  return item.NormalizationGain ?? undefined;
}

/** The factor the volume is multiplied by for a gain in dB: at most 1. */
export function gainToVolume(gain: number | null | undefined): number {
  if (typeof gain !== 'number' || !Number.isFinite(gain) || gain >= 0) return 1;
  return 10 ** (Math.max(MIN_GAIN, gain) / 20);
}

let current = parseNormalizationMode(readString(KEY));
const listeners = new Set<() => void>();

export function setNormalizationMode(mode: NormalizationMode) {
  current = mode;
  writeString(KEY, mode === 'track' ? null : mode);
  listeners.forEach((l) => l());
  prefChanged(KEY);
}

onPrefPulled(KEY, () => {
  current = parseNormalizationMode(readString(KEY));
  listeners.forEach((l) => l());
});

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useNormalizationMode(): [NormalizationMode, (mode: NormalizationMode) => void] {
  const value = useSyncExternalStore(
    subscribe,
    () => current,
    () => 'track' as NormalizationMode,
  );
  return [value, setNormalizationMode];
}
