import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { NODE_KIND_IDS, type GameData, type NodeKindId, type SeasonId } from '@frontier/game-data';
import { terrainHeightAt, type World } from '@frontier/simulation';
import { biomePalette, foliageTint, tileNoise, type Rgb } from './palette';
import { ico, mergeParts, nodeModel, poiModel } from './models';
import { buildSkirt, buildTerrainChunk, CHUNK_SIZE, terrainChunkColors } from './terrainGeometry';
import { surfaceHeightAt } from './terrainPick';
import { buildWaterGeometry, WATER_OFFSET } from './waterGeometry';
import { createGroundDetailTexture, createWaterNormalMap } from './textures';
import { DecorView } from './DecorView';
import { groundKey, settlementGround, type GroundSite } from './settlementGround';

const SKIRT_DEPTH = 3;

const ZERO_SCALE = Matrix.Scaling(0, 0, 0);

const FOLIAGE_KIND: Partial<Record<NodeKindId, 'broadleaf' | 'conifer' | 'bush'>> = {
  oak: 'broadleaf',
  pine: 'conifer',
  berryBush: 'bush',
};

/** Per-kind variation of instanced resource models: how much size and colour vary. */
const NODE_VARIETY: Record<NodeKindId, { scale: [number, number]; height: number; tint: number }> =
  {
    oak: { scale: [0.8, 1.15], height: 0.25, tint: 0.22 },
    pine: { scale: [0.75, 1.2], height: 0.45, tint: 0.2 },
    berryBush: { scale: [0.85, 1.15], height: 0.15, tint: 0.15 },
    rock: { scale: [0.8, 1.25], height: 0.3, tint: 0.12 },
    ironOre: { scale: [0.85, 1.2], height: 0.25, tint: 0.1 },
    clayPit: { scale: [0.9, 1.15], height: 0, tint: 0.08 },
    fishShoal: { scale: [0.9, 1.1], height: 0, tint: 0 },
  };

/**
 * Renders a generated World: chunked terrain, water, instanced resource nodes, scenery,
 * the settlement's trodden paths and points of interest. Purely visual: it reads the
 * World and never changes it.
 */
export class WorldView {
  private readonly terrainChunks: { mesh: Mesh; cx: number; cz: number }[] = [];
  private readonly nodeMaterials = new Map<NodeKindId, StandardMaterial>();
  private readonly waterMaterial: StandardMaterial;
  private readonly waterBump: DynamicTexture;
  /** Where each node is drawn: its chunk mesh, instance index and original matrix. */
  private readonly nodeInstances = new Map<number, { mesh: Mesh; index: number }>();
  private readonly nodeMatrices = new Map<number, Float32Array>();
  private readonly hiddenNodes = new Set<number>();
  /** Nodes hidden because they are depleted or built over (as the client last said). */
  private depleted: ReadonlySet<number> = new Set();
  /** Explored tiles (1) per tile; null until the fog is first set, when all is shown. */
  private explored: Uint8Array | null = null;
  private readonly waterChunks = new Map<string, Mesh>();
  private readonly poiMeshes: { mesh: Mesh; tile: number; poi: number }[] = [];
  /** Lairs cleared for good: their camps and dens are no longer drawn. */
  private cleared: ReadonlySet<number> = new Set();
  private palette: readonly Rgb[];
  private readonly disposables: { dispose(): void }[] = [];
  /** Meshes that should cast shadows. */
  readonly casters: Mesh[] = [];
  private season: SeasonId | null = null;
  private time = 0;
  private readonly decor: DecorView | null;
  /** How worn the ground is at each corner (null until buildings are known). */
  private trodden: Float32Array | null = null;
  private groundKey = '';
  private readonly fire: Mesh;
  private readonly fireLight: PointLight;
  private readonly fireMaterial: StandardMaterial;
  private night = 0;

