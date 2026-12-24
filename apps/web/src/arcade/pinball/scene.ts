import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateLathe } from '@babylonjs/core/Meshes/Builders/latheBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { CreateRibbon } from '@babylonjs/core/Meshes/Builders/ribbonBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Scene } from '@babylonjs/core/scene';
import {
  ATLAS,
  LAMPS,
  paintApron,
  paintCap,
  paintChrome,
  paintLamps,
  paintPlayfield,
  SKY,
} from './art';
import type { Pinball, PinballEvent } from './sim';
import {
  ARCH,
  BALL_R,
  BUMPER_R,
  BUMPERS,
  CHARGES,
  DROPS,
  EYE,
  FLIPPER,
  GATE,
  HEIGHT,
  LANE_WALLS,
  LANE_X,
  LEFT,
  PIVOTS,
  PLUNGER,
  RAIL_R,
  RAILS,
  RIGHT,
  SLINGS,
  SPINNER,
  WIDTH,
  type Point,
} from './table';

/** Table units per world unit. */
const S = 50;
const X = (x: number) => (x - WIDTH / 2) / S;
const Z = (y: number) => (HEIGHT / 2 - y) / S;
const at = (p: Point, y = 0) => new Vector3(X(p.x), y, Z(p.y));
const hex = (c: string) => Color3.FromHexString(c);

/** Lime for solid parts: the lights on top of it make it as bright as the painted lime. */
const DEEP_LIME = '#a4d410';

/** Frames drawn after the last change, so the final state is certainly on screen. */
const SETTLE_FRAMES = 3;

/** A solid standing on the table: a convex outline (table units) from height `y0` to `y1`. */
function prism(name: string, outline: readonly Point[], y0: number, y1: number, scene: Scene) {
  let area = 0;
  outline.forEach((p, i) => {
    const q = outline[(i + 1) % outline.length]!;
    area += p.x * q.y - q.x * p.y;
  });
  const pts = area < 0 ? [...outline].reverse() : [...outline];
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const add = (p: Point, y: number, n: [number, number, number]) => {
    positions.push(X(p.x), y, Z(p.y));
    normals.push(...n);
    return positions.length / 3 - 1;
  };
  const top = pts.map((p) => add(p, y1, [0, 1, 0]));
  for (let i = 1; i < top.length - 1; i++) indices.push(top[0]!, top[i + 1]!, top[i]!);
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length]!;
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const n: [number, number, number] = [(q.y - p.y) / len, 0, (q.x - p.x) / len];
    const a = add(p, y0, n);
    const b = add(q, y0, n);
    const c = add(q, y1, n);
    const d = add(p, y1, n);
    indices.push(a, c, b, a, d, c);
  });
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.indices = indices;
  data.applyToMesh(mesh);
  return mesh;
}

/** Outline of a line that is `ra` thick at `a` and `rb` at `b`, with round ends. */
function capsule(a: Point, b: Point, ra: number, rb = ra, n = 8): Point[] {
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const out: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const t = angle + Math.PI / 2 + (i / n) * Math.PI;
    out.push({ x: a.x + Math.cos(t) * ra, y: a.y + Math.sin(t) * ra });
  }
  for (let i = 0; i <= n; i++) {
    const t = angle - Math.PI / 2 + (i / n) * Math.PI;
    out.push({ x: b.x + Math.cos(t) * rb, y: b.y + Math.sin(t) * rb });
  }
  return out;
}

function merge(name: string, parts: Mesh[], material: Material): Mesh {
  const mesh = parts.length === 1 ? parts[0]! : Mesh.MergeMeshes(parts, true, true)!;
  mesh.name = name;
  mesh.material = material;
  mesh.freezeWorldMatrix();
  return mesh;
}

