import '@babylonjs/core/Culling/ray';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreateLathe } from '@babylonjs/core/Meshes/Builders/latheBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import {
  BISHOP,
  BROKEN,
  KING,
  KNIGHT,
  PAWN,
  QUEEN,
  ROOK,
  sideOf,
  type Color,
  type Move,
} from '@frontier/shared/chess';
import { doubleTaps, listenForTaps } from './taps';

const TOP = 0.2; // Height of the squares' surface.

/** World position of a square's centre (white sits on the -z side). */
function at(sq: number, y = TOP): Vector3 {
  return new Vector3((sq & 7) - 3.5, y, (sq >> 3) - 3.5);
}

function hex(c: string) {
  return Color3.FromHexString(c);
}

/** Lathe outline: radius/height pairs from the bottom up. */
type Outline = [number, number][];

const BASE: Outline = [
  [0, 0],
  [0.36, 0],
  [0.37, 0.05],
  [0.34, 0.09],
  [0.3, 0.12],
  [0.31, 0.15],
];

function arc(cx: number, cy: number, r: number, from: number, to: number, n = 8): Outline {
  const out: Outline = [];
  for (let i = 0; i <= n; i++) {
    const a = from + ((to - from) * i) / n;
    out.push([Math.max(0, cx + Math.cos(a) * r), cy + Math.sin(a) * r]);
  }
  return out;
}

const OUTLINES: Record<number, Outline> = {
  [PAWN]: [
    ...BASE,
    [0.22, 0.2],
    [0.13, 0.32],
    [0.1, 0.44],
    [0.18, 0.47],
    [0.11, 0.51],
    ...arc(0, 0.62, 0.15, -Math.PI / 2 + 0.6, Math.PI / 2),
  ],
  [BISHOP]: [
    ...BASE,
    [0.24, 0.2],
    [0.14, 0.36],
    [0.11, 0.62],
    [0.21, 0.66],
    [0.12, 0.7],
    [0.15, 0.76],
    [0.17, 0.86],
    [0.13, 0.96],
    [0.05, 1.02],
    ...arc(0, 1.07, 0.05, -Math.PI / 2 + 0.3, Math.PI / 2),
  ],
  [ROOK]: [
    ...BASE,
    [0.26, 0.2],
    [0.2, 0.3],
    [0.18, 0.6],
    [0.26, 0.66],
    [0.27, 0.86],
    [0.2, 0.86],
    [0.2, 0.8],
    [0, 0.8],
  ],
  [QUEEN]: [
    ...BASE,
    [0.26, 0.2],
    [0.14, 0.4],
    [0.11, 0.8],
    [0.23, 0.86],
    [0.13, 0.9],
    [0.18, 1.04],
    [0.24, 1.12],
    [0.16, 1.13],
    [0.08, 1.18],
    ...arc(0, 1.24, 0.06, -Math.PI / 2 + 0.3, Math.PI / 2),
  ],
  [KING]: [
    ...BASE,
    [0.26, 0.2],
    [0.15, 0.42],
    [0.12, 0.84],
    [0.24, 0.9],
    [0.14, 0.94],
    [0.2, 1.1],
    [0.21, 1.16],
    [0.1, 1.2],
    [0, 1.2],
  ],
  [KNIGHT]: [...BASE, [0.26, 0.2], [0.24, 0.3], [0.2, 0.34], [0, 0.34]],
};

function lathe(name: string, outline: Outline, scene: Scene): Mesh {
  return CreateLathe(
    name,
    {
      shape: outline.map(([x, y]) => new Vector3(x, y, 0)),
      tessellation: 40,
      sideOrientation: Mesh.DOUBLESIDE,
    },
    scene,
  );
}

