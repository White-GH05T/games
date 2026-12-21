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
import { Matrix, Quaternion, Vector2, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { paintWorldMap } from './ground';
import { PARTS, hex, type MaterialKey, type Rgb } from './parts';
import { themeById } from './themes';
import { WORLD, type City, type CityObject, type ObjectKind } from './world';

/**
 * Renders a Hole It world in 3D with Babylon.js. Game coordinates (x, y) on the map
 * become (x, 0, -y) in the scene, so north on the map is "into" the screen.
 */

interface Batch {
  objects: CityObject[];
  matrices: Float32Array;
  meshes: Mesh[];
  dirty: boolean;
}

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

const MARGIN = 120;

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
  private readonly sky: Rgb;

  constructor(
    private readonly engine: Engine,
    city: City,
  ) {
    Effect.ShadersStore['holeGroundVertexShader'] = GROUND_VERTEX;
    Effect.ShadersStore['holeGroundFragmentShader'] = GROUND_FRAGMENT;
    const scene = new Scene(engine);
    this.scene = scene;
    const sky = hex(themeById(city.theme).sky);
    this.sky = sky;
    scene.clearColor = new Color4(sky[0], sky[1], sky[2], 1);
    scene.fogMode = Scene.FOGMODE_LINEAR;
    scene.fogColor = new Color3(...sky);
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
    mat.setColor3('fogColor', new Color3(...this.sky));
    this.grounds.push(mat);
    return mat;
  }

  private buildGround(city: City) {
    const size = WORLD + MARGIN * 2;
    const canvas = paintWorldMap(city, size, MARGIN);
    const tex = new DynamicTexture('city-map', canvas, this.scene, true);
    tex.anisotropicFilteringLevel = 8;
    // Canvas rows run north to south; flip them so the paint lands under its objects.
    tex.update(true);
    const ground = CreateGround('city', { width: size, height: size }, this.scene);
    ground.position.set(WORLD / 2, 0, -WORLD / 2);
    ground.material = this.groundMaterial('city-ground', tex, [1, 1, 1]);
    ground.isPickable = false;

    const grass = CreateGround('countryside', { width: 30000, height: 30000 }, this.scene);
    grass.position.set(WORLD / 2, -0.6, -WORLD / 2);
    grass.material = this.groundMaterial('grass', null, hex(themeById(city.theme).outer));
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
