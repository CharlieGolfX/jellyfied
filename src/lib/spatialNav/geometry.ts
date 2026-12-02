/** Choosing where focus goes next when moving with arrow keys, a remote's D-pad or a gamepad. */

export type Direction = 'up' | 'down' | 'left' | 'right';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/** How far a box may reach back past the current one's edge and still count as further along. */
const SLACK = 2;
/** How much worse being off to the side is than being further away. */
const SIDEWAYS = 3;

/**
 * The index of the box to move to from `from` in direction `dir`, or -1 when there is none. Only
 * boxes wholly beyond `from`'s edge count, so the buttons laid over a card are skipped on the way
 * to the next card. Of those, the nearest wins, where being out of line counts more than distance.
 */
export function pickNext(from: Box, boxes: Box[], dir: Direction): number {
  let best = -1;
  let bestScore = Infinity;
  boxes.forEach((b, i) => {
    if (b.width <= 0 || b.height <= 0) return;
    let ahead: number;
    let sideGap: number;
    let sideCenter: number;
    if (dir === 'right' || dir === 'left') {
      ahead = dir === 'right' ? b.left - from.right : from.left - b.right;
      sideGap = Math.max(0, Math.max(b.top, from.top) - Math.min(b.bottom, from.bottom));
      sideCenter = Math.abs(b.top + b.height / 2 - (from.top + from.height / 2));
    } else {
      ahead = dir === 'down' ? b.top - from.bottom : from.top - b.bottom;
      sideGap = Math.max(0, Math.max(b.left, from.left) - Math.min(b.right, from.right));
      sideCenter = Math.abs(b.left + b.width / 2 - (from.left + from.width / 2));
    }
    if (ahead < -SLACK) return;
    // Lined up (overlapping sideways) beats everything off to the side; then the nearest, then the
    // one whose middle is closest to the line of travel.
    const score = Math.max(0, ahead) + sideGap * SIDEWAYS + sideCenter / 100;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}