/** One piece model (not yet coloured), standing on y = 0 and facing +z. */
function buildPiece(type: number, scene: Scene): Mesh {
  const parts: Mesh[] = [lathe(`p${type}`, OUTLINES[type]!, scene)];
  if (type === ROOK) {
    // Battlements.
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const m = CreateBox('merlon', { width: 0.12, height: 0.12, depth: 0.1 }, scene);
      m.position.set(Math.cos(a) * 0.22, 0.91, Math.sin(a) * 0.22);
      m.rotation.y = -a;
      parts.push(m);
    }
  } else if (type === QUEEN) {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const s = CreateSphere('pearl', { diameter: 0.07, segments: 6 }, scene);
      s.position.set(Math.cos(a) * 0.2, 1.15, Math.sin(a) * 0.2);
      parts.push(s);
    }
  } else if (type === KING) {
    const up = CreateBox('cross-v', { width: 0.07, height: 0.26, depth: 0.07 }, scene);
    up.position.y = 1.32;
    const side = CreateBox('cross-h', { width: 0.2, height: 0.07, depth: 0.07 }, scene);
    side.position.y = 1.35;
    parts.push(up, side);
  } else if (type === KNIGHT) {
    // A horse's head: neck rising from the base, head tipping forward, ears and mane.
    const neck = CreateBox('neck', { width: 0.24, height: 0.5, depth: 0.3 }, scene);
    neck.position.set(0, 0.56, -0.02);
    neck.rotation.x = -0.25;
    const head = CreateBox('head', { width: 0.22, height: 0.2, depth: 0.42 }, scene);
    head.position.set(0, 0.8, 0.13);
    head.rotation.x = 0.55;
    const muzzle = CreateBox('muzzle', { width: 0.19, height: 0.14, depth: 0.16 }, scene);
    muzzle.position.set(0, 0.66, 0.3);
    muzzle.rotation.x = 0.55;
    const mane = CreateBox('mane', { width: 0.08, height: 0.5, depth: 0.12 }, scene);
    mane.position.set(0, 0.64, -0.17);
    mane.rotation.x = -0.25;
    parts.push(neck, head, muzzle, mane);
    for (const x of [-0.06, 0.06]) {
      const ear = CreateBox('ear', { width: 0.05, height: 0.12, depth: 0.05 }, scene);
      ear.position.set(x, 0.96, 0.02);
      ear.rotation.x = -0.2;
      parts.push(ear);
    }
  }
  return parts.length === 1 ? parts[0]! : (Mesh.MergeMeshes(parts, true, true) ?? parts[0]!);
}

interface Tween {
  mesh: Mesh;
  from: Vector3;
  to: Vector3;
  t: number;
  dur: number;
  lift: number;
  done?: () => void;
}

export interface Highlights {
  selected: number;
  targets: { sq: number; capture: boolean }[];
  last: [number, number] | null;
  check: number;
}

/** Madness: a small sign above a piece. */
export interface Badge {
  sq: number;
  text: string;
  /** Its coins, coins of a frustrated piece, or how often it has moved. */
  tone: 'coins' | 'angry' | 'moves';
}

const BADGE_LOOKS: Record<Badge['tone'], { fill: string; line: string; ink: string }> = {
  coins: { fill: '#ffd84d', line: '#7a5200', ink: '#3b2208' },
  angry: { fill: '#ff4d4d', line: '#5c0a0a', ink: '#ffffff' },
  moves: { fill: '#efe9ff', line: '#4a3a78', ink: '#2a1846' },
};

/** How far above its square a piece's sign floats. */
const BADGE_HEIGHT: Record<number, number> = {
  [PAWN]: 1.05,
  [KNIGHT]: 1.3,
  [BISHOP]: 1.4,
  [ROOK]: 1.25,
  [QUEEN]: 1.6,
  [KING]: 1.75,
};

/** Frames drawn after the last change, so the final state is certainly on screen. */
const SETTLE_FRAMES = 3;

export class ChessScene {
  readonly scene: Scene;
  private readonly camera: ArcRotateCamera;
  private readonly shadows: ShadowGenerator;
  private readonly templates = new Map<number, Mesh>();
  private readonly mats: Record<Color, StandardMaterial>;
  /** Dark and light squares. */
  private squareMats: StandardMaterial[] = [];
  private pieces: (Mesh | null)[] = new Array<Mesh | null>(64).fill(null);
  private tweens: Tween[] = [];
  private sinking: { mesh: Mesh; t: number }[] = [];
  private readonly tiles: Mesh[] = [];
  /** The debris on each broken square. */
  private readonly rubble = new Map<number, Mesh>();
  private badges: Mesh[] = [];
  private readonly badgeMats = new Map<string, StandardMaterial>();
  private camTween: { from: number; to: number; t: number } | null = null;
  /** Frames still to draw before the picture can be left alone. */
  private due = SETTLE_FRAMES;
  private readonly marks: { tile: Mesh; last: Mesh[]; check: Mesh; dots: Mesh[]; rings: Mesh[] };
  private readonly madMats: Record<'turned' | 'hole' | 'shard', StandardMaterial>;
  /** Aborts when the board goes away. */
  private readonly closed = new AbortController();

