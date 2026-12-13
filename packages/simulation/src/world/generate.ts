import {
  BIOME_IDS,
  NODE_KIND_IDS,
  POI_KIND_IDS,
  type BiomeId,
  type GameData,
  type NodeKindId,
  type WorldSizeId,
} from '@frontier/game-data';
import { ByteHasher } from '../hash.js';
import { createNoise2D, fbm, type Noise2D } from '../noise.js';
import { Rng } from '../rng.js';
import { IndexHeap } from './heap.js';
import type { PointOfInterest, ResourceNode, World } from './world.js';

/*
 * World generation. Deterministic for (seed, size, worldGen.version): it uses only seeded
 * RNG streams, arithmetic, floor and sqrt (all exactly specified by IEEE 754), and fixed
 * iteration orders. No Math.random, no transcendental functions, no Map/Set ordering
 * assumptions beyond insertion order.
 */

const BIOME_INDEX = Object.fromEntries(BIOME_IDS.map((id, i) => [id, i])) as Record<
  BiomeId,
  number
>;
const NEIGHBORS_4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (edge0: number, edge1: number, v: number): number => {
  const t = clamp01((v - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

/** Small, fixed epsilon used to give filled flats a drainage gradient. */
const FLOW_EPSILON = 1e-6;
/** Depressions shallower than this (normalized) are not lakes. */
const MIN_LAKE_DEPTH = 0.012;
/** Depression lakes smaller than this many tiles are ignored. */
const MIN_LAKE_TILES = 6;
/** Radius kept clear of resource nodes around the starting camp. */
const CAMP_CLEARING_RADIUS = 3;

interface Grids {
  readonly n: number;
  readonly corners: Float32Array;
  readonly elevation: Float32Array;
}

export interface GenerateWorldOptions {
  readonly seed: string;
  readonly size: WorldSizeId;
  readonly data: GameData;
}

/** Generates the terrain, water, biomes, resources and points of interest for a seed. */
export function generateWorld({ seed, size: sizeId, data }: GenerateWorldOptions): World {
  const def = data.worldGen;
  const n = def.sizes[sizeId];
  const stream = (name: string) => Rng.fromSeed(`${seed}::world::${def.version}::${name}`);

  // 1. Elevation at tile corners.
  const corners = generateCorners(n, def, stream);
  const grids: Grids = { n, corners, elevation: tileElevation(n, corners) };

  // 2. Hydrology: lakes in low ground and depressions, rivers that run downhill.
  const isLake = new Uint8Array(n * n);
  const isRiver = new Uint8Array(n * n);
  const waterSurface = new Float32Array(n * n).fill(-1);
  findLakes(grids, def.levels.lake, isLake, waterSurface);
  const rivers = carveRivers(grids, def, stream('rivers'), sizeId, isLake, isRiver, waterSurface);
  const elevation = tileElevation(n, corners); // recompute after carving
  const finalGrids: Grids = { n, corners, elevation };

  // 3. Climate.
  const isWater = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) isWater[i] = isLake[i] || isRiver[i] ? 1 : 0;
  const waterDistance = distanceField(n, isWater, 16);
  const riverDistance = distanceField(n, isRiver, 8);
  const moisture = generateMoisture(n, def, stream('moisture'), waterDistance);
  const temperature = generateTemperature(n, def, stream('temperature'), elevation);

  // 4. Biomes, slope, buildability and fertility.
  const biome = new Uint8Array(n * n);
  const buildable = new Uint8Array(n * n);
  const fertility = new Uint8Array(n * n);
  classify(
    finalGrids,
    data,
    { isLake, isRiver, waterDistance, riverDistance, moisture, temperature },
    {
      biome,
      buildable,
      fertility,
    },
  );

  // 5. Resource nodes.
  const nodeKindAt = new Int16Array(n * n).fill(-1);
  placeDeposits(n, data, stream, biome, nodeKindAt);
  placeVegetation(n, data, stream('vegetation'), biome, nodeKindAt);

  // 6. Starting area, made fair, then points of interest away from it.
  const start = chooseStart(n, data, biome, buildable, fertility, nodeKindAt);
  guaranteeStart(
    n,
    data,
    stream('start'),
    start,
    biome,
    buildable,
    fertility,
    nodeKindAt,
    isLake,
    waterSurface,
    finalGrids,
  );
  const pois = placePois(n, data, stream('pois'), sizeId, start, biome, buildable, nodeKindAt);
  for (let dz = -CAMP_CLEARING_RADIUS; dz <= CAMP_CLEARING_RADIUS; dz++) {
    for (let dx = -CAMP_CLEARING_RADIUS; dx <= CAMP_CLEARING_RADIUS; dx++) {
      const x = start.x + dx;
      const z = start.z + dz;
      if (x >= 0 && z >= 0 && x < n && z < n) nodeKindAt[z * n + x] = -1;
    }
  }

  // 7. Materialize nodes with amounts and visual variants in a fixed scan order.
  const amountRng = stream('node-amounts');
  const nodes: ResourceNode[] = [];
  const nodeAt = new Int32Array(n * n).fill(-1);
  for (let i = 0; i < n * n; i++) {
    const kindIndex = nodeKindAt[i] as number;
    if (kindIndex < 0) continue;
    const kind = NODE_KIND_IDS[kindIndex] as NodeKindId;
    const { min, max } = data.nodeKinds[kind].amount;
    nodeAt[i] = nodes.length;
    nodes.push({
      id: nodes.length,
      kind,
      x: i % n,
      z: Math.floor(i / n),
      amount: amountRng.int(min, max + 1),
      variant: amountRng.int(0, 256),
    });
  }

  const moistureBytes = toBytes(moisture);
  const temperatureBytes = toBytes(temperature);
  const hasher = new ByteHasher()
    .updateString(`${def.version}|${seed}|${sizeId}|${n}`)
    .updateView(corners)
    .updateView(biome)
    .updateView(moistureBytes)
    .updateView(temperatureBytes)
    .updateView(fertility)
    .updateView(buildable)
    .updateView(waterSurface)
    .updateView(nodeAt)
    .updateString(nodes.map((nd) => `${nd.kind}:${nd.amount}:${nd.variant}`).join(','))
    .updateString(pois.map((p) => `${p.kind}:${p.x}:${p.z}:${p.radius}`).join(','))
    .updateString(rivers.map((r) => r.join('.')).join(','))
    .updateString(`${start.x},${start.z}`);

  return {
    version: def.version,
    seed,
    sizeId,
    size: n,
    heightScale: def.heightScale,
    corners,
    elevation,
    biome,
    moisture: moistureBytes,
    temperature: temperatureBytes,
    fertility,
    buildable,
    waterSurface,
    nodeAt,
    nodes,
    pois,
    rivers,
    start,
    hash: hasher.digest(),
  };
}

// ---------------------------------------------------------------------------------------
// Elevation

function generateCorners(
  n: number,
  def: GameData['worldGen'],
  stream: (name: string) => Rng,
): Float32Array {
  const row = n + 1;
  const base = createNoise2D(stream('height'));
  const ridges = createNoise2D(stream('ridges'));
  const mask = createNoise2D(stream('mountain-mask'));
  const raw = new Float64Array(row * row);
  const { frequency, octaves, mountainFrequency, mountainStrength } = def.height;
  for (let z = 0; z < row; z++) {
    for (let x = 0; x < row; x++) {
      const h = fbm(base, x * frequency, z * frequency, { octaves }) * 0.5 + 0.5;
      const ridge =
        1 - Math.abs(fbm(ridges, x * mountainFrequency, z * mountainFrequency, { octaves: 3 }));
      const ranges = smoothstep(
        -0.05,
        0.35,
        fbm(mask, x * mountainFrequency * 0.5, z * mountainFrequency * 0.5, { octaves: 2 }),
      );
      raw[z * row + x] = h + mountainStrength * ridge * ridge * ridge * ranges;
    }
  }
  let min = Infinity;
  let max = -Infinity;
  for (const v of raw) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const range = max - min || 1;
  const corners = new Float32Array(row * row);
  for (let i = 0; i < raw.length; i++) corners[i] = ((raw[i] as number) - min) / range;
  return corners;
}

function tileElevation(n: number, corners: Float32Array): Float32Array {
  const row = n + 1;
  const out = new Float32Array(n * n);
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const c = z * row + x;
      out[z * n + x] =
        ((corners[c] as number) +
          (corners[c + 1] as number) +
          (corners[c + row] as number) +
          (corners[c + row + 1] as number)) /
        4;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------
// Hydrology

/**
 * Priority-flood (Barnes et al. 2014): raises every cell to the lowest level at which
 * water could escape over the map edge. With `epsilon > 0`, flats get a tiny gradient so
 * every cell drains to a strictly lower neighbour.
 */
function priorityFlood(n: number, elevation: Float32Array, epsilon: number): Float64Array {
  const filled = Float64Array.from(elevation);
  const closed = new Uint8Array(n * n);
  const heap = new IndexHeap(filled);
  for (let i = 0; i < n * n; i++) {
    const x = i % n;
    const z = (i - x) / n;
    if (x === 0 || z === 0 || x === n - 1 || z === n - 1) {
      closed[i] = 1;
      heap.push(i);
    }
  }
  while (heap.size > 0) {
    const c = heap.pop();
    const cx = c % n;
    const cz = (c - cx) / n;
    for (const [dx, dz] of NEIGHBORS_4) {
      const x = cx + dx;
      const z = cz + dz;
      if (x < 0 || z < 0 || x >= n || z >= n) continue;
      const i = z * n + x;
      if (closed[i]) continue;
      closed[i] = 1;
      const floor = (filled[c] as number) + epsilon;
      if ((filled[i] as number) < floor) filled[i] = floor;
      heap.push(i);
    }
  }
  return filled;
}

function findLakes(
  grids: Grids,
  lakeLevel: number,
  isLake: Uint8Array,
  surface: Float32Array,
): void {
  const { n, elevation } = grids;
  const filled = priorityFlood(n, elevation, 0);
  // A tile is wet if it lies below the lake level or inside a filled depression.
  const candidate = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) {
    const e = elevation[i] as number;
    if (e < lakeLevel || (filled[i] as number) > e + FLOW_EPSILON) candidate[i] = 1;
  }
  // Keep low-lying water and depressions that are deep and big enough to read as lakes.
  const seen = new Uint8Array(n * n);
  const stack: number[] = [];
  for (let s = 0; s < n * n; s++) {
    if (!candidate[s] || seen[s]) continue;
    const component: number[] = [];
    stack.push(s);
    seen[s] = 1;
    let level = lakeLevel;
    let maxDepth = 0;
    let lowland = false;
    while (stack.length) {
      const c = stack.pop() as number;
      component.push(c);
      const e = elevation[c] as number;
      const f = filled[c] as number;
      if (e < lakeLevel) lowland = true;
      if (f - e > maxDepth) maxDepth = f - e;
      if (f > level) level = f;
      const cx = c % n;
      const cz = (c - cx) / n;
      for (const [dx, dz] of NEIGHBORS_4) {
        const x = cx + dx;
        const z = cz + dz;
        if (x < 0 || z < 0 || x >= n || z >= n) continue;
        const i = z * n + x;
        if (candidate[i] && !seen[i]) {
          seen[i] = 1;
          stack.push(i);
        }
      }
    }
    if (!lowland && (maxDepth < MIN_LAKE_DEPTH || component.length < MIN_LAKE_TILES)) continue;
    for (const i of component) {
      isLake[i] = 1;
      surface[i] = level;
    }
  }
  lowerBeds(grids, isLake, surface, 0.01);
}

function carveRivers(
  grids: Grids,
  def: GameData['worldGen'],
  rng: Rng,
  sizeId: WorldSizeId,
  isLake: Uint8Array,
  isRiver: Uint8Array,
  surface: Float32Array,
): number[][] {
  const { n, elevation } = grids;
  const { count, sourceMin, sourceMax, minLength, carveDepth, widenAfter } = def.rivers;
  const drain = priorityFlood(n, elevation, FLOW_EPSILON);

  // Each cell flows to its lowest strictly-lower neighbour; edges flow off the map (-1).
  const flow = new Int32Array(n * n).fill(-1);
  for (let i = 0; i < n * n; i++) {
    const cx = i % n;
    const cz = (i - cx) / n;
    let best = -1;
    let bestLevel = drain[i] as number;
    for (const [dx, dz] of NEIGHBORS_4) {
      const x = cx + dx;
      const z = cz + dz;
      if (x < 0 || z < 0 || x >= n || z >= n) continue;
      const j = z * n + x;
      if ((drain[j] as number) < bestLevel) {
        bestLevel = drain[j] as number;
        best = j;
      }
    }
    flow[i] = best;
  }

  // Length of the downstream path from each tile to standing water or the map edge.
  const reach = new Int32Array(n * n).fill(-1);
  const walk: number[] = [];
  for (let i = 0; i < n * n; i++) {
    let cur = i;
    while (cur >= 0 && reach[cur] === -1 && !isLake[cur]) {
      walk.push(cur);
      cur = flow[cur] as number;
    }
    let len = cur < 0 || isLake[cur] ? 0 : (reach[cur] as number);
    while (walk.length) {
      len++;
      reach[walk.pop() as number] = len;
    }
  }

  // Prefer long rivers: shuffle for variety among equals, then order by length.
  const candidates: number[] = [];
  for (let i = 0; i < n * n; i++) {
    const e = elevation[i] as number;
    if (!isLake[i] && e >= sourceMin && e <= sourceMax && (reach[i] as number) >= minLength)
      candidates.push(i);
  }
  rng.shuffle(candidates);
  candidates.sort((a, b) => (reach[b] as number) - (reach[a] as number));

  const sources: number[] = [];
  const paths: number[][] = [];
  const isPath = new Uint8Array(n * n);
  const minSpacing = Math.max(12, Math.floor(n / 6));
  for (const c of candidates) {
    if (sources.length >= count[sizeId]) break;
    const cx = c % n;
    const cz = (c - cx) / n;
    if (sources.some((s) => Math.abs((s % n) - cx) + Math.abs(Math.floor(s / n) - cz) < minSpacing))
      continue;

    // Trace to standing water or the map edge. A river that meets another one follows it
    // (flow is deterministic), so only the tiles it adds count towards its length.
    const path: number[] = [];
    let fresh = 0;
    let cur = c;
    while (cur >= 0 && !isLake[cur]) {
      path.push(cur);
      if (!isPath[cur]) fresh++;
      cur = flow[cur] as number;
    }
    if (fresh < minLength) continue;
    sources.push(c);
    paths.push(path);

    let level = Infinity;
    path.forEach((i, step) => {
      level = Math.min(level, (elevation[i] as number) - carveDepth * 0.5);
      isPath[i] = 1;
      isRiver[i] = 1;
      surface[i] = surface[i] === -1 ? level : Math.min(surface[i] as number, level);
      if (step < widenAfter) return;
      // Widen downstream reaches onto the lower of the two banks across the flow.
      const next = path[step + 1] ?? -1;
      const ix = i % n;
      const vertical = next >= 0 && next % n === ix;
      const sides = vertical ? [i - 1, i + 1] : [i - n, i + n];
      const valid = sides.filter((s) => {
        if (s < 0 || s >= n * n) return false;
        const sx = s % n;
        return vertical ? Math.abs(sx - ix) === 1 : sx === ix;
      });
      const bank = valid.sort(
        (x, y) => (elevation[x] as number) - (elevation[y] as number) || x - y,
      )[0];
      if (bank !== undefined && !isLake[bank] && !isPath[bank]) {
        isRiver[bank] = 1;
        surface[bank] = surface[bank] === -1 ? level : Math.min(surface[bank] as number, level);
      }
    });
  }

  // Merged rivers can lower a shared reach; propagate so every path stays non-increasing.
  // Path steps always go to a strictly lower drain level, so one pass in that order suffices.
  const pathTiles: number[] = [];
  for (let i = 0; i < n * n; i++) if (isPath[i]) pathTiles.push(i);
  pathTiles.sort((x, y) => (drain[y] as number) - (drain[x] as number) || x - y);
  for (const i of pathTiles) {
    const t = flow[i] as number;
    if (t >= 0 && isPath[t] && (surface[t] as number) > (surface[i] as number))
      surface[t] = surface[i] as number;
  }
  // Banks never sit above the river they widen.
  for (const path of paths) {
    for (const i of path) {
      const ix = i % n;
      for (const [dx, dz] of NEIGHBORS_4) {
        const x = ix + dx;
        const z = (i - ix) / n + dz;
        if (x < 0 || z < 0 || x >= n || z >= n) continue;
        const j = z * n + x;
        if (isRiver[j] && !isPath[j] && (surface[j] as number) > (surface[i] as number))
          surface[j] = surface[i] as number;
      }
    }
  }
  lowerBeds(grids, isRiver, surface, carveDepth * 0.5);
  return paths;
}

/** Lowers the corners of water tiles so their beds sit below the water surface. */
function lowerBeds(grids: Grids, mask: Uint8Array, surface: Float32Array, depth: number): void {
  const { n, corners } = grids;
  const row = n + 1;
  for (let i = 0; i < n * n; i++) {
    if (!mask[i]) continue;
    const x = i % n;
    const z = (i - x) / n;
    const bed = (surface[i] as number) - depth;
    for (const c of [z * row + x, z * row + x + 1, (z + 1) * row + x, (z + 1) * row + x + 1]) {
      if ((corners[c] as number) > bed) corners[c] = bed;
    }
  }
}

/** Multi-source BFS distance (in tiles, 4-connected) to the nearest marked tile, capped. */
function distanceField(n: number, sources: Uint8Array, cap: number): Uint8Array {
  const dist = new Uint8Array(n * n).fill(cap);
  const queue = new Int32Array(n * n);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < n * n; i++) {
    if (sources[i]) {
      dist[i] = 0;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const c = queue[head++] as number;
    const d = (dist[c] as number) + 1;
    if (d >= cap) continue;
    const cx = c % n;
    const cz = (c - cx) / n;
    for (const [dx, dz] of NEIGHBORS_4) {
      const x = cx + dx;
      const z = cz + dz;
      if (x < 0 || z < 0 || x >= n || z >= n) continue;
      const i = z * n + x;
      if ((dist[i] as number) > d) {
        dist[i] = d;
        queue[tail++] = i;
      }
    }
  }
  return dist;
}

// ---------------------------------------------------------------------------------------
// Climate and biomes

function generateMoisture(
  n: number,
  def: GameData['worldGen'],
  rng: Rng,
  waterDistance: Uint8Array,
): Float32Array {
  const noise = createNoise2D(rng);
  const { frequency, octaves } = def.moisture;
  const out = new Float32Array(n * n);
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const i = z * n + x;
      const base = fbm(noise, x * frequency, z * frequency, { octaves }) * 0.75 + 0.5;
      const nearWater = 1 - (waterDistance[i] as number) / 8;
      out[i] = clamp01(base + (nearWater > 0 ? nearWater * 0.3 : 0));
    }
  }
  return out;
}

