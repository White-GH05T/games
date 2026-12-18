import { segmentAt, type SurvivorView } from '@frontier/simulation';

/** How a survivor's figure is posed this frame. Angles in radians. */
export interface Pose {
  readonly kind: 'walk' | 'work' | 'gather' | 'build' | 'fight' | 'stand' | 'sleep' | 'hidden';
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

/** Professions whose work is picking and digging by hand rather than swinging a tool. */
const GATHERERS = new Set<SurvivorView['profession']>(['forager', 'herbalist', 'farmer', 'herder']);

/** A tool a figure can hold in its right hand. */
export type Tool = 'axe' | 'pick' | 'hammer' | 'spear';

/** What a survivor holds while posed so: their trade's tool at work, a spear in a fight. */
export function toolFor(
  s: Pick<SurvivorView, 'profession' | 'task'>,
  pose: Pose['kind'],
): Tool | null {
  if (pose === 'fight') return 'spear';
  if (pose === 'build') return 'hammer';
  if (pose !== 'work') return null;
  switch (s.profession) {
    case 'woodcutter':
      return 'axe';
    case 'stonecutter':
    case 'clayDigger':
      return 'pick';
    case 'fisher':
    case 'guard':
      return 'spear';
    case 'builder':
    case 'toolmaker':
      return 'hammer';
    default:
      return null;
  }
}

/** Overhead chop or hammer: both arms raise and strike together. */
function swing(s: SurvivorView, seconds: number, offset: number): Pose {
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
      if (GATHERERS.has(s.profession)) {
        // Stooped, reaching down to pick and dig, hands working in turn.
        const t = (seconds * 1.4 + offset) * Math.PI * 2;
        return {
          ...STAND,
          kind: 'gather',
          leftArm: -0.9 + Math.sin(t) * 0.35,
          rightArm: -0.9 - Math.sin(t) * 0.35,
          leftLeg: -0.25,
          rightLeg: 0.15,
          lean: 0.55,
        };
      }
      if (s.profession === 'fisher') {
        // Spear held forward, thrust down into the water now and then.
        const t = (seconds * 0.6 + offset) % 1;
        const thrust = t > 0.8 ? Math.sin(((t - 0.8) / 0.2) * Math.PI) : 0;
        return {
          ...STAND,
          kind: 'work',
          leftArm: -1.1 - thrust * 0.3,
          rightArm: -1.1 - thrust * 0.3,
          lean: 0.15 + thrust * 0.25,
        };
      }
      return swing(s, seconds, offset);
    case 'building':
      return swing(s, seconds, offset);
    case 'sleeping':
      // Inside when their home has walls; otherwise asleep on the ground.
      if (indoors && s.destination === s.home) return { ...STAND, kind: 'hidden' };
      return { ...STAND, kind: 'sleep', lying: true, lift: 0.05, facing: (s.id * 1.7) % 6.28 };
    case 'defending':
    case 'fighting': {
      // Spear levelled, feet apart, jabbing when fighting.
      const t = (seconds * 1.8 + offset) * Math.PI * 2;
      const jab = s.task === 'fighting' ? Math.max(0, Math.sin(t)) * 0.6 : 0;
      return {
        ...STAND,
        kind: 'fight',
        leftArm: -1.2 - jab * 0.3,
        rightArm: -1.4 - jab,
        leftLeg: -0.3,
        rightLeg: 0.3,
        lean: 0.1 + jab * 0.15,
      };
    }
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