export class PinballScene {
  readonly scene: Scene;
  private readonly camera: FreeCamera;
  private readonly chrome: StandardMaterial;
  private readonly steel: StandardMaterial;
  private readonly balls: { mesh: Mesh; shadow: Mesh }[] = [];
  private readonly flippers: Mesh[] = [];
  private readonly drops: Mesh[] = [];
  private readonly caps: { mesh: Mesh; mat: StandardMaterial; hit: number }[] = [];
  private readonly slings: { mat: StandardMaterial; hit: number }[] = [];
  private readonly charges: { mat: StandardMaterial; hit: number }[] = [];
  private readonly lamps = new Map<string, { mesh: Mesh; level: number }>();
  private readonly glows: { mesh: Mesh; level: number }[] = [];
  private readonly repaint: (() => void)[] = [];
  private spinner!: Mesh;
  private swirl!: Mesh;
  private plunger!: Mesh;
  private shadowMat!: StandardMaterial;
  private time = 0;
  /** Frames still to draw before the picture can be left alone. */
  private due = SETTLE_FRAMES;

  constructor(engine: Engine) {
    const scene = new Scene(engine);
    this.scene = scene;
    scene.clearColor = new Color4(0.012, 0.016, 0.04, 1);
    // The table has its own controls; the engine's would swallow mouse clicks meant for them.
    scene.detachControl();
    this.camera = new FreeCamera('cam', new Vector3(0, 20, -20), scene);
    this.camera.fov = 0.42;
    this.camera.minZ = 5;
    this.camera.maxZ = 160;

    const sky = new HemisphericLight('sky', new Vector3(0.1, 1, -0.5), scene);
    sky.intensity = 0.55;
    sky.groundColor = new Color3(0.16, 0.18, 0.4);
    const sun = new DirectionalLight('sun', new Vector3(0.5, -1, 0.6), scene);
    sun.intensity = 0.5;

    this.chrome = this.mat('chrome', '#10142a', 1);
    this.chrome.specularPower = 90;
    const shine = this.paint('shine', 256, 256, paintChrome);
    shine.coordinatesMode = Texture.SPHERICAL_MODE;
    this.chrome.reflectionTexture = shine;

    // The ball is brighter than anything around it, so the eye never loses it.
    this.steel = this.mat('steel', '#4a5270', 1);
    this.steel.specularPower = 60;
    this.steel.emissiveColor = new Color3(0.2, 0.22, 0.26);
    this.steel.reflectionTexture = shine;

    this.buildField();
    this.buildRails();
    this.buildKickers();
    this.buildTargets();
    this.buildMoving();

    // The site's font may still be loading when a player opens the game from a link.
    void document.fonts?.load(`900 40px 'Outfit Variable'`).then(() => {
      if (scene.isDisposed) return;
      for (const paint of this.repaint) paint();
      this.wake();
    });
  }

  private mat(name: string, color: string, shine = 0.25, glow = 0) {
    const m = new StandardMaterial(name, this.scene);
    m.diffuseColor = hex(color);
    m.specularColor = new Color3(shine, shine, shine);
    m.specularPower = 50;
    m.emissiveColor = hex(color).scale(glow);
    return m;
  }

  private paint(name: string, w: number, h: number, draw: (c: HTMLCanvasElement) => void) {
    const tex = new DynamicTexture(name, { width: w, height: h }, this.scene, true);
    const run = () => {
      draw(tex.getContext().canvas as HTMLCanvasElement);
      tex.update();
    };
    run();
    this.repaint.push(run);
    return tex;
  }

  /** A flat picture lying on the table. `part` picks a piece of it: left, bottom, right, top. */
  private decal(name: string, p: Point, w: number, h: number, y: number, part?: number[]) {
    const mesh = CreatePlane(name, { width: w / S, height: h / S }, this.scene);
    if (part) {
      const [l, b, r, t] = part as [number, number, number, number];
      mesh.setVerticesData(VertexBuffer.UVKind, [l, b, r, b, r, t, l, t]);
    }
    mesh.rotation.x = Math.PI / 2;
    mesh.position = at(p, y);
    return mesh;
  }

