/** The parts of the game that hands reach. */
export interface Hands {
  readonly waiting: boolean;
  press(side: 0 | 1, on: boolean): void;
  plunge(on: boolean): void;
  letGo(): void;
}

type Grip = 0 | 1 | 'plunger';

const KEYS: Record<string, Grip> = {
  ArrowLeft: 0,
  KeyA: 0,
  KeyZ: 0,
  ShiftLeft: 0,
  ArrowRight: 1,
  KeyD: 1,
  KeyM: 1,
  ShiftRight: 1,
  Space: 'plunger',
  ArrowDown: 'plunger',
  Enter: 'plunger',
};

/** Typing in a chat box or working a button with the keyboard is not playing. */
const busy = (t: EventTarget | null) =>
  t instanceof Element && t.closest('input, textarea, button, dialog') !== null;

/**
 * Fingers, mouse and keyboard on the table. Each half works its flipper, with as many fingers
 * as there are; while a ball waits, holding anywhere pulls the plunger. The right mouse button
 * is always the right flipper.
 */
export function attachControls(stage: HTMLElement, game: Hands): () => void {
  /** What each finger, mouse button or key is holding. */
  const grips = new Map<string, Grip>();

  const held = (grip: Grip) => [...grips.values()].includes(grip);
  const take = (id: string, grip: Grip) => {
    if (grips.has(id)) return;
    const already = held(grip);
    grips.set(id, grip);
    if (already) return;
    if (grip === 'plunger') game.plunge(true);
    else game.press(grip, true);
  };
  const release = (id: string) => {
    const grip = grips.get(id);
    if (grip === undefined) return;
    grips.delete(id);
    if (held(grip)) return;
    if (grip === 'plunger') game.plunge(false);
    else game.press(grip, false);
  };
  const releaseAll = () => {
    grips.clear();
    game.letGo();
  };
  const at = (x: number): Grip => {
    if (game.waiting) return 'plunger';
    const box = stage.getBoundingClientRect();
    return x < box.left + box.width / 2 ? 0 : 1;
  };

  const down = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    take(`p${e.pointerId}`, at(e.clientX));
  };
  const up = (e: PointerEvent) => release(`p${e.pointerId}`);
  // Pointer events only report the first mouse button that goes down, mouse events every one.
  const mouseDown = (e: MouseEvent) => {
    if (e.button === 0) take('m0', at(e.clientX));
    else if (e.button === 2) take('m2', 1);
  };
  const mouseUp = (e: MouseEvent) => release(`m${e.button}`);
  const keyDown = (e: KeyboardEvent) => {
    const grip = KEYS[e.code];
    if (grip === undefined || e.ctrlKey || e.metaKey || e.altKey || busy(e.target)) return;
    e.preventDefault();
    take(e.code, grip);
  };
  const keyUp = (e: KeyboardEvent) => release(e.code);
  const quiet = (e: Event) => e.preventDefault();

  stage.addEventListener('pointerdown', down);
  stage.addEventListener('mousedown', mouseDown);
  // Or the browser sends the same touch again as a mouse click.
  stage.addEventListener('touchstart', quiet, { passive: false });
  stage.addEventListener('contextmenu', quiet);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  window.addEventListener('mouseup', mouseUp);
  window.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', keyUp);
  window.addEventListener('blur', releaseAll);
  return () => {
    stage.removeEventListener('pointerdown', down);
    stage.removeEventListener('mousedown', mouseDown);
    stage.removeEventListener('touchstart', quiet);
    stage.removeEventListener('contextmenu', quiet);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    window.removeEventListener('mouseup', mouseUp);
    window.removeEventListener('keydown', keyDown);
    window.removeEventListener('keyup', keyUp);
    window.removeEventListener('blur', releaseAll);
  };
}