  constructor(
    engine: Engine,
    private readonly onTap: (sq: number, again: boolean) => void,
    /** Makes sure the board fits the canvas as it is on the page right now. */
    refit: () => void,
  ) {
    const scene = new Scene(engine);
    this.scene = scene;
    scene.clearColor = new Color4(0.03, 0.035, 0.055, 1);
    scene.ambientColor = new Color3(0.25, 0.25, 0.3);

    const camera = new ArcRotateCamera('cam', -Math.PI / 2, 0.82, 13, new Vector3(0, 0, 0), scene);
    camera.lowerRadiusLimit = 8;
    camera.upperRadiusLimit = 22;
    camera.lowerBetaLimit = 0.2;
    camera.upperBetaLimit = 1.3;
    camera.wheelPrecision = 40;
    camera.pinchPrecision = 60;
    camera.panningSensibility = 0;
    camera.angularSensibilityX = 2500;
    camera.angularSensibilityY = 2500;
    camera.attachControl(engine.getRenderingCanvas(), true);
    this.camera = camera;

    const hemi = new HemisphericLight('sky', new Vector3(0.2, 1, -0.3), scene);
    hemi.intensity = 0.5;
    hemi.groundColor = new Color3(0.12, 0.1, 0.14);
    const sun = new DirectionalLight('sun', new Vector3(-0.45, -1, 0.35), scene);
    sun.position = new Vector3(6, 12, -6);
    sun.intensity = 0.9;
    this.shadows = new ShadowGenerator(1024, sun);
    this.shadows.usePoissonSampling = true;
    this.shadows.darkness = 0.35;

    this.buildBoard();

    const mat = (name: string, diffuse: string, spec: number) => {
      const m = new StandardMaterial(name, scene);
      m.diffuseColor = hex(diffuse);
      m.specularColor = new Color3(spec, spec, spec);
      m.specularPower = 48;
      return m;
    };
    this.mats = { w: mat('ivory', '#f2e7d3', 0.45), b: mat('ebony', '#2b2733', 0.6) };
    this.mats.b.emissiveColor = new Color3(0.03, 0.025, 0.05);
    for (const t of [PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING]) {
      const m = buildPiece(t, scene);
      m.setEnabled(false);
      this.templates.set(t, m);
    }

    const flat = (name: string, color: string, alpha: number) => {
      const m = new StandardMaterial(name, scene);
      m.diffuseColor = hex(color);
      m.emissiveColor = hex(color).scale(0.7);
      m.specularColor = Color3.Black();
      m.alpha = alpha;
      m.disableLighting = false;
      return m;
    };
    const tile = (name: string, mat: StandardMaterial) => {
      const p = CreatePlane(name, { size: 1 }, scene);
      p.rotation.x = Math.PI / 2;
      p.material = mat;
      p.isPickable = false;
      p.setEnabled(false);
      return p;
    };
    const selMat = flat('sel', '#ffd84d', 0.55);
    const lastMat = flat('last', '#f6e05e', 0.28);
    const checkMat = flat('check', '#ff3b3b', 0.6);
    const dotMat = flat('dot', '#4ade80', 0.85);
    this.marks = {
      tile: tile('sel', selMat),
      last: [tile('last-a', lastMat), tile('last-b', lastMat)],
      check: tile('check', checkMat),
      dots: [],
      rings: [],
    };
    // Enough for every square that could be broken.
    for (let i = 0; i < 48; i++) {
      const d = CreateDisc('dot', { radius: 0.14, tessellation: 20 }, scene);
      d.rotation.x = Math.PI / 2;
      d.material = dotMat;
      d.isPickable = false;
      d.setEnabled(false);
      this.marks.dots.push(d);
    }
    // Enough for every piece on the board but the kings.
    for (let i = 0; i < 30; i++) {
      const r = CreateTorus('ring', { diameter: 0.8, thickness: 0.07, tessellation: 28 }, scene);
      r.material = dotMat;
      r.isPickable = false;
      r.setEnabled(false);
      this.marks.rings.push(r);
    }

    const turned = mat('turned', '#ff4fa3', 0.5);
    turned.emissiveColor = hex('#ff4fa3').scale(0.45);
    const hole = mat('hole', '#07040d', 0.05);
    const shard = mat('shard', '#4a3524', 0.1);
    this.madMats = { turned, hole, shard };

    const repeated = doubleTaps<number | undefined>();
    const tapped = (x: number, y: number, when: number) => {
      // When the layout changes, a tap can get here before the news of the canvas's new size.
      refit();
      const pick = scene.pick(x, y, (m) => m.metadata?.sq !== undefined);
      const sq = (pick?.pickedMesh?.metadata as { sq?: number } | undefined)?.sq;
      const again = repeated(sq, when);
      if (sq !== undefined) this.onTap(sq, again);
    };
    listenForTaps(engine.getRenderingCanvas()!, tapped, this.closed.signal);
    scene.onBeforeRenderObservable.add(() => this.update(engine.getDeltaTime() / 1000));
  }

