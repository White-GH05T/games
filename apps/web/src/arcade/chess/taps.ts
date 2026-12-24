/** How far a finger may slip and still tap, in pixels. */
const SLIP = 12;
/** Two taps on one thing within this time are one double tap, in milliseconds. */
const DOUBLE = 300;

/**
 * Calls `onTap` with the place of every tap or click on `element`, however fast they follow each
 * other. Drags and gestures with two fingers don't count. Stops when `signal` aborts.
 */
export function listenForTaps(
  element: HTMLElement,
  onTap: (x: number, y: number, at: number) => void,
  signal: AbortSignal,
) {
  const fingers = new Set<number>();
  let down: { id: number; x: number; y: number } | null = null;
  const listen = (
    type: 'pointerdown' | 'pointerup' | 'pointercancel',
    f: (e: PointerEvent) => void,
  ) => element.addEventListener(type, f, { signal });

  listen('pointerdown', (e) => {
    fingers.add(e.pointerId);
    down =
      fingers.size === 1 && e.button === 0 ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
  });
  listen('pointercancel', (e) => {
    fingers.delete(e.pointerId);
    down = null;
  });
  listen('pointerup', (e) => {
    fingers.delete(e.pointerId);
    const from = down;
    down = null;
    if (from?.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > SLIP) return;
    const box = element.getBoundingClientRect();
    onTap(e.clientX - box.left, e.clientY - box.top, e.timeStamp);
  });
}

/** Tells whether a tap on `thing` is only the second half of a double tap on it. */
export function doubleTaps<T>() {
  let last: { thing: T; at: number } | null = null;
  return (thing: T, at: number) => {
    const again = last !== null && last.thing === thing && at - last.at < DOUBLE;
    last = { thing, at };
    return again;
  };
}
