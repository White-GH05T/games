import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Camera } from '@babylonjs/core/Cameras/camera';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { GlowLayer } from '@babylonjs/core/Layers/glowLayer';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { FresnelParameters } from '@babylonjs/core/Materials/fresnelParameters';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { paintDef, type FoeKind, type JetId, type PaintId, type SkyId } from './content';
import {
  Puffs,
  Ribbon,
  batch,
  setBillboard,
  setPose,
  show,
  unlit,
  type Batch,
  type Facing,
} from './effects';
import { Geo } from './geo';
import { buildLand, type Land } from './land';
import { buildCarrier, buildDeckTop, buildFoe, buildJet, buildMissile, type Model } from './models';
import {
  MAX_FOES,
  MAX_MISSILES,
  MAX_SHOTS,
  RING_RADIUS,
  clamp,
  forward,
  wrap,
  type Blast,
  type JetSim,
} from './sim';
import { SKY, applySky, seaMaterial, skyMaterial, waveTexture, type Sky } from './sky';
import {
  deckTexture,
  dotTexture,
  grainTexture,
  mirrorTexture,
  panelTexture,
  puffTexture,
} from './textures';
import { CARRIER, type World } from './world';

export type Layout = 'wide' | 'tall';

const FOE_KINDS: FoeKind[] = [
  'balloon',
  'scout',
  'fighter',
  'ace',
  'boss',
  'bomber',
  'ship',
  'sam',
  'radar',
  'bunker',
];
const CLOUDS = 26;
const PUFFS_PER_CLOUD = 7;
const STREAKS = 150;
const FLAMES = MAX_FOES * 4 + MAX_MISSILES + 4;
const HOT = new Color4(1, 0.5, 0.18, 1);

interface Shown {
  model: Model;
  b: Batch;
}

/** Draws Jet Ace with Babylon.js. It never decides anything: it only shows the simulation. */
export class JetScene {
  readonly scene: Scene;
  private readonly camera: FreeCamera;
  private readonly hemi: HemisphericLight;
  private readonly sun: DirectionalLight;
  private readonly glowLayer: GlowLayer;
  private readonly glowColors = new Map<Mesh, Color4>();
  private readonly shadows: ShadowGenerator;
  private readonly paintMat: StandardMaterial;
  private readonly glassMat: StandardMaterial;
  private readonly lightMat: StandardMaterial;
  private readonly steelMat: StandardMaterial;
  private readonly landMat: StandardMaterial;
  private readonly surfMat: StandardMaterial;
  private readonly treeMat: StandardMaterial;
  private readonly cloudMat: StandardMaterial;
  private readonly skyMat: ShaderMaterial;
  private readonly seaMat: ShaderMaterial;
  private readonly skyDome: Mesh;
  private readonly sea: Mesh;
  private readonly jet: TransformNode;
  private model: Model | null = null;
  private jetKey = '';
  private readonly foes = new Map<FoeKind, Shown>();
  private readonly missiles: Shown;
  private readonly flames: Batch;
  private readonly tracers: Batch;
  private readonly rings: Batch;
  private readonly clouds: Batch;
  private readonly cloudData: Float32Array;
  private readonly streaks: Batch;
  private readonly streakData = new Float32Array(STREAKS * 3);
  private readonly streakMat: StandardMaterial;
  private readonly fire: Puffs;
  private readonly smoke: Puffs;
  private readonly vapour: [Ribbon, Ribbon];
  private readonly wake: Mesh;
  private readonly guests: Batch;
  private readonly dish: Mesh;
  private land: Land | null = null;
  private world: World | null = null;
  private skyId: SkyId | null = null;
  private sky: Sky = SKY.dusk;
  private layout: Layout = 'wide';
  // Where the camera is looking, following the jet smoothly.
  private yaw = 0;
  private pitch = 0;
  private roll = 0;
  private dist = 17;
  private wide = 1;
  private fresh = true;
  private orbit = 0;
  private trailT = 0;
  private readonly facing: { right: [number, number, number]; up: [number, number, number] } = {
    right: [1, 0, 0],
    up: [0, 1, 0],
  };

