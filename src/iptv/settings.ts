import { useQuery } from '@tanstack/react-query';
import { ApiError, type JellyfinApi } from '@/api/client';
import { useApi, useSession } from '@/auth/AuthProvider';
import { t } from '@/i18n';
import { appPath } from '@/lib/basePath';

/**
 * IPTV: channels from channel lists (M3U) that administrators add under Dashboard → IPTV. The
 * settings have to be the same for everyone, so Jellyfied's container keeps them (docker/iptv.js);
 * it also fetches the lists and guides. Channels play straight from their broadcasters, or through
 * the container's relay when the viewer asks for that. Without the container there is no IPTV.
 */

export interface IptvSource {
  id: string;
  name: string;
  enabled: boolean;
  /** The rest is only told to administrators. */
  url?: string;
  /** Empty: the guide the channel list names itself. */
  guideUrl?: string;
  /** Its channels may be on the local network. */
  local?: boolean;
}

export interface IptvSettings {
  enabled: boolean;
  allowRelay: boolean;
  sources: IptvSource[];
}

export const IPTV = 'iptv';
export const IPTV_PATH = '/jellyfied-api/iptv/';

export async function callIptv(api: JellyfinApi, method: 'GET' | 'PUT' | 'POST', path: string, body?: unknown): Promise<Response> {
  const init: RequestInit = { method, headers: { Authorization: api.authorizationHeader(), 'Content-Type': 'application/json' } };
  if (body !== undefined) init.body = JSON.stringify(body);
  const res = await fetch(appPath(IPTV_PATH + path), init);
  if (!res.ok) {
    const code = await (res.json() as Promise<{ code?: string }>).then(
      (d) => d.code,
      () => undefined,
    );
    throw new ApiError(res.status, failure(code));
  }
  return res;
}

function failure(code: string | undefined): string {
  switch (code) {
    case 'badUrl':
      return t('iptv.error.badUrl');
    case 'sourceFailed':
      return t('iptv.error.sourceFailed');
    case 'notAPlaylist':
      return t('iptv.error.notAPlaylist');
    case 'privateAddress':
      return t('iptv.error.privateAddress');
    case 'relayOff':
      return t('iptv.error.relayOff');
    default:
      return t('iptv.error.failed');
  }
}

async function readSettings(api: JellyfinApi): Promise<IptvSettings | null> {
  try {
    const data = (await (await callIptv(api, 'GET', 'settings')).json()) as IptvSettings;
    return Array.isArray(data.sources) ? data : null;
  } catch (err) {
    // No container, or one without a server to ask: there is no IPTV, which is no reason to ask again.
    if (err instanceof SyntaxError || (err instanceof ApiError && err.status !== 429 && err.status < 500)) return null;
    throw err;
  }
}

export async function saveIptvSettings(api: JellyfinApi, settings: IptvSettings): Promise<IptvSettings> {
  return (await (await callIptv(api, 'PUT', 'settings', settings)).json()) as IptvSettings;
}

/** The settings as this user may see them; null when this installation can't have IPTV. */
export function useIptvSettings() {
  const api = useApi();
  const { userId } = useSession();
  return useQuery({ queryKey: [IPTV, 'settings', userId], queryFn: () => readSettings(api), staleTime: 5 * 60_000 });
}