function generateTemperature(
  n: number,
  def: GameData['worldGen'],
  rng: Rng,
  elevation: Float32Array,
): Float32Array {
  const noise: Noise2D = createNoise2D(rng);
  const { frequency, octaves, latitudeGradient, elevationCooling } = def.temperature;
  const out = new Float32Array(n * n);
  for (let z = 0; z < n; z++) {
    // South (z = 0) is warm, north (z = n) is cold.
    const latitude = (0.5 - z / n) * latitudeGradient;
    for (let x = 0; x < n; x++) {
      const i = z * n + x;
      const highland = Math.max(0, (elevation[i] as number) - 0.4) / 0.6;
      out[i] = clamp01(
        0.55 +
          fbm(noise, x * frequency, z * frequency, { octaves }) * 0.35 +
          latitude -
          highland * elevationCooling,
      );
    }
  }
  return out;
}

interface ClimateInputs {
  isLake: Uint8Array;
  isRiver: Uint8Array;
  waterDistance: Uint8Array;
  riverDistance: Uint8Array;
  moisture: Float32Array;
  temperature: Float32Array;
}

function classify(
  grids: Grids,
  data: GameData,
  input: ClimateInputs,
  out: { biome: Uint8Array; buildable: Uint8Array; fertility: Uint8Array },
): void {
  const { n, corners, elevation } = grids;
  const { levels, climate, maxBuildableSlope } = data.worldGen;
  const row = n + 1;
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const i = z * n + x;
      const e = elevation[i] as number;
      const m = input.moisture[i] as number;
      const t = input.temperature[i] as number;
      let id: BiomeId;
      if (input.isRiver[i]) id = 'river';
      else if (input.isLake[i]) id = 'lake';
      else if (e >= levels.snow) id = 'snow';
      else if (e >= levels.mountain) id = 'mountain';
      else if (e >= levels.rocky)
        id = t < climate.coldTemperature && m >= climate.forestMoisture ? 'pineForest' : 'rocky';
      else if ((input.waterDistance[i] as number) <= 1 && e < levels.shore + 0.1) id = 'shore';
      else if (e < levels.shore) id = 'shore';
      else if (m >= climate.marshMoisture && e < levels.shore + 0.12) id = 'marsh';
      else if (m >= climate.forestMoisture)
        id = t < climate.coldTemperature ? 'pineForest' : 'forest';
      else if (m >= climate.meadowMoisture) id = 'meadow';
      else id = 'grassland';
      out.biome[i] = BIOME_INDEX[id];

      const c = z * row + x;
      const cs = [corners[c], corners[c + 1], corners[c + row], corners[c + row + 1]] as number[];
      const slope = Math.max(...cs) - Math.min(...cs);
      const def = data.biomes[id];
      out.buildable[i] = def.buildable && slope <= maxBuildableSlope ? 1 : 0;

      if (def.water || !def.passable) {
        out.fertility[i] = 0;
      } else {
        const riverBonus = Math.max(0, 6 - (input.riverDistance[i] as number)) * 3;
        const value =
          def.baseFertility + (m - 0.5) * 40 + riverBonus - (slope / maxBuildableSlope) * 6;
        out.fertility[i] = Math.round(Math.min(100, Math.max(0, value)));
      }
    }
  }
}