  constructor(private readonly engine: Engine) {
    const scene = new Scene(engine);
    this.scene = scene;
    scene.skipPointerMovePicking = true;
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.autoClear = true;

    this.camera = new FreeCamera('cam', new Vector3(0, 20, -40), scene);
    this.camera.inputs.clear();
    this.camera.minZ = 0.8;
    this.camera.maxZ = 16000;
    this.camera.updateUpVectorFromRotation = true;

    this.hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
    this.hemi.specular = new Color3(0.1, 0.1, 0.12);
    this.sun = new DirectionalLight('sun', new Vector3(0, -1, 0), scene);

    this.glowLayer = new GlowLayer('glow', scene, { mainTextureRatio: 0.5, blurKernelSize: 40 });
    this.glowLayer.intensity = 0.85;
    this.glowLayer.customEmissiveColorSelector = (mesh, _sub, material, result) => {
      const c = this.glowColors.get(mesh as Mesh);
      if (c) result.copyFrom(c);
      else if (material instanceof StandardMaterial && material.disableLighting)
        result.set(material.emissiveColor.r, material.emissiveColor.g, material.emissiveColor.b, 1);
      else result.set(0, 0, 0, 1);
    };

    // Materials.
    const panels = panelTexture(scene);
    const grain = grainTexture(scene);
    const waves = waveTexture(scene);
    const dot = dotTexture(scene);
    const puff = puffTexture(scene);
    this.paintMat = new StandardMaterial('paint', scene);
    this.paintMat.diffuseTexture = panels;
    this.paintMat.specularColor = new Color3(0.42, 0.42, 0.44);
    this.paintMat.specularPower = 38;
    this.steelMat = new StandardMaterial('steel', scene);
    this.steelMat.diffuseTexture = panelTexture(scene, 0.28, 0.45);
    this.steelMat.specularColor = new Color3(0.14, 0.14, 0.15);
    this.steelMat.specularPower = 24;
    this.glassMat = new StandardMaterial('glass', scene);
    this.glassMat.diffuseColor = new Color3(0.05, 0.07, 0.09);
    this.glassMat.specularColor = new Color3(1, 1, 1);
    this.glassMat.specularPower = 120;
    this.glassMat.alpha = 0.42;
    this.lightMat = unlit('lights', scene);
    this.landMat = new StandardMaterial('land', scene);
    this.landMat.diffuseTexture = grain;
    this.landMat.specularColor = Color3.Black();
    this.surfMat = new StandardMaterial('surf', scene);
    this.surfMat.specularColor = Color3.Black();
    this.surfMat.disableDepthWrite = true;
    this.surfMat.backFaceCulling = false;
    this.surfMat.alpha = 0.999;
    this.treeMat = new StandardMaterial('tree', scene);
    this.treeMat.specularColor = Color3.Black();

    // Sky and sea.
    this.skyMat = skyMaterial(scene, waves);
    this.skyMat.disableDepthWrite = true;
    this.skyDome = CreateSphere('sky', { diameter: 26000, segments: 16 }, scene);
    this.skyDome.material = this.skyMat;
    this.seaMat = seaMaterial(scene, waves);
    this.sea = CreateGround('sea', { width: 26000, height: 26000 }, scene);
    this.sea.material = this.seaMat;
    for (const m of [this.skyDome, this.sea]) {
      m.isPickable = false;
      m.alwaysSelectAsActiveMesh = true;
      this.glowLayer.addExcludedMesh(m);
    }

    // Solid things first, then the sea, then the sky: whatever is hidden is never painted.
    const rank = (m: AbstractMesh) => (m === this.skyDome ? 2 : m === this.sea ? 1 : 0);
    scene.setRenderingOrder(
      0,
      (a, b) => rank(a.getMesh()) - rank(b.getMesh()) || a._distanceToCamera - b._distanceToCamera,
    );

    // The carrier and what stands on it.
    const carrier = buildCarrier(scene, CARRIER.deckY);
    carrier.body.material = this.steelMat;
    carrier.glow.material = this.lightMat;
    this.glowColors.set(carrier.glow, new Color4(0.75, 0.72, 0.6, 1));
    const deck = buildDeckTop(scene, CARRIER.deckY);
    const deckMat = new StandardMaterial('deck', scene);
    deckMat.diffuseTexture = deckTexture(scene);
    deckMat.specularColor = new Color3(0.09, 0.09, 0.1);
    deckMat.specularPower = 18;
    deck.material = deckMat;
    deck.receiveShadows = true;
    carrier.body.receiveShadows = true;
    this.shadows = new ShadowGenerator(1024, this.sun);
    this.shadows.usePercentageCloserFiltering = true;
    this.shadows.bias = 0.0028;
    this.shadows.normalBias = 0.01;
    // Only the part of the deck around the jet, so its shadow is sharp.
    this.sun.autoUpdateExtends = false;
    this.sun.shadowMinZ = 20;
    this.sun.shadowMaxZ = 300;
    this.sun.orthoLeft = this.sun.orthoBottom = -42;
    this.sun.orthoRight = this.sun.orthoTop = 42;
    this.shadows.addShadowCaster(carrier.body, false);
    const parked = buildJet(scene, 'stormhawk', paintDef('navy'));
    const guests = batch(
      [parked.body, parked.glass, parked.gear].filter((m): m is Mesh => m !== null),
      5,
    );
    parked.body.material = this.paintMat;
    if (parked.glass) parked.glass.material = this.glassMat;
    if (parked.gear) parked.gear.material = this.steelMat;
    parked.glow?.dispose();
    (
      [
        [14.4, -22, -2.5],
        [14.6, -48, -2.4],
        [14.2, -74, -2.3],
        [-16.4, -20, 2.4],
        [-16.6, -46, 2.3],
      ] as const
    ).forEach(([x, z, yaw], i) =>
      setPose(guests.matrices, i, x, CARRIER.deckY + 1.75, z, yaw, 0, 0),
    );
    show(guests, 5);
    this.guests = guests;
    this.shadows.addShadowCaster(parked.body, false);
    this.dish = CreateBox('dish', { width: 5.4, height: 0.9, depth: 0.3 }, scene);
    this.dish.position.set(13.7, CARRIER.deckY + 16.8, 12);
    this.dish.material = this.steelMat;
    this.wake = buildWake(scene, dot);
    this.glowLayer.addExcludedMesh(this.wake);

    // Jets, missiles and everything that flies in numbers.
    this.jet = new TransformNode('jet', scene);
    for (const kind of FOE_KINDS) {
      const model = this.dress(buildFoe(scene, kind));
      const meshes = [model.body, model.glass, model.glow].filter((m): m is Mesh => m !== null);
      this.foes.set(kind, { model, b: batch(meshes, MAX_FOES, true) });
    }
    const missile = this.dress(buildMissile(scene));
    this.missiles = {
      model: missile,
      b: batch([missile.body, missile.glow!], MAX_MISSILES),
    };
    const flame = buildFlame(scene);
    this.glowColors.set(flame, new Color4(0.4, 0.17, 0.05, 1));
    this.flames = batch([flame], FLAMES, true);

    const tracer = CreateBox('tracer', { width: 1, height: 1, depth: 1 }, scene);
    const tracerMat = unlit('tracer', scene);
    tracerMat.alphaMode = Constants.ALPHA_ADD;
    tracerMat.alpha = 0.95;
    tracerMat.disableDepthWrite = true;
    tracer.material = tracerMat;
    this.glowColors.set(tracer, new Color4(0.9, 0.45, 0.16, 1));
    this.tracers = batch([tracer], MAX_SHOTS, true);

    const ring = buildRing(scene);
    ring.material = unlit('ring', scene);
    ring.material.backFaceCulling = false;
    this.glowColors.set(ring, new Color4(0.5, 0.27, 0.08, 1));
    this.rings = batch([ring], 12, true);

    // Clouds to fly through.
    this.cloudMat = unlit('cloud', scene);
    this.cloudMat.diffuseTexture = puff;
    this.cloudMat.useAlphaFromDiffuseTexture = true;
    this.cloudMat.disableDepthWrite = true;
    this.cloudMat.backFaceCulling = false;
    this.cloudMat.fogEnabled = false;
    const cloud = CreatePlane('cloud', { size: 1 }, scene);
    cloud.material = this.cloudMat;
    cloud.hasVertexAlpha = true;
    this.glowLayer.addExcludedMesh(cloud);
    this.clouds = batch([cloud], CLOUDS * PUFFS_PER_CLOUD, true);
    this.cloudData = scatterClouds();

    // Rain, or specks of dust that show how fast the jet is.
    const streak = CreateBox('streak', { width: 0.03, height: 0.03, depth: 1 }, scene);
    this.streakMat = unlit('streak', scene);
    this.streakMat.disableDepthWrite = true;
    streak.material = this.streakMat;
    this.glowLayer.addExcludedMesh(streak);
    this.streaks = batch([streak], STREAKS);
    for (let i = 0; i < this.streakData.length; i++) this.streakData[i] = Math.random() * 80;

    this.smoke = new Puffs('smoke', scene, puff, 520, false);
    this.fire = new Puffs('fire', scene, dot, 520, true);
    // Clouds behind smoke, smoke behind fire.
    cloud.alphaIndex = 1;
    this.smoke.mesh.alphaIndex = 2;
    this.fire.mesh.alphaIndex = 3;
    this.glowLayer.addExcludedMesh(this.smoke.mesh);
    this.glowLayer.addExcludedMesh(this.fire.mesh);
    const white = new Color3(0.94, 0.96, 1);
    this.vapour = [new Ribbon('tip-l', scene, white), new Ribbon('tip-r', scene, white)];
    for (const v of this.vapour) this.glowLayer.addExcludedMesh(v.mesh);
  }

