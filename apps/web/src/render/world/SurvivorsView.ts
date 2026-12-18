import '@babylonjs/core/Meshes/thinInstanceMesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { GameData } from '@frontier/game-data';
import {
  positionAt,
  segmentAt,
  terrainHeightAt,
  type SurvivorView,
  type World,
} from '@frontier/simulation';
import { box, cylinder, disc, ico, mergeParts, type Part } from './models';
import type { Rgb } from './palette';
import { poseFor, toolFor, type Pose, type Tool } from './survivorPose';

const WHITE: Rgb = [1, 1, 1];
const SKIN: Rgb[] = [
  [0.93, 0.76, 0.62],
  [0.78, 0.57, 0.42],
  [0.56, 0.38, 0.26],
  [0.36, 0.24, 0.16],
];
const HAIR: Rgb[] = [
  [0.15, 0.1, 0.07],
  [0.42, 0.27, 0.13],
  [0.7, 0.55, 0.3],
  [0.5, 0.5, 0.5],
];
const TROUSERS: Rgb = [0.27, 0.25, 0.24];
/** Trouser shades, varied per person. */
const LEGWEAR: Rgb[] = [
  [1, 1, 1],
  [1.25, 1.05, 0.85],
  [0.8, 0.9, 1.15],
  [1.3, 1.2, 1],
];
/** Tunics for labourers, who have no trade colour of their own: muted homespun dyes. */
const TUNICS: Rgb[] = [
  [0.55, 0.42, 0.3],
  [0.36, 0.5, 0.52],
  [0.6, 0.34, 0.26],
  [0.45, 0.5, 0.32],
  [0.38, 0.42, 0.58],
  [0.66, 0.58, 0.42],
];
const HANDLE: Rgb = [0.62, 0.47, 0.3];
const IRON: Rgb = [0.42, 0.43, 0.46];
const TOOLS: readonly Tool[] = ['axe', 'pick', 'hammer', 'spear'];

/** Height of the hips and shoulders above the feet, in world units (a tile is 1). */
const HIP = 0.2;
const SHOULDER = 0.42;
/** Figures are drawn larger than life so they read at strategy-camera distances. */
const FIGURE_SCALE = 1.35;
/** Height of a standing figure from feet to the top of the head, in world units. */
export const FIGURE_HEIGHT = (SHOULDER + 0.09 + 0.075) * FIGURE_SCALE;

const hexToRgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255,
];

/** Where a survivor is drawn this frame (tile coordinates), for picking and the marker. */
export interface DrawnSurvivor {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly visible: boolean;
}

/**
 * Draws every survivor as a small procedural figure, animated by what they are doing.
 * Each body part is one thin-instanced mesh (torso, head, arms, legs), so the whole
 * population costs four draw calls. Positions come from each survivor's route at the
 * current fractional tick, so walking is smooth between simulation ticks.
 */
export class SurvivorsView {
  private readonly material: StandardMaterial;
  private readonly torso: Mesh;
  private readonly head: Mesh;
  private readonly arm: Mesh;
  private readonly leg: Mesh;
  private readonly hair: Mesh;
  private readonly tools: Record<Tool, Mesh>;
  private readonly ring: Mesh;
  private readonly ringMaterial: StandardMaterial;
  private survivors: SurvivorView[] = [];
  private capacity = 0;
  private torsoMatrices = new Float32Array(0);
  private headMatrices = new Float32Array(0);
  private armMatrices = new Float32Array(0);
  private legMatrices = new Float32Array(0);
  private hairMatrices = new Float32Array(0);
  private toolMatrices: Record<Tool, Float32Array> = {
    axe: new Float32Array(0),
    pick: new Float32Array(0),
    hammer: new Float32Array(0),
    spear: new Float32Array(0),
  };
  private hairColors = new Float32Array(0);
  private legColors = new Float32Array(0);
  private shirtColors = new Float32Array(0);
  private armColors = new Float32Array(0);
  private headColors = new Float32Array(0);
  private drawn: DrawnSurvivor[] = [];
  private selected: number | null = null;
  private indoorHomes: ReadonlySet<number> = new Set();
  /** Last walking direction per survivor: they keep facing where they were going. */
  private readonly lastHeading = new Map<number, number>();
  private time = 0;

