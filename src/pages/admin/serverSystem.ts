import { useQuery } from '@tanstack/react-query';
import type { JellyfinApi } from '@/api/client';
import type { LogFile, SystemInfo } from '@/api/types';
import { useApi } from '@/auth/AuthProvider';
import { readJson, writeJson } from '@/lib/storage';

/**
 * What the server runs on. Jellyfin stopped sending it: the operating system is always empty, and the
 * architecture always "X64", whatever the machine. It does write both to its log when it starts, and
 * its folders at least tell one platform from another.
 */
export interface ServerSystem {
  os: string;
  arch?: string;
}

/** Looked for again after this long, in case the system was updated. */
const KNOWN_FOR = 24 * 3600_000;
/** Looked for again after this long, when no log said. */
const UNKNOWN_FOR = 3600_000;
/** A start is hardly in an older log: the server keeps three days of them by default. */
const MAX_LOGS = 4;
/** Larger logs are not fetched for this. */
const MAX_BYTES = 10_000_000;

/** What the server said when it last started, if this log has that in it. */
export function systemFromLog(text: string): ServerSystem | null {
  const last = (what: string) => [...text.matchAll(new RegExp(`\\] Main: ${what}: "?(.+?)"?\\r?$`, 'gm'))].at(-1)?.[1].slice(0, 80);
  const os = last('Operating system');
  return os ? { os, arch: last('Architecture') } : null;
}

/** The platform, from where the server keeps its files. Null when it doesn't say. */
export function platformOf(info: SystemInfo): string | null {
  const paths = [info.WebPath, info.ProgramDataPath, info.LogPath, info.CachePath].filter((p): p is string => Boolean(p));
  if (paths.some((p) => /^([a-z]:[\\/]|\\\\)/i.test(p))) return 'Windows';
  if (paths.some((p) => /^\/Applications\/|^\/Users\/[^/]+\/Library\//.test(p))) return 'macOS';
  return paths.some((p) => p.startsWith('/')) ? 'Linux' : null;
}

/** What servers from before that change send. */
export function reportedSystem(info: SystemInfo): ServerSystem | null {
  const os = info.OperatingSystemDisplayName || info.OperatingSystem;
  return os ? { os, arch: info.SystemArchitecture || undefined } : null;
}

/**
 * The system from the server's logs (administrators may read those). Remembered in this browser: a
 * server that has been up for longer than it keeps its logs has none left that say.
 */
export async function findServerSystem(api: JellyfinApi, serverId: string, now = Date.now()): Promise<ServerSystem | null> {
  const key = `jellyfied.serverSystem.${serverId}`;
  const stored = readJson(key) as { system?: ServerSystem | null; at?: number } | null | undefined;
  const known = typeof stored?.system?.os === 'string' ? stored.system : null;
  if (typeof stored?.at === 'number' && now - stored.at < (known ? KNOWN_FOR : UNKNOWN_FOR)) return known;
  try {
    const logs = (await api.getInBackground<LogFile[]>('/System/Logs'))
      .filter((l) => /^log_.*\.log$/i.test(l.Name) && l.Size <= MAX_BYTES)
      .sort((a, b) => Date.parse(b.DateModified) - Date.parse(a.DateModified))
      .slice(0, MAX_LOGS);
    let found: ServerSystem | null = null;
    for (const { Name } of logs) {
      const text = await api.request<string>('GET', '/System/Logs/Log', { query: { name: Name }, responseType: 'text', priority: 'low' });
      found = systemFromLog(text);
      if (found) break;
    }
    const system = found ?? known;
    writeJson(key, { system, at: now });
    return system;
  } catch {
    // Logs that can't be read are no reason to show less than before.
    return known;
  }
}

/** The server's system, as exactly as it can be told. Null until then, or when it can't be. */
export function useServerSystem(info: SystemInfo | undefined): ServerSystem | null {
  const api = useApi();
  const reported = info ? reportedSystem(info) : null;
  const found = useQuery({
    queryKey: ['admin', 'server-system', info?.Id],
    queryFn: () => findServerSystem(api, info!.Id!),
    enabled: Boolean(info?.Id) && !reported,
    staleTime: UNKNOWN_FOR,
  });
  const platform = info ? platformOf(info) : null;
  return reported ?? found.data ?? (platform ? { os: platform } : null);
}
