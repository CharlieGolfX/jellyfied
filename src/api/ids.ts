import type { JellyfinApi, Query } from './client';
import type { BaseItemDto, ItemsResult } from './types';

/**
 * Lists of ids travel in the address of a request, and Jellyfin refuses one that gets too long
 * (somewhere above 200 ids). Whatever sends a list that can grow sends it in parts of this many.
 */
export const IDS_AT_ONCE = 100;

export function inParts<T>(list: T[], size = IDS_AT_ONCE): T[][] {
  const parts: T[][] = [];
  for (let i = 0; i < list.length; i += size) parts.push(list.slice(i, i + size));
  return parts;
}

/** The items with these ids, in the order of the ids. Those the server doesn't have (any more) are left out. */
export async function itemsByIds(api: JellyfinApi, ids: string[], query: Query = {}, signal?: AbortSignal): Promise<BaseItemDto[]> {
  const parts = inParts([...new Set(ids)]);
  const answers = await Promise.all(parts.map((part) => api.get<ItemsResult>('/Items', { ...query, ids: part }, signal)));
  const found = new Map(answers.flatMap((a) => a.Items).map((i) => [i.Id, i]));
  return ids.flatMap((id) => found.get(id) ?? []);
}

/** Adds items to a playlist or a collection (`path`), in their order: one part after the other. */
export async function addIds(api: JellyfinApi, path: string, ids: string[], query: Query = {}): Promise<void> {
  for (const part of inParts(ids)) await api.post(path, undefined, { ...query, ids: part });
}