// ---------------------------------------------------------------------------------------
// Resource nodes

const NODE_INDEX = Object.fromEntries(NODE_KIND_IDS.map((id, i) => [id, i])) as Record<
  NodeKindId,
  number
>;

function placeDeposits(
  n: number,
  data: GameData,
  stream: (name: string) => Rng,
  biome: Uint8Array,
  nodeKindAt: Int16Array,
): void {
  data.worldGen.deposits.forEach((deposit, d) => {
    const noise = createNoise2D(stream(`deposit-${d}-shape`));
    const rng = stream(`deposit-${d}-fill`);
    const allowed = new Set(deposit.biomes.map((b) => BIOME_INDEX[b]));
    for (let z = 0; z < n; z++) {
      for (let x = 0; x < n; x++) {
        const i = z * n + x;
        const roll = rng.next(); // drawn for every tile so placement is order-stable
        if (nodeKindAt[i] !== -1 || !allowed.has(biome[i] as number)) continue;
        if (
          fbm(noise, x * deposit.frequency, z * deposit.frequency, { octaves: 2 }) <
          deposit.threshold
        )
          continue;
        if (roll < deposit.density) nodeKindAt[i] = NODE_INDEX[deposit.node];
      }
    }
  });
}

function placeVegetation(
  n: number,
  data: GameData,
  rng: Rng,
  biome: Uint8Array,
  nodeKindAt: Int16Array,
): void {
  const rules = new Map<number, { node: number; density: number }[]>();
  for (const rule of data.worldGen.vegetation) {
    const key = BIOME_INDEX[rule.biome];
    const list = rules.get(key) ?? [];
    list.push({ node: NODE_INDEX[rule.node], density: rule.density });
    rules.set(key, list);
  }
  for (let i = 0; i < n * n; i++) {
    const roll = rng.next();
    if (nodeKindAt[i] !== -1) continue;
    const list = rules.get(biome[i] as number);
    if (!list) continue;
    let acc = 0;
    for (const rule of list) {
      acc += rule.density;
      if (roll < acc) {
        nodeKindAt[i] = rule.node;
        break;
      }
    }
  }
}

