import type { MediaSegment } from '@/api/types';
import { formatClock } from '@/lib/format';

/** The kinds of segment an editor can set; Jellyfin's "Unknown" is not one of them. */
export const SEGMENT_TYPES = ['Intro', 'Outro', 'Recap', 'Preview', 'Commercial'] as const;
export type EditableSegmentType = (typeof SEGMENT_TYPES)[number];

/** What a segment can be: one an editor can choose, or one of the server's own that has no kind. */
type SegmentType = EditableSegmentType | 'Unknown';

/** A segment as it is being edited: times as typed. */
export interface SegmentDraft {
  /** The segment on the server, if it exists there: what isn't changed about it is sent back as it was. */
  original?: MediaSegment;
  type: SegmentType;
  start: string;
  end: string;
}

const TICKS_PER_SECOND = 10_000_000;

/** "1:23", "1:02:03", "83" or "83.5" to seconds; null when it isn't a time. */
export function parseTime(text: string): number | null {
  const parts = text.trim().split(':');
  if (parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  // Only the seconds may have a fraction, and minutes and seconds after a colon stay under 60.
  if (parts.slice(0, -1).some((p) => p.includes('.'))) return null;
  if (parts.slice(1).some((p) => Number(p) >= 60)) return null;
  return parts.reduce((total, p) => total * 60 + Number(p), 0);
}

/** Seconds as "m:ss" or "h:mm:ss", with tenths when there are any. */
export function formatTime(seconds: number): string {
  // Rounded first: 59.97 is a minute, not 59 and ten tenths.
  const rounded = Math.round(seconds * 10);
  const whole = Math.floor(rounded / 10);
  const tenths = rounded % 10;
  return tenths ? `${formatClock(whole)}.${tenths}` : formatClock(whole);
}

const ticksToText = (ticks: number) => formatTime(ticks / TICKS_PER_SECOND);

export function toDraft(segment: MediaSegment): SegmentDraft {
  return {
    original: segment,
    type: (SEGMENT_TYPES as readonly string[]).includes(segment.Type) ? (segment.Type as EditableSegmentType) : 'Unknown',
    start: ticksToText(segment.StartTicks),
    end: ticksToText(segment.EndTicks),
  };
}

/**
 * A typed time in ticks. The text only has tenths, so one that wasn't touched keeps the exact time
 * it came with.
 */
function toTicks(text: string, original: number | undefined): number {
  if (original !== undefined && ticksToText(original) === text) return original;
  return Math.round(parseTime(text)! * TICKS_PER_SECOND);
}

export type DraftProblem = 'badStart' | 'badEnd' | 'endBeforeStart' | 'pastTheEnd';

/** What is wrong with a row, if anything. `duration` is the item's length in seconds, when known. */
export function draftProblem(draft: SegmentDraft, duration?: number): DraftProblem | null {
  const start = parseTime(draft.start);
  const end = parseTime(draft.end);
  if (start === null) return 'badStart';
  if (end === null) return 'badEnd';
  if (toTicks(draft.end, draft.original?.EndTicks) <= toTicks(draft.start, draft.original?.StartTicks)) return 'endBeforeStart';
  if (duration && start >= duration) return 'pastTheEnd';
  return null;
}

/** The rows as the server takes them: in order of their start. Assumes `draftProblem` found nothing. */
export function toSegments(drafts: SegmentDraft[]) {
  return drafts
    .map((d) => ({
      ...(d.original ? { Id: d.original.Id } : {}),
      Type: d.type,
      StartTicks: toTicks(d.start, d.original?.StartTicks),
      EndTicks: toTicks(d.end, d.original?.EndTicks),
    }))
    .sort((a, b) => a.StartTicks - b.StartTicks);
}