  constructor(
    private readonly scene: Scene,
    private readonly world: World,
    private readonly data: GameData,
    /** Share of the decorative scatter to draw (0 for none). */
    decorDensity = 1,
  ) {
    const chunks = world.size / CHUNK_SIZE;
    const palette = biomePalette(data, 'spring');
    this.palette = palette;

    // Terrain.
    const terrainMat = new StandardMaterial('terrain-mat', scene);
    terrainMat.specularColor = Color3.Black();
    const detail = createGroundDetailTexture(scene);
    // The detail texture averages a little under white; lift it back.
    detail.level = 1.13;
    terrainMat.diffuseTexture = detail;
    this.disposables.push(terrainMat, detail);
    for (let cz = 0; cz < chunks; cz++) {
      for (let cx = 0; cx < chunks; cx++) {
        const geometry = buildTerrainChunk(world, cx, cz, palette);
        const mesh = new Mesh(`terrain-${cx}-${cz}`, scene);
        const vd = new VertexData();
        vd.positions = geometry.positions;
        vd.normals = geometry.normals;
        vd.colors = geometry.colors;
        vd.uvs = geometry.uvs;
        vd.indices = geometry.indices;
        vd.applyToMesh(mesh, true);
        mesh.material = terrainMat;
        mesh.receiveShadows = true;
        mesh.isPickable = false;
        mesh.freezeWorldMatrix();
        this.terrainChunks.push({ mesh, cx, cz });
      }
    }

    const skirt = buildSkirt(world, -SKIRT_DEPTH);
    const skirtMesh = new Mesh('terrain-skirt', scene);
    const skirtData = new VertexData();
    skirtData.positions = skirt.positions;
    skirtData.indices = skirt.indices;
    const skirtNormals: number[] = [];
    VertexData.ComputeNormals(skirt.positions, skirt.indices, skirtNormals);
    skirtData.normals = skirtNormals;
    skirtData.applyToMesh(skirtMesh);
    const skirtMat = new StandardMaterial('skirt-mat', scene);
    skirtMat.diffuseColor = new Color3(0.22, 0.17, 0.13);
    skirtMat.specularColor = Color3.Black();
    skirtMat.backFaceCulling = false;
    skirtMesh.material = skirtMat;
    skirtMesh.isPickable = false;
    this.disposables.push(skirtMat);

    // Water.
    this.waterBump = createWaterNormalMap(scene);
    this.waterMaterial = new StandardMaterial('water-mat', scene);
    // Colour and opacity come per vertex, from the water's depth (see waterGeometry).
    this.waterMaterial.diffuseColor = new Color3(1, 1, 1);
    this.waterMaterial.emissiveColor = new Color3(0.03, 0.08, 0.1);
    this.waterMaterial.specularColor = new Color3(0.7, 0.75, 0.8);
    this.waterMaterial.specularPower = 80;
    this.waterMaterial.bumpTexture = this.waterBump;
    this.waterMaterial.useParallax = false;
    this.disposables.push(this.waterMaterial, this.waterBump);
    for (let cz = 0; cz < chunks; cz++) {
      for (let cx = 0; cx < chunks; cx++) this.rebuildWater(cx, cz);
    }

    // Resource nodes: one thin-instanced mesh per kind per chunk, so chunks outside the
    // view are culled as a whole.
    const byChunk = new Map<string, number[]>();
    for (const node of world.nodes) {
      const key = `${node.kind}|${Math.floor(node.x / CHUNK_SIZE)}|${Math.floor(node.z / CHUNK_SIZE)}`;
      const list = byChunk.get(key) ?? [];
      list.push(node.id);
      byChunk.set(key, list);
    }
    const models = new Map<NodeKindId, VertexData>();
    for (const kind of NODE_KIND_IDS) {
      const mat = new StandardMaterial(`node-${kind}-mat`, scene);
      mat.specularColor = Color3.Black();
      mat.backFaceCulling = false;
      this.nodeMaterials.set(kind, mat);
      this.disposables.push(mat);
      models.set(kind, nodeModel(kind));
    }
    const matrix = new Matrix();
    const scaling = new Vector3();
    const rotation = new Quaternion();
    const position = new Vector3();
    for (const [key, ids] of byChunk) {
      const kind = key.split('|')[0] as NodeKindId;
      // Each chunk gets its own copy of the model geometry. Sharing one Geometry (or
      // cloning) makes Babylon reuse the cached vertex-array binding, instance buffers
      // included, so every chunk would draw the first chunk's instances.
      const mesh = new Mesh(`nodes-${key}`, this.scene);
      (models.get(kind) as VertexData).applyToMesh(mesh);
      mesh.material = this.nodeMaterials.get(kind) as StandardMaterial;
      mesh.isPickable = false;
      const buffer = new Float32Array(ids.length * 16);
      const tints = new Float32Array(ids.length * 4);
      const variety = NODE_VARIETY[kind];
      ids.forEach((id, k) => {
        const node = world.nodes[id]!;
        const v = node.variant;
        const jx = ((v & 15) / 15 - 0.5) * 0.35;
        const jz = (((v >> 4) & 15) / 15 - 0.5) * 0.35;
        const r1 = tileNoise(node.x * 3 + 1, node.z * 5 + v);
        const r2 = tileNoise(node.z * 7 + v, node.x * 11 + 3);
        const bright = 1 + (r1 - 0.5) * variety.tint;
        // Trees vary a little in hue too: some yellower, some bluer.
        const hue = (r2 - 0.5) * variety.tint * 0.6;
        tints.set([bright * (1 + hue), bright, bright * (1 - hue), 1], k * 4);
        const x = node.x + 0.5 + jx;
        const z = node.z + 0.5 + jz;
        const y =
          kind === 'fishShoal'
            ? surfaceHeightAt(world, x, z) + WATER_OFFSET
            : terrainHeightAt(world, x, z);
        const [lo, hi] = variety.scale;
        const s = lo + (hi - lo) * (((v * 7) % 11) / 10);
        scaling.set(s, s * (1 - variety.height / 2 + variety.height * r2), s);
        Quaternion.RotationYawPitchRollToRef((v / 256) * Math.PI * 2, 0, 0, rotation);
        position.set(x, y, z);
        Matrix.ComposeToRef(scaling, rotation, position, matrix);
        matrix.copyToArray(buffer, k * 16);
        this.nodeInstances.set(id, { mesh, index: k });
        this.nodeMatrices.set(id, buffer.slice(k * 16, k * 16 + 16));
      });
      // Not static: nodes are hidden (depleted, built over, in the fog) by updating it.
      mesh.thinInstanceSetBuffer('matrix', buffer, 16, false);
      mesh.thinInstanceSetBuffer('color', tints, 4, true);
      mesh.receiveShadows = true;
      mesh.thinInstanceRefreshBoundingInfo();
      // Do not freezeWorldMatrix() here: frozen meshes skip thin-instance rendering.
      if (kind !== 'fishShoal' && kind !== 'clayPit') this.casters.push(mesh);
    }

    // Points of interest and the starting camp.
    const poiMat = new StandardMaterial('poi-mat', scene);
    poiMat.specularColor = Color3.Black();
    poiMat.backFaceCulling = false;
    this.disposables.push(poiMat);
    const heightAt = (x: number, z: number) => terrainHeightAt(world, x, z);
    const sites: { kind: Parameters<typeof poiModel>[0]; x: number; z: number; id: number }[] = [
      ...world.pois.map((p) => ({ kind: p.kind, x: p.x + 0.5, z: p.z + 0.5, id: p.id + 1 })),
      { kind: 'camp', x: world.start.x + 0.5, z: world.start.z + 0.5, id: 0 },
    ];
    for (const site of sites) {
      const mesh = new Mesh(`poi-${site.kind}-${site.id}`, scene);
      poiModel(
        site.kind,
        site.x,
        site.z,
        heightAt,
        0x9e3779b9 ^ (site.id * 2654435761),
      ).applyToMesh(mesh);
      mesh.material = poiMat;
      mesh.isPickable = false;
      mesh.freezeWorldMatrix();
      this.casters.push(mesh);
      if (site.kind !== 'camp') {
        this.poiMeshes.push({
          mesh,
          tile: Math.floor(site.z) * world.size + Math.floor(site.x),
          poi: site.id - 1,
        });
      }
    }

    // The camp fire: a flickering flame and, at night, warm light over the camp.
    const fx = world.start.x + 0.5;
    const fz = world.start.z + 0.5;
    const fy = terrainHeightAt(world, fx, fz);
    this.fireMaterial = new StandardMaterial('fire-mat', scene);
    this.fireMaterial.disableLighting = true;
    this.fireMaterial.emissiveColor = new Color3(1, 1, 1);
    this.fire = new Mesh('camp-fire', scene);
    mergeParts([
      { data: ico(0.17, 1), color: [1, 0.45, 0.1], at: [0, 0.16, 0], scale: [1, 1.5, 1] },
      { data: ico(0.1, 1), color: [1, 0.85, 0.35], at: [0, 0.22, 0], scale: [1, 1.7, 1] },
    ]).applyToMesh(this.fire);
    this.fire.material = this.fireMaterial;
    this.fire.isPickable = false;
    this.fire.position.set(fx, fy + 0.08, fz);
    this.fireLight = new PointLight('camp-fire-light', new Vector3(fx, fy + 1.2, fz), scene);
    this.fireLight.diffuse = new Color3(1, 0.6, 0.3);
    this.fireLight.specular = Color3.Black();
    this.fireLight.range = 11;
    this.fireLight.intensity = 0;
    this.disposables.push(this.fire, this.fireMaterial, this.fireLight);

    this.decor = decorDensity > 0 ? new DecorView(scene, world, decorDensity) : null;
    if (this.decor) this.disposables.push(this.decor);

    this.setSeason('spring');
  }