  dispose() {
    this.scene.dispose();
  }

  /** Gives a model its materials and lights. */
  private dress(m: Model): Model {
    m.body.material = this.paintMat;
    if (m.glass) m.glass.material = this.glassMat;
    if (m.gear) m.gear.material = this.steelMat;
    if (m.glow) {
      m.glow.material = this.lightMat;
      this.glowColors.set(m.glow, HOT);
    }
    return m;
  }

  setJet(id: JetId, paint: PaintId) {
    const key = `${id}/${paint}`;
    if (key === this.jetKey) return;
    this.jetKey = key;
    if (this.model) {
      this.shadows.removeShadowCaster(this.model.body, false);
      if (this.model.glow) this.glowColors.delete(this.model.glow);
      for (const m of [this.model.body, this.model.glass, this.model.glow, this.model.gear])
        m?.dispose();
    }
    const model = this.dress(buildJet(this.scene, id, paintDef(paint)));
    for (const m of [model.body, model.glass, model.glow, model.gear]) if (m) m.parent = this.jet;
    this.shadows.addShadowCaster(model.body, false);
    if (model.gear) this.shadows.addShadowCaster(model.gear, false);
    this.model = model;
  }

  /** Builds the land and sets the light of a mission. */
  setPlace(world: World, sky: SkyId) {
    if (world.map !== this.world?.map) {
      this.land?.dispose();
      this.land = buildLand(this.scene, world, {
        land: this.landMat,
        surf: this.surfMat,
        tree: this.treeMat,
      });
      this.world = world;
      for (const m of this.scene.meshes)
        if (/^(island|fjord|surf|tree)/.test(m.name)) this.glowLayer.addExcludedMesh(m as Mesh);
    }
    if (sky === this.skyId) return;
    this.skyId = sky;
    const s = (this.sky = SKY[sky]);
    const c = (hex: string) => Color3.FromHexString(hex);
    applySky([this.skyMat, this.seaMat], s);
    this.scene.fogColor = c(s.horizon);
    this.scene.fogDensity = s.haze;
    this.scene.clearColor = Color4.FromColor3(c(s.horizon), 1);
    this.hemi.diffuse = Color3.Lerp(c(s.mid), Color3.White(), 0.42);
    this.hemi.groundColor = c(s.ground);
    this.hemi.intensity = s.skyPower;
    this.sun.diffuse = c(s.sunColor);
    this.sun.specular = c(s.sunColor);
    this.sun.intensity = s.sunPower;
    this.sun.direction = new Vector3(...s.light).normalize().scale(-1);
    // Trees and rock are only shapes at night, while jets still have to be seen.
    const land = sky === 'night' ? 0.36 : 1;
    for (const m of [this.landMat, this.treeMat, this.surfMat])
      m.diffuseColor.set(land, land, land);
    const edge = new FresnelParameters({
      bias: 0.12,
      power: 2.2,
      leftColor: Color3.White(),
      rightColor: new Color3(0.12, 0.12, 0.12),
    });
    for (const [m, level] of [
      [this.paintMat, 0.24],
      [this.glassMat, 0.9],
    ] as const) {
      m.reflectionTexture?.dispose();
      m.reflectionTexture = mirrorTexture(this.scene, s.top, s.horizon, s.ground, level);
      m.reflectionFresnelParameters = edge;
    }
    this.streakMat.emissiveColor = c(s.rain ? '#b9c6cf' : '#ffffff');
    this.streakMat.alpha = s.rain ? 0.3 : 0.12;
  }

  /** Calls back once everything can be drawn without waiting. */
  whenReady(done: () => void) {
    // Things that only appear in a fight are drawn once, deep under the sea, so that the
    // first explosion doesn't have to wait for the graphics card.
    for (const b of [
      ...[...this.foes.values()].map((f) => f.b),
      ...[this.missiles.b, this.tracers, this.rings, this.flames, this.streaks, this.clouds],
    ]) {
      setPose(b.matrices, 0, 0, -900, 0, 0, 0, 0);
      show(b, 1);
    }
    const deep = { x: 0, y: -900, z: 0, vx: 0, vy: 0, vz: 0, life: 9, size: 1, grow: 0 };
    for (const p of [this.fire, this.smoke]) {
      p.add({ ...deep, r: 1, g: 1, b: 1, a: 1, drag: 0, fall: 0 });
      p.update(0, this.facing);
    }
    this.scene.executeWhenReady(() => {
      this.reset();
      done();
    }, true);
  }

  /** Starts a flight with a clean sky. */
  reset() {
    this.fire.clear();
    this.smoke.clear();
    for (const v of this.vapour) v.clear();
    this.fresh = true;
  }

  resize(layout: Layout) {
    this.layout = layout;
    this.camera.fovMode =
      layout === 'tall' ? Camera.FOVMODE_HORIZONTAL_FIXED : Camera.FOVMODE_VERTICAL_FIXED;
  }

  /** For weak devices: no glow, no moving shadows and plain shades of sky. */
  simplify() {
    this.glowLayer.isEnabled = false;
    this.shadows.getShadowMap()!.refreshRate = 0;
    for (const m of [this.skyMat, this.seaMat]) m.setFloat('simple', 1);
  }

