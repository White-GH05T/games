import { describe, expect, it } from 'vitest';
import { doubleTaps, listenForTaps } from './taps';

/** A stand-in for the canvas, 10 pixels in from the corner of the page. */
function board() {
  const element = Object.assign(new EventTarget(), {
    getBoundingClientRect: () => ({ left: 10, top: 10 }),
  });
  const taps: string[] = [];
  const closed = new AbortController();
  listenForTaps(element as unknown as HTMLElement, (x, y) => taps.push(`${x},${y}`), closed.signal);
  const send = (type: string, x: number, y: number, pointerId = 1, button = 0) =>
    element.dispatchEvent(
      Object.assign(new Event(type), { clientX: x, clientY: y, pointerId, button }),
    );
  return {
    taps,
    closed,
    down: (x: number, y: number, id?: number, button?: number) =>
      send('pointerdown', x, y, id, button),
    up: (x: number, y: number, id?: number, button?: number) => send('pointerup', x, y, id, button),
    cancel: (id?: number) => send('pointercancel', 0, 0, id),
  };
}

describe('taps on the board', () => {
  it('hears every tap, however fast they come', () => {
    const b = board();
    for (const x of [20, 60, 20, 60]) {
      b.down(x, 30);
      b.up(x + 2, 30);
    }
    expect(b.taps).toEqual(['12,20', '52,20', '12,20', '52,20']);
  });

  it('leaves drags, other buttons and two fingers alone', () => {
    const b = board();
    b.down(20, 20);
    b.up(80, 20);
    b.down(20, 20, 1, 2);
    b.up(20, 20, 1, 2);
    b.down(20, 20, 1);
    b.down(50, 50, 2);
    b.up(20, 20, 1);
    b.up(50, 50, 2);
    b.down(20, 20);
    b.cancel();
    b.up(20, 20);
    expect(b.taps).toEqual([]);
    b.down(20, 20);
    b.up(20, 20);
    expect(b.taps).toEqual(['10,10']);
  });

  it('stops when the board goes away', () => {
    const b = board();
    b.closed.abort();
    b.down(20, 20);
    b.up(20, 20);
    expect(b.taps).toEqual([]);
  });

  it('knows a double tap on one square from two taps on two', () => {
    const repeated = doubleTaps<number>();
    expect(repeated(12, 1000)).toBe(false);
    expect(repeated(12, 1200)).toBe(true);
    expect(repeated(12, 1900)).toBe(false);
    expect(repeated(28, 1950)).toBe(false);
  });
});
