import '@babylonjs/core/Culling/ray';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { GlowLayer } from '@babylonjs/core/Layers/glowLayer';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { CreatePolyhedron } from '@babylonjs/core/Meshes/Builders/polyhedronBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Scene } from '@babylonjs/core/scene';
import {
  FIELD,
  WEAPONS,
  sectorFor,
  shipDef,
  type EnemyKind,
  type Sector,
  type ShipId,
} from './content';
import { buildEnemy, buildShip, softDot, type Model } from './models';
import {
  MAX_ENEMIES,
  MAX_ENEMY_SHOTS,
  MAX_PICKUPS,
  MAX_SHOTS,
  type Blast,
  type Nova,
  type PickupKind,
  type ShotKind,
} from './sim';

/**
 * Renders Nova Strike with Babylon.js: a 3D chase view over the play field, a parallax
 * starfield and nebula below it, instanced enemies, bullets and pickups, and pooled
 * billboard particles for explosions.
 */

export type View = 'hangar' | 'flight';

const ENEMY_KINDS: EnemyKind[] = ['drone', 'dart', 'gunship', 'spinner', 'mine', 'carrier', 'boss'];
const SHOT_KINDS: ShotKind[] = ['blaster', 'spread', 'laser', 'missile', 'plasma', 'swarm'];
const PICKUP_KINDS: PickupKind[] = ['coin', 'power', 'heal', 'shield'];
const MAX_PARTICLES = 2200;
const STARS = 360;
const ROCKS = 14;

interface Batch {
  meshes: Mesh[];
  matrices: Float32Array;
  colors: Float32Array | null;
}

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  grow: number;
  r: number;
  g: number;
  b: number;
}

export class NovaScene {
  readonly scene: Scene;
  private readonly camera: FreeCamera;
  private readonly glowLayer: GlowLayer;
  private readonly bodyMat: StandardMaterial;
  private readonly glowMat: StandardMaterial;
  private readonly glowColors = new Map<Mesh, Color4>();
  private readonly shipRoot: TransformNode;
  private ship: Model | null = null;
  private shipId: ShipId | null = null;
  private flames: Mesh[] = [];
  private readonly flameMat: StandardMaterial;
  private readonly bubble: Mesh;
  private readonly bubbleMat: StandardMaterial;
  private readonly enemies = new Map<EnemyKind, Batch>();
  private readonly shots = new Map<ShotKind, Batch>();
  private readonly enemyShot: Batch;
  private readonly enemyShotMat: StandardMaterial;
  private readonly pickups = new Map<PickupKind, Batch>();
  private readonly particles: Particle[] = [];
  private readonly particleMesh: Mesh;
  private readonly particleMatrices = new Float32Array(MAX_PARTICLES * 16);
  private readonly particleColors = new Float32Array(MAX_PARTICLES * 4);
  private readonly stars: Batch;
  private readonly starData = new Float32Array(STARS * 4);
  private readonly rocks: Batch;
  private readonly rockData = new Float32Array(ROCKS * 6);
  private readonly nebula: Mesh;
  private readonly nebulaTex: DynamicTexture;
  private readonly planet: Mesh;
  private readonly planetTex: DynamicTexture;
  private sector: Sector | null = null;
  private halfW: number = FIELD.halfWidth;
  private flightCam = { pos: new Vector3(0, 40, -20), target: new Vector3(0, 0, 14) };
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly fwd = new Vector3();
  private rand = 1;
  private planetZ = 260;
  private hangarSpin = 0;

