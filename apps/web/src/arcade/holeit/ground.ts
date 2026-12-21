import { themeById, type ThemeId } from './themes';
import { CELL, GRID, ROAD, SIDEWALK, WORLD, makeRng, type Block, type City } from './world';

/**
 * Paints the ground of a Hole It world into one texture laid over the map: lanes, zones and
 * soft contact shadows under tall things.
 */

const TEXTURE_SIZE = 2048;

type Ctx = CanvasRenderingContext2D;
type Painter = (ctx: Ctx, city: City, rand: () => number) => void;

const centre = (b: Block) => ({ cx: b.x + b.size / 2, cy: b.y + b.size / 2 });

function disc(ctx: Ctx, x: number, y: number, r: number, fill: string) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function rounded(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

/** Random dots over a rectangle: flowers, sprinkles, moss. */
function dots(
  ctx: Ctx,
  rand: () => number,
  x: number,
  y: number,
  w: number,
  h: number,
  count: number,
  r: number,
  colors: readonly string[],
) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[Math.floor(rand() * colors.length)]!;
    ctx.beginPath();
    ctx.arc(x + rand() * w, y + rand() * h, r * (0.6 + rand() * 0.8), 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Lines along the middle of every lane, dashed or solid. */
function laneLines(ctx: Ctx, color: string, width: number, dash: number[] = []) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.beginPath();
  for (let i = 0; i <= GRID; i++) {
    const c = i * CELL + ROAD / 2;
    ctx.moveTo(0, c);
    ctx.lineTo(WORLD, c);
    ctx.moveTo(c, 0);
    ctx.lineTo(c, WORLD);
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

// ── City ─────────────────────────────────────────────────────────────────────

const paintCity: Painter = (ctx, city) => {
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
};

// ── Forest ───────────────────────────────────────────────────────────────────

const FOREST: Record<string, string> = {
  meadow: '#8cc95f',
  grove: '#4a8a3d',
  ancient: '#3c7a36',
  camp: '#7da552',
  rocks: '#8a9a6a',
};

const paintForest: Painter = (ctx, city, rand) => {
  ctx.fillStyle = '#5a9446';
  ctx.fillRect(0, 0, WORLD, WORLD);
  laneLines(ctx, '#a8865a', ROAD - 22);
  laneLines(ctx, '#bf9c6c', 18);
  for (const b of city.blocks) {
    const { cx, cy } = centre(b);
    rounded(ctx, b.x + 6, b.y + 6, b.size - 12, b.size - 12, 60, FOREST[b.kind] ?? '#5f9e48');
    switch (b.kind) {
      case 'meadow':
        dots(ctx, rand, b.x + 20, b.y + 20, b.size - 40, b.size - 40, 160, 2.5, [
          '#ffffff',
          '#ffd84d',
          '#ff8ac0',
          '#b77dff',
        ]);
        break;
      case 'camp':
        disc(ctx, cx, cy, 120, '#b08f5f');
        disc(ctx, cx - 30, cy + 40, 22, '#6b4a2a');
        break;
      case 'rocks':
        dots(ctx, rand, b.x + 30, b.y + 30, b.size - 60, b.size - 60, 30, 18, [
          '#9aa29a',
          '#7e8a78',
        ]);
        break;
      default:
        dots(ctx, rand, b.x + 20, b.y + 20, b.size - 40, b.size - 40, 60, 14, [
          'rgba(20,60,25,0.35)',
          'rgba(120,170,80,0.3)',
        ]);
    }
  }
};

// ── Sea ──────────────────────────────────────────────────────────────────────

const paintSea: Painter = (ctx, city, rand) => {
  ctx.fillStyle = '#2a86c8';
  ctx.fillRect(0, 0, WORLD, WORLD);
  laneLines(ctx, 'rgba(18,80,150,0.6)', ROAD - 10);
  // Little wave crests everywhere.
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < 700; i++) {
    const x = rand() * WORLD;
    const y = rand() * WORLD;
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 7, y - 5, x + 14, y);
  }
  ctx.stroke();
  for (const b of city.blocks) {
    const { cx, cy } = centre(b);
    switch (b.kind) {
      case 'beach':
        rounded(ctx, b.x + 4, b.y + 4, b.size - 8, b.size - 8, 70, '#7fdcef');
        rounded(ctx, b.x + 22, b.y + 22, b.size - 44, b.size - 44, 60, '#f2dca0');
        dots(ctx, rand, b.x + 30, b.y + 30, b.size - 60, b.size - 60, 90, 2, [
          '#e3c784',
          '#fff1c8',
        ]);
        break;
      case 'isle':
        disc(ctx, cx, cy, 165, '#7fdcef');
        disc(ctx, cx, cy, 140, '#f2dca0');
        disc(ctx, cx, cy, 95, '#8cc95f');
        break;
      case 'reef':
        rounded(ctx, b.x + 4, b.y + 4, b.size - 8, b.size - 8, 80, '#3cc4c4');
        dots(ctx, rand, b.x + 20, b.y + 20, b.size - 40, b.size - 40, 40, 16, [
          'rgba(255,140,170,0.45)',
          'rgba(255,220,120,0.4)',
          'rgba(180,140,255,0.4)',
        ]);
        break;
      case 'port': {
        rounded(ctx, b.x + 4, b.y + 4, b.size - 8, b.size - 8, 24, '#a87a4c');
        ctx.strokeStyle = 'rgba(60,35,15,0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let t = 14; t < b.size; t += 18) {
          ctx.moveTo(b.x + 4, b.y + t);
          ctx.lineTo(b.x + b.size - 4, b.y + t);
        }
        ctx.stroke();
        break;
      }
      default:
        rounded(ctx, b.x + 4, b.y + 4, b.size - 8, b.size - 8, 90, '#4fb8dc');
    }
  }
};