  /** How dark it is (0 day – 1 night): the camp fire's light shows at night. */
  setNight(night: number): void {
    this.night = night;
  }

  /** Level of detail: shows small scenery only when the camera is close. */
  setDetailVisible(visible: boolean): void {
    this.decor?.setVisible(visible);
  }

  /**
   * Where the settlement's buildings stand: wears paths between them and clears scenery
   * under them. Cheap when nothing moved (keyed on the footprints).
   */
  setGround(sites: readonly GroundSite[]): void {
    const key = groundKey(sites);
    if (key === this.groundKey) return;
    this.groundKey = key;
    const n = this.world.size;
    const previous = this.trodden;
    const trodden = settlementGround(n, sites);
    this.trodden = trodden;
    const blocked = new Uint8Array(n * n);
    for (const site of sites) {
      for (let z = site.z; z < Math.min(n, site.z + site.d); z++) {
        for (let x = site.x; x < Math.min(n, site.x + site.w); x++) blocked[z * n + x] = 1;
      }
    }
    this.decor?.setGround(blocked, trodden);
    // Recolour only the chunks whose ground changed.
    const row = n + 1;
    for (const chunk of this.terrainChunks) {
      let changed = false;
      const x0 = chunk.cx * CHUNK_SIZE;
      const z0 = chunk.cz * CHUNK_SIZE;
      for (let z = z0; z <= z0 + CHUNK_SIZE && !changed; z++) {
        for (let x = x0; x <= x0 + CHUNK_SIZE; x++) {
          const i = z * row + x;
          if ((previous ? (previous[i] as number) : 0) !== trodden[i]) {
            changed = true;
            break;
          }
        }
      }
      if (changed) this.recolour(chunk);
    }
  }