  /** Where a point is on the screen, 0..1 from the top left. */
  project(x: number, y: number, z: number): { x: number; y: number; front: boolean } {
    const m = this.scene.getTransformMatrix().m;
    const w = x * m[3]! + y * m[7]! + z * m[11]! + m[15]!;
    const px = x * m[0]! + y * m[4]! + z * m[8]! + m[12]!;
    const py = x * m[1]! + y * m[5]! + z * m[9]! + m[13]!;
    const k = Math.abs(w) < 1e-4 ? 1e-4 : w;
    return { x: 0.5 + (px / k) * 0.5, y: 0.5 - (py / k) * 0.5, front: w > 0.5 };
  }

  // ── Frame ──────────────────────────────────────────────────────────────────

  /** `lead` is how far (in seconds) the picture is ahead of the last step of the simulation. */
  render(sim: JetSim | null, dt: number, time: number, lead: number) {
    const flying = sim !== null;
    this.placeJet(sim, lead, time);
    // Deck lights around a parked jet, so its paint can be judged.
    this.hemi.intensity = this.sky.skyPower * (flying ? 1 : 1.5);
    this.placeCamera(sim, dt, time);
    const cam = this.camera;
    for (const m of [this.skyMat, this.seaMat]) {
      m.setVector3('eye', cam.position);
      m.setFloat('time', time);
    }
    this.skyDome.position.copyFrom(cam.position);
    this.sea.position.set(cam.position.x, 0, cam.position.z);
    this.dish.rotation.y = time * 0.9;
    const at = this.jet.position;
    const near = Math.hypot(at.x, at.z) < 420;
    if (near) this.sun.position = at.subtract(this.sun.direction.scale(150));
    // The parked jets are specks from far away.
    show(this.guests, Math.hypot(at.x, at.z) < 800 ? 5 : 0);
    const map = this.shadows.getShadowMap()!;
    if (this.glowLayer.isEnabled) map.refreshRate = near ? 1 : 0;

    // Directions that face the camera.
    const cy = Math.cos(cam.rotation.y);
    const sy = Math.sin(cam.rotation.y);
    const cp = Math.cos(cam.rotation.x);
    const sp = Math.sin(cam.rotation.x);
    const cr = Math.cos(cam.rotation.z);
    const sr = Math.sin(cam.rotation.z);
    const r0 = [cy, 0, -sy] as const;
    const u0 = [sy * sp, cp, cy * sp] as const;
    for (let k = 0; k < 3; k++) {
      this.facing.right[k] = r0[k]! * cr + u0[k]! * sr;
      this.facing.up[k] = u0[k]! * cr - r0[k]! * sr;
    }

    this.drawClouds(time);
    this.drawFlames(sim, lead, time);
    if (flying) {
      this.drawFoes(sim, lead);
      this.drawMissiles(sim, lead);
      this.drawTracers(sim, lead);
      this.drawRings(sim, time);
      this.emit(sim, dt);
      for (const b of sim.blasts) this.burst(b);
      sim.blasts.length = 0;
    } else {
      for (const f of this.foes.values()) show(f.b, 0);
      for (const b of [this.missiles.b, this.tracers, this.rings]) show(b, 0);
      for (const v of this.vapour) v.clear();
    }
    this.drawStreaks(sim, dt);
    this.fire.update(dt, this.facing);
    this.smoke.update(dt, this.facing);
    this.scene.render();
  }

  private placeJet(sim: JetSim | null, lead: number, time: number) {
    const j = this.jet;
    if (!sim) {
      j.setEnabled(true);
      j.position.set(0, CARRIER.deckY + 1.75, CARRIER.start);
      j.rotation.set(0, 0, 0);
      if (this.model?.gear) this.model.gear.setEnabled(true);
      return;
    }
    const p = sim.player;
    const [fx, fy, fz] = forward(p);
    const move = sim.state === 'won' || sim.state === 'deck' ? 0 : p.speed * lead;
    j.position.set(p.x + fx * move, p.y + fy * move, p.z + fz * move);
    j.rotation.set(-p.pitch - p.pitchRate * lead, p.yaw + p.yawRate * lead, -p.roll);
    if (sim.state === 'deck') j.position.y += Math.sin(time * 1.4) * 0.012;
    // A wreck in the sea is gone.
    j.setEnabled(!(sim.state === 'dead' && p.y <= 0.5));
    if (this.model?.gear) this.model.gear.setEnabled(sim.gear);
  }

