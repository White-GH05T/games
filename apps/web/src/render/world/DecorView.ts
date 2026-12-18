import '@babylonjs/core/Meshes/thinInstanceMesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { BIOME_IDS, type BiomeId, type SeasonId } from '@frontier/game-data';
import { terrainHeightAt, type World } from '@frontier/simulation';
import { decorModel, type DecorKind } from './models';
import { foliageTint, tileNoise } from './palette';

/** Edge length, in tiles, of a decor batch (one thin-instanced mesh per kind per batch). */
const DECOR_CHUNK = 64;

/** Chance per tile of each kind of scenery, by biome. */
const SCATTER: Partial<Record<BiomeId, Partial<Record<DecorKind, number>>>> = {
  grassland: { grass: 0.4, flowers: 0.07, pebbles: 0.04, shrub: 0.03, boulder: 0.008 },
  meadow: { grass: 0.45, flowers: 0.16, shrub: 0.03, pebbles: 0.02 },
  forest: {
    fern: 0.22,
    grass: 0.14,
    mushrooms: 0.06,
    shrub: 0.07,
    stump: 0.025,
    log: 0.025,
  },
  pineForest: { fern: 0.14, mushrooms: 0.05, stump: 0.04, log: 0.03, boulder: 0.03, grass: 0.06 },
  marsh: { reeds: 0.35, grass: 0.3, flowers: 0.03 },
  shore: { pebbles: 0.14, reeds: 0.08, grass: 0.06 },
  rocky: { pebbles: 0.22, boulder: 0.07, grass: 0.06, shrub: 0.02 },
  mountain: { pebbles: 0.1, boulder: 0.05 },
};

/** Kinds that would look wrong overlapping a tree or boulder on the same tile. */
const BULKY = new Set<DecorKind>(['log', 'boulder', 'stump', 'shrub']);
/** Kinds that still show on trodden ground. */
const ON_PATHS = new Set<DecorKind>(['pebbles']);
/** Kinds that change colour with the seasons. */
const LEAFY = new Set<DecorKind>(['grass', 'fern', 'shrub', 'reeds', 'flowers']);

const DECOR_KINDS = [
  ...new Set(Object.values(SCATTER).flatMap((s) => Object.keys(s ?? {}))),
] as DecorKind[];

interface Batch {
  mesh: Mesh;
  kind: DecorKind;
  tiles: Int32Array;
  matrices: Float32Array;
  buffer: Float32Array;
}

/** A deterministic pseudo-random value per tile and salt, in [0, 1). */
const rnd = (x: number, z: number, salt: number) => tileNoise(x * 31 + salt * 977, z * 17 - salt);

/**
 * Renders small scenery: grass tufts, flowers, pebbles, ferns, mushrooms, reeds, fallen
 * logs, stumps, shrubs and boulders, placed deterministically per tile. Purely visual,
 * never pickable. Hidden in the fog, under buildings and on trodden paths, and switched
 * off entirely when the camera is zoomed far out (level of detail).
 */
export class DecorView {
  private readonly batches: Batch[] = [];
  private readonly materials = new Map<DecorKind, StandardMaterial>();
  private explored: Uint8Array | null = null;
  private blocked: Uint8Array;
  private trodden: Float32Array | null = null;
  private enabled = true;

