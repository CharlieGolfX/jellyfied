import { act } from 'react';
import type { JellyfinSocket } from '@/realtime/socket';

/**
 * Stands in for the realtime connection, so a test can play the server: `send` is a message from
 * it, `open` the connection coming (back) up. Give `socket` to whatever asks for useSocket.
 */
export function fakeSocket() {
  const handlers = new Map<string, Set<(data: unknown) => void>>();
  const openHandlers = new Set<() => void>();
  return {
    socket: {
      on: (type: string, handler: (data: unknown) => void) => {
        if (!handlers.has(type)) handlers.set(type, new Set());
        handlers.get(type)!.add(handler);
        return () => handlers.get(type)!.delete(handler);
      },
      onOpen: (handler: () => void) => {
        openHandlers.add(handler);
        handler();
        return () => openHandlers.delete(handler);
      },
      close: () => {},
    } as unknown as JellyfinSocket,
    send: (type: string, data?: unknown) => act(async () => [...(handlers.get(type) ?? [])].forEach((h) => h(data))),
    open: () => act(async () => [...openHandlers].forEach((h) => h())),
  };
}
