import '@babylonjs/core/Meshes/thinInstanceMesh';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { NODE_KIND_IDS, type GameData, type NodeKindId, type SeasonId } from '@frontier/game-data';
import { terrainHeightAt, type World } from '@frontier/simulation';
import { biomePalette, foliageTint, type Rgb } from './palette';
import { nodeModel, poiModel } from './models';
import { buildSkirt, buildTerrainChunk, CHUNK_SIZE, terrainChunkColors } from './terrainGeometry';
import { surfaceHeightAt } from './terrainPick';

/** Height of the water surface above the carved bed it covers, for z-fighting margin. */
const WATER_OFFSET = 0.02;
const SKIRT_DEPTH = 3;

const ZERO_SCALE = Matrix.Scaling(0, 0, 0);

const FOLIAGE_KIND: Partial<Record<NodeKindId, 'broadleaf' | 'conifer' | 'bush'>> = {
  oak: 'broadleaf',
  pine: 'conifer',
  berryBush: 'bush',
};

/**
 * Renders a generated World: chunked terrain, water, instanced resource nodes and points
 * of interest. Purely visual: it reads the World and never changes it.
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
  private readonly disposables: { dispose(): void }[] = [];
  /** Meshes that should cast shadows. */
  readonly casters: Mesh[] = [];
  private season: SeasonId | null = null;
  private time = 0;

  constructor(
    private readonly scene: Scene,
    private readonly world: World,
    private readonly data: GameData,
  ) {
    const chunks = world.size / CHUNK_SIZE;
    const palette = biomePalette(data, 'spring');

    // Terrain.
    const terrainMat = new StandardMaterial('terrain-mat', scene);
    terrainMat.specularColor = Color3.Black();
    this.disposables.push(terrainMat);
    for (let cz = 0; cz < chunks; cz++) {
      for (let cx = 0; cx < chunks; cx++) {
        const geometry = buildTerrainChunk(world, cx, cz, palette);
        const mesh = new Mesh(`terrain-${cx}-${cz}`, scene);
        const vd = new VertexData();
        vd.positions = geometry.positions;
        vd.normals = geometry.normals;
        vd.colors = geometry.colors;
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
    skirtMat.diffuseColor = new Color3(0.27, 0.2, 0.15);
    skirtMat.specularColor = Color3.Black();
    skirtMat.backFaceCulling = false;
    skirtMesh.material = skirtMat;
    skirtMesh.isPickable = false;
    this.disposables.push(skirtMat);

    // Water.
    this.waterBump = createWaterNormalMap(scene);
    this.waterMaterial = new StandardMaterial('water-mat', scene);
    this.waterMaterial.diffuseColor = new Color3(0.15, 0.36, 0.5);
    this.waterMaterial.specularColor = new Color3(0.55, 0.6, 0.65);
    this.waterMaterial.specularPower = 96;
    this.waterMaterial.alpha = 0.82;
    this.waterMaterial.bumpTexture = this.waterBump;
    this.disposables.push(this.waterMaterial, this.waterBump);
    for (let cz = 0; cz < chunks; cz++) {
      for (let cx = 0; cx < chunks; cx++) {
        const water = buildWaterChunk(world, cx, cz, scene);
        if (water) {
          water.material = this.waterMaterial;
          water.isPickable = false;
          water.receiveShadows = true;
        }
      }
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
      ids.forEach((id, k) => {
        const node = world.nodes[id]!;
        const v = node.variant;
        const jx = ((v & 15) / 15 - 0.5) * 0.35;
        const jz = (((v >> 4) & 15) / 15 - 0.5) * 0.35;
        const x = node.x + 0.5 + jx;
        const z = node.z + 0.5 + jz;
        const y =
          kind === 'fishShoal'
            ? surfaceHeightAt(world, x, z) + WATER_OFFSET
            : terrainHeightAt(world, x, z);
        const s = 0.8 + ((v * 7) % 11) / 25;
        scaling.set(s, s * (0.9 + ((v * 13) % 7) / 30), s);
        Quaternion.RotationYawPitchRollToRef((v / 256) * Math.PI * 2, 0, 0, rotation);
        position.set(x, y, z);
        Matrix.ComposeToRef(scaling, rotation, position, matrix);
        matrix.copyToArray(buffer, k * 16);
        this.nodeInstances.set(id, { mesh, index: k });
        this.nodeMatrices.set(id, buffer.slice(k * 16, k * 16 + 16));
      });
      mesh.thinInstanceSetBuffer('matrix', buffer, 16, true);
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
    }

    this.setSeason('spring');
  }

  /** Recolours terrain and foliage for a season. Cheap enough to run on season change. */
  setSeason(season: SeasonId): void {
    if (season === this.season) return;
    this.season = season;
    const palette = biomePalette(this.data, season);
    for (const { mesh, cx, cz } of this.terrainChunks) {
      mesh.updateVerticesData(
        VertexBuffer.ColorKind,
        terrainChunkColors(this.world, cx, cz, palette),
      );
    }
    for (const [kind, mat] of this.nodeMaterials) {
      const foliage = FOLIAGE_KIND[kind];
      const tint: Rgb = foliage ? foliageTint(season, foliage) : [1, 1, 1];
      mat.diffuseColor = new Color3(...tint);
    }
  }

  /**
   * Hides the given resource nodes (depleted, or covered by a building) and shows all
   * others again. Only instances whose visibility changed are touched.
   */
  setHiddenNodes(hidden: ReadonlySet<number>): void {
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

  /** Per-frame animation (water ripples). */
  update(dtSeconds: number): void {
    this.time += dtSeconds;
    this.waterBump.uOffset = this.time * 0.02;
    this.waterBump.vOffset = this.time * 0.013;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

function buildWaterChunk(world: World, cx: number, cz: number, scene: Scene): Mesh | null {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const hs = world.heightScale;
  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const x = cx * CHUNK_SIZE + lx;
      const z = cz * CHUNK_SIZE + lz;
      const surface = world.waterSurface[z * world.size + x] as number;
      if (surface < 0) continue;
      const y = surface * hs + WATER_OFFSET;
      const b = positions.length / 3;
      positions.push(x, y, z, x + 1, y, z, x, y, z + 1, x + 1, y, z + 1);
      uvs.push(x / 6, z / 6, (x + 1) / 6, z / 6, x / 6, (z + 1) / 6, (x + 1) / 6, (z + 1) / 6);
      indices.push(b + 1, b + 3, b + 2, b, b + 1, b + 2);
    }
  }
  if (positions.length === 0) return null;
  const mesh = new Mesh(`water-${cx}-${cz}`, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.normals = new Array<number>(positions.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0));
  vd.applyToMesh(mesh);
  mesh.freezeWorldMatrix();
  return mesh;
}

/** A tileable ripple normal map generated from summed sine waves (render-only). */
function createWaterNormalMap(scene: Scene): DynamicTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  const image = ctx.createImageData(size, size);
  const height = (x: number, y: number) => {
    const u = (x / size) * Math.PI * 2;
    const v = (y / size) * Math.PI * 2;
    return (
      Math.sin(u * 3 + Math.sin(v * 2) * 0.8) * 0.5 +
      Math.sin(v * 4 + u * 1) * 0.3 +
      Math.sin((u - v) * 5) * 0.2
    );
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = height(x + 1, y) - height(x - 1, y);
      const dy = height(x, y + 1) - height(x, y - 1);
      const nx = -dx * 2;
      const ny = -dy * 2;
      const len = Math.hypot(nx, ny, 1);
      const o = (y * size + x) * 4;
      image.data[o] = ((nx / len) * 0.5 + 0.5) * 255;
      image.data[o + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      image.data[o + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new DynamicTexture('water-normals', canvas, scene, true);
  texture.update(false);
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.level = 0.35;
  return texture;
}
