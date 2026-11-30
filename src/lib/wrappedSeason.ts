import type { Playtime } from './playtime';
import { readString, writeString } from './storage';

/** When the year in review can be seen: through December for the year, and through January for the one before. */
export function wrappedYear(now = new Date()): number | null {
  if (now.getMonth() === 11) return now.getFullYear();
  if (now.getMonth() === 0) return now.getFullYear() - 1;
  return null;
}

export const thisYear = () => new Date().getFullYear();

/** An hour of video: less than that doesn't make a year in review. */
export const ENOUGH_SECONDS = 3600;

export function hasEnough(playtime: Playtime, year: number): boolean {
  let seconds = 0;
  for (const [day, total] of Object.entries(playtime.days)) if (day.startsWith(`${year}-`)) seconds += total.v;
  return seconds >= ENOUGH_SECONDS;
}

const seenKey = (userId: string) => `jellyfied.wrapped.seen.${userId}`;

/** The invitation on the home page is done with once the year was opened or the invitation closed. */
export const wrappedSeen = (userId: string, year: number) => readString(seenKey(userId)) === String(year);
export const markWrappedSeen = (userId: string, year: number) => writeString(seenKey(userId), String(year));
export const forgetWrappedSeen = (userId: string) => writeString(seenKey(userId), null);