  private glowMat(name: string, texture: Texture) {
    const m = new StandardMaterial(name, this.scene);
    m.disableLighting = true;
    m.emissiveTexture = texture;
    m.opacityTexture = texture;
    m.alphaMode = Constants.ALPHA_ADD;
    m.disableDepthWrite = true;
    m.zOffset = -2;
    return m;
  }

  private buildField() {
    const field = this.decal('field', { x: WIDTH / 2, y: HEIGHT / 2 }, WIDTH, HEIGHT, 0);
    const m = this.mat('field', '#ffffff', 0.22);
    m.diffuseTexture = this.paint('field', 1024, 2048, paintPlayfield);
    (m.diffuseTexture as Texture).anisotropicFilteringLevel = 8;
    m.emissiveTexture = m.diffuseTexture;
    m.emissiveColor = Color3.Black();
    m.specularPower = 26;
    field.material = m;
    field.freezeWorldMatrix();

    // Lights in the playfield, all from one sheet.
    const atlas = this.paint('lamps', ATLAS.size, ATLAS.size, paintLamps);
    atlas.hasAlpha = true;
    const lit = new StandardMaterial('lamps', this.scene);
    lit.disableLighting = true;
    lit.emissiveTexture = atlas;
    lit.opacityTexture = atlas;
    lit.zOffset = -1;
    lit.disableDepthWrite = true;
    LAMPS.forEach((lamp, i) => {
      const k = ATLAS.cell / ATLAS.size;
      const col = i % ATLAS.cols;
      const row = Math.floor(i / ATLAS.cols);
      const uv = [col * k, 1 - (row + 1) * k, (col + 1) * k, 1 - row * k];
      const mesh = this.decal(lamp.id, lamp, lamp.w, lamp.h, 0.012, uv);
      mesh.material = lit;
      mesh.visibility = 0;
      mesh.isVisible = false;
      this.lamps.set(lamp.id, { mesh, level: 0 });
    });

    // The cabinet around it.
    const wood = this.mat('cabinet', '#141a3c', 0.35, 0.12);
    const box = (x0: number, y0: number, x1: number, y1: number, h: number) =>
      prism(
        'box',
        [
          { x: x0, y: y0 },
          { x: x1, y: y0 },
          { x: x1, y: y1 },
          { x: x0, y: y1 },
        ],
        -0.7,
        h,
        this.scene,
      );
    merge(
      'cabinet',
      [
        box(-14, -14, 0, 1014, 1.1),
        box(500, -14, 514, 1014, 1.1),
        box(0, -14, 500, 0, 1.1),
        box(0, 1000, 500, 1014, 0.9),
      ],
      wood,
    );
    // A lit edge along the cabinet.
    const edge = this.mat('edge', DEEP_LIME, 0.1, 0.5);
    merge(
      'edge',
      [box(-9, -5, -5, 1009, 1.13), box(505, -5, 509, 1009, 1.13), box(-9, -9, 509, -5, 1.13)],
      edge,
    );

    // Corners outside the arch.
    const inner: Vector3[] = [];
    const outer: Vector3[] = [];
    for (let i = 0; i <= 48; i++) {
      const a = Math.PI + (i / 48) * Math.PI;
      const c = Math.cos(a);
      const s = Math.sin(a);
      inner.push(at({ x: ARCH.x + c * ARCH.r, y: ARCH.y + s * ARCH.r }, 0.86));
      const k = 250 / Math.max(Math.abs(c), Math.abs(s));
      outer.push(at({ x: ARCH.x + c * k, y: ARCH.y + s * k }, 0.86));
    }
    const corners = CreateRibbon(
      'corners',
      { pathArray: [inner, outer], sideOrientation: Mesh.DOUBLESIDE },
      this.scene,
    );
    corners.material = this.mat('corners', '#1b2558', 0.4, 0.2);
    corners.freezeWorldMatrix();
    const face = CreateRibbon(
      'arch',
      {
        pathArray: [inner.map((p) => new Vector3(p.x, 0, p.z)), inner],
        sideOrientation: Mesh.DOUBLESIDE,
      },
      this.scene,
    );
    face.material = this.chrome;
    face.freezeWorldMatrix();

    const apron = this.decal('apron', { x: (LEFT + LANE_X) / 2, y: 969 }, LANE_X - LEFT, 62, 0.62);
    const am = this.mat('apron', '#ffffff', 0.3);
    am.diffuseTexture = this.paint('apron', 1024, 144, paintApron);
    am.emissiveColor = new Color3(0.25, 0.25, 0.25);
    apron.material = am;
    apron.freezeWorldMatrix();
    merge(
      'apron-front',
      [prism('a', capsule({ x: 16, y: 939 }, { x: 448, y: 939 }, 3), 0.1, 0.64, this.scene)],
      edge,
    );
  }