// ---------------------------------------------------------------------------------------
// Starting area

const OAK = NODE_INDEX.oak;
const PINE = NODE_INDEX.pine;
const ROCK = NODE_INDEX.rock;
const FISH = NODE_INDEX.fishShoal;

interface StartStats {
  water: number;
  trees: number;
  rocks: number;
  fertile: number;
  buildable: number;
}

function startStats(
  n: number,
  data: GameData,
  cx: number,
  cz: number,
  biome: Uint8Array,
  buildable: Uint8Array,
  fertility: Uint8Array,
  nodeKindAt: Int16Array,
): StartStats {
  const { radius, fertileThreshold } = data.worldGen.start;
  const stats: StartStats = { water: 0, trees: 0, rocks: 0, fertile: 0, buildable: 0 };
  const waterBiome = BIOME_IDS.map((id) => data.biomes[id].water);
  const r2 = radius * radius;
  for (let dz = -radius; dz <= radius; dz++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dz * dz > r2) continue;
      const x = cx + dx;
      const z = cz + dz;
      if (x < 0 || z < 0 || x >= n || z >= n) continue;
      const i = z * n + x;
      if (waterBiome[biome[i] as number]) stats.water++;
      const k = nodeKindAt[i] as number;
      if (k === OAK || k === PINE) stats.trees++;
      if (k === ROCK) stats.rocks++;
      if (buildable[i]) {
        stats.buildable++;
        if ((fertility[i] as number) >= fertileThreshold) stats.fertile++;
      }
    }
  }
  return stats;
}

