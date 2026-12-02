import { useSyncExternalStore } from 'react';
import { readString, writeString } from '@/lib/storage';

/**
 * Whether arrow keys (and a TV remote's D-pad, and gamepads) move the focus between the things on
 * screen. Automatic turns it on for TV browsers, the Jellyfin Android app and once a gamepad is
 * used, and leaves it off in desktop browsers, where arrow keys scroll the page. Kept per device.
 * The navigation itself is only loaded when it is on.
 */
export type SpatialMode = 'auto' | 'on' | 'off';

const KEY = 'jellyfied.spatialNav';

export function parseSpatialMode(raw: string | null): SpatialMode {
  return raw === 'on' || raw === 'off' ? raw : 'auto';
}

const TV =
  /smart-?tv|googletv|google tv|android tv|\baft[a-z]{1,4}\b|bravia|tizen|web0s|webos|netcast|hbbtv|crkey|playstation|xbox|nintendo/i;

/** User agents of televisions, TV sticks and consoles. */
export function looksLikeTv(userAgent: string): boolean {
  return TV.test(userAgent);
}

export function spatialNavWanted(mode: SpatialMode, env: { tv: boolean; nativeApp: boolean; gamepad: boolean }): boolean {
  if (mode !== 'auto') return mode === 'on';
  return env.tv || env.nativeApp || env.gamepad;
}

let mode = parseSpatialMode(readString(KEY));
const listeners = new Set<() => void>();

export function setSpatialMode(next: SpatialMode) {
  mode = next;
  writeString(KEY, next === 'auto' ? null : next);
  listeners.forEach((l) => l());
}

export function useSpatialMode(): [SpatialMode, (mode: SpatialMode) => void] {
  const value = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => mode,
    () => 'auto' as SpatialMode,
  );
  return [value, setSpatialMode];
}

/** Starts or stops the navigation as the setting and the device call for it. Once, at start-up. */
export function initSpatialNav() {
  let gamepad = false;
  let stop: (() => void) | null = null;
  let loading = false;
  const update = () => {
    const wanted = spatialNavWanted(mode, {
      tv: looksLikeTv(navigator.userAgent),
      nativeApp: 'NativeInterface' in window,
      gamepad,
    });
    if (wanted && !stop && !loading) {
      loading = true;
      void import('./engine').then((engine) => {
        loading = false;
        stop = engine.start();
        // The setting may have changed while it loaded.
        update();
      });
    } else if (!wanted && stop) {
      stop();
      stop = null;
    }
  };
  listeners.add(update);
  window.addEventListener('gamepadconnected', () => {
    gamepad = true;
    update();
  });
  update();
}
