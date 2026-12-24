import { useEffect, useSyncExternalStore } from 'react';
import type { JellyfinApi } from '@/api/client';
import { useApi, useSession } from '@/auth/AuthProvider';
import { onFlushPrefs, onPrefChanged, prefPulled } from './prefsBus';
import { readJson, readString, writeJson, writeString } from '@/lib/storage';

/**
 * Preferences that follow the user to other browsers. They are kept in local storage as before,
 * and mirrored to the "display preferences" Jellyfin stores per user and client. Streaming quality,
 * poster size and volume describe a device, not a person, and stay local.
 */
export const SYNCED_KEYS = [
  'jellyfied.theme',
  'jellyfied.subtitleStyle',
  'jellyfied.seekSteps',
  'jellyfied.timeFormat',
  'jellyfied.home',
  'jellyfied.trackMemory',
  'jellyfied.language',
  'jellyfied.normalization',
  'jellyfied.watchlist',
  'jellyfied.notificationsSeen',
  'jellyfied.iptvRelay',
];

/**
 * Kept with the account next to the values: the preferences that were removed (set back to their
 * default), as a JSON list of keys. Without it, a browser that still has the old value can't tell
 * that from a value the account never got, and would send it up again.
 */
const REMOVED_KEY = 'jellyfied.removed';
const ENABLED_KEY = 'jellyfied.syncPrefs';
/** The user the synced keys in local storage belong to. */
const OWNER_KEY = 'jellyfied.prefsOwner';
/**
 * What was changed here and not stored with the account yet, so it can still be sent after the app was
 * closed: the changed keys, each with the value the account had before (null for none).
 */
const UNSENT_KEY = 'jellyfied.prefsUnsent';
/** Where another user's synced keys wait while someone else uses this browser. */
const PARKED_PREFIX = 'jellyfied.prefsOf.';
const PREFS_ID = 'usersettings';
const CLIENT = 'jellyfied';
const PUSH_DELAY = 1500;
const REFRESH_AFTER = 5 * 60_000;

interface DisplayPreferences {
  CustomPrefs?: Record<string, string | null> | null;
  [key: string]: unknown;
}

let enabled = readString(ENABLED_KEY) !== 'off';
const enabledListeners = new Set<() => void>();

export function setPrefsSyncEnabled(value: boolean) {
  enabled = value;
  writeString(ENABLED_KEY, value ? null : 'off');
  if (!value) writeString(UNSENT_KEY, null);
  enabledListeners.forEach((l) => l());
}

export function usePrefsSyncEnabled(): [boolean, (value: boolean) => void] {
  const value = useSyncExternalStore(
    (cb) => {
      enabledListeners.add(cb);
      return () => enabledListeners.delete(cb);
    },
    () => enabled,
    () => true,
  );
  return [value, setPrefsSyncEnabled];
}

function removedPrefs(remote: Record<string, string | null | undefined>): Set<string> {
  try {
    const parsed: unknown = JSON.parse(remote[REMOVED_KEY] ?? '[]');
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

/**
 * Compares the account's values with the local ones. The account wins where it has a value, or
 * says the preference was removed (null in `apply`); other values that only exist locally are to be
 * sent up. A value counts for more than a removal: older versions store one without taking the
 * preference off the list.
 */
export function mergePrefs(
  remote: Record<string, string | null | undefined>,
  local: Record<string, string | null>,
  keys: string[] = SYNCED_KEYS,
): { apply: Record<string, string | null>; push: boolean } {
  const apply: Record<string, string | null> = {};
  const removed = removedPrefs(remote);
  let push = false;
  for (const key of keys) {
    const r = remote[key];
    const l = local[key];
    if (typeof r === 'string') {
      if (r !== l) apply[key] = r;
    } else if (l != null) {
      if (removed.has(key)) apply[key] = null;
      else push = true;
    }
  }
  return { apply, push };
}

function readLocal(): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const key of SYNCED_KEYS) out[key] = readString(key);
  return out;
}

function readUnsent(): Map<string, string | null> {
  const stored = readJson(UNSENT_KEY);
  const entries = stored && typeof stored === 'object' ? Object.entries(stored) : [];
  return new Map(entries.filter(([key, before]) => SYNCED_KEYS.includes(key) && (before === null || typeof before === 'string')));
}

function writeUnsent(unsent: Map<string, string | null>) {
  if (unsent.size > 0) writeJson(UNSENT_KEY, Object.fromEntries(unsent));
  else writeString(UNSENT_KEY, null);
}

/**
 * Makes the synced keys in local storage those of `userId`. They are shared by everyone using the
 * browser, so when another user signs in, the previous user's values are put aside and this user's
 * own ones (if they used this browser before) come back. Without that, one profile's theme, home
 * layout and remembered tracks would show up for the next one and be sent up to their account.
 * Values from before owners were recorded count as the first user's. Returns the keys that changed.
 */
export function claimLocalPrefs(userId: string): string[] {
  const owner = readString(OWNER_KEY);
  // Nothing to swap, or storage that can't keep anything: then there is nothing to mix up either.
  if (owner === userId || !writeString(OWNER_KEY, userId)) return [];
  const current = readLocal();
  // What still has to be sent to the account goes with the values.
  const kept = { ...current, [UNSENT_KEY]: readString(UNSENT_KEY) };
  if (owner) writeJson(PARKED_PREFIX + owner, kept);
  const parked = owner ? readJson(PARKED_PREFIX + userId) : kept;
  const mine = (parked && typeof parked === 'object' ? parked : {}) as Record<string, unknown>;
  writeString(PARKED_PREFIX + userId, null);
  writeString(UNSENT_KEY, typeof mine[UNSENT_KEY] === 'string' ? mine[UNSENT_KEY] : null);
  const changed: string[] = [];
  for (const key of SYNCED_KEYS) {
    const value = typeof mine[key] === 'string' ? mine[key] : null;
    if (value === current[key]) continue;
    writeString(key, value);
    changed.push(key);
  }
  return changed;
}