function chooseStart(
  n: number,
  data: GameData,
  biome: Uint8Array,
  buildable: Uint8Array,
  fertility: Uint8Array,
  nodeKindAt: Int16Array,
): { x: number; z: number } {
  const s = data.worldGen.start;
  const margin = s.radius + 4;
  const area = Math.PI * s.radius * s.radius;
  const half = n / 2;
  let best = { x: Math.floor(half), z: Math.floor(half) };
  let bestScore = -Infinity;
  for (let z = margin; z < n - margin; z += 3) {
    for (let x = margin; x < n - margin; x += 3) {
      // The camp itself needs flat, buildable ground.
      let campOk = true;
      for (let dz = -2; dz <= 2 && campOk; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (!buildable[(z + dz) * n + x + dx]) {
            campOk = false;
            break;
          }
        }
      }
      if (!campOk) continue;
      const st = startStats(n, data, x, z, biome, buildable, fertility, nodeKindAt);
      const dx = (x - half) / half;
      const dz = (z - half) / half;
      const score =
        Math.min(st.water / s.minWaterTiles, 1) * 2 +
        Math.min(st.trees / s.minTrees, 1) +
        Math.min(st.rocks / Math.max(1, s.minRocks), 1) +
        Math.min(st.fertile / Math.max(1, s.minFertileTiles), 1) +
        (st.buildable / area) * 0.8 +
        (1 - Math.sqrt(dx * dx + dz * dz)) * 0.6;
      if (score > bestScore) {
        bestScore = score;
        best = { x, z };
      }
    }
  }
  return best;
}