  // Scratch values reused every frame.
  private readonly root = new Matrix();
  private readonly local = new Matrix();
  private readonly out = new Matrix();
  private readonly q = new Quaternion();
  private readonly v = new Vector3();
  private readonly one = new Vector3(FIGURE_SCALE, FIGURE_SCALE, FIGURE_SCALE);

  constructor(
    scene: Scene,
    private readonly world: World,
    private readonly data: GameData,
  ) {
    this.material = new StandardMaterial('survivor-mat', scene);
    this.material.specularColor = Color3.Black();
    const make = (name: string, parts: Part[]): Mesh => {
      const mesh = new Mesh(name, scene);
      mergeParts(parts).applyToMesh(mesh);
      mesh.material = this.material;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
      return mesh;
    };
    // Torso (tinted per profession through the instance colour), hips to shoulders.
    this.torso = make('survivor-torso', [
      {
        data: box(0.17, SHOULDER - HIP + 0.02, 0.1),
        color: WHITE,
        at: [0, (HIP + SHOULDER) / 2, 0],
      },
    ]);
    // Head with hair; skin and hair tones vary per survivor through the instance colour,
    // so the head is drawn white and tinted.
    this.head = make('survivor-head', [
      { data: ico(0.075, 1), color: WHITE, at: [0, SHOULDER + 0.09, 0] },
    ]);
    // Limbs hang from their pivot at the origin, so rotating them swings them.
    this.arm = make('survivor-arm', [
      { data: box(0.05, 0.2, 0.05), color: WHITE, at: [0, -0.09, 0] },
    ]);
    this.leg = make('survivor-leg', [
      { data: box(0.06, HIP, 0.06), color: TROUSERS, at: [0, -HIP / 2, 0] },
      { data: box(0.065, 0.04, 0.09), color: [0.25, 0.18, 0.12], at: [0, -HIP + 0.02, 0.015] },
    ]);
    // Hair: a cap over the crown and back of the head, tinted per person.
    this.hair = make('survivor-hair', [
      { data: ico(0.082, 1), color: WHITE, at: [0, SHOULDER + 0.11, -0.012], scale: [1, 0.72, 1] },
    ]);
    // Tools hang from the hand (the end of the arm) along the arm, head beyond the fist.
    const handle = (length: number): Part => ({
      data: cylinder(length, 0.022, 0.022, 4),
      color: HANDLE,
      at: [0, -0.17 - length / 2 + 0.04, 0.02],
    });
    this.tools = {
      axe: make('survivor-axe', [
        handle(0.3),
        { data: box(0.02, 0.07, 0.09), color: IRON, at: [0, -0.4, 0.07] },
      ]),
      pick: make('survivor-pick', [
        handle(0.3),
        { data: box(0.025, 0.03, 0.2), color: IRON, at: [0, -0.41, 0.02], rotation: [0.25, 0, 0] },
      ]),
      hammer: make('survivor-hammer', [
        handle(0.22),
        { data: box(0.05, 0.05, 0.1), color: IRON, at: [0, -0.33, 0.03] },
      ]),
      spear: make('survivor-spear', [
        {
          data: cylinder(0.75, 0.016, 0.02, 4),
          color: HANDLE,
          at: [0, -0.18, 0.02],
          rotation: [Math.PI / 2, 0, 0],
        },
        {
          data: cylinder(0.08, 0, 0.04, 4),
          color: IRON,
          at: [0, -0.18, 0.43],
          rotation: [Math.PI / 2, 0, 0],
        },
      ]),
    };

    this.ringMaterial = new StandardMaterial('survivor-ring-mat', scene);
    this.ringMaterial.specularColor = Color3.Black();
    this.ringMaterial.emissiveColor = new Color3(1, 0.85, 0.35);
    this.ringMaterial.disableLighting = true;
    this.ringMaterial.alpha = 0.85;
    this.ring = new Mesh('survivor-ring', scene);
    mergeParts([
      { data: disc(0.22, 16), color: [1, 0.85, 0.35], rotation: [Math.PI / 2, 0, 0] },
    ]).applyToMesh(this.ring);
    this.ring.material = this.ringMaterial;
    this.ring.scaling.setAll(FIGURE_SCALE);
    this.ring.isPickable = false;
    this.ring.setEnabled(false);
  }

