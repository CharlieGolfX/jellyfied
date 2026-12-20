import type { SessionInfo } from '@/api/types';

/**
 * Jellyfin lists sessions by their last activity, which every progress report moves on, so two
 * streams swap places every few seconds. This orders them by who and where instead, which holds
 * still while they play.
 */
export function sortSessions(sessions: SessionInfo[]): SessionInfo[] {
  const key = (s: SessionInfo) => [s.UserName ?? '', s.DeviceName ?? '', s.Client ?? '', s.Id ?? ''];
  return [...sessions].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) {
      const c = ka[i].localeCompare(kb[i], undefined, { sensitivity: 'base' });
      if (c !== 0) return c;
    }
    return 0;
  });
}
