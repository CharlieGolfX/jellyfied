import { useSyncExternalStore } from 'react';

interface Clock {
  subscribe: (listener: () => void) => () => void;
  read: () => number;
}

const clocks = new Map<number, Clock>();

/**
 * The clock for an interval, always the same one. React subscribes again whenever it is given another
 * function, which would restart the clock at every render: the time then changes, which renders the
 * component again, and on a device that needs a millisecond for that it never ends.
 */
function clock(interval: number): Clock {
  let c = clocks.get(interval);
  if (!c) clocks.set(interval, (c = createClock(interval)));
  return c;
}

function createClock(interval: number): Clock {
  const listeners = new Set<() => void>();
  let now = Date.now();
  let timer: number | undefined;
  return {
    read: () => now,
    subscribe: (listener) => {
      listeners.add(listener);
      if (timer === undefined) {
        now = Date.now();
        timer = window.setInterval(() => {
          now = Date.now();
          listeners.forEach((l) => l());
        }, interval);
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          window.clearInterval(timer);
          timer = undefined;
        }
      };
    },
  };
}

/**
 * The current time in milliseconds, re-rendering the component every `interval` ms. Rendering
 * stays pure this way: the time comes in from outside instead of being read during render.
 */
export function useClock(interval: number): number {
  const { subscribe, read } = clock(interval);
  return useSyncExternalStore(subscribe, read, () => 0);
}