// ── Fruit picnic ─────────────────────────────────────────────────────────────

const paintFruit: Painter = (ctx, city) => {
  // Red-and-white gingham tablecloth.
  ctx.fillStyle = '#fff6f0';
  ctx.fillRect(0, 0, WORLD, WORLD);
  ctx.fillStyle = 'rgba(232,72,74,0.35)';
  for (let t = 0; t < WORLD; t += 40) {
    ctx.fillRect(t, 0, 20, WORLD);
    ctx.fillRect(0, t, WORLD, 20);
  }
  for (const b of city.blocks) {
    const { cx, cy } = centre(b);
    switch (b.kind) {
      case 'berries':
        disc(ctx, cx, cy, 165, '#e3e7ec');
        disc(ctx, cx, cy, 150, '#ffffff');
        disc(ctx, cx, cy, 120, '#f4f6f8');
        break;
      case 'citrus':
      case 'melons': {
        rounded(
          ctx,
          b.x + 10,
          b.y + 10,
          b.size - 20,
          b.size - 20,
          18,
          b.kind === 'citrus' ? '#c89a5a' : '#d9a86a',
        );
        ctx.strokeStyle = 'rgba(90,55,25,0.35)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let t = 40; t < b.size; t += 44) {
          ctx.moveTo(b.x + 10, b.y + t);
          ctx.lineTo(b.x + b.size - 10, b.y + t);
        }
        ctx.stroke();
        break;
      }
      case 'orchard':
        disc(ctx, cx, cy, 168, '#3f7fbf');
        disc(ctx, cx, cy, 150, '#5fa3d9');
        break;
      case 'tropic':
        rounded(ctx, b.x + 14, b.y + 14, b.size - 28, b.size - 28, 120, '#6fbf5a');
        break;
      default:
        rounded(ctx, b.x + 8, b.y + 8, b.size - 16, b.size - 16, 20, '#4f86d0');
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        for (let t = 8; t < b.size - 8; t += 36) {
          ctx.fillRect(b.x + t, b.y + 8, 16, b.size - 16);
          ctx.fillRect(b.x + 8, b.y + t, b.size - 16, 16);
        }
    }
  }
};

// ── Farm ─────────────────────────────────────────────────────────────────────