  private buildBoard() {
    const scene = this.scene;
    const frameMat = new StandardMaterial('frame', scene);
    frameMat.diffuseColor = hex('#3a2416');
    frameMat.specularColor = new Color3(0.25, 0.2, 0.15);
    const frame = CreateBox('frame', { width: 9.4, height: 0.36, depth: 9.4 }, scene);
    frame.position.y = 0;
    frame.material = frameMat;
    frame.receiveShadows = true;
    const trimMat = new StandardMaterial('trim', scene);
    trimMat.diffuseColor = hex('#c9a24a');
    trimMat.specularColor = new Color3(0.8, 0.7, 0.4);
    trimMat.specularPower = 64;
    const trim = CreateBox('trim', { width: 8.24, height: 0.37, depth: 8.24 }, scene);
    trim.material = trimMat;

    const light = new StandardMaterial('maple', scene);
    light.diffuseColor = hex('#cdb083');
    light.specularColor = new Color3(0.2, 0.18, 0.14);
    const dark = new StandardMaterial('walnut', scene);
    dark.diffuseColor = hex('#7c4a2b');
    dark.specularColor = new Color3(0.2, 0.15, 0.1);
    this.squareMats = [dark, light];
    for (let sq = 0; sq < 64; sq++) {
      const box = CreateBox(`sq${sq}`, { width: 1, height: 0.05, depth: 1 }, scene);
      box.position = at(sq, TOP - 0.025);
      box.material = this.squareMats[((sq & 7) + (sq >> 3)) % 2]!;
      box.receiveShadows = true;
      box.metadata = { sq };
      this.tiles.push(box);
    }

    // File letters and rank numbers on the frame, readable from white's side.
    const label = (text: string, x: number, z: number) => {
      const tex = new DynamicTexture(`lbl-${text}`, { width: 64, height: 64 }, scene, true);
      tex.hasAlpha = true;
      tex.drawText(
        text,
        null,
        46,
        'bold 40px system-ui, sans-serif',
        '#e9d3a6',
        'transparent',
        true,
      );
      const m = new StandardMaterial(`lbl-${text}`, scene);
      m.diffuseTexture = tex;
      m.emissiveColor = new Color3(0.6, 0.55, 0.45);
      m.specularColor = Color3.Black();
      m.useAlphaFromDiffuseTexture = true;
      const p = CreatePlane(`lbl-${text}`, { size: 0.42 }, scene);
      p.rotation.x = Math.PI / 2;
      p.position.set(x, 0.185, z);
      p.material = m;
      p.isPickable = false;
    };
    for (let i = 0; i < 8; i++) {
      label('abcdefgh'[i]!, i - 3.5, -4.35);
      label(String(i + 1), -4.35, i - 3.5);
    }
  }

  /** Shows the pieces of `board` instantly (new game, undo). */
  setPosition(board: Int8Array) {
    this.wake();
    this.finishAll();
    for (const m of this.pieces) m?.dispose();
    for (const s of this.sinking) s.mesh.dispose();
    this.sinking = [];
    this.pieces = new Array<Mesh | null>(64).fill(null);
    for (let sq = 0; sq < 64; sq++)
      if (sideOf(board[sq]!) !== 0) this.pieces[sq] = this.spawn(board[sq]!, sq);
    this.setBroken(board);
  }