  constructor(
    private readonly engine: Engine,
    shipId: ShipId,
    level: number,
  ) {
    const scene = new Scene(engine);
    this.scene = scene;
    scene.skipPointerMovePicking = true;
    scene.autoClear = true;
    scene.clearColor = new Color4(0.02, 0.03, 0.1, 1);

    this.camera = new FreeCamera('cam', new Vector3(0, 40, -20), scene);
    this.camera.fov = 0.82;
    this.camera.minZ = 0.5;
    this.camera.maxZ = 900;
    this.camera.inputs.clear();

    const hemi = new HemisphericLight('hemi', new Vector3(0.2, 1, -0.3), scene);
    hemi.intensity = 0.75;
    hemi.diffuse = new Color3(0.85, 0.9, 1);
    hemi.groundColor = new Color3(0.18, 0.14, 0.28);
    hemi.specular = new Color3(0.2, 0.2, 0.25);
    const sun = new DirectionalLight('sun', new Vector3(-0.5, -1, 0.6), scene);
    sun.intensity = 1.15;
    sun.diffuse = new Color3(1, 0.96, 0.9);
    sun.specular = new Color3(1, 1, 1);

    this.glowLayer = new GlowLayer('glow', scene, { mainTextureRatio: 0.5, blurKernelSize: 48 });
    this.glowLayer.intensity = 0.9;
    this.glowLayer.customEmissiveColorSelector = (mesh, _sub, material, result) => {
      const c = this.glowColors.get(mesh as Mesh);
      if (c) result.copyFrom(c);
      else if (material instanceof StandardMaterial)
        result.set(material.emissiveColor.r, material.emissiveColor.g, material.emissiveColor.b, 1);
      else result.set(0, 0, 0, 0);
    };

    // Ships and enemies share one glossy painted material; their lights share an unlit one.
    this.bodyMat = new StandardMaterial('body', scene);
    this.bodyMat.diffuseColor = Color3.White();
    this.bodyMat.specularColor = new Color3(0.55, 0.55, 0.6);
    this.bodyMat.specularPower = 42;
    this.bodyMat.backFaceCulling = false;
    this.bodyMat.twoSidedLighting = true;
    this.glowMat = unlit('lights', scene, Color3.White());
    this.glowMat.backFaceCulling = false;

    this.shipRoot = new TransformNode('ship', scene);
    this.flameMat = unlit('flame', scene, new Color3(0.6, 0.85, 1));
    this.flameMat.alphaMode = Constants.ALPHA_ADD;
    this.flameMat.alpha = 0.9;
    this.flameMat.disableDepthWrite = true;
    this.bubbleMat = unlit('bubble', scene, new Color3(0.35, 0.85, 1));
    this.bubbleMat.alpha = 0.18;
    this.bubbleMat.alphaMode = Constants.ALPHA_ADD;
    this.bubbleMat.disableDepthWrite = true;
    this.bubble = CreateSphere('bubble', { diameter: 2, segments: 20 }, scene);
    this.bubble.material = this.bubbleMat;
    this.bubble.parent = this.shipRoot;
    this.bubble.isVisible = false;
    this.glowLayer.addExcludedMesh(this.bubble);

    // Bullets.
    for (const kind of SHOT_KINDS) {
      const color = kind === 'swarm' ? '#ff7ae0' : WEAPONS.find((w) => w.id === kind)!.color;
      const mesh = shotMesh(kind, scene);
      mesh.material = unlit(`shot-${kind}`, scene, brighten(color));
      this.shots.set(kind, this.batch([mesh], MAX_SHOTS, false));
    }
    const es = CreateSphere('eshot', { diameter: 1, segments: 8 }, scene);
    this.enemyShotMat = unlit('eshot', scene, Color3.White());
    es.material = this.enemyShotMat;
    const core = CreateSphere('eshot-core', { diameter: 0.55, segments: 6 }, scene);
    core.material = unlit('eshot-core', scene, new Color3(1, 1, 0.92));
    this.enemyShot = this.batch([es, core], MAX_ENEMY_SHOTS, false);

    // Pickups.
    for (const kind of PICKUP_KINDS)
      this.pickups.set(kind, this.batch([pickupMesh(kind, scene)], MAX_PICKUPS, false));

    // Particles: camera-facing quads, blended additively.
    const dot = new DynamicTexture('dot', softDot(64), scene, true);
    dot.hasAlpha = true;
    dot.update();
    const pmat = new StandardMaterial('particles', scene);
    pmat.disableLighting = true;
    pmat.emissiveColor = Color3.White();
    pmat.diffuseTexture = dot;
    pmat.useAlphaFromDiffuseTexture = true;
    pmat.alphaMode = Constants.ALPHA_ADD;
    pmat.disableDepthWrite = true;
    pmat.backFaceCulling = false;
    this.particleMesh = CreatePlane('particles', { size: 1 }, scene);
    this.particleMesh.material = pmat;
    this.particleMesh.isPickable = false;
    this.particleMesh.alwaysSelectAsActiveMesh = true;
    this.particleMesh.thinInstanceSetBuffer('matrix', this.particleMatrices, 16, false);
    this.particleMesh.thinInstanceSetBuffer('color', this.particleColors, 4, false);
    this.particleMesh.thinInstanceCount = 0;
    this.particleMesh.isVisible = false;
    this.particleMesh.renderingGroupId = 1;
    this.glowLayer.addExcludedMesh(this.particleMesh);

    // Backdrop: streaking stars, drifting asteroids, a planet and a nebula far below.
    const star = CreateBox('star', { width: 0.12, height: 0.12, depth: 1 }, scene);
    star.material = unlit('star', scene, new Color3(0.55, 0.6, 0.72));
    this.stars = this.batch([star], STARS, false);
    for (let i = 0; i < STARS; i++) {
      this.starData.set(
        [this.rnd(-90, 90), this.rnd(-60, -6), this.rnd(-40, 140), this.rnd(0.4, 1)],
        i * 4,
      );
    }
    const rock = rockMesh(scene);
    rock.material = this.bodyMat;
    this.rocks = this.batch([rock], ROCKS, false);
    for (let i = 0; i < ROCKS; i++) this.resetRock(i, this.rnd(-40, 160));

    this.nebulaTex = new DynamicTexture('nebula', { width: 512, height: 512 }, scene, true);
    this.nebulaTex.wrapU = Texture.WRAP_ADDRESSMODE;
    this.nebulaTex.wrapV = Texture.WRAP_ADDRESSMODE;
    this.nebulaTex.uScale = 2;
    this.nebulaTex.vScale = 2;
    this.nebula = CreatePlane('nebula', { size: 700 }, scene);
    this.nebula.rotation.x = Math.PI / 2;
    this.nebula.position.set(0, -110, 120);
    const nmat = new StandardMaterial('nebula', scene);
    nmat.disableLighting = true;
    nmat.emissiveTexture = this.nebulaTex;
    nmat.diffuseColor = Color3.Black();
    nmat.backFaceCulling = false;
    this.nebula.material = nmat;
    this.glowLayer.addExcludedMesh(this.nebula);

    this.planetTex = new DynamicTexture('planet', { width: 512, height: 256 }, scene, true);
    this.planet = CreateSphere('planet', { diameter: 120, segments: 48 }, scene);
    const plmat = new StandardMaterial('planet', scene);
    plmat.diffuseTexture = this.planetTex;
    plmat.specularColor = new Color3(0.1, 0.1, 0.1);
    plmat.emissiveColor = new Color3(0.08, 0.08, 0.12);
    this.planet.material = plmat;
    this.planet.rotation.z = 0.35;
    this.glowLayer.addExcludedMesh(this.planet);

    this.setShip(shipId);
    this.setSector(level);
  }