  /** Recolours terrain and foliage for a season. Cheap enough to run on season change. */
  setSeason(season: SeasonId): void {
    if (season === this.season) return;
    this.season = season;
    this.palette = biomePalette(this.data, season);
    for (const chunk of this.terrainChunks) this.recolour(chunk);
    for (const [kind, mat] of this.nodeMaterials) {
      const foliage = FOLIAGE_KIND[kind];
      const tint: Rgb = foliage ? foliageTint(season, foliage) : [1, 1, 1];
      mat.diffuseColor = new Color3(...tint);
    }
    this.decor?.setSeason(season);
  }

  /**
   * Hides the given resource nodes (depleted, or covered by a building) and shows all
   * others again. Only instances whose visibility changed are touched.
   */
  setHiddenNodes(hidden: ReadonlySet<number>): void {
    this.depleted = hidden;
    this.applyHiddenNodes();
  }

  /**
   * Shows what has been explored: darkens unexplored land (with a soft edge) and hides
   * the water, resource nodes and points of interest on it. `fresh` lists the tiles
   * explored since the last call; null redraws everything.
   */
  setExplored(explored: Uint8Array, fresh: readonly number[] | null): void {
    this.explored = explored;
    const n = this.world.size;
    const chunks = n / CHUNK_SIZE;
    const dirty = new Set<number>();
    if (fresh === null) {
      for (let c = 0; c < chunks * chunks; c++) dirty.add(c);
    } else {
      // A tile's corners are shared with its neighbours, which may sit in the next chunk.
      for (const i of fresh) {
        const x = i % n;
        const z = (i - x) / n;
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            const tx = x + dx;
            const tz = z + dz;
            if (tx < 0 || tz < 0 || tx >= n || tz >= n) continue;
            dirty.add(Math.floor(tz / CHUNK_SIZE) * chunks + Math.floor(tx / CHUNK_SIZE));
          }
        }
      }
    }
    if (dirty.size === 0) return;
    for (const chunk of this.terrainChunks) {
      if (dirty.has(chunk.cz * chunks + chunk.cx)) {
        this.recolour(chunk);
        this.rebuildWater(chunk.cx, chunk.cz);
      }
    }
    this.applyPoiVisibility();
    this.applyHiddenNodes();
    this.decor?.setExplored(explored);
  }

  /** Hides the camps and dens of lairs cleared for good. */
  setCleared(cleared: ReadonlySet<number>): void {
    this.cleared = cleared;
    this.applyPoiVisibility();
  }

  private applyPoiVisibility(): void {
    const explored = this.explored;
    for (const poi of this.poiMeshes) {
      poi.mesh.setEnabled(
        (explored === null || explored[poi.tile] === 1) && !this.cleared.has(poi.poi),
      );
    }
  }

  private recolour(chunk: { mesh: Mesh; cx: number; cz: number }): void {
    chunk.mesh.updateVerticesData(
      VertexBuffer.ColorKind,
      terrainChunkColors(
        this.world,
        chunk.cx,
        chunk.cz,
        this.palette,
        this.explored ?? undefined,
        this.trodden ?? undefined,
      ),
    );
  }

  /** (Re)builds a chunk's water surface over the explored tiles. */
  private rebuildWater(cx: number, cz: number): void {
    const key = `${cx},${cz}`;
    this.waterChunks.get(key)?.dispose();
    this.waterChunks.delete(key);
    const water = buildWaterChunk(this.world, cx, cz, this.scene, this.explored);
    if (!water) return;
    water.material = this.waterMaterial;
    water.isPickable = false;
    water.receiveShadows = true;
    water.hasVertexAlpha = true;
    this.waterChunks.set(key, water);
  }

  private applyHiddenNodes(): void {
    const explored = this.explored;
    let hidden: ReadonlySet<number> = this.depleted;
    if (explored) {
      const all = new Set(this.depleted);
      for (const node of this.world.nodes) {
        if (explored[node.z * this.world.size + node.x] !== 1) all.add(node.id);
      }
      hidden = all;
    }
    const touched = new Set<Mesh>();
    const apply = (id: number, hide: boolean) => {
      const instance = this.nodeInstances.get(id);
      const original = this.nodeMatrices.get(id);
      if (!instance || !original) return;
      const m = hide ? ZERO_SCALE : Matrix.FromArray(original);
      instance.mesh.thinInstanceSetMatrixAt(instance.index, m, false);
      touched.add(instance.mesh);
      if (hide) this.hiddenNodes.add(id);
      else this.hiddenNodes.delete(id);
    };
    for (const id of [...this.hiddenNodes]) if (!hidden.has(id)) apply(id, false);
    for (const id of hidden) if (!this.hiddenNodes.has(id)) apply(id, true);
    for (const mesh of touched) mesh.thinInstanceBufferUpdated('matrix');
  }

  /** Per-frame animation: water ripples and the camp fire. */
  update(dtSeconds: number): void {
    this.time += dtSeconds;
    const t = this.time;
    this.waterBump.uOffset = t * 0.02;
    this.waterBump.vOffset = t * 0.013;
    const flicker =
      0.85 + Math.sin(t * 11) * 0.06 + Math.sin(t * 17.3) * 0.05 + Math.sin(t * 5.1) * 0.04;
    this.fire.scaling.set(1, flicker * 1.1, 1);
    this.fire.rotation.y = t * 0.7;
    this.fireLight.intensity = this.night * 2.2 * flicker;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

function buildWaterChunk(
  world: World,
  cx: number,
  cz: number,
  scene: Scene,
  explored: Uint8Array | null,
): Mesh | null {
  const geometry = buildWaterGeometry(world, cx, cz, explored);
  if (!geometry) return null;
  const mesh = new Mesh(`water-${cx}-${cz}`, scene);
  const vd = new VertexData();
  vd.positions = geometry.positions;
  vd.colors = geometry.colors;
  vd.uvs = geometry.uvs;
  vd.normals = geometry.normals;
  vd.indices = geometry.indices;
  vd.applyToMesh(mesh);
  mesh.freezeWorldMatrix();
  return mesh;
}