  private buildRails() {
    const { scene } = this;
    const rails: Mesh[] = [];
    const posts: Mesh[] = [];
    const wall = (a: Point, b: Point, h: number, r = RAIL_R) =>
      rails.push(prism('rail', capsule(a, b, r, r, 5), 0, h, scene));
    for (const rail of RAILS)
      rail.slice(1).forEach((b, i) => {
        const a = rail[i]!;
        // The outer walls run along the cabinet: drawn a little outside the line they stop at.
        const outer = a.x === b.x && (a.x === LEFT || a.x === RIGHT);
        if (outer) {
          const shift = a.x === LEFT ? -5 : 5;
          wall({ x: a.x + shift, y: a.y }, { x: b.x + shift, y: b.y }, 0.8, 5);
        } else wall(a, b, 0.5);
      });
    for (const l of LANE_WALLS) wall({ x: l.x, y: l.y0 }, { x: l.x, y: l.y1 }, 0.5);
    // Rubber posts where rails end.
    const ends = [
      ...RAILS.slice(3).flatMap((r) => [r[0]!, r.at(-1)!]),
      ...LANE_WALLS.flatMap((l) => [
        { x: l.x, y: l.y0 },
        { x: l.x, y: l.y1 },
      ]),
      { x: LANE_X, y: 296 },
    ].filter((p) => p.x !== LEFT && !(p.x === LANE_X && p.y > 300));
    for (const p of ends) {
      const post = CreateCylinder(
        'post',
        { height: 0.62, diameter: 0.17, tessellation: 14 },
        scene,
      );
      post.position = at(p, 0.31);
      posts.push(post);
    }
    merge('rails', rails, this.chrome);
    merge('posts', posts, this.mat('posts', DEEP_LIME, 0.2, 0.35));

    const gate = CreateCylinder(
      'gate',
      {
        height: Math.hypot(GATE.b.x - GATE.a.x, GATE.b.y - GATE.a.y) / S,
        diameter: 0.07,
        tessellation: 8,
      },
      scene,
    );
    gate.position = at({ x: (GATE.a.x + GATE.b.x) / 2, y: (GATE.a.y + GATE.b.y) / 2 }, 0.36);
    gate.rotation.z = Math.PI / 2;
    gate.rotation.y = Math.atan2(GATE.b.y - GATE.a.y, GATE.b.x - GATE.a.x);
    gate.material = this.mat('gate', SKY, 0.5, 0.5);
    gate.freezeWorldMatrix();
  }

