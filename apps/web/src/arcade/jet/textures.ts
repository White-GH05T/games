import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { CARRIER, noise } from './world';

/** Everything painted by hand: metal panels, the flight deck, grain, puffs of cloud and smoke. */

function paint(
  name: string,
  w: number,
  h: number,
  scene: Scene,
  draw: (c: CanvasRenderingContext2D) => void,
): DynamicTexture {
  const tex = new DynamicTexture(name, { width: w, height: h }, scene, true);
  draw(tex.getContext() as unknown as CanvasRenderingContext2D);
  tex.update(true);
  tex.wrapU = tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = 8;
  return tex;
}

/** The same "random" numbers every time. */
function dice(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Metal sheets with joints, rivets and a little wear. It repeats on all sides. */
export function panelTexture(scene: Scene, scale = 1, ink = 1) {
  const tex = paint('panels', 512, 512, scene, (c) => {
    const r = dice(11);
    c.fillStyle = '#f4f4f4';
    c.fillRect(0, 0, 512, 512);
    const cols = [0, 118, 214, 330, 436, 512];
    for (let i = 0; i + 1 < cols.length; i++) {
      let y = 0;
      while (y < 512) {
        const h = Math.min(512 - y, 60 + r() * 120);
        const v = 236 + r() * 19;
        c.fillStyle = `rgb(${v},${v},${v})`;
        c.fillRect(cols[i]!, y, cols[i + 1]! - cols[i]!, h);
        c.strokeStyle = `rgba(20,24,30,${0.42 * ink})`;
        c.lineWidth = 1.6;
        c.strokeRect(cols[i]! + 0.8, y + 0.8, cols[i + 1]! - cols[i]!, h);
        c.fillStyle = `rgba(20,24,30,${0.2 * ink})`;
        for (let x = cols[i]! + 9; x < cols[i + 1]! - 5; x += 13) c.fillRect(x, y + 6, 1.8, 1.8);
        if (r() < 0.3) {
          c.strokeStyle = 'rgba(20,24,30,0.3)';
          c.lineWidth = 1.2;
          c.strokeRect(cols[i]! + 22, y + h * 0.35, 34, Math.min(26, h * 0.4));
        }
        y += h;
      }
    }
    for (let i = 0; i < 46; i++) {
      const x = r() * 500;
      const y = r() * 420;
      const g = c.createLinearGradient(0, y, 0, y + 70);
      g.addColorStop(0, 'rgba(40,34,28,0.13)');
      g.addColorStop(1, 'rgba(40,34,28,0)');
      c.fillStyle = g;
      c.fillRect(x, y, 2 + r() * 7, 70);
    }
  });
  tex.uScale = tex.vScale = scale;
  return tex;
}

/** Rough ground: a grey that is multiplied with the colour of the land. */
export function grainTexture(scene: Scene) {
  return paint('grain', 256, 256, scene, (c) => {
    const img = c.createImageData(256, 256);
    const wave = (v: number) => Math.abs(v - 128) / 128;
    for (let y = 0; y < 256; y++)
      for (let x = 0; x < 256; x++) {
        // Mirrored halves, so that the edges meet.
        const n =
          noise(wave(x) * 24, wave(y) * 24) * 0.5 +
          noise(wave(x) * 61 + 9, wave(y) * 61 + 4) * 0.3 +
          noise(x * 0.9, y * 0.9) * 0.2;
        const v = 178 + n * 90;
        const i = (y * 256 + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.min(255, v);
        img.data[i + 3] = 255;
      }
    c.putImageData(img, 0, 0);
  });
}

/** The flight deck seen from above: 48 units wide and 192 long. */
export function deckTexture(scene: Scene) {
  const W = 1024;
  const H = 2048;
  const px = (x: number) => ((x + 24) / 48) * W;
  // Rows of a canvas run from the bow back.
  const py = (z: number) => H - ((z + 96) / 192) * H;
  const tex = paint('deck', W, H, scene, (c) => {
    const r = dice(5);
    c.fillStyle = '#3d4247';
    c.fillRect(0, 0, W, H);
    for (let i = 0; i < 2600; i++) {
      const v = 50 + r() * 34;
      c.fillStyle = `rgba(${v},${v + 4},${v + 9},0.32)`;
      c.fillRect(r() * W, r() * H, 8 + r() * 60, 8 + r() * 46);
    }
    c.strokeStyle = 'rgba(20,22,25,0.35)';
    c.lineWidth = 1.5;
    for (let y = 0; y < H; y += 128) {
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(W, y);
      c.stroke();
    }
    const line = (x0: number, z0: number, x1: number, z1: number, w: number, color: string) => {
      c.strokeStyle = color;
      c.lineWidth = w;
      c.beginPath();
      c.moveTo(px(x0), py(z0));
      c.lineTo(px(x1), py(z1));
      c.stroke();
    };
    const white = 'rgba(232,234,232,0.86)';
    // Tyre marks where the jets touch down.
    for (let i = 0; i < 46; i++) {
      const x = (r() - 0.5) * 9;
      const z = -74 + r() * 34;
      line(x, z, x + (r() - 0.5) * 0.8, z + 10 + r() * 24, 5 + r() * 5, 'rgba(14,15,17,0.2)');
    }
    // Landing strip: edges, centre line, threshold.
    line(-9.4, -94, -9.4, 40, 11, white);
    line(9.4, -94, 9.4, 40, 11, white);
    for (let z = -90; z < 92; z += 11) line(0, z, 0, z + 6.4, 9, 'rgba(240,196,84,0.9)');
    for (let x = -8; x <= 8; x += 2) line(x, -92, x, -85, 14, white);
    // Red and white line that people stay behind.
    for (let z = -92; z < 60; z += 5) {
      line(11, z, 11, z + 2.5, 8, 'rgba(196,62,48,0.85)');
      line(11, z + 2.5, 11, z + 5, 8, white);
    }
    // Catapult tracks with their steam slots, and the blast shield behind them.
    for (const x of [-5.4, 5.4]) {
      line(x, 2, x, 92, 12, 'rgba(24,26,29,0.9)');
      line(x, 2, x, 92, 3, 'rgba(150,156,162,0.8)');
    }
    line(0, 2, 0, 94, 14, 'rgba(24,26,29,0.9)');
    line(0, 2, 0, 94, 4, 'rgba(170,176,182,0.85)');
    c.fillStyle = 'rgba(70,74,79,0.85)';
    c.fillRect(px(-6), py(-17), px(6) - px(-6), py(-21) - py(-17));
    for (let x = -6; x <= 6; x += 3) line(x, -21, x, -17, 3, 'rgba(24,26,29,0.7)');
    for (const z of [-21, -17]) line(-6, z, 6, z, 6, 'rgba(240,196,84,0.6)');
    // The arresting wires.
    for (const d of [-10, -3, 4, 11])
      line(-9, CARRIER.wires + d, 9, CARRIER.wires + d, 3.4, '#111316');
    // Lifts.
    c.strokeStyle = 'rgba(240,196,84,0.65)';
    c.lineWidth = 5;
    for (const [x, z] of [
      [12, -36],
      [12, 44],
      [-19.6, -36],
    ] as const)
      c.strokeRect(px(x), py(z + 9), px(x + 6.4) - px(x), py(z - 9) - py(z + 9));
    // Number near the bow, to be read from the air behind the ship.
    c.fillStyle = white;
    c.font = '700 330px system-ui, sans-serif';
    c.textAlign = 'center';
    c.save();
    c.translate(px(0), py(62));
    c.scale(1, 0.52);
    c.globalAlpha = 0.82;
    c.fillText('07', 0, 120);
    c.restore();
  });
  tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

/** A soft round spot. */
export function dotTexture(scene: Scene) {
  const tex = paint('dot', 64, 64, scene, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.6)');
    g.addColorStop(0.7, 'rgba(255,255,255,0.14)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.clearRect(0, 0, 64, 64);
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  });
  tex.hasAlpha = true;
  return tex;
}

/** A lumpy puff, for smoke and clouds: brighter at the top. */
export function puffTexture(scene: Scene) {
  const size = 256;
  const tex = paint('puff', size, size, scene, (c) => {
    c.clearRect(0, 0, size, size);
    const r = dice(23);
    const img = c.createImageData(size, size);
    const lumps = Array.from({ length: 13 }, () => {
      const a = r() * Math.PI * 2;
      const d = r() * 0.42;
      return [Math.cos(a) * d, Math.sin(a) * d * 0.8, 0.26 + r() * 0.24] as const;
    });
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const u = (x / size) * 2 - 1;
        const v = (y / size) * 2 - 1;
        let d = 0;
        for (const [lx, ly, lr] of lumps)
          d += Math.max(0, 1 - ((u - lx) ** 2 + (v - ly) ** 2) / (lr * lr * 2.2)) ** 2;
        const rough = noise(x / 34, y / 34) * 0.6 + noise(x / 15 + 5, y / 15) * 0.25;
        const fade = Math.max(0, 1 - (u * u + v * v)) ** 1.5;
        const a = Math.min(1, d * 1.05) * fade * (0.72 + rough * 0.6);
        const i = (y * size + x) * 4;
        const l = 226 - v * 26 + (rough - 0.4) * 22;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.max(150, Math.min(255, l));
        img.data[i + 3] = Math.round(Math.min(1, a) * 255);
      }
    c.putImageData(img, 0, 0);
  });
  tex.hasAlpha = true;
  return tex;
}

/** What shiny things reflect: a light sky over a dark ground. */
export function mirrorTexture(
  scene: Scene,
  top: string,
  horizon: string,
  ground: string,
  level: number,
) {
  const tex = paint('mirror', 64, 128, scene, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, top);
    g.addColorStop(0.42, horizon);
    g.addColorStop(0.5, '#ffffff');
    g.addColorStop(0.55, ground);
    g.addColorStop(1, '#07090c');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 128);
  });
  tex.level = level;
  tex.coordinatesMode = Texture.SPHERICAL_MODE;
  tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}