/** Tops up the starting area so every seed has the essentials within reach. */
function guaranteeStart(
  n: number,
  data: GameData,
  rng: Rng,
  start: { x: number; z: number },
  biome: Uint8Array,
  buildable: Uint8Array,
  fertility: Uint8Array,
  nodeKindAt: Int16Array,
  isLake: Uint8Array,
  surface: Float32Array,
  grids: Grids,
): void {
  const s = data.worldGen.start;
  const ring: number[] = [];
  for (let dz = -s.radius; dz <= s.radius; dz++) {
    for (let dx = -s.radius; dx <= s.radius; dx++) {
      const d2 = dx * dx + dz * dz;
      if (d2 > s.radius * s.radius || d2 <= (CAMP_CLEARING_RADIUS + 2) * (CAMP_CLEARING_RADIUS + 2))
        continue;
      const x = start.x + dx;
      const z = start.z + dz;
      if (x >= 0 && z >= 0 && x < n && z < n) ring.push(z * n + x);
    }
  }
  rng.shuffle(ring);
  const stats = startStats(n, data, start.x, start.z, biome, buildable, fertility, nodeKindAt);

  if (stats.water < s.minWaterTiles) {
    // Dig a pond on the lowest buildable ground near the camp.
    const pondCenter = ring
      .filter((i) => buildable[i])
      .sort((a, b) => (grids.elevation[a] as number) - (grids.elevation[b] as number) || a - b)[0];
    if (pondCenter !== undefined) {
      const px = pondCenter % n;
      const pz = (pondCenter - px) / n;
      const pond: number[] = [];
      for (let dz = 0; dz < 2; dz++)
        for (let dx = 0; dx < 2; dx++)
          if (px + dx < n && pz + dz < n) pond.push((pz + dz) * n + px + dx);
      const level = Math.min(...pond.map((i) => grids.elevation[i] as number)) - 0.004;
      for (const i of pond) {
        isLake[i] = 1;
        surface[i] = level;
        biome[i] = BIOME_INDEX.lake;
        buildable[i] = 0;
        fertility[i] = 0;
        nodeKindAt[i] = -1;
      }
      lowerBeds(grids, isLake, surface, 0.01);
    }
  }

  const topUp = (missing: number, kind: NodeKindId, allowed: (i: number) => boolean) => {
    for (const i of ring) {
      if (missing <= 0) break;
      if (nodeKindAt[i] === -1 && allowed(i)) {
        nodeKindAt[i] = NODE_INDEX[kind];
        missing--;
      }
    }
  };
  const landBuildable = (i: number) => buildable[i] === 1;
  topUp(s.minTrees - stats.trees, 'oak', landBuildable);
  topUp(s.minRocks - stats.rocks, 'rock', landBuildable);

  if (stats.fertile < s.minFertileTiles) {
    let missing = s.minFertileTiles - stats.fertile;
    const farmable = ring
      .filter((i) => buildable[i] && (fertility[i] as number) < s.fertileThreshold)
      .sort((a, b) => (fertility[b] as number) - (fertility[a] as number) || a - b);
    for (const i of farmable) {
      if (missing-- <= 0) break;
      fertility[i] = s.fertileThreshold;
      if (biome[i] === BIOME_INDEX.grassland) biome[i] = BIOME_INDEX.meadow;
    }
  }
}