  private buildKickers() {
    const { scene } = this;
    const dot = this.paint('dot', 128, 128, (c) => {
      const ctx = c.getContext('2d')!;
      const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
      g.addColorStop(0, 'rgba(240,255,200,1)');
      g.addColorStop(0.3, 'rgba(200,244,60,0.55)');
      g.addColorStop(1, 'rgba(200,244,60,0)');
      ctx.clearRect(0, 0, 128, 128);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    });
    dot.hasAlpha = true;
    const glow = this.glowMat('glow', dot);
    const halo = (p: Point, size: number, y: number) => {
      const mesh = this.decal('halo', p, size, size, y);
      mesh.material = glow;
      mesh.visibility = 0;
      mesh.isVisible = false;
      this.glows.push({ mesh, level: 0 });
    };

    const capTex = this.paint('cap', 256, 256, paintCap);
    const skirt = this.mat('skirt', '#dfe6ff', 0.6, 0.12);
    const r = BUMPER_R / S;
    BUMPERS.forEach((p, i) => {
      const body = CreateLathe(
        `bumper${i}`,
        {
          shape: [
            [0, 0],
            [r * 1.02, 0],
            [r * 1.02, 0.1],
            [r * 0.72, 0.18],
            [r * 0.72, 0.5],
            [r * 0.95, 0.6],
          ].map(([x, y]) => new Vector3(x!, y!, 0)),
          tessellation: 36,
          sideOrientation: Mesh.DOUBLESIDE,
        },
        scene,
      );
      body.position = at(p);
      body.material = skirt;
      body.freezeWorldMatrix();
      const ring = CreateTorus(
        `ring${i}`,
        { diameter: r * 1.96, thickness: 0.1, tessellation: 40 },
        scene,
      );
      ring.position = at(p, 0.6);
      ring.material = this.chrome;
      ring.freezeWorldMatrix();
      const cap = this.decal(`cap${i}`, p, BUMPER_R * 1.9, BUMPER_R * 1.9, 0.64);
      const disc = CreateCylinder(
        `cap${i}`,
        { height: 0.06, diameterTop: r * 1.8, diameterBottom: r * 1.96, tessellation: 36 },
        scene,
      );
      cap.dispose();
      disc.position = at(p, 0.63);
      // The cap's picture is upright for the player.
      disc.rotation.y = Math.PI / 2;
      const m = this.mat(`cap${i}`, '#ffffff', 0.4);
      m.diffuseTexture = capTex;
      m.emissiveTexture = capTex;
      m.emissiveColor = Color3.Black();
      disc.material = m;
      this.caps.push({ mesh: disc, mat: m, hit: 0 });
      halo(p, BUMPER_R * 5, 0.05);
    });

    SLINGS.forEach((s, i) => {
      const m = this.mat(`sling${i}`, '#5146d8', 0.5, 0.3);
      merge(`sling${i}`, [prism('s', [s.a, s.b, s.c], 0.12, 0.44, scene)], m);
      this.slings.push({ mat: m, hit: 0 });
      merge(
        `rubber${i}`,
        [
          [s.a, s.b],
          [s.b, s.c],
          [s.c, s.a],
        ].map(([a, b]) =>
          prism('r', capsule(a!, b!, RAIL_R + 0.6, RAIL_R + 0.6, 6), 0.16, 0.5, scene),
        ),
        this.mat(`rubber${i}`, DEEP_LIME, 0.2, 0.35),
      );
      halo({ x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 }, 120, 0.05);
    });
    halo(EYE, 150, 0.03);
  }

  private buildTargets() {
    const { scene } = this;
    const amber = this.mat('drops', '#e08a12', 0.3, 0.3);
    DROPS.forEach((d, i) => {
      const mesh = prism(`drop${i}`, capsule(d.a, d.b, RAIL_R, RAIL_R, 3), 0, 0.62, scene);
      mesh.material = amber;
      this.drops.push(mesh);
    });
    CHARGES.forEach((c, i) => {
      const m = this.mat(`charge${i}`, SKY, 0.4, 0.3);
      merge(`charge${i}`, [prism('c', capsule(c.a, c.b, RAIL_R, RAIL_R, 3), 0.05, 0.6, scene)], m);
      this.charges.push({ mat: m, hit: 0 });
    });

    // Slowly turning clouds inside the eye.
    const swirl = this.paint('swirl', 128, 128, (c) => {
      const ctx = c.getContext('2d')!;
      ctx.clearRect(0, 0, 128, 128);
      ctx.lineCap = 'round';
      for (let k = 0; k < 4; k++) {
        ctx.beginPath();
        for (let t = 0; t <= 1; t += 0.05) {
          const a = (k / 4) * Math.PI * 2 + t * 4;
          const r = 6 + t * 54;
          ctx.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
        }
        ctx.strokeStyle = 'rgba(143,177,255,0.75)';
        ctx.lineWidth = 5;
        ctx.stroke();
      }
    });
    swirl.hasAlpha = true;
    this.swirl = this.decal('swirl', EYE, EYE.r * 2, EYE.r * 2, 0.01);
    this.swirl.material = this.glowMat('swirl', swirl);
  }