  dispose() {
    this.scene.dispose();
  }

  // ── Setup ──────────────────────────────────────────────────────────────────

  private rnd(a: number, b: number) {
    this.rand = (this.rand * 16807) % 2147483647;
    return a + ((this.rand - 1) / 2147483646) * (b - a);
  }

  private batch(meshes: Mesh[], cap: number, colors: boolean): Batch {
    const matrices = new Float32Array(cap * 16);
    const colorBuf = colors ? new Float32Array(cap * 4).fill(1) : null;
    for (const m of meshes) {
      m.isPickable = false;
      m.alwaysSelectAsActiveMesh = true;
      m.thinInstanceSetBuffer('matrix', matrices, 16, false);
      if (colorBuf) m.thinInstanceSetBuffer('color', colorBuf, 4, false);
      m.thinInstanceCount = 0;
      m.isVisible = false;
    }
    return { meshes, matrices, colors: colorBuf };
  }

  private show(b: Batch, n: number) {
    for (const m of b.meshes) {
      // A mesh with no thin instances would otherwise draw once at the origin.
      m.isVisible = n > 0;
      m.thinInstanceCount = n;
      if (n > 0) {
        m.thinInstanceBufferUpdated('matrix');
        if (b.colors) m.thinInstanceBufferUpdated('color');
      }
    }
  }

  setShip(id: ShipId) {
    if (id === this.shipId) return;
    this.shipId = id;
    if (this.ship) {
      this.ship.body.dispose();
      if (this.ship.glow) {
        this.glowColors.delete(this.ship.glow);
        this.ship.glow.dispose();
      }
    }
    for (const f of this.flames) f.dispose();
    const def = shipDef(id);
    const model = buildShip(this.scene, id, def.colors);
    model.body.material = this.bodyMat;
    model.body.parent = this.shipRoot;
    if (model.glow) {
      model.glow.material = this.glowMat;
      model.glow.parent = this.shipRoot;
      this.glowColors.set(model.glow, color4(def.colors.glow));
    }
    this.flameMat.emissiveColor = Color3.FromHexString(def.colors.glow);
    this.flames = model.engines.map(([x, y, z, r], i) => {
      const f = CreateCylinder(
        `flame${i}`,
        { diameterTop: 0, diameterBottom: 2, height: 1, tessellation: 12 },
        this.scene,
      );
      f.rotation.x = -Math.PI / 2;
      f.position.y = -0.5;
      f.bakeCurrentTransformIntoVertices();
      f.material = this.flameMat;
      f.parent = this.shipRoot;
      f.position.set(x, y, z);
      f.scaling.set(r, r, r * 3);
      return f;
    });
    this.ship = model;
  }

  setSector(level: number) {
    const sector = sectorFor(level);
    if (sector === this.sector) return;
    this.sector = sector;
    const sky = Color3.FromHexString(sector.sky);
    this.scene.clearColor = new Color4(sky.r, sky.g, sky.b, 1);
    this.enemyShotMat.emissiveColor = brighten(sector.shot);
    for (const b of this.enemies.values())
      for (const m of b.meshes) {
        this.glowColors.delete(m);
        m.dispose();
      }
    this.enemies.clear();
    for (const kind of ENEMY_KINDS) {
      const model = buildEnemy(this.scene, kind, sector);
      model.body.material = this.bodyMat;
      const meshes = [model.body];
      if (model.glow) {
        model.glow.material = this.glowMat;
        this.glowColors.set(model.glow, color4(sector.enemy.glow));
        meshes.push(model.glow);
      }
      this.enemies.set(kind, this.batch(meshes, kind === 'boss' ? 2 : MAX_ENEMIES, true));
    }
    paintNebula(this.nebulaTex, sector, level);
    paintPlanet(this.planetTex, sector, level);
  }