// ---------------------------------------------------------------------------------------
// Points of interest

function placePois(
  n: number,
  data: GameData,
  rng: Rng,
  sizeId: WorldSizeId,
  start: { x: number; z: number },
  biome: Uint8Array,
  buildable: Uint8Array,
  nodeKindAt: Int16Array,
): PointOfInterest[] {
  const pois: PointOfInterest[] = [];
  for (const kindId of POI_KIND_IDS) {
    const kind = data.poiKinds[kindId];
    const allowed = new Set(kind.biomes.map((b) => BIOME_INDEX[b]));
    const margin = kind.radius + 2;
    let placed = 0;
    for (let attempt = 0; attempt < 4000 && placed < kind.count[sizeId]; attempt++) {
      const x = rng.int(margin, n - margin);
      const z = rng.int(margin, n - margin);
      const i = z * n + x;
      if (!allowed.has(biome[i] as number) || !buildable[i]) continue;
      const ds = Math.sqrt((x - start.x) * (x - start.x) + (z - start.z) * (z - start.z));
      // Shrink the required distance on small maps rather than failing to place.
      if (ds < Math.min(kind.minDistanceFromStart, n * 0.3)) continue;
      if (
        pois.some(
          (p) =>
            Math.sqrt((p.x - x) * (p.x - x) + (p.z - z) * (p.z - z)) < p.radius + kind.radius + 6,
        )
      )
        continue;
      pois.push({ id: pois.length, kind: kindId, x, z, radius: kind.radius });
      placed++;
      // Clear the site itself so it can be seen and visited.
      const clear = Math.max(1, Math.floor(kind.radius / 2));
      for (let dz = -clear; dz <= clear; dz++) {
        for (let dx = -clear; dx <= clear; dx++) {
          const j = (z + dz) * n + x + dx;
          if (nodeKindAt[j] !== FISH) nodeKindAt[j] = -1;
        }
      }
    }
  }
  return pois;
}

function toBytes(values: Float32Array): Uint8Array {
  const out = new Uint8Array(values.length);
  for (let i = 0; i < values.length; i++) out[i] = Math.round(clamp01(values[i] as number) * 255);
  return out;
}