  private buildMoving() {
    const { scene } = this;
    const ivory = this.mat('flipper', '#d9e0f6', 0.5, 0.12);
    const rubber = this.mat('flipper-rubber', DEEP_LIME, 0.2, 0.35);
    PIVOTS.forEach((p, side) => {
      // Built around the table's middle, then moved, so it turns about its pivot.
      const o = { x: WIDTH / 2, y: HEIGHT / 2 };
      const tip = { x: o.x + FLIPPER.length * (side === 0 ? 1 : -1), y: o.y };
      const body = prism(
        'f',
        capsule(o, tip, FLIPPER.base - 2, FLIPPER.tip - 2, 12),
        0.1,
        0.56,
        scene,
      );
      body.material = ivory;
      const band = prism('b', capsule(o, tip, FLIPPER.base, FLIPPER.tip, 12), 0.18, 0.44, scene);
      band.material = rubber;
      band.parent = body;
      const hub = CreateCylinder('hub', { height: 0.1, diameter: 0.2, tessellation: 20 }, scene);
      hub.position.y = 0.6;
      hub.material = this.chrome;
      hub.parent = body;
      body.position = at(p);
      this.flippers.push(body);
    });

    this.spinner = prism(
      'spinner',
      [
        { x: WIDTH / 2 - SPINNER.half + 3, y: HEIGHT / 2 - 11 },
        { x: WIDTH / 2 + SPINNER.half - 3, y: HEIGHT / 2 - 11 },
        { x: WIDTH / 2 + SPINNER.half - 3, y: HEIGHT / 2 + 11 },
        { x: WIDTH / 2 - SPINNER.half + 3, y: HEIGHT / 2 + 11 },
      ],
      -0.02,
      0.02,
      scene,
    );
    const plate = this.mat('spinner', '#e08a12', 0.5, 0.3);
    plate.backFaceCulling = false;
    this.spinner.material = plate;
    this.spinner.position = at(SPINNER, 0.42);

    const rod = CreateCylinder('rod', { height: 1.1, diameter: 0.14, tessellation: 14 }, scene);
    const tip = CreateCylinder('tip', { height: 0.14, diameter: 0.42, tessellation: 20 }, scene);
    tip.position.y = 0.55;
    this.plunger = Mesh.MergeMeshes([rod, tip], true, true)!;
    this.plunger.rotation.x = Math.PI / 2;
    this.plunger.material = this.chrome;

    this.shadowMat = new StandardMaterial('shadow', scene);
    this.shadowMat.disableLighting = true;
    const blob = this.paint('blob', 64, 64, (c) => {
      const ctx = c.getContext('2d')!;
      ctx.clearRect(0, 0, 64, 64);
      const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 32);
      g.addColorStop(0, 'rgba(0,0,0,0.75)');
      g.addColorStop(0.5, 'rgba(0,0,0,0.5)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
    });
    blob.hasAlpha = true;
    this.shadowMat.opacityTexture = blob;
    this.shadowMat.diffuseColor = Color3.Black();
    this.shadowMat.specularColor = Color3.Black();
    this.shadowMat.disableDepthWrite = true;
    this.shadowMat.zOffset = -3;
    for (let i = 0; i < 2; i++) this.addBall();
  }

  private addBall() {
    const mesh = CreateSphere('ball', { diameter: (BALL_R * 2) / S, segments: 20 }, this.scene);
    mesh.material = this.steel;
    const shadow = this.decal('shadow', { x: 0, y: 0 }, BALL_R * 3.1, BALL_R * 3.1, 0.015);
    shadow.material = this.shadowMat;
    this.balls.push({ mesh, shadow });
  }