/** Drops what a forgotten account left put aside in this browser. */
export function forgetLocalPrefs(userId: string) {
  writeString(PARKED_PREFIX + userId, null);
}

function start(api: JellyfinApi, userId: string): () => void {
  const query = { userId, client: CLIENT };
  let stopped = false;
  let timer: number | undefined;
  let pulledAt = 0;
  /** What the account held when it was last heard from; until then, what this browser remembers of it. */
  let known: Record<string, string | null | undefined> = readLocal();
  /** Changed since the app was opened and not stored with the account yet: its answer must not undo these. */
  const justChanged = new Set<string>();

  /**
   * Everything that is to be sent: what was just changed, and what is left from before the app was
   * closed. Of the latter, what the account has another value for by now was changed on another device
   * since, which may be long after: that one stays.
   */
  const toSend = (remote: Record<string, string | null | undefined>): Set<string> => {
    const removed = removedPrefs(remote);
    const unsent = readUnsent();
    for (const [key, before] of unsent) {
      const decided = typeof remote[key] === 'string' || removed.has(key);
      if (!justChanged.has(key) && decided && (remote[key] ?? null) !== before) unsent.delete(key);
    }
    writeUnsent(unsent);
    return new Set([...justChanged, ...unsent.keys()]);
  };

  /** Takes what the account now holds off the list, unless it was changed again while it was on its way. */
  const markSent = (keys: Set<string>, sent: Record<string, string | null>) => {
    const unsent = readUnsent();
    for (const key of keys) {
      if (readString(key) === sent[key]) {
        justChanged.delete(key);
        unsent.delete(key);
      } else unsent.set(key, sent[key]);
    }
    writeUnsent(unsent);
  };

  /**
   * Fetches the account's values, takes them over, and with `send` adds what was changed here. Always
   * on top of what the account holds now: the server only takes the whole set, and what this browser
   * remembers of the rest may be older than what another device has stored since.
   */
  const sync = async (send: boolean) => {
    if (stopped) return;
    try {
      const fetched = await api.getInBackground<DisplayPreferences>(`/DisplayPreferences/${PREFS_ID}`, query);
      if (stopped || !fetched || typeof fetched !== 'object') return;
      pulledAt = Date.now();
      const remote = fetched.CustomPrefs ?? {};
      known = remote;
      const unsent = toSend(remote);
      const { apply, push: localOnly } = mergePrefs(remote, readLocal());
      for (const [key, value] of Object.entries(apply)) if (!unsent.has(key) && writeString(key, value)) prefPulled(key);
      if (!localOnly && unsent.size === 0) return;
      if (!send) {
        schedulePush();
        return;
      }
      const prefs: Record<string, string | null> = { ...remote };
      const removed = removedPrefs(remote);
      const sent = readLocal();
      for (const [key, value] of Object.entries(sent)) {
        if (!unsent.has(key) && (typeof remote[key] === 'string' || removed.has(key))) continue;
        if (value != null) {
          prefs[key] = value;
          removed.delete(key);
        } else if (unsent.has(key)) {
          delete prefs[key];
          removed.add(key);
        }
      }
      if (removed.size > 0) prefs[REMOVED_KEY] = JSON.stringify([...removed]);
      else delete prefs[REMOVED_KEY];
      await api.post(`/DisplayPreferences/${PREFS_ID}`, { ...fetched, CustomPrefs: prefs }, query);
      // Turned off meanwhile, or someone else has signed in and the list in this browser is theirs.
      if (!enabled || readString(OWNER_KEY) !== userId) return;
      known = prefs;
      markSent(unsent, sent);
    } catch {
      /* offline, or a server without this endpoint: they stay local, and the next change tries again */
    }
  };
  // One at a time: an answer that was on its way while another round stored something is out of date.
  let last = Promise.resolve();
  const inTurn = (send: boolean) => (last = last.then(() => sync(send)));
  const pull = () => inTurn(false);
  const push = () => inTurn(true);
  const schedulePush = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void push(), PUSH_DELAY);
  };

  void pull();
  const offChanged = onPrefChanged((key) => {
    if (!SYNCED_KEYS.includes(key)) return;
    justChanged.add(key);
    const unsent = readUnsent();
    if (!unsent.has(key)) writeUnsent(unsent.set(key, known[key] ?? null));
    schedulePush();
  });
  const offFlush = onFlushPrefs(() => {
    window.clearTimeout(timer);
    return push();
  });
  // Coming back to a tab that sat in the background: another device may have changed something.
  const onVisible = () => {
    if (document.visibilityState === 'visible' && Date.now() - pulledAt > REFRESH_AFTER) void pull();
  };
  document.addEventListener('visibilitychange', onVisible);

  return () => {
    stopped = true;
    window.clearTimeout(timer);
    offChanged();
    offFlush();
    document.removeEventListener('visibilitychange', onVisible);
  };
}

/** Keeps the synced preferences in step with the signed-in user's account. Renders nothing. */
export function PrefsSync() {
  const api = useApi();
  const { userId } = useSession();
  const [on] = usePrefsSyncEnabled();
  useEffect(() => {
    claimLocalPrefs(userId).forEach(prefPulled);
    if (!on) return;
    return start(api, userId);
  }, [api, userId, on]);
  return null;
}
