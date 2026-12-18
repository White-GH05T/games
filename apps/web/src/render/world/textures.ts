import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { layoutRandom } from './models';

/*
 * Procedural textures generated at load time: no image assets to download.
 */

function canvas2d(size: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return { canvas, ctx };
}

/**
 * A greyscale, tileable ground detail texture multiplied over the terrain's vertex
 * colours: soft blotches with short grass strokes and specks, so open ground reads as a
 * painted surface instead of flat colour. Averages a little under white; the terrain
 * material brightens it back (`level`).
 */
export function createGroundDetailTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const { canvas, ctx } = canvas2d(size);
  const rand = layoutRandom(0x51f15e);
  ctx.fillStyle = 'rgb(222,222,222)';
  ctx.fillRect(0, 0, size, size);
  // Draws a shape at its position and at the wrapped copies, so the texture tiles.
  const wrapped = (x: number, y: number, r: number, draw: (x: number, y: number) => void) => {
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox + r < 0 || x + ox - r > size || y + oy + r < 0 || y + oy - r > size) continue;
        draw(x + ox, y + oy);
      }
    }
  };
  // Soft light and dark blotches.
  for (let i = 0; i < 70; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 10 + rand() * 30;
    const v = rand() < 0.5 ? 190 + rand() * 20 : 236 + rand() * 19;
    wrapped(x, y, r, (px, py) => {
      const g = ctx.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, `rgba(${v},${v},${v},0.55)`);
      g.addColorStop(1, `rgba(${v},${v},${v},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(px - r, py - r, r * 2, r * 2);
    });
  }
  // Short blade strokes, leaning roughly one way like wind-combed grass.
  ctx.lineCap = 'round';
  for (let i = 0; i < 1400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 2 + rand() * 4;
    const a = -Math.PI / 2 + (rand() - 0.5) * 0.9;
    const v = rand() < 0.55 ? 160 + rand() * 40 : 240 + rand() * 15;
    ctx.strokeStyle = `rgba(${v},${v},${v},${0.35 + rand() * 0.35})`;
    ctx.lineWidth = 0.8 + rand() * 0.8;
    wrapped(x, y, len, (px, py) => {
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
      ctx.stroke();
    });
  }
  // Specks of grit.
  for (let i = 0; i < 500; i++) {
    const v = 150 + rand() * 50;
    ctx.fillStyle = `rgba(${v},${v},${v},0.5)`;
    ctx.fillRect(rand() * size, rand() * size, 1.2, 1.2);
  }
  const texture = new DynamicTexture('ground-detail', canvas, scene, true);
  texture.update(false);
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 4;
  return texture;
}

/** A tileable ripple normal map generated from summed sine waves. */
export function createWaterNormalMap(scene: Scene): DynamicTexture {
  const size = 128;
  const { canvas, ctx } = canvas2d(size);
  const image = ctx.createImageData(size, size);
  const height = (x: number, y: number) => {
    const u = (x / size) * Math.PI * 2;
    const v = (y / size) * Math.PI * 2;
    return (
      Math.sin(u * 3 + Math.sin(v * 2) * 0.8) * 0.5 +
      Math.sin(v * 4 + u * 1) * 0.3 +
      Math.sin((u - v) * 5) * 0.2 +
      Math.sin(u * 7 + v * 3) * 0.08
    );
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = height(x + 1, y) - height(x - 1, y);
      const dy = height(x, y + 1) - height(x, y - 1);
      const nx = -dx * 2;
      const ny = -dy * 2;
      const len = Math.hypot(nx, ny, 1);
      const o = (y * size + x) * 4;
      image.data[o] = ((nx / len) * 0.5 + 0.5) * 255;
      image.data[o + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      image.data[o + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new DynamicTexture('water-normals', canvas, scene, true);
  texture.update(false);
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.level = 0.4;
  return texture;
}