  /** Lights up what was just hit. */
  flash(e: PinballEvent) {
    const glow = (i: number, level = 1) => {
      this.glows[i]!.level = level;
    };
    switch (e.t) {
      case 'bumper':
        this.caps[e.i]!.hit = 1;
        glow(e.i);
        break;
      case 'sling':
        this.slings[e.i]!.hit = 1;
        glow(BUMPERS.length + e.i);
        break;
      case 'charge':
        this.charges[e.i]!.hit = 1;
        break;
      case 'award':
        if (e.name === 'eye' || e.name === 'multiball' || e.name === 'jackpot')
          glow(BUMPERS.length + SLINGS.length, 1.4);
        break;
    }
  }

  /** Moves everything to where the game has it. */
  show(game: Pinball, dt: number) {
    this.time += dt;
    let moving =
      game.phase === 'playing' && game.balls.some((b) => b.where !== 'lane' || b.hold > 0);

    game.flippers.forEach((f, side) => {
      const angle = side === 0 ? f.angle : -f.angle;
      const mesh = this.flippers[side]!;
      if (mesh.rotation.y !== angle) moving = true;
      mesh.rotation.y = angle;
    });

    while (this.balls.length < game.balls.length) this.addBall();
    this.balls.forEach(({ mesh, shadow }, i) => {
      const b = game.balls[i];
      mesh.setEnabled(b !== undefined);
      shadow.setEnabled(b !== undefined && b.where !== 'eye' && b.y < 940);
      if (!b) return;
      const y = BALL_R / S - (b.where === 'eye' ? 0.2 : 0);
      const sink = b.where === 'lane' && b.hold <= 0 ? game.pull * 30 : 0;
      mesh.position.set(X(b.x), y, Z(b.y + sink));
      shadow.position.set(X(b.x + 5), 0.015, Z(b.y + 7 + sink));
    });

    const z = Z(PLUNGER.y + BALL_R + 4 + game.pull * 30) - 0.55;
    if (this.plunger.position.z !== z) moving = true;
    this.plunger.position.set(X(PLUNGER.x), BALL_R / S, z);

    const turned = -game.spin * Math.PI;
    if (this.spinner.rotation.x !== turned) moving = true;
    this.spinner.rotation.x = turned;
    if (moving) this.swirl.rotation.y = this.time * 1.4;

    this.drops.forEach((mesh, i) => {
      const goal = game.drops[i] ? 0 : -0.64;
      const y = mesh.position.y + (goal - mesh.position.y) * Math.min(1, dt * 22);
      if (Math.abs(goal - y) > 0.002) moving = true;
      mesh.position.y = Math.abs(goal - y) > 0.002 ? y : goal;
    });

    // Blinking lights point at what is worth the most.
    const blink = moving ? 0.55 + 0.45 * Math.sin(this.time * 9) : 1;
    const goal = (id: string): number => {
      const n = Number(id.at(-1));
      if (id.startsWith('lane')) return game.lanes[n] ? 1 : 0;
      if (id.startsWith('drop')) return game.drops[n] ? 0 : 1;
      if (id.startsWith('charge')) return game.charges[n] ? 1 : 0;
      if (id.startsWith('orbit')) return game.multiball ? blink : 0;
      if (id === 'eye') return game.eyeLit || game.multiball ? blink : 0;
      if (id === 'saver') return game.saver > 0 ? (game.saver < 3 ? blink : 1) : 0;
      return game.multiplier >= n ? 1 : 0;
    };
    for (const [id, lamp] of this.lamps) {
      const to = goal(id);
      if (Math.abs(to - lamp.level) > 0.01) moving = true;
      lamp.level += (to - lamp.level) * Math.min(1, dt * 14);
      if (Math.abs(to - lamp.level) < 0.01) lamp.level = to;
      lamp.mesh.isVisible = lamp.level > 0;
      lamp.mesh.visibility = lamp.level;
    }

    const fade = (v: number, rate: number) => (v > 0.01 ? v * Math.exp(-dt * rate) : 0);
    for (const g of this.glows) {
      if (g.level > 0) moving = true;
      g.level = fade(g.level, 7);
      g.mesh.isVisible = g.level > 0;
      g.mesh.visibility = Math.min(1, g.level);
    }
    this.caps.forEach((c) => {
      if (c.hit > 0) moving = true;
      c.hit = fade(c.hit, 9);
      const lit = 0.05 + (game.charge - 1) * 0.16 + c.hit * 0.6;
      c.mat.emissiveColor.set(lit, lit, lit);
      c.mesh.position.y = 0.63 - c.hit * 0.08;
    });
    for (const s of this.slings) {
      if (s.hit > 0) moving = true;
      s.hit = fade(s.hit, 9);
      const k = 0.3 + s.hit * 0.7;
      s.mat.emissiveColor.set(0.32 * k, 0.27 * k + s.hit * 0.3, 0.85 * k);
    }
    this.charges.forEach((c, i) => {
      if (c.hit > 0) moving = true;
      c.hit = fade(c.hit, 8);
      const k = (game.charges[i] ? 0.75 : 0.25) + c.hit * 0.5;
      c.mat.emissiveColor.set(0.44 * k, 0.83 * k, k);
    });
    if (moving) this.wake();
  }