  /** Fits the flight camera so the whole field shows on any screen shape. */
  fit(halfW: number) {
    this.halfW = halfW;
    const aspect = this.engine.getRenderWidth() / Math.max(1, this.engine.getRenderHeight());
    const fov = this.camera.fov;
    const tanV = Math.tan(fov / 2);
    const tanH = tanV * aspect;
    const pitch = aspect < 1 ? 0.98 : 0.86;
    const dir = new Vector3(0, Math.sin(pitch), -Math.cos(pitch));
    let best: { d: number; zt: number } | null = null;
    for (let zt = 4; zt <= 26; zt += 0.5) {
      let lo = 5;
      let hi = 400;
      for (let it = 0; it < 30; it++) {
        const d = (lo + hi) / 2;
        if (fits(d, zt)) hi = d;
        else lo = d;
      }
      if (!best || hi < best.d) best = { d: hi, zt };
    }
    function fits(d: number, zt: number) {
      const c = new Vector3(0, dir.y * d, zt + dir.z * d);
      const f = new Vector3(0, -dir.y, -dir.z);
      const r = new Vector3(1, 0, 0);
      const u = Vector3.Cross(f, r).normalize();
      const ndc = (x: number, z: number) => {
        const v = new Vector3(x, 0, z).subtract(c);
        const depth = Vector3.Dot(v, f);
        return [Vector3.Dot(v, r) / (depth * tanH), Vector3.Dot(v, u) / (depth * tanV)] as const;
      };
      const [nearX, nearY] = ndc(halfW + 0.6, FIELD.minZ - 1.8);
      // Keep the top of the screen clear for the HUD while enemies fly in.
      const [, farY] = ndc(0, 42);
      return Math.abs(nearX) <= 1 && nearY >= -0.94 && farY <= 0.8 && Math.abs(nearY) <= 1;
    }
    const { d, zt } = best!;
    this.flightCam.target.set(0, 0, zt);
    this.flightCam.pos.set(0, dir.y * d, zt + dir.z * d);
  }

  /** The point on the play field under a screen position (CSS pixels), if any. */
  toField(x: number, y: number): { x: number; z: number } | null {
    const ray = this.scene.createPickingRay(x, y, null, this.camera);
    if (Math.abs(ray.direction.y) < 1e-4) return null;
    const t = -ray.origin.y / ray.direction.y;
    if (t <= 0) return null;
    return { x: ray.origin.x + ray.direction.x * t, z: ray.origin.z + ray.direction.z * t };
  }

  set glow(on: boolean) {
    this.glowLayer.isEnabled = on;
  }

  // ── Frame ──────────────────────────────────────────────────────────────────

  render(sim: Nova | null, view: View, dt: number, time: number, layout: 'wide' | 'tall') {
    const flying = view === 'flight' && sim !== null;
    this.updateCamera(sim, view, layout);
    this.updateBackdrop(dt, flying ? 1 : 0.35);
    if (flying) {
      this.drawShip(sim, dt, time);
      this.drawEnemies(sim);
      this.drawShots(sim);
      this.drawPickups(sim, time);
      for (const b of sim.blasts) this.burst(b);
      sim.blasts.length = 0;
    } else {
      this.hangarSpin += dt * 0.45;
      this.shipRoot.position.set(0, 0, 0);
      this.shipRoot.rotation.set(0.12, this.hangarSpin + 2.4, Math.sin(time * 0.8) * 0.08);
      this.shipRoot.setEnabled(true);
      this.bubble.isVisible = false;
      this.flicker(time, 0.7);
      for (const b of [
        ...this.enemies.values(),
        ...this.shots.values(),
        this.enemyShot,
        ...this.pickups.values(),
      ])
        this.show(b, 0);
    }
    this.updateParticles(dt);
    this.scene.render();
  }

  private updateCamera(sim: Nova | null, view: View, layout: 'wide' | 'tall') {
    const cam = this.camera;
    if (view === 'flight') {
      const shake = sim ? Math.min(1, sim.shake) * 0.9 : 0;
      const p = this.flightCam.pos;
      const sx = shake ? (Math.random() - 0.5) * shake : 0;
      const sz = shake ? (Math.random() - 0.5) * shake : 0;
      // Lean the camera a touch toward the ship for a sense of motion.
      const lean = sim ? (sim.player.x / Math.max(1, this.halfW)) * 1.2 : 0;
      cam.position.set(p.x + lean + sx, p.y, p.z + sz);
      cam.setTarget(new Vector3(this.flightCam.target.x + lean * 0.6, 0, this.flightCam.target.z));
    } else {
      // Look at the ship from the front quarter, nudged so the hangar panel doesn't cover it.
      const eye = new Vector3(4.6, 3.4, 7.6).scale(layout === 'tall' ? 1.35 : 1);
      const fwd = eye.scale(-1).normalize();
      const right = Vector3.Cross(Vector3.Up(), fwd).normalize();
      const up = Vector3.Cross(fwd, right).normalize();
      const offset = layout === 'wide' ? right.scale(2.8) : up.scale(-2.6);
      cam.position.copyFrom(eye.add(offset));
      cam.setTarget(offset);
    }
  }

