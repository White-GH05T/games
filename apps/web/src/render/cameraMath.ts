/** Pure camera maths, kept separate from Babylon so it can be unit-tested. */

/**
 * Pitch of the strategy camera, measured from straight down (Babylon's `beta`): 48° from
 * vertical, so the view looks down at the ground at 42°: steeper than true isometric
 * (35.26°) so buildings in a settlement do not hide each other, flatter than top-down
 * so roofs, walls and trees all read.
 */
export const ISO_BETA = (48 * Math.PI) / 180;
/** Downward viewing angle of the camera above the horizon, in degrees. */
export const VIEW_ANGLE_DEG = 90 - (ISO_BETA * 180) / Math.PI;
/** Distance the orthographic camera sits from its target; its zoom is the view's extent. */
export const ORTHO_DISTANCE = 220;
/** Vertical field of view used for perspective, and to size the orthographic view. */
export const CAMERA_FOV = 0.6;
/** Initial yaw: looking diagonally across the map. */
export const INITIAL_ALPHA = (-3 * Math.PI) / 4;
export const ROTATION_STEP = Math.PI / 2;
export const MIN_RADIUS = 10;
export const MAX_RADIUS = 160;
export const DEFAULT_RADIUS = 40;

export interface Vec2 {
  x: number;
  z: number;
}

export interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * Ground-plane basis vectors for a camera at yaw `alpha` (Babylon ArcRotateCamera,
 * left-handed, y up). `forward` points away from the camera, `right` to screen right.
 */
export function groundBasis(alpha: number): { forward: Vec2; right: Vec2 } {
  const forward = { x: -Math.cos(alpha), z: -Math.sin(alpha) };
  return { forward, right: { x: forward.z, z: -forward.x } };
}

/** World-space movement for screen-relative input (x: right, y: up/away). */
export function panOffset(alpha: number, inputX: number, inputY: number): Vec2 {
  const { forward, right } = groundBasis(alpha);
  return {
    x: right.x * inputX + forward.x * inputY,
    z: right.z * inputX + forward.z * inputY,
  };
}

export function clampToBounds(p: Vec2, b: Bounds): Vec2 {
  return {
    x: Math.min(b.maxX, Math.max(b.minX, p.x)),
    z: Math.min(b.maxZ, Math.max(b.minZ, p.z)),
  };
}

/** Frame-rate independent exponential smoothing towards `target`. */
export function damp(
  current: number,
  target: number,
  smoothing: number,
  dtSeconds: number,
): number {
  return target + (current - target) * Math.exp(-smoothing * dtSeconds);
}

/** Exponential zoom so each wheel notch feels the same at every distance. */
export function zoomRadius(radius: number, wheelDeltaY: number, zoomSpeed: number): number {
  const next = radius * Math.exp(wheelDeltaY * 0.0012 * zoomSpeed);
  return Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, next));
}

/** Pan speed in world units per second, scaled so panning feels constant on screen. */
export const panSpeedFor = (radius: number, multiplier: number): number =>
  radius * 0.9 * multiplier;

/** Edge-scroll input in [-1, 1] for a pointer near the canvas border. */
export function edgeScrollInput(
  pointerX: number,
  pointerY: number,
  width: number,
  height: number,
  margin = 14,
): { x: number; y: number } {
  let x = 0;
  let y = 0;
  if (pointerX <= margin) x = -1;
  else if (pointerX >= width - margin) x = 1;
  if (pointerY <= margin) y = 1;
  else if (pointerY >= height - margin) y = -1;
  return { x, y };
}

/**
 * Half the height of the view, in world units, for a zoom radius: the orthographic view
 * shows what a perspective camera at that distance shows at its focus.
 */
export const orthoHalfHeight = (radius: number, fov = CAMERA_FOV): number =>
  radius * Math.tan(fov / 2);

/** Yaw change (radians) for a horizontal drag in pixels while rotating with the mouse. */
export const DRAG_ROTATE_PER_PX = 0.008;
