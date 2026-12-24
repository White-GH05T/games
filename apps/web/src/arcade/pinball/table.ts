/**
 * The Thunder Pinball table. Everything that has a place on it is described here once; the
 * simulation, the 3D scene and the small map of a friend's table all read from it.
 *
 * One unit is about a millimetre. x runs to the right and y down the table, towards the player.
 */

export const WIDTH = 500;
export const HEIGHT = 1000;
export const BALL_R = 12;

/** The ball is lost below this line. */
export const DRAIN_Y = 985;

export interface Point {
  x: number;
  y: number;
}

/** Outer walls. The arch joins them at the top. */
export const LEFT = 12;
export const RIGHT = 488;
/** Wall between the playfield and the plunger lane. */
export const LANE_X = 452;
export const ARCH = { x: 250, y: 250, r: 238 };

/** Where a new ball waits on the plunger. */
export const PLUNGER: Point = { x: 470, y: 925 };

/** Half the thickness of a rail. */
export const RAIL_R = 3;

/** Rails: lines the ball rolls along, each a chain of points. */
export const RAILS: readonly (readonly Point[])[] = [
  // Outer walls and the plunger lane.
  chain([LEFT, 250], [LEFT, 1000]),
  chain([RIGHT, 250], [RIGHT, 1000]),
  chain([LANE_X, 296], [LANE_X, 1000]),
  // Left and right orbits, curling in at the top.
  chain([72, 196], [58, 240], [58, 372], [70, 404]),
  chain([392, 196], [406, 240], [406, 372], [394, 404]),
  // Ledges that carry a ball off the side walls: past the targets, then over the outlanes.
  chain([LEFT, 462], [38, 492]),
  chain([LANE_X, 462], [426, 492]),
  chain([LEFT, 628], [50, 654]),
  chain([LANE_X, 628], [414, 654]),
  // Inlanes, leading to the flippers.
  chain([46, 712], [46, 800], [131, 850]),
  chain([418, 712], [418, 800], [333, 850]),
  // The cup behind the eye of the storm.
  chain([200, 452], [203, 428], [214, 411], [232, 405], [250, 411], [261, 428], [264, 452]),
];

/** Short walls between the three lanes at the top. */
export const LANE_WALLS: readonly { x: number; y0: number; y1: number }[] = [
  { x: 160, y0: 104, y1: 146 },
  { x: 208, y0: 98, y1: 146 },
  { x: 256, y0: 98, y1: 146 },
  { x: 304, y0: 104, y1: 146 },
];

/** The lanes spell SKY. */
export const LANES: readonly (Point & { letter: string })[] = [
  { x: 184, y: 124, letter: 'S' },
  { x: 232, y: 124, letter: 'K' },
  { x: 280, y: 124, letter: 'Y' },
];

export const BUMPER_R = 26;
export const BUMPERS: readonly Point[] = [
  { x: 168, y: 232 },
  { x: 296, y: 232 },
  { x: 232, y: 326 },
];

/** Triangles above the flippers. The side from `a` to `b` kicks the ball away. */
export interface Sling {
  a: Point;
  b: Point;
  /** The corner by the inlane. */
  c: Point;
}
export const SLINGS: readonly Sling[] = [
  { a: { x: 86, y: 690 }, b: { x: 132, y: 796 }, c: { x: 86, y: 770 } },
  { a: { x: 378, y: 690 }, b: { x: 332, y: 796 }, c: { x: 378, y: 770 } },
];

/** Five drop targets on the left spell STORM. They fall when hit. */
export const DROPS: readonly { a: Point; b: Point; letter: string }[] = [...'STORM'].map(
  (letter, i) => ({
    letter,
    a: { x: 24 + i * 3, y: 500 + i * 24 },
    b: { x: 27 + i * 3 - 0.4, y: 500 + i * 24 + 21 },
  }),
);

/** Three targets on the right that charge the bumpers. */
export const CHARGES: readonly { a: Point; b: Point }[] = [0, 1, 2].map((i) => ({
  a: { x: 440 - i * 4, y: 506 + i * 38 },
  b: { x: 437 - i * 4, y: 506 + i * 38 + 30 },
}));

/** The eye of the storm: a hole that holds the ball for a moment. */
export const EYE = { x: 232, y: 436, r: 17 };

/** A plate in the left orbit that spins as the ball passes. */
export const SPINNER = { x: 35, y: 322, half: 22 };
/** Crossing this line completes the right orbit. */
export const RIGHT_ORBIT = { x: 429, y: 322, half: 22 };

/** Lets the ball out of the plunger lane and turns it into the right orbit afterwards. */
export const GATE = { a: { x: LANE_X, y: 290 }, b: { x: RIGHT, y: 256 } };

export const FLIPPER = {
  length: 74,
  /** Radius at the pivot and at the tip. */
  base: 11,
  tip: 7,
  /** Angle below and above the horizontal, in radians. */
  rest: 0.49,
  up: 0.52,
  /** Radians per second. */
  rise: 21,
  fall: 14,
};
/** Left, then right. */
export const PIVOTS: readonly [Point, Point] = [
  { x: 140, y: 861 },
  { x: 324, y: 861 },
];

function chain(...points: [number, number][]): Point[] {
  return points.map(([x, y]) => ({ x, y }));
}