  private updateBackdrop(dt: number, speed: number) {
    const s = this.stars;
    const d = this.starData;
    for (let i = 0; i < STARS; i++) {
      let z = d[i * 4 + 2]! - dt * speed * (40 + 70 * d[i * 4 + 3]!);
      if (z < -50) {
        z += 190;
        d[i * 4] = this.rnd(-90, 90);
      }
      d[i * 4 + 2] = z;
      const len = 0.3 + speed * 0.9 * d[i * 4 + 3]!;
      setMatrix(s.matrices, i, d[i * 4]!, d[i * 4 + 1]!, z, 0, 1, 1, len);
    }
    this.show(s, STARS);

    const r = this.rocks;
    const q = this.rockData;
    for (let i = 0; i < ROCKS; i++) {
      q[i * 6 + 2] = q[i * 6 + 2]! - dt * speed * 9;
      q[i * 6 + 4] = q[i * 6 + 4]! + dt * q[i * 6 + 5]!;
      if (q[i * 6 + 2]! < -50) this.resetRock(i, 170);
      const sc = q[i * 6 + 3]!;
      setMatrix(
        r.matrices,
        i,
        q[i * 6]!,
        q[i * 6 + 1]!,
        q[i * 6 + 2]!,
        q[i * 6 + 4]!,
        sc,
        sc * 0.8,
        sc,
        q[i * 6 + 4]! * 0.7,
      );
    }
    this.show(r, ROCKS);

    this.nebulaTex.vOffset = (this.nebulaTex.vOffset + dt * speed * 0.004) % 1;
    this.planetZ -= dt * speed * 2.2;
    if (this.planetZ < -200) this.planetZ = 420;
    this.planet.position.set(this.halfW + 30, -260, this.planetZ);
    this.planet.rotation.y += dt * 0.02;
  }

  private resetRock(i: number, z: number) {
    const side = this.rnd(0, 1) < 0.5 ? -1 : 1;
    this.rockData.set(
      [
        side * this.rnd(this.halfW * 0.5, this.halfW + 34),
        this.rnd(-40, -14),
        z,
        this.rnd(0.8, 3.4),
        this.rnd(0, 6),
        this.rnd(-0.6, 0.6),
      ],
      i * 6,
    );
  }

  private flicker(time: number, power: number) {
    this.flames.forEach((f, i) => {
      const k = 0.85 + Math.sin(time * 40 + i * 1.7) * 0.1 + Math.random() * 0.1;
      const base = f.scaling.x;
      f.scaling.z = base * (2.2 + power * 2.4) * k;
    });
  }

  private drawShip(sim: Nova, dt: number, time: number) {
    const p = sim.player;
    const root = this.shipRoot;
    const alive = sim.state !== 'dead';
    root.setEnabled(alive);
    if (!alive) {
      this.bubble.isVisible = false;
      return;
    }
    root.position.set(p.x, 0, p.z);
    const bank = -Math.max(-1, Math.min(1, p.vx / Math.max(1, sim.lo.speed))) * 0.6;
    root.rotation.z += (bank - root.rotation.z) * Math.min(1, dt * 10);
    root.rotation.x = 0;
    root.rotation.y = 0;
    const phase = sim.ability === 'phase' && p.abilityT > 0;
    const blink = phase
      ? Math.sin(time * 30) > 0
        ? 0.35
        : 0.8
      : p.invuln > 0 && sim.t < 1.5
        ? Math.sin(time * 25) > 0
          ? 0.4
          : 1
        : 1;
    if (this.ship) this.ship.body.visibility = blink;
    const over = sim.ability === 'overdrive' && p.abilityT > 0;
    this.flicker(time, over || phase ? 1.6 : 1);

    // Shield bubble: the Bulwark dome, or a quick flash when the shield takes a hit.
    const bulwark = sim.ability === 'bulwark' && p.abilityT > 0;
    if (bulwark) {
      const r = 4.2 * Math.min(1.5, Math.sqrt(sim.lo.abilityPower));
      this.bubble.isVisible = true;
      this.bubble.scaling.set(r, r * 0.6, r);
      this.bubbleMat.alpha = 0.22 + Math.sin(time * 6) * 0.05;
    } else if (p.hitT < 0.25 && p.shield > 0) {
      this.bubble.isVisible = true;
      this.bubble.scaling.set(2.3, 1.2, 2.6);
      this.bubbleMat.alpha = 0.35 * (1 - p.hitT / 0.25);
    } else {
      this.bubble.isVisible = false;
    }
  }

  private drawEnemies(sim: Nova) {
    const counts = new Map<EnemyKind, number>();
    for (const k of ENEMY_KINDS) counts.set(k, 0);
    const es = sim.enemies;
    for (let i = 0; i < es.n; i++) {
      const e = es.items[i]!;
      if (!e.alive) continue;
      const b = this.enemies.get(e.kind)!;
      const n = counts.get(e.kind)!;
      if (n * 16 >= b.matrices.length) continue;
      let yaw = 0;
      let roll = 0;
      if (e.kind === 'spinner' || e.kind === 'mine') yaw = e.spin;
      else if (e.pattern === 'dive') yaw = Math.atan2(-e.vx, -e.vz);
      else if (e.pattern === 'sine')
        roll = Math.cos(e.t * 1.3 + e.phase) * Math.min(0.6, e.amp * 0.06);
      else if (e.mode === 'hold') roll = Math.cos(e.t * 0.55 + e.phase) * 0.2;
      const bob = Math.sin(e.t * 2 + e.phase) * 0.25;
      setMatrix(b.matrices, n, e.x, bob, e.z, yaw, 1, 1, 1, 0, roll);
      const f = e.flash > 0 ? 2.6 : 1;
      b.colors!.set([f, f, f, 1], n * 4);
      counts.set(e.kind, n + 1);
    }
    for (const [k, n] of counts) this.show(this.enemies.get(k)!, n);
  }