  constructor(
    scene: Scene,
    private readonly world: World,
    /** Share of the scatter to place (graphics quality). */
    density: number,
  ) {
    const n = world.size;
    this.blocked = new Uint8Array(n * n);
    const placements = new Map<string, { tile: number; m: Float32Array; tint: number[] }[]>();
    const matrix = new Matrix();
    const q = new Quaternion();
    const scale = new Vector3();
    const pos = new Vector3();
    for (let z = 0; z < n; z++) {
      for (let x = 0; x < n; x++) {
        const tile = z * n + x;
        if ((world.waterSurface[tile] as number) >= 0) continue;
        const biome = BIOME_IDS[world.biome[tile] as number] as BiomeId;
        const scatter = SCATTER[biome];
        if (!scatter) continue;
        const nearWater = this.nearWater(x, z);
        let salt = 0;
        for (const [kindName, chance] of Object.entries(scatter)) {
          salt++;
          const kind = kindName as DecorKind;
          let p = (chance ?? 0) * density;
          if (kind === 'reeds') p *= nearWater ? 2.5 : biome === 'marsh' ? 1 : 0;
          if (BULKY.has(kind) && (world.nodeAt[tile] as number) >= 0) continue;
          // Grass and ferns can come in twos.
          const copies = kind === 'grass' || kind === 'fern' ? 2 : 1;
          for (let c = 0; c < copies; c++) {
            if (rnd(x, z, salt * 3 + c) >= p) continue;
            const px = x + 0.15 + rnd(x, z, salt * 5 + c + 40) * 0.7;
            const pz = z + 0.15 + rnd(x, z, salt * 7 + c + 80) * 0.7;
            const s = 0.75 + rnd(x, z, salt + c + 120) * 0.6;
            scale.set(s, s * (0.85 + rnd(x, z, salt + 160) * 0.35), s);
            Quaternion.RotationYawPitchRollToRef(rnd(x, z, salt + 200 + c) * Math.PI * 2, 0, 0, q);
            pos.set(px, terrainHeightAt(world, px, pz) - 0.01, pz);
            Matrix.ComposeToRef(scale, q, pos, matrix);
            const key = `${kind}|${Math.floor(x / DECOR_CHUNK)}|${Math.floor(z / DECOR_CHUNK)}`;
            const list = placements.get(key) ?? [];
            const v = 0.85 + rnd(x, z, salt + 240) * 0.3;
            list.push({
              tile,
              m: Float32Array.from(matrix.m),
              tint: [v, v * (0.97 + rnd(x, z, 9) * 0.06), v, 1],
            });
            placements.set(key, list);
          }
        }
      }
    }

    for (const kind of DECOR_KINDS) {
      const mat = new StandardMaterial(`decor-${kind}-mat`, scene);
      mat.specularColor = Color3.Black();
      mat.backFaceCulling = false;
      this.materials.set(kind, mat);
    }
    const models = new Map(DECOR_KINDS.map((k) => [k, decorModel(k)] as const));
    for (const [key, list] of placements) {
      const kind = key.split('|')[0] as DecorKind;
      const mesh = new Mesh(`decor-${key}`, scene);
      // Own copy of the geometry per batch (see WorldView: shared geometry would share
      // instance buffers).
      models.get(kind)!.applyToMesh(mesh);
      mesh.material = this.materials.get(kind)!;
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      const matrices = new Float32Array(list.length * 16);
      const colors = new Float32Array(list.length * 4);
      const tiles = new Int32Array(list.length);
      list.forEach((p, i) => {
        matrices.set(p.m, i * 16);
        colors.set(p.tint, i * 4);
        tiles[i] = p.tile;
      });
      const buffer = new Float32Array(matrices);
      mesh.thinInstanceSetBuffer('matrix', buffer, 16, false);
      mesh.thinInstanceSetBuffer('color', colors, 4, true);
      mesh.thinInstanceRefreshBoundingInfo();
      this.batches.push({ mesh, kind, tiles, matrices, buffer });
    }
    this.setSeason('spring');
  }

  private nearWater(x: number, z: number): boolean {
    const n = this.world.size;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tx = x + dx;
        const tz = z + dz;
        if (tx < 0 || tz < 0 || tx >= n || tz >= n) continue;
        if ((this.world.waterSurface[tz * n + tx] as number) >= 0) return true;
      }
    }
    return false;
  }

  setSeason(season: SeasonId): void {
    for (const [kind, mat] of this.materials) {
      const tint = LEAFY.has(kind) ? foliageTint(season, 'bush') : ([1, 1, 1] as const);
      mat.diffuseColor = new Color3(...tint);
    }
  }

  /** Tiles explored so far (null shows everything). */
  setExplored(explored: Uint8Array | null): void {
    this.explored = explored;
    this.refresh();
  }

  /** Tiles covered by buildings, and how worn the ground is (corner grid). */
  setGround(blocked: Uint8Array, trodden: Float32Array | null): void {
    this.blocked = blocked;
    this.trodden = trodden;
    this.refresh();
  }

  /** Level of detail: decor is only drawn when the camera is close enough to see it. */
  setVisible(visible: boolean): void {
    if (visible === this.enabled) return;
    this.enabled = visible;
    for (const b of this.batches) b.mesh.setEnabled(visible);
  }

  dispose(): void {
    for (const b of this.batches) b.mesh.dispose();
    for (const m of this.materials.values()) m.dispose();
  }

  private refresh(): void {
    const n = this.world.size;
    const row = n + 1;
    const explored = this.explored;
    const trodden = this.trodden;
    for (const b of this.batches) {
      let changed = false;
      for (let i = 0; i < b.tiles.length; i++) {
        const tile = b.tiles[i] as number;
        let show = (explored === null || explored[tile] === 1) && this.blocked[tile] !== 1;
        if (show && trodden && !ON_PATHS.has(b.kind)) {
          const x = tile % n;
          const z = (tile - x) / n;
          const worn =
            ((trodden[z * row + x] as number) +
              (trodden[z * row + x + 1] as number) +
              (trodden[(z + 1) * row + x] as number) +
              (trodden[(z + 1) * row + x + 1] as number)) /
            4;
          show = worn < 0.35;
        }
        const visible = b.buffer[i * 16 + 15] !== 0;
        if (show === visible) continue;
        changed = true;
        if (show) b.buffer.set(b.matrices.subarray(i * 16, i * 16 + 16), i * 16);
        else b.buffer.fill(0, i * 16, i * 16 + 16);
      }
      if (changed) b.mesh.thinInstanceBufferUpdated('matrix');
    }
  }
}