const FARM: Record<string, string> = {
  pasture: '#8fd16a',
  yard: '#c9a06a',
  homestead: '#9fd477',
  mill: '#a9cf6f',
  barnyard: '#b99560',
};

const paintFarm: Painter = (ctx, city, rand) => {
  ctx.fillStyle = '#8cc063';
  ctx.fillRect(0, 0, WORLD, WORLD);
  laneLines(ctx, '#b38b5d', ROAD - 26);
  laneLines(ctx, 'rgba(120,85,50,0.5)', 4, [10, 8]);
  for (const b of city.blocks) {
    if (b.kind === 'field') {
      rounded(ctx, b.x + 6, b.y + 6, b.size - 12, b.size - 12, 10, '#9b7246');
      ctx.fillStyle = '#7d5a36';
      for (let t = 14; t < b.size - 12; t += 37) ctx.fillRect(b.x + 6, b.y + t, b.size - 12, 14);
      continue;
    }
    rounded(ctx, b.x + 6, b.y + 6, b.size - 12, b.size - 12, 30, FARM[b.kind] ?? '#8fd16a');
    if (b.kind === 'pasture' || b.kind === 'homestead' || b.kind === 'mill')
      dots(ctx, rand, b.x + 20, b.y + 20, b.size - 40, b.size - 40, 60, 3, ['#ffffff', '#ffe14d']);
  }
};

// ── Candy land ───────────────────────────────────────────────────────────────

const CANDY: Record<string, string> = {
  sweets: '#ffc8e1',
  lollies: '#c8f2ff',
  choco: '#f5d6b8',
  village: '#dcc8ff',
  castle: '#fff3a8',
  bakery: '#b8f2d8',
};

const paintCandy: Painter = (ctx, city, rand) => {
  ctx.fillStyle = '#ffd6ea';
  ctx.fillRect(0, 0, WORLD, WORLD);
  // Chocolate rivers with a glossy swirl.
  laneLines(ctx, '#6b3b22', ROAD - 12);
  laneLines(ctx, '#8a5232', 6, [30, 22]);
  for (const b of city.blocks) {
    rounded(ctx, b.x + 6, b.y + 6, b.size - 12, b.size - 12, 70, CANDY[b.kind] ?? '#ffc8e1');
    dots(ctx, rand, b.x + 24, b.y + 24, b.size - 48, b.size - 48, 120, 2.5, [
      '#ff4b6e',
      '#3db5ff',
      '#ffe14d',
      '#5fd38a',
      '#b77dff',
    ]);
  }
};

// ── Desert ───────────────────────────────────────────────────────────────────

const paintDesert: Painter = (ctx, city, rand) => {
  ctx.fillStyle = '#e8c27a';
  ctx.fillRect(0, 0, WORLD, WORLD);
  laneLines(ctx, '#c99a5a', ROAD - 24);
  laneLines(ctx, 'rgba(120,80,40,0.35)', 3, [14, 10]);
  for (const b of city.blocks) {
    const { cx, cy } = centre(b);
    switch (b.kind) {
      case 'oasis':
        rounded(ctx, b.x + 6, b.y + 6, b.size - 12, b.size - 12, 80, '#e8cf8a');
        disc(ctx, cx, cy, 92, '#8cc95f');
        disc(ctx, cx, cy, 72, '#3d9be0');
        disc(ctx, cx - 18, cy - 14, 26, 'rgba(255,255,255,0.25)');
        break;
      case 'canyon':
        rounded(ctx, b.x + 6, b.y + 6, b.size - 12, b.size - 12, 40, '#d9864f');
        dots(ctx, rand, b.x + 30, b.y + 30, b.size - 60, b.size - 60, 26, 18, [
          'rgba(160,70,40,0.35)',
          'rgba(240,170,110,0.35)',
        ]);
        break;
      case 'pyramids':
      case 'temple': {
        rounded(ctx, b.x + 6, b.y + 6, b.size - 12, b.size - 12, 10, '#e3d0a0');
        ctx.strokeStyle = 'rgba(150,120,70,0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let t = 6; t <= b.size - 6; t += 34) {
          ctx.moveTo(b.x + t, b.y + 6);
          ctx.lineTo(b.x + t, b.y + b.size - 6);
          ctx.moveTo(b.x + 6, b.y + t);
          ctx.lineTo(b.x + b.size - 6, b.y + t);
        }
        ctx.stroke();
        break;
      }
      case 'camp':
        rounded(ctx, b.x + 6, b.y + 6, b.size - 12, b.size - 12, 60, '#dcb072');
        rounded(ctx, cx - 50, cy - 35, 100, 70, 8, '#c8483a');
        rounded(ctx, cx - 40, cy - 25, 80, 50, 6, '#e8b04a');
        break;
      default: {
        // Rippled dunes.
        ctx.strokeStyle = 'rgba(190,140,70,0.45)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let t = 20; t < b.size; t += 26) {
          ctx.moveTo(b.x, b.y + t);
          for (let x = 0; x <= b.size; x += 20)
            ctx.lineTo(b.x + x, b.y + t + Math.sin((x + t) * 0.05) * 6);
        }
        ctx.stroke();
      }
    }
  }
};