  private placeCamera(sim: JetSim | null, dt: number, time: number) {
    const cam = this.camera;
    const tall = this.layout === 'tall';
    const target = this.jet.position;
    if (!sim) {
      // Around the parked jet, turned aside so the hangar panel doesn't cover it.
      this.orbit = time * 0.1;
      const w = this.engine.getRenderWidth();
      const h = Math.max(1, this.engine.getRenderHeight());
      const css = w * this.engine.getHardwareScalingLevel();
      const covered = tall ? 0.56 : Math.min(0.52, 412 / Math.max(1, css));
      const a = -Math.PI * 0.78 + Math.sin(this.orbit) * 0.5;
      // Farther away where the panel leaves less room beside it.
      const d = tall ? 27 : 23 * (1 + Math.max(0, covered - 0.3) * 1.7);
      const eye = [
        Math.sin(a) * d,
        4.6 + Math.sin(this.orbit * 0.7) * 1.1,
        -Math.cos(a) * d,
      ] as const;
      cam.fov = tall ? 0.72 : 0.7;
      const aside = Math.atan(covered * Math.tan(cam.fov / 2) * (tall ? h / w : w / h));
      cam.position.set(target.x + eye[0], target.y + eye[1], target.z + eye[2]);
      cam.rotation.set(
        Math.atan2(eye[1] - 0.4, d) + (tall ? aside : 0),
        Math.atan2(-eye[0], -eye[2]) + (tall ? 0 : aside),
        0,
      );
      this.fresh = true;
      return;
    }
    const p = sim.player;
    const st = sim.state;
    if (st === 'dead') {
      // Stay behind and watch it go down.
      const dx = target.x - cam.position.x;
      const dy = target.y - cam.position.y;
      const dz = target.z - cam.position.z;
      const far = Math.hypot(dx, dy, dz) || 1;
      const k = Math.min(1, dt * 0.9) * Math.max(0, 1 - 26 / far);
      cam.position.x += dx * k;
      cam.position.y = Math.max(6, cam.position.y + dy * k * 0.6);
      cam.position.z += dz * k;
      const turn = Math.min(1, dt * 3);
      cam.rotation.y += wrap(Math.atan2(dx, dz) - cam.rotation.y) * turn;
      cam.rotation.x += (Math.atan2(-dy, Math.hypot(dx, dz)) - cam.rotation.x) * turn;
      cam.rotation.z -= cam.rotation.z * turn;
      return;
    }
    const deck = st === 'deck' || st === 'launching';
    const home = st === 'landed' || st === 'won';
    const boost = st === 'launching' ? 1 : clamp((p.speed / sim.lo.speed - 1) * 1.8, -0.4, 1);
    const wantYaw = home ? p.yaw + 0.7 : p.yaw;
    const wantPitch = home ? 0 : p.pitch;
    const ease = (rate: number) => (this.fresh ? 1 : 1 - Math.exp(-dt * rate));
    this.yaw += wrap(wantYaw - this.yaw) * ease(home ? 0.9 : 4.6);
    this.pitch += (wantPitch - this.pitch) * ease(home ? 1.2 : 5);
    this.roll += ((home ? 0 : p.roll * 0.26) - this.roll) * ease(3.4);
    this.dist += ((deck ? 19 : home ? 22 : 20.5 + boost * 3.6) - this.dist) * ease(2);
    this.wide += (1 + boost * 0.1 - this.wide) * ease(2.4);
    this.fresh = false;
    cam.fov = (tall ? 0.86 : 0.94) * this.wide;
    const [fx, fy, fz] = forward({ yaw: this.yaw, pitch: this.pitch });
    const up = deck ? 4.8 : home ? 5.4 : 5.7;
    const back = this.dist * (tall ? 1.1 : 1);
    const ux = -Math.sin(this.yaw) * Math.sin(this.pitch);
    const uy = Math.cos(this.pitch);
    const uz = -Math.cos(this.yaw) * Math.sin(this.pitch);
    cam.position.set(
      target.x - fx * back + ux * up,
      target.y - fy * back + uy * up,
      target.z - fz * back + uz * up,
    );
    const floor = (this.world?.height(cam.position.x, cam.position.z) ?? 0) + 2.2;
    cam.position.y = Math.max(cam.position.y, floor);
    // Look a little above the jet, so there is more sky than sea in the picture.
    cam.rotation.set(-this.pitch + (deck || home ? 0.12 : 0.075), this.yaw, -this.roll);
  }

  private drawFoes(sim: JetSim, lead: number) {
    const counts = new Map<FoeKind, number>();
    for (const f of sim.foes) {
      const shown = this.foes.get(f.kind)!;
      const n = counts.get(f.kind) ?? 0;
      const [fx, fy, fz] = forward(f);
      const move = f.speed * lead;
      setPose(
        shown.b.matrices,
        n,
        f.x + fx * move,
        f.y + fy * move,
        f.z + fz * move,
        f.yaw,
        f.pitch,
        f.roll,
      );
      const v = f.state === 'falling' ? 0.4 : f.hurt > 0 ? 2.4 : 1;
      shown.b.colors!.set([v, v, v, 1], n * 4);
      counts.set(f.kind, n + 1);
    }
    for (const [kind, shown] of this.foes) show(shown.b, counts.get(kind) ?? 0);
  }

  private drawMissiles(sim: JetSim, lead: number) {
    const { b } = this.missiles;
    sim.missiles.forEach((m, i) => {
      const t = m.speed * lead;
      setPose(
        b.matrices,
        i,
        m.x + m.dx * t,
        m.y + m.dy * t,
        m.z + m.dz * t,
        Math.atan2(m.dx, m.dz),
        Math.asin(clamp(m.dy, -1, 1)),
        0,
        m.mine ? 1 : 1.3,
      );
    });
    show(b, sim.missiles.length);
  }

  /** Every burning exhaust: ours, theirs and those of missiles. */
  private drawFlames(sim: JetSim | null, lead: number, time: number) {
    const { matrices, colors } = this.flames;
    let n = 0;
    const flame = (
      x: number,
      y: number,
      z: number,
      yaw: number,
      pitch: number,
      r: number,
      length: number,
      power: number,
    ) => {
      if (n >= FLAMES) return;
      const flick = 0.88 + 0.12 * Math.sin(time * 61 + n * 2.3) * Math.sin(time * 37 + n);
      setPose(matrices, n, x, y, z, yaw, pitch, 0, r, r, length * flick);
      colors!.set([power, power, power, 1], n * 4);
      n++;
    };
    const model = this.model;
    if (model && sim && sim.state !== 'dead' && sim.state !== 'won') {
      const p = sim.player;
      const idle = sim.state === 'deck' || sim.state === 'landed';
      const power = idle
        ? 0.3
        : sim.state === 'launching'
          ? 1
          : clamp(0.42 + (p.speed / sim.lo.speed - 0.85) * 1.1, 0.25, 1);
      const m = this.jet.computeWorldMatrix(true).m;
      for (const [x, y, z, r] of model.engines)
        flame(
          x * m[0]! + y * m[4]! + z * m[8]! + m[12]!,
          x * m[1]! + y * m[5]! + z * m[9]! + m[13]!,
          x * m[2]! + y * m[6]! + z * m[10]! + m[14]!,
          p.yaw,
          p.pitch,
          r * (0.7 + power * 0.25),
          1.1 + power * 5.6,
          0.25 + power * 0.6,
        );
    }
    if (sim) {
      for (const f of sim.foes) {
        if (f.state === 'falling') continue;
        const { engines } = this.foes.get(f.kind)!.model;
        if (engines.length === 0) continue;
        const [fx, fy, fz] = forward(f);
        const cy = Math.cos(f.yaw);
        const sy = Math.sin(f.yaw);
        const cr = Math.cos(f.roll);
        const sr = Math.sin(f.roll);
        for (const [x, y, z, r] of engines) {
          const side = x * cr + y * sr;
          const lift = y * cr - x * sr;
          const t = f.speed * lead + z;
          flame(
            f.x + fx * t + cy * side,
            f.y + fy * t + lift,
            f.z + fz * t - sy * side,
            f.yaw,
            f.pitch,
            r,
            f.kind === 'bomber' ? 1.6 : 3.8,
            0.6,
          );
        }
      }
      for (const m of sim.missiles) {
        const t = m.speed * lead - 1.8;
        flame(
          m.x + m.dx * t,
          m.y + m.dy * t,
          m.z + m.dz * t,
          Math.atan2(m.dx, m.dz),
          Math.asin(clamp(m.dy, -1, 1)),
          0.3,
          4.5,
          1,
        );
      }
    }
    show(this.flames, n);
  }