  // ── Madness ────────────────────────────────────────────────────────────────

  /** Shows which squares of `board` are broken. */
  private setBroken(board: Int8Array) {
    for (let sq = 0; sq < 64; sq++) {
      const broken = board[sq] === BROKEN;
      if (broken !== this.rubble.has(sq)) this.breakSquare(sq, broken);
    }
  }

  /** Turns a square into a hole with broken edges, or repairs it for a new game. */
  breakSquare(sq: number, broken = true) {
    this.wake();
    const tile = this.tiles[sq]!;
    tile.position.y = broken ? TOP - 0.036 : TOP - 0.025;
    this.rubble.get(sq)?.dispose();
    this.rubble.delete(sq);
    if (!broken) {
      tile.material = this.squareMats[((sq & 7) + (sq >> 3)) % 2]!;
      return;
    }
    tile.material = this.madMats.hole;
    // Jagged leftovers around the hole, different for every square but always the same ones.
    const parts: Mesh[] = [];
    for (let i = 0; i < 14; i++) {
      const wild = (n: number) =>
        Math.abs(Math.sin((sq + 1) * 12.9898 + i * 78.233 + n * 37.7)) % 1;
      const along = ((i % 4) - 1.5) * 0.25 + (wild(1) - 0.5) * 0.12;
      const inward = 0.46 - wild(2) * 0.1;
      const angle = (Math.floor(i / 4) * Math.PI) / 2;
      const size = 0.1 + wild(3) * 0.16;
      const m = CreateBox('shard', { width: size, height: 0.05, depth: size * 0.7 }, this.scene);
      m.position.set(
        Math.cos(angle) * inward - Math.sin(angle) * along,
        0,
        Math.sin(angle) * inward + Math.cos(angle) * along,
      );
      m.rotation.set((wild(4) - 0.5) * 0.7, wild(5) * Math.PI, (wild(6) - 0.5) * 0.7);
      parts.push(m);
    }
    const rubble = Mesh.MergeMeshes(parts, true)!;
    rubble.position = at(sq, TOP - 0.02);
    rubble.material = this.madMats.shard;
    rubble.receiveShadows = true;
    rubble.isPickable = false;
    this.rubble.set(sq, rubble);
  }

  /** Marks the pieces that play for the side they didn't start on. */
  setTurned(turned: readonly boolean[]) {
    this.wake();
    this.pieces.forEach((mesh, sq) => {
      if (!mesh) return;
      const mark = mesh.getChildMeshes().find((c) => c.name === 'turned');
      if (!turned[sq]) mark?.dispose();
      else if (!mark) this.markTurned(mesh);
    });
  }

  private markTurned(mesh: Mesh) {
    const ring = CreateTorus(
      'turned',
      { diameter: 0.76, thickness: 0.09, tessellation: 32 },
      this.scene,
    );
    ring.parent = mesh;
    ring.position.y = 0.05;
    ring.material = this.madMats.turned;
    ring.isPickable = false;
  }

  /** The piece on `sq` changes sides with a hop. */
  turnPiece(sq: number, piece: number) {
    this.finishAll();
    this.pieces[sq]?.dispose();
    const mesh = this.spawn(piece, sq);
    this.pieces[sq] = mesh;
    this.markTurned(mesh);
    this.tweens.push({ mesh, from: at(sq), to: at(sq), t: 0, dur: 0.5, lift: 0.8 });
    this.wake();
  }

  /** Puts signs above pieces, replacing the ones from before. */
  setBadges(badges: readonly Badge[], board: Int8Array) {
    this.wake();
    while (this.badges.length < badges.length) {
      const p = CreatePlane('badge', { width: 0.74, height: 0.44 }, this.scene);
      p.billboardMode = Mesh.BILLBOARDMODE_ALL;
      // In front of the pieces, or the ones behind a queen could not be read.
      p.renderingGroupId = 1;
      p.isPickable = false;
      this.badges.push(p);
    }
    this.badges.forEach((p, i) => {
      const b = badges[i];
      p.setEnabled(b !== undefined);
      if (!b) return;
      p.material = this.badgeMaterial(b);
      p.position = at(b.sq, TOP + (BADGE_HEIGHT[Math.abs(board[b.sq]!)] ?? 1));
    });
  }

