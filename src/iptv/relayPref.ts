import { useSyncExternalStore } from 'react';
import { onPrefPulled, prefChanged } from '@/lib/prefsBus';
import { readString, writeString } from '@/lib/storage';

/** Whether IPTV channels are fetched through the server instead of straight from the broadcaster. Off unless chosen. */
const KEY = 'jellyfied.iptvRelay';

let current = readString(KEY) === 'on';
const listeners = new Set<() => void>();

export function setIptvRelay(value: boolean) {
  current = value;
  writeString(KEY, value ? 'on' : 'off');
  listeners.forEach((l) => l());
  prefChanged(KEY);
}

onPrefPulled(KEY, () => {
  current = readString(KEY) === 'on';
  listeners.forEach((l) => l());
});

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useIptvRelay(): [boolean, (value: boolean) => void] {
  return [
    useSyncExternalStore(
      subscribe,
      () => current,
      () => false,
    ),
    setIptvRelay,
  ];
}