  private drawTracers(sim: JetSim, lead: number) {
    const { matrices, colors } = this.tracers;
    const cam = this.camera.position;
    sim.shots.forEach((s, i) => {
      const speed = Math.hypot(s.vx, s.vy, s.vz);
      const x = s.x + s.vx * lead;
      const y = s.y + s.vy * lead;
      const z = s.z + s.vz * lead;
      // Wider when far away, so they don't vanish between pixels.
      const w = 0.1 + Math.hypot(x - cam.x, y - cam.y, z - cam.z) * 0.0011;
      setPose(
        matrices,
        i,
        x,
        y,
        z,
        Math.atan2(s.vx, s.vz),
        Math.asin(clamp(s.vy / speed, -1, 1)),
        0,
        w,
        w,
        s.mine ? 8 : 6.5,
      );
      colors!.set(s.mine ? [1, 0.82, 0.42, 1] : [1, 0.36, 0.2, 1], i * 4);
    });
    show(this.tracers, sim.shots.length);
  }

  private drawRings(sim: JetSim, time: number) {
    const s = sim.step;
    let n = 0;
    if (s.kind === 'rings') {
      const { matrices, colors } = this.rings;
      for (let i = sim.ring; i < s.points.length && n < 12; i++, n++) {
        const [x, y, z] = s.points[i]!;
        const [bx, by, bz] = s.points[Math.max(0, i - 1)]!;
        const [ax, ay, az] = i > 0 ? [x, y, z] : s.points[1]!;
        const yaw = Math.atan2(ax - bx, az - bz);
        const pitch = Math.atan2(ay - by, Math.hypot(ax - bx, az - bz));
        const next = i === sim.ring;
        setPose(matrices, n, x, y, z, yaw, pitch, 0, next ? 1 + 0.02 * Math.sin(time * 4) : 1);
        colors!.set(next ? [1, 0.62, 0.22, 1] : [0.72, 0.76, 0.8, 1], n * 4);
      }
    }
    show(this.rings, n);
  }

  private drawClouds(time: number) {
    const { matrices, colors } = this.clouds;
    const d = this.cloudData;
    const cam = this.camera.position;
    const lit = Color3.FromHexString(this.sky.cloud);
    const shade = Color3.FromHexString(this.sky.cloudShade);
    const far = Color3.FromHexString(this.sky.horizon);
    const total = CLOUDS * PUFFS_PER_CLOUD;
    const n = Math.round(total * clamp(0.45 + this.sky.cover * 0.8, 0, 1));
    const low = this.sky.rain ? 90 : 0;
    for (let i = 0; i < n; i++) {
      const o = i * 6;
      const x = d[o]! + time * 3;
      const y = d[o + 1]! - low;
      const z = d[o + 2]!;
      const size = d[o + 3]!;
      const dist = Math.hypot(x - cam.x, y - cam.y, z - cam.z);
      setBillboard(matrices, i, x, y, z, size, d[o + 4]! * 0.35, this.facing, 0.66);
      const h = d[o + 5]!;
      const haze = 1 - Math.exp(-((dist * this.sky.haze * 1.5) ** 2));
      const mixed = (a: number, b: number, f: number) => {
        const c = b + (a - b) * h;
        return c + (f - c) * haze;
      };
      // Thin out close by: a cloud is something to fly through, not a wall.
      const alpha = clamp((dist - 25) / 190, 0, 1) * (1 - haze * 0.7);
      colors!.set(
        [
          mixed(lit.r, shade.r, far.r),
          mixed(lit.g, shade.g, far.g),
          mixed(lit.b, shade.b, far.b),
          alpha,
        ],
        i * 4,
      );
    }
    show(this.clouds, n);
  }

  private drawStreaks(sim: JetSim | null, dt: number) {
    const rain = this.sky.rain;
    if (!sim || (!rain && sim.state !== 'flying')) return show(this.streaks, 0);
    const n = rain ? STREAKS : 34;
    const p = sim.player;
    const [fx, fy, fz] = forward(p);
    const v = sim.state === 'dead' || sim.state === 'won' ? 0 : p.speed;
    // What the air does as seen from the jet.
    const vx = -fx * v;
    const vy = -fy * v - (rain ? 62 : 0);
    const vz = -fz * v;
    const speed = Math.hypot(vx, vy, vz) || 1;
    const yaw = Math.atan2(vx, vz);
    const pitch = Math.asin(clamp(vy / speed, -1, 1));
    const cam = this.camera.position;
    const box = 80;
    const d = this.streakData;
    for (let i = 0; i < n; i++) {
      const at = [vx, vy, vz].map((vel, k) => {
        const next = (d[i * 3 + k]! + vel * dt) % box;
        return (d[i * 3 + k] = next < 0 ? next + box : next);
      });
      setPose(
        this.streaks.matrices,
        i,
        cam.x + at[0]! - box / 2 + fx * 34,
        cam.y + at[1]! - box / 2 + fy * 34,
        cam.z + at[2]! - box / 2 + fz * 34,
        yaw,
        pitch,
        0,
        1,
        1,
        speed * (rain ? 0.03 : 0.02),
      );
    }
    show(this.streaks, n);
  }

  // ── Fire, smoke and water ──────────────────────────────────────────────────

