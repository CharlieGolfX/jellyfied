/** Whatever is open on top of the page, in the order it was opened. */
const open: (() => void)[] = [];

function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape') return;
  // Not for what is underneath, such as the player.
  e.stopPropagation();
  open.at(-1)?.();
}

/**
 * Calls `close` for Escape while this is the topmost of what is open, so that one press closes one
 * thing: a menu in a dialog, or a dialog on top of another, before the dialog itself. Returns how to stop.
 */
export function onEscape(close: () => void): () => void {
  // Its own function each time: the same `close` may be given twice.
  const entry = () => close();
  if (open.length === 0) window.addEventListener('keydown', onKey, true);
  open.push(entry);
  return () => {
    const at = open.indexOf(entry);
    if (at !== -1) open.splice(at, 1);
    if (open.length === 0) window.removeEventListener('keydown', onKey, true);
  };
}