  /** Replaces the survivors drawn. Cheap: only colours are rebuilt here. */
  sync(survivors: readonly SurvivorView[]): void {
    this.survivors = [...survivors];
    const n = this.survivors.length;
    if (n > this.capacity) this.allocate(Math.max(n, this.capacity * 2, 16));
    this.survivors.forEach((s, i) => {
      const [r, g, b] =
        s.profession === 'labourer'
          ? (TUNICS[(s.id * 5 + 3) % TUNICS.length] as Rgb)
          : hexToRgb(this.data.professions[s.profession].color);
      this.shirtColors.set([r, g, b, 1], i * 4);
      this.armColors.set([r, g, b, 1], i * 8);
      this.armColors.set([r, g, b, 1], i * 8 + 4);
      const skin = SKIN[s.id % SKIN.length] as Rgb;
      const hair = HAIR[(s.id * 7) % HAIR.length] as Rgb;
      // The head is skin-toned; hair darkens it slightly (a full hair mesh is not worth a
      // fifth draw call at this size).
      this.headColors.set(
        [
          skin[0] * 0.9 + hair[0] * 0.1,
          skin[1] * 0.9 + hair[1] * 0.1,
          skin[2] * 0.9 + hair[2] * 0.1,
          1,
        ],
        i * 4,
      );
      this.hairColors.set([hair[0], hair[1], hair[2], 1], i * 4);
      const legs = LEGWEAR[(s.id * 3 + 1) % LEGWEAR.length] as Rgb;
      this.legColors.set([legs[0], legs[1], legs[2], 1], i * 8);
      this.legColors.set([legs[0], legs[1], legs[2], 1], i * 8 + 4);
    });
    this.torso.thinInstanceSetBuffer('color', this.shirtColors.subarray(0, n * 4), 4, false);
    this.hair.thinInstanceSetBuffer('color', this.hairColors.subarray(0, n * 4), 4, false);
    this.leg.thinInstanceSetBuffer('color', this.legColors.subarray(0, n * 8), 4, false);
    this.arm.thinInstanceSetBuffer('color', this.armColors.subarray(0, n * 8), 4, false);
    this.head.thinInstanceSetBuffer('color', this.headColors.subarray(0, n * 4), 4, false);
  }

  /** Housing buildings survivors go inside to rest and sleep (hidden while there). */
  setIndoorHomes(ids: ReadonlySet<number>): void {
    this.indoorHomes = ids;
  }

  setSelected(id: number | null): void {
    this.selected = id;
  }

  setShadowGenerator(shadows: ShadowGenerator | null): void {
    if (!shadows) return;
    for (const mesh of [this.torso, this.head, this.arm, this.leg, this.hair])
      shadows.addShadowCaster(mesh, false);
  }

  /** Positions and poses every survivor for a (fractional) tick. */
  update(tick: number, dt: number): void {
    this.time += dt;
    const n = this.survivors.length;
    const drawn: DrawnSurvivor[] = [];
    let ring: { x: number; y: number; z: number } | null = null;
    for (let i = 0; i < n; i++) {
      const s = this.survivors[i] as SurvivorView;
      const at = s.route ? positionAt(s.route, tick) : { x: s.x, z: s.z };
      const x = at.x / 1000;
      const z = at.z / 1000;
      const y = terrainHeightAt(this.world, x, z);
      const indoors = s.home !== null && this.indoorHomes.has(s.home);
      const pose = poseFor(s, tick, this.time, indoors);
      const visible = pose.kind !== 'hidden';
      drawn.push({ id: s.id, x, y, z, visible });
      if (s.id === this.selected && visible) ring = { x, y, z };
      this.place(i, s, x, y, z, tick, pose);
    }
    this.drawn = drawn;
    for (const [mesh, buffer, per] of [
      [this.torso, this.torsoMatrices, 1],
      [this.head, this.headMatrices, 1],
      [this.arm, this.armMatrices, 2],
      [this.leg, this.legMatrices, 2],
      [this.hair, this.hairMatrices, 1],
      ...TOOLS.map((t) => [this.tools[t], this.toolMatrices[t], 1] as const),
    ] as const) {
      mesh.thinInstanceSetBuffer('matrix', buffer.subarray(0, n * 16 * per), 16, false);
    }
    if (ring) {
      this.ring.setEnabled(true);
      this.ring.position.set(ring.x, ring.y + 0.02, ring.z);
    } else {
      this.ring.setEnabled(false);
    }
  }