  private emit(sim: JetSim, dt: number) {
    const p = sim.player;
    const j = this.jet.position;
    this.trailT += dt;
    const tick = this.trailT >= 0.03;
    if (tick) this.trailT = 0;

    // Vapour from the wing tips in hard turns.
    const pull = Math.hypot(p.yawRate, p.pitchRate) / Math.max(0.1, sim.lo.turn);
    const strength =
      sim.state === 'flying' ? clamp((pull - 0.5) * 1.1, 0, 0.55) * clamp(p.speed / 70, 0, 1) : 0;
    const m = this.jet.getWorldMatrix().m;
    const [tx, ty, tz] = this.model?.tip ?? [5, 0, -2];
    this.vapour.forEach((v, i) => {
      const x = i ? tx : -tx;
      v.update(
        dt,
        x * m[0]! + ty * m[4]! + tz * m[8]! + m[12]!,
        x * m[1]! + ty * m[5]! + tz * m[9]! + m[13]!,
        x * m[2]! + ty * m[6]! + tz * m[10]! + m[14]!,
        strength,
        0.12,
        this.facing,
      );
    });
    if (!tick) return;

    const hp = p.hp / sim.lo.maxHp;
    if (sim.state === 'dead' && p.y > 0.5) this.burn(j.x, j.y, j.z, 1.5);
    else if (sim.state === 'flying' && hp < 0.35 && Math.random() < 0.6)
      this.puff(j.x, j.y, j.z, 1.6, 0.24, 0.5);
    for (const f of sim.foes) if (f.state === 'falling') this.burn(f.x, f.y, f.z, 1.6);
    for (const q of sim.missiles)
      this.smoke.add({
        x: q.x - q.dx * 3,
        y: q.y - q.dy * 3,
        z: q.z - q.dz * 3,
        vx: 0,
        vy: 0.6,
        vz: 0,
        life: 1.15,
        size: 1.1,
        grow: 2.4,
        ...grey(0.86),
        a: 0.42,
        drag: 0,
        fall: 0,
      });
    for (const f of sim.flares) {
      this.fire.add({
        ...{ x: f.x, y: f.y, z: f.z, vx: 0, vy: 0, vz: 0 },
        ...{ life: 0.16, size: 5, grow: 4, r: 1, g: 0.8, b: 0.55, a: 1, drag: 0, fall: 0 },
      });
      if (Math.random() < 0.5) this.puff(f.x, f.y, f.z, 0.9, 0.8, 0.3);
    }
    // Spray behind a jet that skims the sea.
    const over = this.world?.height(j.x, j.z) ?? 0;
    if (sim.state === 'flying' && j.y < 16 && over < 0.5 && Math.abs(j.x) + Math.abs(j.z) > 130) {
      const k = 1 - j.y / 16;
      const [fx, , fz] = forward(p);
      for (const side of [-1, 1])
        this.smoke.add({
          x: j.x - fx * 10 + Math.cos(p.yaw) * side * 2.4,
          y: 0.6,
          z: j.z - fz * 10 - Math.sin(p.yaw) * side * 2.4,
          vx: Math.cos(p.yaw) * side * 5,
          vy: 5 * k + 2,
          vz: -Math.sin(p.yaw) * side * 5,
          life: 0.8,
          size: 1.6,
          grow: 6,
          ...grey(0.95),
          a: 0.34 * k,
          drag: 1,
          fall: 9,
        });
    }
    // Steam from the catapult.
    if (sim.state === 'launching' && Math.random() < 0.8)
      this.puff(j.x + (Math.random() - 0.5) * 3, CARRIER.deckY + 0.6, j.z - 7, 1.8, 0.92, 0.4);
  }

  private puff(x: number, y: number, z: number, size: number, light: number, a: number) {
    const w = () => (Math.random() - 0.5) * 3;
    this.smoke.add({
      ...{ x, y, z, vx: w(), vy: 1.5 + w(), vz: w(), life: 1.7, size, grow: 3.6 },
      ...grey(light),
      a,
      drag: 1,
      fall: 0,
    });
  }

  private burn(x: number, y: number, z: number, size: number) {
    this.puff(x, y, z, size * 1.4, 0.13, 0.62);
    this.fire.add({
      ...{ x, y, z, vx: 0, vy: 0, vz: 0, life: 0.34, size: size * 3, grow: 5 },
      ...{ r: 1, g: 0.5, b: 0.18, a: 0.8, drag: 0, fall: 0 },
    });
  }

  private burst(b: Blast) {
    const { x, y, z, size } = b;
    const any = () => Math.random() * 2 - 1;
    const some = (n: number, make: (i: number) => void) => {
      for (let i = 0; i < n; i++) make(i);
    };
    if (b.kind === 'fire') {
      this.fire.add({
        ...{ x, y, z, vx: 0, vy: 0, vz: 0, life: 0.2, size: size * 3, grow: size * 6 },
        ...{ r: 1, g: 0.86, b: 0.62, a: 1, drag: 0, fall: 0 },
      });
      // The ball of fire itself, which has to stand out against a bright sky.
      some(Math.min(12, 5 + size * 0.5), () => {
        const v = size * 1.1;
        this.smoke.add({
          ...{ x: x + any() * size * 0.3, y: y + any() * size * 0.3, z: z + any() * size * 0.3 },
          ...{ vx: any() * v, vy: any() * v + 1, vz: any() * v, life: 0.5 + Math.random() * 0.5 },
          ...{ size: size * 0.75, grow: size * 1.1, r: 1.25, g: 0.42 + Math.random() * 0.32 },
          ...{ b: 0.12, a: 0.95, drag: 2.2, fall: 0 },
        });
      });
      some(Math.min(20, 7 + size), () => {
        const v = size * 1.5;
        this.fire.add({
          ...{ x: x + any() * size * 0.3, y: y + any() * size * 0.3, z: z + any() * size * 0.3 },
          ...{ vx: any() * v, vy: any() * v + 2, vz: any() * v, life: 0.35 + Math.random() * 0.5 },
          ...{ size: size * 0.55, grow: size * 0.8, r: 1, g: 0.42 + Math.random() * 0.3, b: 0.14 },
          ...{ a: 0.9, drag: 2.4, fall: 0 },
        });
      });
      some(Math.min(13, 4 + size * 0.6), () => {
        const v = size * 0.9;
        this.smoke.add({
          ...{ x: x + any() * size * 0.3, y: y + any() * size * 0.3, z: z + any() * size * 0.3 },
          ...{ vx: any() * v, vy: any() * v + 3, vz: any() * v, life: 1.4 + Math.random() * 1.4 },
          ...{ size: size * 0.7, grow: size * 0.7, ...grey(0.12 + Math.random() * 0.14) },
          ...{ a: 0.66, drag: 1.6, fall: -1 },
        });
      });
      some(Math.min(16, size), () => {
        const v = 14 + size * 2;
        this.fire.add({
          ...{ x, y, z, vx: any() * v, vy: any() * v + 5, vz: any() * v },
          ...{ life: 0.6 + Math.random() * 0.7, size: 0.7, grow: -0.4, r: 1, g: 0.7, b: 0.35 },
          ...{ a: 1, drag: 0.6, fall: 16 },
        });
      });
      return;
    }
    if (b.kind === 'spark') {
      some(size > 3 ? 14 : 4, () => {
        const v = 9 + size * 5;
        this.fire.add({
          ...{ x, y, z, vx: any() * v, vy: any() * v, vz: any() * v },
          ...{ life: 0.18 + Math.random() * 0.25, size: 0.7 + size * 0.14, grow: 0 },
          ...{ r: 1, g: 0.8, b: 0.45, a: 1, drag: 1.4, fall: 6 },
        });
      });
      return;
    }
    const wet = b.kind === 'splash';
    some(Math.min(16, 5 + size), () => {
      this.smoke.add({
        ...{ x: x + any() * size * 0.3, y, z: z + any() * size * 0.3 },
        ...{ vx: any() * size * 0.8, vy: (0.6 + Math.random()) * size * (wet ? 1.9 : 1) },
        ...{ vz: any() * size * 0.8, life: 0.8 + Math.random() * 0.6 },
        ...{
          size: size * 0.4,
          grow: size * 0.6,
          a: wet ? 0.6 : 0.5,
          drag: 0.7,
          fall: wet ? 15 : 5,
        },
        ...(wet ? grey(0.96) : { r: 0.52, g: 0.46, b: 0.38 }),
      });
    });
  }
}