  private drawShots(sim: Nova) {
    const counts = new Map<ShotKind, number>();
    for (const k of SHOT_KINDS) counts.set(k, 0);
    const ss = sim.shots;
    for (let i = 0; i < ss.n; i++) {
      const s = ss.items[i]!;
      const b = this.shots.get(s.kind)!;
      const n = counts.get(s.kind)!;
      const yaw = Math.atan2(s.vx, s.vz);
      const r = s.kind === 'plasma' ? s.radius : 1;
      setMatrix(b.matrices, n, s.x, 0.1, s.z, yaw, r, r, r);
      counts.set(s.kind, n + 1);
    }
    for (const [k, n] of counts) this.show(this.shots.get(k)!, n);

    const es = sim.enemyShots;
    const b = this.enemyShot;
    for (let i = 0; i < es.n; i++) {
      const s = es.items[i]!;
      const r = s.radius * 1.9;
      setMatrix(b.matrices, i, s.x, 0.2, s.z, 0, r, r, r);
    }
    this.show(b, es.n);
  }

  private drawPickups(sim: Nova, time: number) {
    const counts = new Map<PickupKind, number>();
    for (const k of PICKUP_KINDS) counts.set(k, 0);
    const ks = sim.pickups;
    for (let i = 0; i < ks.n; i++) {
      const k = ks.items[i]!;
      const b = this.pickups.get(k.kind)!;
      const n = counts.get(k.kind)!;
      const s = k.kind === 'coin' ? 0.9 : 1.3;
      setMatrix(b.matrices, n, k.x, 0.5 + Math.sin(time * 4 + i) * 0.2, k.z, time * 3 + i, s, s, s);
      counts.set(k.kind, n + 1);
    }
    for (const [k, n] of counts) this.show(this.pickups.get(k)!, n);
  }

  // ── Particles ──────────────────────────────────────────────────────────────

  private emit(
    x: number,
    y: number,
    z: number,
    speed: number,
    size: number,
    life: number,
    color: Color3,
    grow = -0.6,
  ) {
    if (this.particles.length >= MAX_PARTICLES) return;
    const a = this.rnd(0, Math.PI * 2);
    const u = this.rnd(-0.5, 1);
    const s = Math.sqrt(1 - u * u);
    const v = speed * this.rnd(0.3, 1);
    this.particles.push({
      x,
      y,
      z,
      vx: Math.cos(a) * s * v,
      vy: u * v * 0.6,
      vz: Math.sin(a) * s * v,
      age: 0,
      life: life * this.rnd(0.6, 1.2),
      size: size * this.rnd(0.7, 1.3),
      grow,
      r: color.r,
      g: color.g,
      b: color.b,
    });
  }

  private burst(b: Blast) {
    const fire = new Color3(1, 0.55, 0.15);
    const hot = new Color3(1, 0.9, 0.6);
    const accent = Color3.FromHexString(this.sector?.enemy.glow ?? '#ff5a3d');
    switch (b.kind) {
      case 'hit':
        for (let i = 0; i < 2; i++) this.emit(b.x, 0.2, b.z, 9, 0.7, 0.18, hot);
        break;
      case 'explode': {
        const n = Math.min(70, 10 + b.size * 9);
        this.emit(b.x, 0.5, b.z, 0, b.size * 3.2, 0.25, new Color3(1, 0.95, 0.8), 1.5);
        for (let i = 0; i < n; i++)
          this.emit(b.x, 0.3, b.z, b.size * 7, b.size * 0.9 + 0.5, 0.75, i % 3 ? fire : hot);
        for (let i = 0; i < n / 3; i++)
          this.emit(b.x, 0.3, b.z, b.size * 12, 0.45, 0.5, accent, -0.9);
        break;
      }
      case 'player': {
        this.emit(b.x, 0.5, b.z, 0, 16, 0.4, new Color3(1, 1, 0.9), 1.5);
        for (let i = 0; i < 140; i++)
          this.emit(b.x, 0.3, b.z, 26, 1.6, 1.2, i % 2 ? fire : new Color3(0.5, 0.8, 1));
        break;
      }
      case 'nova': {
        const c = new Color3(1, 0.75, 0.3);
        for (let i = 0; i < 160; i++) {
          if (this.particles.length >= MAX_PARTICLES) break;
          const a = (i / 160) * Math.PI * 2;
          this.particles.push({
            x: b.x,
            y: 0.3,
            z: b.z,
            vx: Math.cos(a) * 55,
            vy: 0,
            vz: Math.sin(a) * 55,
            age: 0,
            life: 0.9,
            size: 3,
            grow: 0.5,
            r: c.r,
            g: c.g,
            b: c.b,
          });
        }
        this.emit(b.x, 0.5, b.z, 0, 30, 0.45, new Color3(1, 0.9, 0.7), 1.2);
        break;
      }
      case 'pickup':
        for (let i = 0; i < 14; i++)
          this.emit(b.x, 0.5, b.z, 10, 0.8, 0.45, new Color3(0.5, 1, 0.8));
        break;
    }
  }