  /** Where survivors were drawn in the last frame. */
  positions(): readonly DrawnSurvivor[] {
    return this.drawn;
  }

  dispose(): void {
    for (const mesh of [this.torso, this.head, this.arm, this.leg, this.hair, this.ring]) {
      mesh.dispose();
    }
    for (const t of TOOLS) this.tools[t].dispose();
    this.material.dispose();
    this.ringMaterial.dispose();
  }

  private allocate(capacity: number): void {
    this.capacity = capacity;
    this.torsoMatrices = new Float32Array(capacity * 16);
    this.headMatrices = new Float32Array(capacity * 16);
    this.armMatrices = new Float32Array(capacity * 32);
    this.legMatrices = new Float32Array(capacity * 32);
    this.hairMatrices = new Float32Array(capacity * 16);
    for (const t of TOOLS) this.toolMatrices[t] = new Float32Array(capacity * 16);
    this.hairColors = new Float32Array(capacity * 4);
    this.legColors = new Float32Array(capacity * 8);
    this.shirtColors = new Float32Array(capacity * 4);
    this.armColors = new Float32Array(capacity * 8);
    this.headColors = new Float32Array(capacity * 4);
  }

  /** Facing: along the path while walking, towards the workplace while there. */
  private heading(s: SurvivorView, tick: number): number {
    if (s.route) {
      const seg = segmentAt(s.route, tick);
      if (seg >= 0) {
        const p = s.route.points;
        const dx = (p[seg * 2 + 2] as number) - (p[seg * 2] as number);
        const dz = (p[seg * 2 + 3] as number) - (p[seg * 2 + 1] as number);
        if (dx !== 0 || dz !== 0) {
          const heading = Math.atan2(dx, dz);
          this.lastHeading.set(s.id, heading);
          return heading;
        }
      }
    }
    // Standing still: the way they arrived, else a fixed per-person angle.
    return this.lastHeading.get(s.id) ?? (s.id * 2.399) % (Math.PI * 2);
  }

  private place(
    i: number,
    s: SurvivorView,
    x: number,
    y: number,
    z: number,
    tick: number,
    pose: Pose,
  ): void {
    const write = (buffer: Float32Array, index: number, m: Matrix) =>
      m.copyToArray(buffer, index * 16);
    if (pose.kind === 'hidden') {
      const zero = Matrix.Scaling(0, 0, 0);
      write(this.torsoMatrices, i, zero);
      write(this.headMatrices, i, zero);
      write(this.hairMatrices, i, zero);
      for (const t of TOOLS) write(this.toolMatrices[t], i, zero);
      for (const k of [0, 1]) {
        write(this.armMatrices, i * 2 + k, zero);
        write(this.legMatrices, i * 2 + k, zero);
      }
      return;
    }
    const yaw = pose.facing ?? this.heading(s, tick);
    Quaternion.RotationYawPitchRollToRef(yaw, pose.lean, pose.lying ? Math.PI / 2 : 0, this.q);
    this.v.set(x, y + pose.lift, z);
    Matrix.ComposeToRef(this.one, this.q, this.v, this.root);
    write(this.torsoMatrices, i, this.root);
    write(this.headMatrices, i, this.root);
    write(this.hairMatrices, i, this.root);
    const tool = toolFor(s, pose.kind);
    const zero = Matrix.Scaling(0, 0, 0);
    for (const t of TOOLS) if (t !== tool) write(this.toolMatrices[t], i, zero);
    for (const side of [0, 1] as const) {
      const sign = side === 0 ? -1 : 1;
      // Arm: pivot at the shoulder.
      Matrix.RotationXToRef(side === 0 ? pose.leftArm : pose.rightArm, this.local);
      this.local.setTranslationFromFloats(sign * 0.115, SHOULDER - 0.01, 0);
      this.local.multiplyToRef(this.root, this.out);
      write(this.armMatrices, i * 2 + side, this.out);
      // The tool goes in the right hand, moving with the arm.
      if (side === 1 && tool) write(this.toolMatrices[tool], i, this.out);
      // Leg: pivot at the hip.
      Matrix.RotationXToRef(side === 0 ? pose.leftLeg : pose.rightLeg, this.local);
      this.local.setTranslationFromFloats(sign * 0.045, HIP, 0);
      this.local.multiplyToRef(this.root, this.out);
      write(this.legMatrices, i * 2 + side, this.out);
    }
  }
}
