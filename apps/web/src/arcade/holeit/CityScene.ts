import '@babylonjs/core/Meshes/thinInstanceMesh';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Camera } from '@babylonjs/core/Cameras/camera';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector2, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import {
  CELL,
  GRID,
  ROAD,
  SIDEWALK,
  WORLD,
  type City,
  type CityObject,
  type ObjectKind,
} from './world';

/**
 * Renders the Hole It city in 3D with Babylon.js. Game coordinates (x, y) on the map
 * become (x, 0, -y) in the scene, so north on the map is "into" the screen.
 */

type Rgb = readonly [number, number, number];
type MaterialKey = 'solid' | 'windows' | 'shop' | 'glow';

interface PartSpec {
  build: (scene: Scene) => Mesh;
  /** 'tint' uses the object's own colour; a function derives one from the object. */
  color: Rgb | 'tint' | ((o: CityObject) => Rgb);
  material?: MaterialKey;
}

interface Batch {
  objects: CityObject[];
  matrices: Float32Array;
  meshes: Mesh[];
  dirty: boolean;
}

const hex = (h: string): Rgb => {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const darker = (c: Rgb, f: number): Rgb => [c[0] * f, c[1] * f, c[2] * f];

/** A box in the object's unit space: x/z in [-0.5, 0.5], y from `y0` up. */
function box(
  scene: Scene,
  w: number,
  h: number,
  d: number,
  x = 0,
  y0 = 0,
  z = 0,
  faceUV?: Vector4[],
) {
  const m = CreateBox(
    'p',
    { width: w, height: h, depth: d, ...(faceUV ? { faceUV, wrap: true } : {}) },
    scene,
  );
  m.position.set(x, y0 + h / 2, z);
  m.bakeCurrentTransformIntoVertices();
  return m;
}

function cylinder(
  scene: Scene,
  dTop: number,
  dBottom: number,
  h: number,
  x = 0,
  y0 = 0,
  z = 0,
  sides = 10,
) {
  const m = CreateCylinder(
    'p',
    { diameterTop: dTop, diameterBottom: dBottom, height: h, tessellation: sides },
    scene,
  );
  m.position.set(x, y0 + h / 2, z);
  m.bakeCurrentTransformIntoVertices();
  return m;
}

function blob(scene: Scene, d: number, x: number, y: number, z: number, segments = 5) {
  const m = CreateSphere('p', { diameter: d, segments }, scene);
  m.position.set(x, y, z);
  m.bakeCurrentTransformIntoVertices();
  m.convertToFlatShadedMesh();
  return m;
}

function merge(meshes: Mesh[]): Mesh {
  return Mesh.MergeMeshes(meshes, true, true) ?? meshes[0]!;
}

function wheels(scene: Scene, y = 0.15) {
  const parts: Mesh[] = [];
  for (const x of [-0.3, 0.3])
    for (const z of [-0.45, 0.45]) {
      const w = CreateCylinder('w', { diameter: 0.3, height: 0.12, tessellation: 8 }, scene);
      w.rotation.x = Math.PI / 2;
      w.position.set(x, y, z);
      w.bakeCurrentTransformIntoVertices();
      parts.push(w);
    }
  return merge(parts);
}

/** Box UVs: walls repeat the window texture, roof and floor take a plain corner. */
function wallUV(repeatX: number, repeatY: number): Vector4[] {
  const side = new Vector4(0, 0, repeatX, repeatY);
  const plain = new Vector4(0, 0, 0.01, 0.01);
  return [side, side, side, side, plain, plain];
}

const ROOFS = ['#b5533c', '#8a4b3a', '#5b6b7a', '#9c3d2e', '#6b5a4c'].map(hex);
const AWNINGS = ['#e04f5f', '#3d8fd9', '#2fae7a', '#f0a23a'].map(hex);
const SKIN = hex('#f1c9a5');
const GLASS = hex('#33465a');
const TYRE = hex('#1d1f24');

const PARTS: Record<ObjectKind, PartSpec[]> = {
  person: [
    { build: (s) => cylinder(s, 0.55, 0.85, 0.62), color: 'tint' },
    { build: (s) => blob(s, 0.55, 0, 0.82, 0, 6), color: SKIN },
  ],
  cone: [
    { build: (s) => cylinder(s, 0.1, 0.8, 0.95, 0, 0.05), color: 'tint' },
    { build: (s) => box(s, 1, 0.08, 1), color: darker(hex('#ff8a2b'), 0.7) },
  ],
  hydrant: [
    {
      build: (s) => merge([cylinder(s, 0.6, 0.7, 0.75), blob(s, 0.65, 0, 0.78, 0)]),
      color: 'tint',
    },
  ],
  bin: [{ build: (s) => cylinder(s, 0.95, 0.8, 1), color: 'tint' }],
  lamp: [
    { build: (s) => cylinder(s, 0.22, 0.32, 1, 0, 0, 0, 6), color: 'tint' },
    { build: (s) => blob(s, 0.75, 0, 1.02, 0, 4), color: hex('#fff1b8'), material: 'glow' },
  ],
  bench: [
    {
      build: (s) =>
        merge([
          box(s, 1, 0.22, 0.55, 0, 0.4),
          box(s, 1, 0.55, 0.14, 0, 0.55, 0.3),
          box(s, 0.08, 0.4, 0.5, -0.42),
          box(s, 0.08, 0.4, 0.5, 0.42),
        ]),
      color: 'tint',
    },
  ],
  bush: [{ build: (s) => blob(s, 1, 0, 0.5, 0), color: 'tint' }],
  tree: [
    { build: (s) => cylinder(s, 0.14, 0.2, 0.55, 0, 0, 0, 6), color: hex('#7a5233') },
    {
      build: (s) => merge([blob(s, 0.95, 0, 0.62, 0), blob(s, 0.6, 0.12, 0.95, -0.05, 4)]),
      color: 'tint',
    },
  ],
  car: [
    { build: (s) => box(s, 1, 0.48, 0.92, 0, 0.14), color: 'tint' },
    { build: (s) => box(s, 0.5, 0.42, 0.8, -0.06, 0.6), color: GLASS },
    { build: (s) => wheels(s), color: TYRE },
  ],
  van: [
    { build: (s) => box(s, 1, 0.8, 0.95, 0, 0.14), color: 'tint' },
    { build: (s) => box(s, 0.1, 0.32, 0.86, 0.47, 0.55), color: GLASS },
    { build: (s) => wheels(s), color: TYRE },
  ],
  bus: [
    { build: (s) => box(s, 1, 0.84, 0.96, 0, 0.12), color: 'tint' },
    { build: (s) => box(s, 1.01, 0.24, 0.98, 0, 0.55), color: GLASS },
    { build: (s) => wheels(s, 0.12), color: TYRE },
  ],
  fountain: [
    { build: (s) => cylinder(s, 1, 1, 0.35, 0, 0, 0, 16), color: hex('#c7c2b6') },
    { build: (s) => cylinder(s, 0.84, 0.84, 0.36, 0, 0.01, 0, 16), color: hex('#5fb3e6') },
    {
      build: (s) => merge([cylinder(s, 0.12, 0.16, 1.4, 0, 0, 0, 8), blob(s, 0.3, 0, 1.45, 0, 5)]),
      color: hex('#dff3ff'),
    },
  ],
  kiosk: [
    { build: (s) => box(s, 0.9, 0.75, 0.9), color: 'tint' },
    {
      build: (s) => box(s, 1.1, 0.14, 1.1, 0, 0.75),
      color: (o) => AWNINGS[o.id % AWNINGS.length]!,
    },
  ],
  house: [
    { build: (s) => box(s, 1, 0.62, 1), color: 'tint' },
    {
      build: (s) => {
        const m = CreateCylinder(
          'roof',
          { diameterTop: 0, diameterBottom: Math.SQRT2 * 1.08, height: 0.42, tessellation: 4 },
          s,
        );
        m.rotation.y = Math.PI / 4;
        m.position.y = 0.62 + 0.21;
        m.bakeCurrentTransformIntoVertices();
        m.convertToFlatShadedMesh();
        return m;
      },
      color: (o) => ROOFS[o.id % ROOFS.length]!,
    },
    { build: (s) => box(s, 0.18, 0.34, 0.04, 0, 0, 0.51), color: hex('#5a3b28') },
  ],
  shop: [
    { build: (s) => box(s, 1, 0.82, 1, 0, 0, 0, wallUV(2, 1)), color: 'tint', material: 'shop' },
    { build: (s) => box(s, 1.04, 0.08, 1.04, 0, 0.82), color: hex('#8d939b') },
    {
      build: (s) => box(s, 0.9, 0.06, 0.18, 0, 0.42, 0.56),
      color: (o) => AWNINGS[o.id % AWNINGS.length]!,
    },
  ],
  office: [
    { build: (s) => box(s, 1, 1, 1, 0, 0, 0, wallUV(3, 4)), color: 'tint', material: 'windows' },
    {
      build: (s) =>
        merge([box(s, 1.02, 0.03, 1.02, 0, 1), box(s, 0.3, 0.07, 0.25, 0.15, 1.03, -0.1)]),
      color: hex('#7d858f'),
    },
  ],
  tower: [
    { build: (s) => box(s, 1, 1, 1, 0, 0, 0, wallUV(4, 8)), color: 'tint', material: 'windows' },
    { build: (s) => box(s, 0.62, 0.08, 0.62, 0, 1), color: hex('#6d7580') },
    { build: (s) => cylinder(s, 0.02, 0.04, 0.22, 0, 1.08, 0, 5), color: hex('#c7ccd3') },
    { build: (s) => blob(s, 0.06, 0, 1.31, 0, 4), color: hex('#ff4b4b'), material: 'glow' },
  ],
};

const GROUND_VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 worldViewProjection;
varying vec2 vUV;
varying vec3 vPos;
void main() {
  vec4 p = world * vec4(position, 1.0);
  vPos = p.xyz;
  vUV = uv;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;

const GROUND_FRAGMENT = `
precision highp float;
varying vec2 vUV;
varying vec3 vPos;
uniform sampler2D map;
uniform float useMap;
uniform vec3 baseColor;
uniform vec2 holeCentre;
uniform float holeRadius;
uniform vec3 fogColor;
uniform vec2 fogRange;
uniform vec3 eye;
void main() {
  float d = distance(vPos.xz, holeCentre);
  if (d < holeRadius) discard;
  vec3 c = useMap > 0.5 ? texture2D(map, vUV).rgb : baseColor;
  // The ground darkens and tilts towards the hole's lip.
  c *= mix(0.45, 1.0, smoothstep(holeRadius, holeRadius * 1.18 + 4.0, d));
  float f = clamp((distance(vPos, eye) - fogRange.x) / (fogRange.y - fogRange.x), 0.0, 1.0);
  gl_FragColor = vec4(mix(c, fogColor, f), 1.0);
}`;

const SKY = hex('#bfe0ff');
const MARGIN = 120;
const TEXTURE_SIZE = 2048;

export class CityScene {
  readonly scene: Scene;
  private readonly camera: ArcRotateCamera;
  private readonly batches = new Map<ObjectKind, Batch>();
  private readonly slot = new Map<number, number>();
  private readonly grounds: ShaderMaterial[] = [];
  private readonly pit: Mesh;
  private readonly rim: Mesh;
  private readonly disk: Mesh;
  private readonly tmpM = new Matrix();
  private readonly tmpS = new Vector3();
  private readonly tmpT = new Vector3();
  private readonly tmpQ = new Quaternion();

  constructor(
    private readonly engine: Engine,
    city: City,
  ) {
    Effect.ShadersStore['holeGroundVertexShader'] = GROUND_VERTEX;
    Effect.ShadersStore['holeGroundFragmentShader'] = GROUND_FRAGMENT;
    const scene = new Scene(engine);
    this.scene = scene;
    scene.clearColor = new Color4(SKY[0], SKY[1], SKY[2], 1);
    scene.fogMode = Scene.FOGMODE_LINEAR;
    scene.fogColor = new Color3(...SKY);
    scene.skipPointerMovePicking = true;
    scene.autoClear = true;

    this.camera = new ArcRotateCamera('cam', -Math.PI / 2, 0.72, 500, Vector3.Zero(), scene);
    this.camera.minZ = 4;
    this.camera.maxZ = 30000;
    this.camera.fov = 0.8;

    const hemi = new HemisphericLight('sky', new Vector3(0.2, 1, -0.3), scene);
    hemi.intensity = 0.72;
    hemi.groundColor = new Color3(0.45, 0.42, 0.5);
    const sun = new DirectionalLight('sun', new Vector3(-0.45, -1, 0.55), scene);
    sun.intensity = 0.55;

    this.buildGround(city);
    const pit = this.buildHole();
    this.pit = pit.pit;
    this.rim = pit.rim;
    this.disk = pit.disk;
    this.buildObjects(city.objects);
  }

  dispose() {
    this.scene.dispose();
  }

  // ── Ground ─────────────────────────────────────────────────────────────────

  private groundMaterial(name: string, texture: Texture | null, color: Rgb) {
    const mat = new ShaderMaterial(name, this.scene, 'holeGround', {
      attributes: ['position', 'uv'],
      uniforms: [
        'world',
        'worldViewProjection',
        'useMap',
        'baseColor',
        'holeCentre',
        'holeRadius',
        'fogColor',
        'fogRange',
        'eye',
      ],
      samplers: ['map'],
    });
    if (texture) mat.setTexture('map', texture);
    mat.setFloat('useMap', texture ? 1 : 0);
    mat.setColor3('baseColor', new Color3(...color));
    mat.setColor3('fogColor', new Color3(...SKY));
    this.grounds.push(mat);
    return mat;
  }

  private buildGround(city: City) {
    const size = WORLD + MARGIN * 2;
    const canvas = paintCityMap(city, size);
    const tex = new DynamicTexture('city-map', canvas, this.scene, true);
    tex.anisotropicFilteringLevel = 8;
    tex.update(false);
    const ground = CreateGround('city', { width: size, height: size }, this.scene);
    ground.position.set(WORLD / 2, 0, -WORLD / 2);
    ground.material = this.groundMaterial('city-ground', tex, [1, 1, 1]);
    ground.isPickable = false;

    const grass = CreateGround('countryside', { width: 30000, height: 30000 }, this.scene);
    grass.position.set(WORLD / 2, -0.6, -WORLD / 2);
    grass.material = this.groundMaterial('grass', null, hex('#79b35f'));
    grass.isPickable = false;
  }

  // ── Hole ───────────────────────────────────────────────────────────────────

  private buildHole() {
    const scene = this.scene;
    // Inside wall of the pit: open cylinder seen from inside, glowing at the lip.
    const pit = CreateCylinder(
      'pit',
      {
        diameter: 2,
        height: 1,
        tessellation: 48,
        cap: Mesh.NO_CAP,
        sideOrientation: Mesh.BACKSIDE,
      },
      scene,
    );
    pit.position.y = -0.5;
    pit.bakeCurrentTransformIntoVertices();
    const pitTex = new DynamicTexture('pit-tex', { width: 4, height: 256 }, scene, false);
    const pctx = pitTex.getContext();
    const grad = pctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#000000');
    grad.addColorStop(0.55, '#090314');
    grad.addColorStop(0.88, '#2c0f5c');
    grad.addColorStop(1, '#7a3fd0');
    pctx.fillStyle = grad;
    pctx.fillRect(0, 0, 4, 256);
    pitTex.update(false);
    const pitMat = new StandardMaterial('pit-mat', scene);
    pitMat.disableLighting = true;
    pitMat.emissiveTexture = pitTex;
    pitMat.diffuseColor = Color3.Black();
    pitMat.fogEnabled = false;
    pit.material = pitMat;
    const floor = CreateCylinder(
      'pit-floor',
      { diameter: 2, height: 0.01, tessellation: 32 },
      scene,
    );
    floor.position.y = -1;
    floor.bakeCurrentTransformIntoVertices();
    const floorMat = new StandardMaterial('pit-floor-mat', scene);
    floorMat.disableLighting = true;
    floorMat.diffuseColor = Color3.Black();
    floorMat.emissiveColor = Color3.Black();
    floor.material = floorMat;
    floor.parent = pit;

    // Bright event-horizon ring at the lip.
    const rim = CreateTorus('rim', { diameter: 2, thickness: 0.05, tessellation: 64 }, scene);
    const rimMat = new StandardMaterial('rim-mat', scene);
    rimMat.disableLighting = true;
    rimMat.emissiveColor = new Color3(1, 0.78, 0.45);
    rim.material = rimMat;

    // Spinning accretion disk lying on the ground around the hole.
    const disk = CreateGround('disk', { width: 2, height: 2 }, scene);
    const diskTex = new DynamicTexture('disk-tex', { width: 512, height: 512 }, scene, true);
    diskTex.hasAlpha = true;
    paintAccretionDisk(diskTex.getContext() as unknown as CanvasRenderingContext2D, 512);
    diskTex.update(false);
    const diskMat = new StandardMaterial('disk-mat', scene);
    diskMat.disableLighting = true;
    diskMat.emissiveTexture = diskTex;
    diskMat.opacityTexture = diskTex;
    diskMat.diffuseColor = Color3.Black();
    diskMat.backFaceCulling = false;
    diskMat.fogEnabled = false;
    disk.material = diskMat;
    for (const m of [pit, rim, disk]) m.isPickable = false;
    return { pit, rim, disk };
  }

  /** Moves and resizes the hole, spins its disk and updates the ground cut-out. */
  setHole(x: number, y: number, r: number, spin: number) {
    const z = -y;
    this.pit.position.set(x, 0, z);
    this.pit.scaling.set(r, r * 3 + 40, r);
    this.rim.position.set(x, 0.4, z);
    this.rim.scaling.setAll(r);
    this.disk.position.set(x, 0.6, z);
    this.disk.scaling.setAll(r * 1.75);
    this.disk.rotation.y = -spin * 0.9;
    for (const g of this.grounds) {
      g.setVector2('holeCentre', new Vector2(x, z));
      g.setFloat('holeRadius', r);
    }
  }

  // ── Objects ────────────────────────────────────────────────────────────────

  private buildObjects(objects: readonly CityObject[]) {
    const scene = this.scene;
    const solid = new StandardMaterial('solid', scene);
    solid.specularColor = new Color3(0.08, 0.08, 0.08);
    const glow = new StandardMaterial('glow', scene);
    glow.disableLighting = true;
    glow.emissiveColor = new Color3(0.35, 0.3, 0.2);
    const windows = new StandardMaterial('windows', scene);
    windows.specularColor = new Color3(0.15, 0.15, 0.15);
    windows.diffuseTexture = windowTexture(scene, 'office');
    const shop = new StandardMaterial('shop', scene);
    shop.specularColor = new Color3(0.1, 0.1, 0.1);
    shop.diffuseTexture = windowTexture(scene, 'shop');
    const materials: Record<MaterialKey, StandardMaterial> = { solid, glow, windows, shop };

    const byKind = new Map<ObjectKind, CityObject[]>();
    for (const o of objects) {
      const list = byKind.get(o.kind) ?? [];
      list.push(o);
      byKind.set(o.kind, list);
    }
    for (const [kind, list] of byKind) {
      const matrices = new Float32Array(list.length * 16);
      list.forEach((o, i) => {
        this.slot.set(o.id, i);
        this.composeStanding(o, matrices, i);
      });
      const meshes: Mesh[] = [];
      for (const spec of PARTS[kind]) {
        const mesh = spec.build(scene);
        mesh.name = `${kind}-part`;
        mesh.material = materials[spec.material ?? 'solid'];
        mesh.isPickable = false;
        mesh.alwaysSelectAsActiveMesh = true;
        const colors = new Float32Array(list.length * 4);
        list.forEach((o, i) => {
          const c =
            spec.color === 'tint'
              ? hex(o.color)
              : typeof spec.color === 'function'
                ? spec.color(o)
                : spec.color;
          colors.set([c[0], c[1], c[2], 1], i * 4);
        });
        mesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
        mesh.thinInstanceSetBuffer('color', colors, 4, true);
        meshes.push(mesh);
      }
      this.batches.set(kind, { objects: list, matrices, meshes, dirty: false });
    }
  }

  private compose(
    o: CityObject,
    out: Float32Array,
    i: number,
    x: number,
    y: number,
    z: number,
    scale: number,
    tilt: Quaternion | null,
  ) {
    this.tmpS.set(o.w * scale, o.height * scale, o.h * scale);
    this.tmpT.set(x, y, z);
    Quaternion.RotationYawPitchRollToRef(o.rot, 0, 0, this.tmpQ);
    if (tilt) tilt.multiplyToRef(this.tmpQ, this.tmpQ);
    Matrix.ComposeToRef(this.tmpS, this.tmpQ, this.tmpT, this.tmpM);
    this.tmpM.copyToArray(out, i * 16);
  }

  private composeStanding(o: CityObject, out: Float32Array, i: number) {
    this.compose(o, out, i, o.x, 0, -o.y, 1, null);
  }

  /** Re-places an object that moved on its own (traffic, pedestrians). */
  moveObject(o: CityObject) {
    const batch = this.batches.get(o.kind);
    const i = this.slot.get(o.id);
    if (!batch || i === undefined) return;
    this.composeStanding(o, batch.matrices, i);
    batch.dirty = true;
  }

  /**
   * Draws an object being swallowed: `t` from 0 (at its spot) to 1 (gone), sliding to the
   * centre while it tips over the lip and sinks into the pit.
   */
  fallObject(
    o: CityObject,
    t: number,
    sx: number,
    sy: number,
    hx: number,
    hy: number,
    holeR: number,
  ) {
    const batch = this.batches.get(o.kind);
    const i = this.slot.get(o.id);
    if (!batch || i === undefined) return;
    const ease = t * t;
    const x = sx + (hx - sx) * Math.min(1, t * 1.3);
    const y = sy + (hy - sy) * Math.min(1, t * 1.3);
    const sink = -ease * (o.height + holeR * 2.2);
    const dx = hx - sx;
    const dy = hy - sy;
    const len = Math.hypot(dx, dy) || 1;
    // Tip towards the centre: rotate about the horizontal axis perpendicular to the pull.
    const axis = new Vector3(-dy / len, 0, -dx / len);
    const tilt = Quaternion.RotationAxis(axis, Math.min(1.4, t * 2.2));
    this.compose(o, batch.matrices, i, x, sink, -y, 1 - t * 0.45, tilt);
    batch.dirty = true;
  }

  hideObject(o: CityObject) {
    const batch = this.batches.get(o.kind);
    const i = this.slot.get(o.id);
    if (!batch || i === undefined) return;
    batch.matrices.fill(0, i * 16, i * 16 + 16);
    batch.dirty = true;
  }

  // ── Frame ──────────────────────────────────────────────────────────────────

  /** Points the camera at (x, y) from a distance that grows with the hole. */
  setCamera(x: number, y: number, distance: number) {
    const cam = this.camera;
    const portrait = this.engine.getRenderHeight() > this.engine.getRenderWidth();
    cam.fovMode = portrait ? Camera.FOVMODE_HORIZONTAL_FIXED : Camera.FOVMODE_VERTICAL_FIXED;
    cam.fov = portrait ? 1.0 : 0.8;
    cam.target.set(x, 0, -y);
    cam.radius = distance;
    this.scene.fogStart = distance * 1.6;
    this.scene.fogEnd = distance * 4.5;
    const eye = cam.position;
    for (const g of this.grounds) {
      g.setVector3('eye', eye);
      g.setVector2('fogRange', new Vector2(distance * 1.6, distance * 4.5));
    }
  }

  render() {
    for (const batch of this.batches.values()) {
      if (!batch.dirty) continue;
      batch.dirty = false;
      for (const m of batch.meshes) m.thinInstanceBufferUpdated('matrix');
    }
    this.scene.render();
  }

  /** Screen position (CSS pixels) of a point on the map. */
  project(x: number, y: number): { x: number; y: number } {
    const w = this.engine.getRenderWidth();
    const h = this.engine.getRenderHeight();
    const p = Vector3.Project(
      new Vector3(x, 0, -y),
      Matrix.IdentityReadOnly,
      this.scene.getTransformMatrix(),
      this.camera.viewport.toGlobal(w, h),
    );
    const scale = this.engine.getHardwareScalingLevel();
    return { x: p.x * scale, y: p.y * scale };
  }
}

/** Office and shop facades, drawn white so each building's own colour tints them. */
function windowTexture(scene: Scene, style: 'office' | 'shop'): DynamicTexture {
  const size = 128;
  const tex = new DynamicTexture(`${style}-windows`, { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  if (style === 'office') {
    for (let row = 0; row < 3; row++)
      for (let col = 0; col < 3; col++) {
        const x = 10 + col * 40;
        const y = 12 + row * 40;
        const g = ctx.createLinearGradient(x, y, x + 28, y + 26);
        g.addColorStop(0, '#5c7d9e');
        g.addColorStop(1, '#2d4660');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, 28, 26);
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.fillRect(x + 3, y + 3, 8, 20);
      }
  } else {
    const g = ctx.createLinearGradient(0, 70, 0, 120);
    g.addColorStop(0, '#6e8fae');
    g.addColorStop(1, '#2f4a63');
    ctx.fillStyle = g;
    ctx.fillRect(8, 66, 112, 56);
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fillRect(14, 70, 12, 48);
    ctx.fillStyle = '#c9c4ba';
    ctx.fillRect(8, 20, 112, 6);
  }
  tex.update(false);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  return tex;
}

function paintAccretionDisk(ctx: CanvasRenderingContext2D, size: number) {
  const c = size / 2;
  ctx.clearRect(0, 0, size, size);
  const inner = c / 1.75; // the hole's own radius in this texture
  const glow = ctx.createRadialGradient(c, c, inner * 0.98, c, c, c);
  glow.addColorStop(0, 'rgba(255,200,120,0.95)');
  glow.addColorStop(0.12, 'rgba(255,140,60,0.75)');
  glow.addColorStop(0.45, 'rgba(160,90,255,0.35)');
  glow.addColorStop(1, 'rgba(120,70,255,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(c, c, c, 0, Math.PI * 2);
  ctx.arc(c, c, inner, 0, Math.PI * 2, true);
  ctx.fill('evenodd');
  // Swirling arms.
  ctx.lineCap = 'round';
  for (let arm = 0; arm < 5; arm++) {
    const a0 = (arm / 5) * Math.PI * 2;
    for (let i = 0; i < 40; i++) {
      const t = i / 40;
      const r = inner * (1.02 + t * 0.7);
      const a = a0 + t * 2.4;
      ctx.strokeStyle = `rgba(${arm % 2 ? '255,210,150' : '200,160,255'},${0.55 * (1 - t)})`;
      ctx.lineWidth = 10 * (1 - t) + 2;
      ctx.beginPath();
      ctx.arc(c, c, r, a, a + 0.12);
      ctx.stroke();
    }
  }
}

/** Paints roads, pavements, parks and lots into one texture laid over the ground. */
function paintCityMap(city: City, size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = TEXTURE_SIZE;
  canvas.height = TEXTURE_SIZE;
  const ctx = canvas.getContext('2d')!;
  const k = TEXTURE_SIZE / size;
  ctx.scale(k, k);
  ctx.translate(MARGIN, MARGIN);

  ctx.fillStyle = '#79b35f';
  ctx.fillRect(-MARGIN, -MARGIN, size, size);
  ctx.fillStyle = '#4a4f58';
  ctx.fillRect(0, 0, WORLD, WORLD);

  // Lane markings and zebra crossings.
  ctx.strokeStyle = '#f2d36b';
  ctx.lineWidth = 3;
  ctx.setLineDash([24, 20]);
  for (let i = 0; i <= GRID; i++) {
    const c = i * CELL + ROAD / 2;
    ctx.beginPath();
    ctx.moveTo(0, c);
    ctx.lineTo(WORLD, c);
    ctx.moveTo(c, 0);
    ctx.lineTo(c, WORLD);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i <= GRID; i++)
    for (let j = 0; j <= GRID; j++) {
      const x = i * CELL;
      const y = j * CELL;
      for (let s = 8; s < ROAD - 4; s += 14) {
        ctx.fillRect(x + s, y - 22, 7, 18);
        ctx.fillRect(x + s, y + ROAD + 4, 7, 18);
        ctx.fillRect(x - 22, y + s, 18, 7);
        ctx.fillRect(x + ROAD + 4, y + s, 18, 7);
      }
    }

  for (const b of city.blocks) {
    ctx.fillStyle = '#c9c3b8';
    ctx.fillRect(b.x, b.y, b.size, b.size);
    ctx.strokeStyle = '#a49e93';
    ctx.lineWidth = 2;
    ctx.strokeRect(b.x + 1, b.y + 1, b.size - 2, b.size - 2);
    const ix = b.x + SIDEWALK;
    const iy = b.y + SIDEWALK;
    const is = b.size - SIDEWALK * 2;
    switch (b.kind) {
      case 'park':
        ctx.fillStyle = '#7cc062';
        ctx.fillRect(ix, iy, is, is);
        ctx.fillStyle = '#e3d3a8';
        ctx.fillRect(ix, b.y + b.size / 2 - 11, is, 22);
        ctx.fillRect(b.x + b.size / 2 - 11, iy, 22, is);
        ctx.beginPath();
        ctx.arc(b.x + b.size / 2, b.y + b.size / 2, 52, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 'residential':
        ctx.fillStyle = '#93c977';
        ctx.fillRect(ix, iy, is, is);
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        for (let s = 0; s < is; s += 28) ctx.fillRect(ix, iy + s, is, 14);
        break;
      case 'downtown':
        ctx.fillStyle = '#b3ada4';
        ctx.fillRect(ix, iy, is, is);
        break;
      case 'plaza': {
        ctx.fillStyle = '#e2d2b4';
        ctx.fillRect(ix, iy, is, is);
        ctx.strokeStyle = 'rgba(140,110,70,0.25)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let t = 0; t <= is; t += 26) {
          ctx.moveTo(ix + t, iy);
          ctx.lineTo(ix + t, iy + is);
          ctx.moveTo(ix, iy + t);
          ctx.lineTo(ix + is, iy + t);
        }
        ctx.stroke();
        break;
      }
      case 'parking': {
        ctx.fillStyle = '#5a606a';
        ctx.fillRect(ix, iy, is, is);
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let row = 0; row < 4; row++) {
          const y = b.y + 60 + row * 70;
          for (let col = 0; col <= 6; col++) {
            const x = b.x + 26 + col * 48;
            ctx.moveTo(x, y - 26);
            ctx.lineTo(x, y + 26);
          }
        }
        ctx.stroke();
        break;
      }
    }
  }

  // Soft contact shadows under buildings and trees ground them in the scene. They are
  // drawn small and scaled up, which blurs them for free.
  const shade = document.createElement('canvas');
  shade.width = 384;
  shade.height = 384;
  const sctx = shade.getContext('2d')!;
  const sk = shade.width / size;
  sctx.scale(sk, sk);
  sctx.translate(MARGIN, MARGIN);
  sctx.fillStyle = 'rgba(0,0,0,0.5)';
  for (const o of city.objects) {
    if (o.vx || o.vy) continue;
    if (!['house', 'shop', 'office', 'tower', 'kiosk', 'tree', 'fountain'].includes(o.kind))
      continue;
    const quarter = Math.abs(Math.sin(o.rot)) > 0.7;
    const w = quarter ? o.h : o.w;
    const h = quarter ? o.w : o.h;
    const off = Math.min(30, o.height * 0.18);
    if (o.kind === 'tree' || o.kind === 'fountain') {
      sctx.beginPath();
      sctx.ellipse(o.x + off * 0.6, o.y - off * 0.3, w * 0.55, h * 0.5, 0, 0, Math.PI * 2);
      sctx.fill();
    } else
      sctx.fillRect(o.x - w / 2 + off * 0.5, o.y - h / 2 - off * 0.2, w + off * 0.4, h + off * 0.3);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 0.55;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(shade, 0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  ctx.restore();
  return canvas;
}