  /** Something visible changed. */
  readonly wake = () => {
    this.due = SETTLE_FRAMES;
  };

  /** Draws a frame if there is anything new to see. */
  draw() {
    // Until its shaders are compiled, part of the scene is missing from the picture.
    if (this.due === 1 && !this.scene.isReady()) this.wake();
    if (this.due === 0) return;
    this.due--;
    this.scene.render();
  }

  /** Places the camera so the whole table just fits. Tall screens look more from above. */
  fit(aspect: number) {
    this.wake();
    const tilt = aspect < 0.62 ? 1.2 : aspect < 0.9 ? 1.02 : 0.88;
    const sin = Math.sin(tilt);
    const cos = Math.cos(tilt);
    const tan = Math.tan(this.camera.fov / 2);
    const corners = [
      [-14, -14, 1.13],
      [514, -14, 1.13],
      [-14, 1014, 1.1],
      [514, 1014, 1.1],
      [-14, 1014, -0.7],
      [514, 1014, -0.7],
    ].map(([x, y, h]) => at({ x: x!, y: y! }, h));
    /** How far the corners reach towards the screen's edges, from this distance and target. */
    const reach = (d: number, target: number) => {
      let side = 0;
      let top = -Infinity;
      let bottom = Infinity;
      for (const p of corners) {
        const y = p.y - d * sin;
        const z = p.z - target + d * cos;
        const depth = -y * sin + z * cos;
        const up = (y * cos + z * sin) / (depth * tan);
        side = Math.max(side, Math.abs(p.x) / (depth * tan * aspect));
        top = Math.max(top, up);
        bottom = Math.min(bottom, up);
      }
      return { side, top, bottom };
    };
    const middle = (d: number) => {
      let lo = -8;
      let hi = 8;
      for (let i = 0; i < 24; i++) {
        const t = (lo + hi) / 2;
        const { top, bottom } = reach(d, t);
        if (top + bottom > 0) lo = t;
        else hi = t;
      }
      return (lo + hi) / 2;
    };
    let near = 16;
    let far = 130;
    for (let i = 0; i < 24; i++) {
      const d = (near + far) / 2;
      const r = reach(d, middle(d));
      if (Math.max(r.side, r.top) > 0.99) near = d;
      else far = d;
    }
    const target = middle(far);
    this.camera.position.set(0, far * sin, target - far * cos);
    this.camera.setTarget(new Vector3(0, 0, target));
  }

  dispose() {
    this.scene.dispose();
  }
}