// ── Snowland ─────────────────────────────────────────────────────────────────

const paintSnow: Painter = (ctx, city, rand) => {
  ctx.fillStyle = '#f4f8fc';
  ctx.fillRect(0, 0, WORLD, WORLD);
  laneLines(ctx, '#d4e6f3', ROAD - 20);
  laneLines(ctx, 'rgba(120,150,180,0.35)', 3, [20, 10]);
  for (const b of city.blocks) {
    const { cx, cy } = centre(b);
    if (b.kind === 'lake') {
      rounded(ctx, b.x + 6, b.y + 6, b.size - 12, b.size - 12, 120, '#a8d8f0');
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 14; i++) {
        const x = b.x + 40 + rand() * (b.size - 80);
        const y = b.y + 40 + rand() * (b.size - 80);
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rand() - 0.5) * 70, y + (rand() - 0.5) * 70);
      }
      ctx.stroke();
      continue;
    }
    rounded(
      ctx,
      b.x + 6,
      b.y + 6,
      b.size - 12,
      b.size - 12,
      50,
      b.kind === 'firs' ? '#e3edf5' : '#ffffff',
    );
    if (b.kind === 'village') {
      ctx.fillStyle = '#d9e4ee';
      ctx.fillRect(cx - 14, b.y + 10, 28, b.size - 20);
      ctx.fillRect(b.x + 10, cy - 14, b.size - 20, 28);
    }
    dots(ctx, rand, b.x + 20, b.y + 20, b.size - 40, b.size - 40, 50, 10, [
      'rgba(170,200,230,0.3)',
      'rgba(255,255,255,0.8)',
    ]);
  }
};

// ── Space ────────────────────────────────────────────────────────────────────

const SPACE: Record<string, string> = {
  craters: '#8a8f9a',
  crystals: '#7a7f9a',
  aliens: '#7f9a86',
  base: '#a7adb8',
  launch: '#b8bcc4',
  station: '#9aa0ad',
};

