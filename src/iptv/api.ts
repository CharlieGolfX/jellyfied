import { useMemo } from 'react';
import { useQueries, useQuery, type QueryClient } from '@tanstack/react-query';
import type { JellyfinApi } from '@/api/client';
import { useApi } from '@/auth/AuthProvider';
import { appPath } from '@/lib/basePath';
import type { GuideRequest } from './guide.worker';
import { countryName, filterChannels, mergeChannels, parsePlaylist, type IptvChannel } from './playlist';
import { callIptv, IPTV, IPTV_PATH, useIptvSettings, type IptvSource } from './settings';
import { guideIds, type Guide, type Programme } from './xmltv';

/** The channels and guides of the IPTV sources. Apart from the settings, so that only pages that show channels load this. */

const fetchChannels = async (api: JellyfinApi, source: string) =>
  parsePlaylist(await (await callIptv(api, 'GET', `playlist/${source}`)).text(), source);

/** One source's channels: administrators also see those of a source that isn't switched on. */
const channelsQuery = (api: JellyfinApi, source: IptvSource) => ({
  // The address is part of it, so a changed source is read again.
  queryKey: [IPTV, 'channels', source.id, source.url ?? ''],
  queryFn: () => fetchChannels(api, source.id),
  staleTime: 60 * 60_000,
  gcTime: 2 * 60 * 60_000,
  retry: 1,
});

export function useSourceChannels(source: IptvSource, enabled: boolean) {
  const api = useApi();
  return useQuery({ ...channelsQuery(api, source), enabled });
}

/** The channels that match a search, from lists that are fetched first if need be. One that fails is left out. */
export async function searchChannels(client: QueryClient, api: JellyfinApi, sources: IptvSource[], query: string, max: number) {
  const lists = await Promise.allSettled(sources.filter((s) => s.enabled).map((s) => client.fetchQuery(channelsQuery(api, s))));
  const channels = mergeChannels(lists.flatMap((l) => (l.status === 'fulfilled' ? [l.value] : [])));
  return filterChannels(channels, { query, category: '', country: '' })
    .slice(0, max)
    .map((channel) => ({ channel, country: channel.country ? countryName(channel.country) : '' }));
}

/** Every channel there is, of all sources together. `enabled` puts off fetching the lists until they are needed. */
export function useIptvChannels(enabled = true) {
  const api = useApi();
  const settings = useIptvSettings();
  const sources = settings.data?.enabled ? settings.data.sources.filter((s) => s.enabled) : [];
  const combined = useQueries({
    queries: sources.map((s) => ({ ...channelsQuery(api, s), enabled })),
    combine: combineChannels,
  });
  const channels = useMemo(() => mergeChannels(combined.lists), [combined.lists]);
  return {
    available: Boolean(settings.data?.enabled),
    allowRelay: Boolean(settings.data?.allowRelay),
    channels,
    isLoading: settings.isLoading || (channels.length === 0 && combined.loading),
    /** Only when there is nothing to show: one source that fails doesn't take the others with it. */
    error: settings.error ?? (channels.length === 0 ? combined.error : null),
    failed: combined.failed.map((i) => sources[i]?.name).filter(Boolean),
    refetch: () => {
      void settings.refetch();
      combined.refetch();
    },
  };
}

interface ListResult {
  data?: IptvChannel[];
  error: Error | null;
  isLoading: boolean;
  refetch: () => unknown;
}

function combineChannels(results: ListResult[]) {
  return {
    lists: results.flatMap((r) => (r.data ? [r.data] : [])),
    loading: results.some((r) => r.isLoading),
    error: results.find((r) => r.error)?.error ?? null,
    failed: results.flatMap((r, i) => (r.error ? [i] : [])),
    refetch: () => results.forEach((r) => void r.refetch()),
  };
}

const GUIDE_HOURS = 24;

function fetchGuide(api: JellyfinApi, source: string, channels: IptvChannel[], signal: AbortSignal): Promise<Guide> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./guide.worker.ts', import.meta.url), { type: 'module' });
    const stop = () => worker.terminate();
    signal.addEventListener('abort', () => {
      stop();
      reject(new DOMException('Aborted', 'AbortError'));
    });
    worker.onmessage = (e: MessageEvent<{ guide?: Guide; error?: string }>) => {
      stop();
      if (e.data.guide) resolve(e.data.guide);
      else reject(new Error(e.data.error));
    };
    worker.onerror = () => {
      stop();
      reject(new Error('guide'));
    };
    const now = Date.now();
    const request: GuideRequest = {
      url: new URL(appPath(`${IPTV_PATH}guide/${source}`), window.location.origin).href,
      authorization: api.authorizationHeader(),
      wanted: [...new Set(channels.flatMap((c) => (c.guideId ? guideIds(c.guideId) : [])))],
      from: now,
      to: now + GUIDE_HOURS * 3600_000,
    };
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's has none
    worker.postMessage(request);
  });
}

/** What is on, for the channels that have a programme guide. A source without one is no error. */
export function useIptvGuide(channels: IptvChannel[]): (channel: IptvChannel) => Programme[] | undefined {
  const api = useApi();
  const sources = useIptvSettings().data?.sources;
  const bySource = useMemo(() => {
    const map = new Map<string, IptvChannel[]>();
    for (const c of channels) {
      const list = map.get(c.sourceId);
      if (list) list.push(c);
      else map.set(c.sourceId, [c]);
    }
    return [...map];
  }, [channels]);
  const guides = useQueries({
    queries: bySource.map(([source, list]) => ({
      // The addresses are part of it, so another guide is read right away. Only administrators know
      // them, but they are who changes them.
      queryKey: [IPTV, 'guide', source, addressesOf(sources?.find((s) => s.id === source)), list.length],
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchGuide(api, source, list, signal),
      staleTime: 3 * 60 * 60_000,
      gcTime: 3 * 60 * 60_000,
      retry: false,
    })),
    combine: combineGuides,
  });
  return useMemo(() => {
    const bySourceId = new Map(bySource.map(([source], i) => [source, guides[i]]));
    return (channel) => {
      const guide = bySourceId.get(channel.sourceId);
      if (!guide || !channel.guideId) return undefined;
      for (const id of guideIds(channel.guideId)) if (guide.has(id)) return guide.get(id);
      return undefined;
    };
  }, [bySource, guides]);
}

const addressesOf = (source: IptvSource | undefined) => [source?.guideUrl ?? '', source?.url ?? ''];

const combineGuides = (results: { data?: Guide }[]) => results.map((r) => r.data);

/** An address for this channel that goes through the server. */
export async function openRelay(api: JellyfinApi, channel: IptvChannel): Promise<string> {
  const { url } = (await (await callIptv(api, 'POST', 'open', { source: channel.sourceId, url: channel.url })).json()) as { url: string };
  return new URL(appPath(url), window.location.origin).href;
}
