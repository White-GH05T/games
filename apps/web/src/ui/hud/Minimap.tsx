import { gameData } from '@frontier/game-data';
import { borderTiles, territoryOf, type World } from '@frontier/simulation';
import { useEffect, useRef, type PointerEvent } from 'react';
import { biomePalette } from '../../render/world/palette';
import { useWorld } from '../../state/worldStore';

const SIZE_PX = 176;

/** Unexplored land on the minimap. */
const FOG: readonly [number, number, number] = [22, 25, 31];
/** The border of the settlement's territory. */
const BORDER: readonly [number, number, number] = [250, 199, 92];

/**
 * Renders the world's biomes, shaded by elevation, with resources and sites marked.
 * Unexplored land is dark, and sites on it are not shown. The territory's border is
 * drawn in gold.
 */
function paintTerrain(
  canvas: HTMLCanvasElement,
  world: World,
  explored: Uint8Array | null,
  searched: ReadonlySet<number>,
  border: readonly number[],
): void {
  const n = world.size;
  canvas.width = n;
  canvas.height = n;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const image = ctx.createImageData(n, n);
  const palette = biomePalette(gameData, 'summer');
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const i = z * n + x;
      const color = palette[world.biome[i] as number] ?? [1, 0, 1];
      const node = world.nodeAt[i] as number;
      const shade = (0.8 + (world.elevation[i] as number) * 0.4) * (node >= 0 ? 0.82 : 1);
      // Canvas y grows downwards; north (+z) is drawn at the top.
      const o = ((n - 1 - z) * n + x) * 4;
      if (explored && explored[i] !== 1) {
        image.data[o] = FOG[0];
        image.data[o + 1] = FOG[1];
        image.data[o + 2] = FOG[2];
        image.data[o + 3] = 255;
        continue;
      }
      image.data[o] = Math.min(255, color[0] * shade * 255);
      image.data[o + 1] = Math.min(255, color[1] * shade * 255);
      image.data[o + 2] = Math.min(255, color[2] * shade * 255);
      image.data[o + 3] = 255;
    }
  }
  for (const i of border) {
    const o = ((n - 1 - Math.floor(i / n)) * n + (i % n)) * 4;
    image.data[o] = BORDER[0];
    image.data[o + 1] = BORDER[1];
    image.data[o + 2] = BORDER[2];
  }
  ctx.putImageData(image, 0, 0);
  for (const poi of world.pois) {
    if (explored && explored[poi.z * n + poi.x] !== 1) continue;
    // Searched sites and cleared lairs are drawn faded: nothing more to find or fear.
    ctx.fillStyle = searched.has(poi.id)
      ? '#8a8576'
      : gameData.poiKinds[poi.kind].dangerous
        ? '#e0574a'
        : '#f2e6c8';
    ctx.fillRect(poi.x - 1, n - 1 - poi.z - 1, 3, 3);
  }
  ctx.fillStyle = '#f0a83a';
  ctx.fillRect(world.start.x - 2, n - 1 - world.start.z - 2, 5, 5);
}

/** Overview map: click to move the camera there. Shows what the camera currently sees. */
export function Minimap({ onNavigate }: { onNavigate: (x: number, z: number) => void }) {
  const world = useWorld((s) => s.world);
  const view = useWorld((s) => s.view);
  const explored = useWorld((s) => s.explored);
  const fogRevision = useWorld((s) => s.fogRevision);
  const sites = useWorld((s) => s.sites);
  const buildings = useWorld((s) => s.buildings);
  // Redraw when the claimed land changes (its key identifies it).
  const territoryKey = world ? territoryOf(world, gameData, buildings).key : '';
  const cleared = useWorld((s) => s.cleared);
  // Sites with nothing more to them: searched ruins and cleared lairs.
  const searchedKey = [...sites.filter((s) => s.finding !== null).map((s) => s.poi), ...cleared]
    .sort((a, b) => a - b)
    .join(',');
  const terrainRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!world || !terrainRef.current) return;
    const searched = new Set(searchedKey ? searchedKey.split(',').map(Number) : []);
    const territory = territoryOf(world, gameData, useWorld.getState().buildings);
    const border = borderTiles(territory.mask, world.size);
    paintTerrain(terrainRef.current, world, explored, searched, border);
  }, [world, explored, fogRevision, searchedKey, territoryKey]);

  if (!world) return null;
  const n = world.size;
  const scale = SIZE_PX / n;
  const footprint = view
    ?.map((p) => `${(p.x * scale).toFixed(1)},${((n - p.z) * scale).toFixed(1)}`)
    .join(' ');

  const navigate = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * n;
    const z = n - ((e.clientY - rect.top) / rect.height) * n;
    onNavigate(x, z);
  };

  return (
    <div
      className="panel pointer-events-auto absolute bottom-14 left-3 p-1.5"
      data-testid="minimap"
    >
      <div
        className="relative cursor-crosshair overflow-hidden rounded-md"
        style={{ width: SIZE_PX, height: SIZE_PX }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          navigate(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) navigate(e);
        }}
        role="img"
        aria-label="World map; click to move the camera"
      >
        <canvas
          ref={terrainRef}
          className="absolute inset-0 h-full w-full"
          style={{ imageRendering: 'pixelated' }}
        />
        <svg className="pointer-events-none absolute inset-0" width={SIZE_PX} height={SIZE_PX}>
          {footprint ? (
            <polygon
              points={footprint}
              fill="rgb(255 255 255 / 0.08)"
              stroke="rgb(255 255 255 / 0.85)"
              strokeWidth={1}
            />
          ) : null}
        </svg>
      </div>
    </div>
  );
}
