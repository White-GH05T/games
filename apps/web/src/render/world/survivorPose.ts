import { segmentAt, type SurvivorView } from '@frontier/simulation';

/** How a survivor's figure is posed this frame. Angles in radians. */
export interface Pose {
  readonly kind: 'walk' | 'work' | 'build' | 'stand' | 'sleep' | 'hidden';
  readonly leftArm: number;
  readonly rightArm: number;
  readonly leftLeg: number;
  readonly rightLeg: number;
  /** Forward lean of the whole body. */
  readonly lean: number;
  /** Lying on their side (sleeping outdoors). */
  readonly lying: boolean;
  /** Raise above the ground (lying figures rest on their side). */
  readonly lift: number;
  /** Fixed facing, or null to face the way they walk. */
  readonly facing: number | null;
}

const STAND: Pose = {
  kind: 'stand',
  leftArm: 0,
  rightArm: 0,
  leftLeg: 0,
  rightLeg: 0,
  lean: 0,
  lying: false,
  lift: 0,
  facing: null,
};

/** Tiles walked per full stride cycle. */
const STRIDE = 0.8;

/**
 * Pure pose function: from what the survivor is doing and the time, the limb angles to
 * draw. Walking strides with distance travelled, so it speeds up with the game; work
 * swings repeat on real time, staggered per survivor so a crew does not move in step.
 */
export function poseFor(
  s: SurvivorView,
  tick: number,
  seconds: number,
  /** Their home is a building they go inside (not the open camp). */
  indoors: boolean,
): Pose {
  const offset = (s.id * 0.37) % 1;
  if (s.route && segmentAt(s.route, tick) >= 0) {
    const elapsed = Math.max(0, tick - s.route.start);
    const total = Math.max(1, s.route.arrive - s.route.start);
    // Distance walked ≈ share of the walk's time × its straight-line length.
    const p = s.route.points;
    let length = 0;
    for (let i = 2; i < p.length; i += 2) {
      length += Math.hypot(
        (p[i] as number) - (p[i - 2] as number),
        (p[i + 1] as number) - (p[i - 1] as number),
      );
    }
    const walked = ((elapsed / total) * length) / 1000;
    const phase = (walked / STRIDE + offset) * Math.PI * 2;
    const swing = Math.sin(phase);
    return {
      ...STAND,
      kind: 'walk',
      leftArm: swing * 0.6,
      rightArm: -swing * 0.6,
      leftLeg: -swing * 0.7,
      rightLeg: swing * 0.7,
      lean: 0.08,
    };
  }
  switch (s.task) {
    case 'working':
    case 'building': {
      // Overhead chop or hammer: both arms raise and strike together.
      const t = (seconds * (s.task === 'building' ? 1.6 : 1.2) + offset) * Math.PI * 2;
      const strike = (Math.sin(t) + 1) / 2;
      return {
        ...STAND,
        kind: s.task === 'working' ? 'work' : 'build',
        leftArm: -0.4 - strike * 1.9,
        rightArm: -0.4 - strike * 1.9,
        lean: 0.05 + strike * 0.2,
      };
    }
    case 'sleeping':
      // Inside when their home has walls; otherwise asleep on the ground.
      if (indoors && s.destination === s.home) return { ...STAND, kind: 'hidden' };
      return { ...STAND, kind: 'sleep', lying: true, lift: 0.05, facing: (s.id * 1.7) % 6.28 };
    case 'resting':
      if (indoors && s.destination === s.home) return { ...STAND, kind: 'hidden' };
      return { ...STAND, leftArm: 0.1, rightArm: 0.1, facing: (s.id * 2.399) % (Math.PI * 2) };
    default: {
      // Idle: a slight sway.
      const sway = Math.sin((seconds * 0.5 + offset) * Math.PI * 2) * 0.05;
      return { ...STAND, leftArm: sway, rightArm: -sway, facing: (s.id * 2.399) % (Math.PI * 2) };
    }
  }
}