const paintSpace: Painter = (ctx, city, rand) => {
  ctx.fillStyle = '#7d828d';
  ctx.fillRect(0, 0, WORLD, WORLD);
  // Glowing tracks between the zones.
  laneLines(ctx, '#3d4a6a', ROAD - 16);
  laneLines(ctx, '#5fd3ff', 4, [26, 18]);
  // Craters everywhere.
  for (let i = 0; i < 160; i++) {
    const x = rand() * WORLD;
    const y = rand() * WORLD;
    const r = 6 + rand() * 26;
    disc(ctx, x + r * 0.15, y + r * 0.15, r, 'rgba(255,255,255,0.12)');
    disc(ctx, x, y, r, 'rgba(40,44,56,0.3)');
  }
  for (const b of city.blocks) {
    const { cx, cy } = centre(b);
    rounded(ctx, b.x + 6, b.y + 6, b.size - 12, b.size - 12, 40, SPACE[b.kind] ?? '#8a8f9a');
    switch (b.kind) {
      case 'launch':
        disc(ctx, cx, cy, 70, '#f2c14e');
        disc(ctx, cx, cy, 60, '#3a3d45');
        disc(ctx, cx, cy, 44, '#b8bcc4');
        break;
      case 'base':
      case 'station': {
        ctx.strokeStyle = 'rgba(60,66,80,0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let t = 6; t <= b.size - 6; t += 40) {
          ctx.moveTo(b.x + t, b.y + 6);
          ctx.lineTo(b.x + t, b.y + b.size - 6);
          ctx.moveTo(b.x + 6, b.y + t);
          ctx.lineTo(b.x + b.size - 6, b.y + t);
        }
        ctx.stroke();
        break;
      }
      case 'aliens':
        dots(ctx, rand, b.x + 30, b.y + 30, b.size - 60, b.size - 60, 18, 20, [
          'rgba(122,224,90,0.45)',
          'rgba(95,211,255,0.35)',
        ]);
        break;
      case 'crystals':
        dots(ctx, rand, b.x + 20, b.y + 20, b.size - 40, b.size - 40, 80, 3, [
          '#7fdcff',
          '#ff8ac0',
          '#b77dff',
        ]);
        break;
      default:
        for (let i = 0; i < 6; i++) {
          const x = b.x + 50 + rand() * (b.size - 100);
          const y = b.y + 50 + rand() * (b.size - 100);
          const r = 20 + rand() * 30;
          disc(ctx, x + 4, y + 4, r, 'rgba(255,255,255,0.18)');
          disc(ctx, x, y, r, 'rgba(50,54,66,0.35)');
        }
    }
  }
};

const PAINTERS: Record<ThemeId, Painter> = {
  desert: paintDesert,
  snow: paintSnow,
  space: paintSpace,
  city: paintCity,
  forest: paintForest,
  sea: paintSea,
  fruit: paintFruit,
  farm: paintFarm,
  candy: paintCandy,
};

/** Paints the whole map, with `margin` world units of countryside around it. */
export function paintWorldMap(city: City, size: number, margin: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = TEXTURE_SIZE;
  canvas.height = TEXTURE_SIZE;
  const ctx = canvas.getContext('2d')!;
  const k = TEXTURE_SIZE / size;
  ctx.scale(k, k);
  ctx.translate(margin, margin);
  ctx.fillStyle = themeById(city.theme).outer;
  ctx.fillRect(-margin, -margin, size, size);
  PAINTERS[city.theme](ctx, city, makeRng(city.objects.length * 31 + 7));

  // Soft contact shadows under tall things ground them in the scene. They are drawn small
  // and scaled up, which blurs them for free.
  const shade = document.createElement('canvas');
  shade.width = 384;
  shade.height = 384;
  const sctx = shade.getContext('2d')!;
  const sk = shade.width / size;
  sctx.scale(sk, sk);
  sctx.translate(margin, margin);
  sctx.fillStyle = 'rgba(0,0,0,0.5)';
  for (const o of city.objects) {
    if (o.vx || o.vy || o.r < 14 || o.height < 22) continue;
    const quarter = Math.abs(Math.sin(o.rot)) > 0.7;
    const w = quarter ? o.h : o.w;
    const h = quarter ? o.w : o.h;
    const off = Math.min(30, o.height * 0.18);
    if (
      o.kind === 'house' ||
      o.kind === 'shop' ||
      o.kind === 'office' ||
      o.kind === 'tower' ||
      o.kind === 'kiosk'
    )
      sctx.fillRect(o.x - w / 2 + off * 0.5, o.y - h / 2 - off * 0.2, w + off * 0.4, h + off * 0.3);
    else {
      sctx.beginPath();
      sctx.ellipse(o.x + off * 0.6, o.y - off * 0.3, w * 0.55, h * 0.5, 0, 0, Math.PI * 2);
      sctx.fill();
    }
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