  private updateParticles(dt: number) {
    const ps = this.particles;
    const cam = this.camera;
    cam.getDirectionToRef(Vector3.Right(), this.right);
    cam.getDirectionToRef(Vector3.Up(), this.up);
    cam.getDirectionToRef(Vector3.Forward(), this.fwd);
    const m = this.particleMatrices;
    const c = this.particleColors;
    let n = 0;
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i]!;
      p.age += dt;
      if (p.age >= p.life) {
        ps[i] = ps[ps.length - 1]!;
        ps.pop();
        continue;
      }
      const drag = Math.max(0, 1 - dt * 2.8);
      p.vx *= drag;
      p.vy *= drag;
      p.vz *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const t = p.age / p.life;
      const size = Math.max(0.01, p.size * (1 + p.grow * t));
      const fade = (1 - t) * (1 - t) * 1.6;
      const o = n * 16;
      const { right: r, up: u, fwd: f } = this;
      m[o] = r.x * size;
      m[o + 1] = r.y * size;
      m[o + 2] = r.z * size;
      m[o + 3] = 0;
      m[o + 4] = u.x * size;
      m[o + 5] = u.y * size;
      m[o + 6] = u.z * size;
      m[o + 7] = 0;
      m[o + 8] = f.x;
      m[o + 9] = f.y;
      m[o + 10] = f.z;
      m[o + 11] = 0;
      m[o + 12] = p.x;
      m[o + 13] = p.y;
      m[o + 14] = p.z;
      m[o + 15] = 1;
      c[n * 4] = p.r * fade;
      c[n * 4 + 1] = p.g * fade;
      c[n * 4 + 2] = p.b * fade;
      c[n * 4 + 3] = 1;
      n++;
    }
    const mesh = this.particleMesh;
    mesh.isVisible = n > 0;
    mesh.thinInstanceCount = n;
    if (n > 0) {
      mesh.thinInstanceBufferUpdated('matrix');
      mesh.thinInstanceBufferUpdated('color');
    }
  }

  /** Drops every live effect, for a fresh flight. */
  clearEffects() {
    this.particles.length = 0;
  }
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function unlit(name: string, scene: Scene, color: Color3): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.disableLighting = true;
  m.emissiveColor = color;
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  return m;
}

function brighten(hex: string): Color3 {
  const c = Color3.FromHexString(hex);
  return new Color3(
    Math.min(1, c.r * 1.1 + 0.15),
    Math.min(1, c.g * 1.1 + 0.15),
    Math.min(1, c.b * 1.1 + 0.15),
  );
}

function color4(hex: string): Color4 {
  const c = Color3.FromHexString(hex);
  return new Color4(c.r, c.g, c.b, 1);
}

/**
 * Writes a transform into a thin-instance buffer: scale, then yaw about y, roll about z and
 * pitch about x (small angles only, applied after yaw), then translate.
 */
function setMatrix(
  out: Float32Array,
  i: number,
  x: number,
  y: number,
  z: number,
  yaw: number,
  sx: number,
  sy: number,
  sz: number,
  pitch = 0,
  roll = 0,
) {
  const cy = Math.cos(yaw);
  const syw = Math.sin(yaw);
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  // Row vectors (Babylon convention): local axes after roll, then pitch, then yaw.
  // Roll about z.
  let rx = [cr, sr, 0];
  let ux = [-sr, cr, 0];
  let fx = [0, 0, 1];
  // Pitch about x.
  const pitchRow = (v: number[]) => [v[0]!, v[1]! * cp - v[2]! * sp, v[1]! * sp + v[2]! * cp];
  rx = pitchRow(rx);
  ux = pitchRow(ux);
  fx = pitchRow(fx);
  // Yaw about y.
  const yawRow = (v: number[]) => [v[0]! * cy + v[2]! * syw, v[1]!, -v[0]! * syw + v[2]! * cy];
  rx = yawRow(rx);
  ux = yawRow(ux);
  fx = yawRow(fx);
  const o = i * 16;
  out[o] = rx[0]! * sx;
  out[o + 1] = rx[1]! * sx;
  out[o + 2] = rx[2]! * sx;
  out[o + 3] = 0;
  out[o + 4] = ux[0]! * sy;
  out[o + 5] = ux[1]! * sy;
  out[o + 6] = ux[2]! * sy;
  out[o + 7] = 0;
  out[o + 8] = fx[0]! * sz;
  out[o + 9] = fx[1]! * sz;
  out[o + 10] = fx[2]! * sz;
  out[o + 11] = 0;
  out[o + 12] = x;
  out[o + 13] = y;
  out[o + 14] = z;
  out[o + 15] = 1;
}

function shotMesh(kind: ShotKind, scene: Scene): Mesh {
  switch (kind) {
    case 'blaster':
      return CreateSphere(
        'shot',
        { diameterX: 0.32, diameterY: 0.32, diameterZ: 1.7, segments: 6 },
        scene,
      );
    case 'spread':
      return CreateSphere(
        'shot',
        { diameterX: 0.42, diameterY: 0.42, diameterZ: 1.1, segments: 6 },
        scene,
      );
    case 'laser':
      return CreateBox('shot', { width: 0.16, height: 0.16, depth: 3.4 }, scene);
    case 'missile':
      return CreateSphere(
        'shot',
        { diameterX: 0.36, diameterY: 0.36, diameterZ: 1.3, segments: 6 },
        scene,
      );
    case 'plasma':
      return CreateIcoSphere('shot', { radius: 1, subdivisions: 2 }, scene);
    case 'swarm':
      return CreateSphere(
        'shot',
        { diameterX: 0.3, diameterY: 0.3, diameterZ: 1.0, segments: 6 },
        scene,
      );
  }
}