  private badgeMaterial({ text, tone }: Badge): StandardMaterial {
    const key = `${tone} ${text}`;
    const made = this.badgeMats.get(key);
    if (made) return made;
    const look = BADGE_LOOKS[tone];
    const [w, h] = [148, 88];
    const tex = new DynamicTexture(key, { width: w, height: h }, this.scene, true);
    tex.hasAlpha = true;
    const g = tex.getContext() as CanvasRenderingContext2D;
    g.clearRect(0, 0, w, h);
    g.beginPath();
    g.roundRect(6, 6, w - 12, h - 12, 38);
    g.fillStyle = look.fill;
    g.fill();
    g.lineWidth = 7;
    g.strokeStyle = look.line;
    g.stroke();
    g.fillStyle = look.ink;
    g.font = '900 54px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 4);
    tex.update();
    const m = new StandardMaterial(key, this.scene);
    m.diffuseTexture = tex;
    m.emissiveTexture = tex;
    m.disableLighting = true;
    m.useAlphaFromDiffuseTexture = true;
    m.backFaceCulling = false;
    this.badgeMats.set(key, m);
    return m;
  }

  private spawn(piece: number, sq: number): Mesh {
    const t = Math.abs(piece);
    const color: Color = piece > 0 ? 'w' : 'b';
    const m = this.templates.get(t)!.clone(`piece-${sq}`)!;
    m.setEnabled(true);
    m.material = this.mats[color];
    m.position = at(sq);
    // Knights stand side-on so their horse's head shows in profile.
    if (t === KNIGHT) m.rotation.y = color === 'w' ? -Math.PI / 2 : Math.PI / 2;
    else m.rotation.y = color === 'w' ? 0 : Math.PI;
    m.metadata = { sq };
    this.shadows.addShadowCaster(m);
    return m;
  }

  /** Animates a move that has just been made; the board must already show the position after it. */
  animateMove(m: Move, side: number, after: Int8Array) {
    this.finishAll();
    const mesh = this.pieces[m.from];
    const capSq = m.ep ? m.to - 8 * side : m.to;
    const victim = m.captured ? this.pieces[capSq] : null;
    if (victim) {
      this.pieces[capSq] = null;
      victim.metadata = {};
      this.sinking.push({ mesh: victim, t: 0 });
    }
    this.pieces[m.from] = null;
    if (!mesh) {
      this.setPosition(after);
      return;
    }
    const lift = Math.abs(m.piece) === KNIGHT ? 0.9 : 0.35;
    this.pieces[m.to] = mesh;
    mesh.metadata = { sq: m.to };
    // Read now: by the time the pawn lands, the board may have moved on.
    const landed = after[m.to]!;
    this.tweens.push({
      mesh,
      from: mesh.position.clone(),
      to: at(m.to),
      t: 0,
      dur: 0.38,
      lift,
      done: m.promo
        ? () => {
            // The pawn turns into its new piece when it lands.
            const p = this.pieces[m.to];
            const turned = p?.getChildMeshes().some((c) => c.name === 'turned');
            p?.dispose();
            this.pieces[m.to] = this.spawn(landed, m.to);
            if (turned) this.markTurned(this.pieces[m.to]!);
          }
        : undefined,
    });
    if (m.castle) {
      const [rf, rt] = m.to > m.from ? [m.from + 3, m.from + 1] : [m.from - 4, m.from - 1];
      const rook = this.pieces[rf];
      if (rook) {
        this.pieces[rf] = null;
        this.pieces[rt] = rook;
        rook.metadata = { sq: rt };
        this.tweens.push({
          mesh: rook,
          from: rook.position.clone(),
          to: at(rt),
          t: 0,
          dur: 0.38,
          lift: 0.5,
        });
      }
    }
  }

