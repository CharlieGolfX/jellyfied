const RECOVERIES = 2;
const WINDOW_MS = 60_000;

/**
 * Whether to try once more after a decoding error: twice in a minute. More than that and it is the
 * same broken spot again; further apart they are bumps of their own in a long session.
 */
export function mediaRecoveries(now = () => Date.now()): () => boolean {
  let recent: number[] = [];
  return () => {
    recent = recent.filter((at) => now() - at < WINDOW_MS);
    if (recent.length >= RECOVERIES) return false;
    recent.push(now());
    return true;
  };
}