const grey = (v: number) => ({ r: v, g: v, b: v });

function scatterClouds(): Float32Array {
  const data = new Float32Array(CLOUDS * PUFFS_PER_CLOUD * 6);
  let s = 4321;
  const r = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let c = 0; c < CLOUDS; c++) {
    const a = c * 2.4;
    const d = 420 + Math.sqrt((c + 0.5) / CLOUDS) * 3300;
    const cx = 100 + Math.sin(a) * d;
    const cz = 1000 + Math.cos(a) * d;
    const cy = 250 + r() * 260;
    for (let p = 0; p < PUFFS_PER_CLOUD; p++) {
      // Every cloud gets a few puffs early in the list, so fewer puffs still mean whole clouds.
      const i = (p * CLOUDS + c) * 6;
      const up = r();
      data.set(
        [
          cx + (r() - 0.5) * 280,
          cy + up * 58,
          cz + (r() - 0.5) * 200,
          150 + r() * 150,
          r() * 6,
          0.25 + up * 0.75,
        ],
        i,
      );
    }
  }
  return data;
}

/** A thin hoop to fly through, facing along z. */
function buildRing(scene: Scene): Mesh {
  const n = 56;
  const pos: number[] = [];
  const idx: number[] = [];
  const normals: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    for (let k = 0; k < 5; k++) {
      const b = (k / 5) * Math.PI * 2;
      const r = RING_RADIUS + Math.cos(b) * 0.45;
      pos.push(Math.sin(a) * r, Math.cos(a) * r, Math.sin(b) * 0.45);
      normals.push(Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b), Math.sin(b));
      if (i === n) continue;
      const p = i * 5 + k;
      const q = i * 5 + ((k + 1) % 5);
      idx.push(p, q, p + 5, q, q + 5, p + 5);
    }
  }
  const data = new VertexData();
  Object.assign(data, { positions: pos, indices: idx, normals });
  const mesh = new Mesh('ring', scene);
  data.applyToMesh(mesh);
  mesh.isPickable = false;
  return mesh;
}

/** A cone of light that fades to nothing at its end. */
function buildFlame(scene: Scene): Mesh {
  const g = new Geo();
  const shell = (w: number, l: number, hot: readonly [number, number, number]) =>
    g.lathe(
      [
        [0, w * 0.92],
        [-0.12 * l, w],
        [-0.4 * l, w * 0.72],
        [-0.72 * l, w * 0.36],
        [-l, 0.01],
      ],
      [0, 0, 0],
      (_x, _y, z) => {
        const k = Math.max(0, 1 + z / l) ** 1.5;
        return [hot[0] * k, hot[1] * k * k, hot[2] * k ** 3];
      },
      12,
    );
  shell(1, 1, [0.5, 0.2, 0.09]);
  shell(0.55, 0.6, [0.42, 0.34, 0.36]);
  const mesh = g.build('flame', scene);
  const mat = unlit('flame', scene);
  mat.alphaMode = Constants.ALPHA_ADD;
  mat.alpha = 0.99;
  mat.disableDepthWrite = true;
  mat.backFaceCulling = false;
  mat.fogEnabled = false;
  mesh.material = mat;
  return mesh;
}

/** White water behind the carrier and along its bow. */
function buildWake(scene: Scene, dot: DynamicTexture): Mesh {
  const pos: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const strip = (rows: readonly (readonly [z: number, x0: number, x1: number, a: number])[]) => {
    const base = pos.length / 3;
    const across = 8;
    rows.forEach(([z, x0, x1, a], j) => {
      for (let i = 0; i <= across; i++) {
        const t = i / across;
        pos.push(x0 + (x1 - x0) * t, 0.5, z);
        const edge = Math.sin(t * Math.PI);
        col.push(0.92, 0.96, 0.97, a * (0.35 + edge * 0.65) * (i % across === 0 ? 0 : 1));
        uv.push(0.5, 0.5);
        if (j === 0 || i === across) continue;
        const k = base + j * (across + 1) + i;
        idx.push(k, k + 1, k - across - 1, k + 1, k - across, k - across - 1);
      }
    });
  };
  strip([
    [-84, -13, 13, 0.75],
    [-130, -16, 16, 0.5],
    [-230, -22, 22, 0.3],
    [-400, -31, 31, 0.14],
    [-640, -42, 42, 0],
  ]);
  for (const s of [-1, 1])
    strip([
      [98, 0, s * 2.4, 0.5],
      [70, s * 8, s * 15, 0.6],
      [10, s * 12.6, s * 25, 0.36],
      [-90, s * 11, s * 42, 0.16],
      [-260, s * 30, s * 86, 0],
    ]);
  const data = new VertexData();
  Object.assign(data, { positions: pos, indices: idx, colors: col, uvs: uv });
  const mesh = new Mesh('wake', scene);
  data.applyToMesh(mesh);
  const mat = unlit('wake', scene, new Color3(0.6, 0.66, 0.7));
  mat.diffuseTexture = dot;
  mat.disableDepthWrite = true;
  mat.backFaceCulling = false;
  mat.alpha = 0.999;
  mesh.material = mat;
  mesh.hasVertexAlpha = true;
  mesh.isPickable = false;
  return mesh;
}

export type { Facing };