function pickupMesh(kind: PickupKind, scene: Scene): Mesh {
  switch (kind) {
    case 'coin': {
      const m = CreateCylinder('coin', { diameter: 1, height: 0.16, tessellation: 20 }, scene);
      m.rotation.x = Math.PI / 2;
      m.bakeCurrentTransformIntoVertices();
      const mat = new StandardMaterial('coin', scene);
      mat.diffuseColor = new Color3(1, 0.78, 0.2);
      mat.emissiveColor = new Color3(0.55, 0.38, 0.05);
      mat.specularColor = new Color3(1, 0.95, 0.7);
      mat.specularPower = 24;
      m.material = mat;
      return m;
    }
    case 'power': {
      const m = CreatePolyhedron('power', { type: 1, size: 0.6 }, scene);
      m.material = unlit('power', scene, new Color3(1, 0.35, 0.85));
      return m;
    }
    case 'heal': {
      const a = CreateBox('h1', { width: 0.9, height: 0.3, depth: 0.3 }, scene);
      const b = CreateBox('h2', { width: 0.3, height: 0.3, depth: 0.9 }, scene);
      const m = Mesh.MergeMeshes([a, b], true)!;
      m.material = unlit('heal', scene, new Color3(0.35, 1, 0.5));
      return m;
    }
    case 'shield': {
      const a = CreateTorus('s1', { diameter: 0.9, thickness: 0.16, tessellation: 20 }, scene);
      const b = CreateSphere('s2', { diameter: 0.45, segments: 8 }, scene);
      const m = Mesh.MergeMeshes([a, b], true)!;
      m.material = unlit('shield', scene, new Color3(0.35, 0.85, 1));
      return m;
    }
  }
}

function rockMesh(scene: Scene): Mesh {
  const m = CreateIcoSphere(
    'rock',
    { radius: 1, subdivisions: 2, flat: true, updatable: true },
    scene,
  );
  const pos = m.getVerticesData(VertexBuffer.PositionKind)!;
  // Dent the sphere by position so shared corners move together.
  for (let i = 0; i < pos.length; i += 3) {
    const n = Math.sin(pos[i]! * 4.1) * Math.cos(pos[i + 1]! * 3.7) * Math.sin(pos[i + 2]! * 5.3);
    const k = 1 + n * 0.28;
    pos[i] = pos[i]! * k;
    pos[i + 1] = pos[i + 1]! * k * 0.85;
    pos[i + 2] = pos[i + 2]! * k;
  }
  m.updateVerticesData(VertexBuffer.PositionKind, pos);
  const n = m.getTotalVertices();
  const colors = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const g = 0.32 + ((i * 7) % 5) * 0.03;
    colors.set([g * 1.05, g * 0.95, g * 0.88, 1], i * 4);
  }
  m.setVerticesData(VertexBuffer.ColorKind, colors);
  m.createNormals(false);
  return m;
}

function paintNebula(tex: DynamicTexture, sector: Sector, level: number) {
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const S = 512;
  ctx.fillStyle = sector.sky;
  ctx.fillRect(0, 0, S, S);
  let seed = level * 9301 + 49297;
  const rnd = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 26; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 40 + rnd() * 150;
    const col = sector.nebula[i % 3]!;
    // Draw wrapped copies so the texture tiles without seams.
    for (const ox of [-S, 0, S])
      for (const oy of [-S, 0, S]) {
        const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        g.addColorStop(0, hexA(col, 0.085));
        g.addColorStop(1, hexA(col, 0));
        ctx.fillStyle = g;
        ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
  }
  ctx.globalCompositeOperation = 'source-over';
  for (let i = 0; i < 700; i++) {
    const a = rnd();
    ctx.fillStyle = `rgba(255,255,255,${0.2 + a * 0.7})`;
    const s = a > 0.97 ? 2 : 1;
    ctx.fillRect(rnd() * S, rnd() * S, s, s);
  }
  tex.update(true);
}

function paintPlanet(tex: DynamicTexture, sector: Sector, level: number) {
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const W = 512;
  const H = 256;
  const [a, b, c] = sector.nebula;
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, a);
  grad.addColorStop(0.5, c);
  grad.addColorStop(1, b);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  let seed = level * 7919 + 17;
  const rnd = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  for (let i = 0; i < 26; i++) {
    const y = rnd() * H;
    const h = 4 + rnd() * 20;
    ctx.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '0,0,0'},${0.06 + rnd() * 0.14})`;
    ctx.fillRect(0, y, W, h);
  }
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.ellipse(rnd() * W, rnd() * H, 20 + rnd() * 30, 8 + rnd() * 10, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  tex.update(true);
}

function hexA(hex: string, a: number) {
  const c = Color3.FromHexString(hex);
  return `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${a})`;
}