  setHighlights(h: Highlights) {
    this.wake();
    const { tile, last, check, dots, rings } = this.marks;
    const place = (mesh: Mesh, sq: number, y = TOP + 0.004) => {
      mesh.position = at(sq, y);
      mesh.setEnabled(true);
    };
    if (h.selected >= 0) place(tile, h.selected);
    else tile.setEnabled(false);
    last.forEach((m, i) => {
      if (h.last) place(m, h.last[i]!, TOP + 0.002);
      else m.setEnabled(false);
    });
    if (h.check >= 0) place(check, h.check, TOP + 0.006);
    else check.setEnabled(false);
    let d = 0;
    let r = 0;
    for (const t of h.targets) {
      if (t.capture && r < rings.length) place(rings[r++]!, t.sq, TOP + 0.03);
      else if (!t.capture && d < dots.length) place(dots[d++]!, t.sq, TOP + 0.01);
    }
    for (; d < dots.length; d++) dots[d]!.setEnabled(false);
    for (; r < rings.length; r++) rings[r]!.setEnabled(false);
  }

  /** Turns the camera to look from `color`'s side of the board. */
  face(color: Color, animate = true) {
    this.wake();
    const target = color === 'w' ? -Math.PI / 2 : Math.PI / 2;
    // Go the short way round from wherever the player has spun the camera.
    let from = this.camera.alpha;
    while (from - target > Math.PI) from -= Math.PI * 2;
    while (target - from > Math.PI) from += Math.PI * 2;
    this.camera.alpha = from;
    if (!animate) {
      this.camera.alpha = target;
      this.camTween = null;
      return;
    }
    this.camTween = { from, to: target, t: 0 };
  }

  /** Pulls the camera back on tall, narrow screens so the whole board fits. */
  fit(aspect: number) {
    this.wake();
    const cam = this.camera;
    // Far enough that the board's full width fits the screen's horizontal view.
    const halfWidth = Math.tan(cam.fov / 2) * Math.max(0.3, aspect);
    const radius = Math.max(12.5, 5.6 / halfWidth);
    cam.upperRadiusLimit = Math.max(22, radius + 6);
    cam.radius = radius;
    // Without room to the sides, look more from above: the board fills the picture, and the
    // near pieces don't cover the ones behind them.
    if (!this.camTween) cam.beta = aspect < 1.1 ? 0.55 : 0.82;
  }

  private finishAll() {
    for (const tw of this.tweens) {
      tw.mesh.position.copyFrom(tw.to);
      tw.done?.();
    }
    this.tweens = [];
  }

  /** Something visible changed. */
  readonly wake = () => {
    this.due = SETTLE_FRAMES;
  };

  /**
   * Draws a frame if there is anything new to see. A chess board stands still most of the
   * time, and redrawing it anyway drains phones and starves the rest of the page.
   */
  draw() {
    const { camera } = this;
    const moving =
      this.tweens.length > 0 ||
      this.sinking.length > 0 ||
      this.camTween !== null ||
      camera.inertialAlphaOffset !== 0 ||
      camera.inertialBetaOffset !== 0 ||
      camera.inertialRadiusOffset !== 0;
    // Until its shaders are compiled, part of the scene is missing from the picture.
    if (moving || (this.due === 1 && !this.scene.isReady())) this.wake();
    if (this.due === 0) return;
    this.due--;
    this.scene.render();
  }

  private update(dt: number) {
    const step = Math.min(dt, 0.05);
    for (const tw of this.tweens) {
      tw.t = Math.min(1, tw.t + step / tw.dur);
      const e = tw.t < 0.5 ? 2 * tw.t * tw.t : 1 - (-2 * tw.t + 2) ** 2 / 2;
      Vector3.LerpToRef(tw.from, tw.to, e, tw.mesh.position);
      tw.mesh.position.y += Math.sin(Math.PI * tw.t) * tw.lift;
      if (tw.t >= 1) tw.done?.();
    }
    this.tweens = this.tweens.filter((tw) => tw.t < 1);
    for (const s of this.sinking) {
      s.t += step / 0.45;
      const k = Math.max(0, 1 - s.t);
      s.mesh.scaling.setAll(k);
      s.mesh.position.y = TOP - 0.2 * s.t;
      if (s.t >= 1) s.mesh.dispose();
    }
    this.sinking = this.sinking.filter((s) => s.t < 1);
    if (this.camTween) {
      const c = this.camTween;
      c.t = Math.min(1, c.t + step / 0.8);
      const e = 1 - (1 - c.t) ** 3;
      this.camera.alpha = c.from + (c.to - c.from) * e;
      if (c.t >= 1) this.camTween = null;
    }
  }

  dispose() {
    this.closed.abort();
    this.scene.dispose();
  }
}
