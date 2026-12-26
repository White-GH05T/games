import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { SkyId } from './content';

/** The light of each time of day, and the sky and sea it falls on. */
export interface Sky {
  top: string;
  mid: string;
  horizon: string;
  /** Towards the sun or moon as it is drawn, and as it lights things. */
  sun: readonly [number, number, number];
  light: readonly [number, number, number];
  sunColor: string;
  /** Strength of the sunlight and of the light from the sky. */
  sunPower: number;
  skyPower: number;
  ground: string;
  deep: string;
  shallow: string;
  cloud: string;
  cloudShade: string;
  /** How much of the sky is cloudy, 0..1. */
  cover: number;
  haze: number;
  stars: number;
  rain: boolean;
}

export const SKY: Record<SkyId, Sky> = {
  dusk: {
    top: '#1c2a4d',
    mid: '#5f5878',
    horizon: '#d79a72',
    sun: [-0.3, 0.09, 0.95],
    light: [-0.62, 0.5, 0.6],
    sunColor: '#ffbe85',
    sunPower: 1.15,
    skyPower: 0.62,
    ground: '#3a3340',
    deep: '#0d1c2c',
    shallow: '#24505c',
    cloud: '#e8b698',
    cloudShade: '#5c5570',
    cover: 0.46,
    haze: 0.00021,
    stars: 0.25,
    rain: false,
  },
  day: {
    top: '#24588f',
    mid: '#6496bd',
    horizon: '#bccfda',
    sun: [-0.45, 0.62, 0.64],
    light: [-0.5, 0.75, 0.42],
    sunColor: '#fff3dc',
    sunPower: 1.2,
    skyPower: 0.78,
    ground: '#4a545a',
    deep: '#0b3047',
    shallow: '#1f6b78',
    cloud: '#ffffff',
    cloudShade: '#a9b9c6',
    cover: 0.42,
    haze: 0.00019,
    stars: 0,
    rain: false,
  },
  dawn: {
    top: '#3a5a86',
    mid: '#8a93ab',
    horizon: '#e3bda2',
    sun: [0.42, 0.13, 0.9],
    light: [0.6, 0.52, 0.55],
    sunColor: '#ffd9b0',
    sunPower: 1.1,
    skyPower: 0.7,
    ground: '#454250',
    deep: '#123245',
    shallow: '#2c6670',
    cloud: '#f6d8c4',
    cloudShade: '#85819a',
    cover: 0.4,
    haze: 0.00022,
    stars: 0.05,
    rain: false,
  },
  storm: {
    top: '#2c353f',
    mid: '#525d67',
    horizon: '#76828a',
    sun: [-0.2, 0.4, 0.9],
    light: [-0.3, 0.86, 0.4],
    sunColor: '#aab8c2',
    sunPower: 0.55,
    skyPower: 0.78,
    ground: '#30373c',
    deep: '#101d26',
    shallow: '#2f4a52',
    cloud: '#8f9aa2',
    cloudShade: '#4a545d',
    cover: 0.78,
    haze: 0.00036,
    stars: 0,
    rain: true,
  },
  night: {
    top: '#050912',
    mid: '#0f1a2f',
    horizon: '#24364f',
    sun: [0.34, 0.36, 0.87],
    light: [0.5, 0.75, 0.42],
    sunColor: '#c4d6f2',
    sunPower: 0.85,
    skyPower: 0.95,
    ground: '#1c2636',
    deep: '#050d17',
    shallow: '#17303d',
    cloud: '#5a6a82',
    cloudShade: '#1b2536',
    cover: 0.36,
    haze: 0.00023,
    stars: 1,
    rain: false,
  },
};

const SIZE = 256;

/** Repeating waves: their slopes in red and green, their height in blue, soft clouds in alpha. */
export function waveTexture(scene: Scene): RawTexture {
  const height = new Float32Array(SIZE * SIZE);
  const cloud = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      let h = 0;
      let c = 0;
      let amp = 0.5;
      for (let o = 0; o < 5; o++) {
        const cells = 8 << o;
        const n = tiled(x / SIZE, y / SIZE, cells, o + 1);
        // Folded noise has crests, like water.
        h += (1 - Math.abs(2 * n - 1)) * amp;
        c += tiled(x / SIZE, y / SIZE, 4 << o, o + 40) * amp;
        amp *= 0.5;
      }
      height[y * SIZE + x] = h;
      cloud[y * SIZE + x] = c;
    }
  const at = (x: number, y: number) => height[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)]!;
  const data = new Uint8Array(SIZE * SIZE * 4);
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4;
      data[i] = byte(0.5 + (at(x + 1, y) - at(x - 1, y)) * 4);
      data[i + 1] = byte(0.5 + (at(x, y + 1) - at(x, y - 1)) * 4);
      data[i + 2] = byte(at(x, y));
      data[i + 3] = byte(cloud[y * SIZE + x]!);
    }
  const tex = RawTexture.CreateRGBATexture(
    data,
    SIZE,
    SIZE,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  tex.wrapU = tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = 8;
  return tex;
}

/** Smooth random values between 0 and 1 that repeat after `cells` steps. */
function tiled(u: number, v: number, cells: number, seed: number): number {
  const x = u * cells;
  const y = v * cells;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const value = (a: number, b: number) => {
    let h = Math.imul((a % cells) + seed * 131, 374761393) + Math.imul(b % cells, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const top = value(xi, yi) * (1 - sx) + value(xi + 1, yi) * sx;
  const low = value(xi, yi + 1) * (1 - sx) + value(xi + 1, yi + 1) * sx;
  return top * (1 - sy) + low * sy;
}

const VERTEX = `
precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vPos;
void main() {
  vec4 p = world * vec4(position, 1.0);
  vPos = p.xyz;
  gl_Position = viewProjection * p;
}`;

const COMMON = `
precision highp float;
varying vec3 vPos;
uniform vec3 eye;
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform vec3 skyTop;
uniform vec3 skyMid;
uniform vec3 skyHorizon;
uniform float time;
uniform float simple;
uniform sampler2D waves;
vec3 skyAt(vec3 d) {
  float h = max(d.y, 0.0);
  vec3 c = mix(skyHorizon, skyMid, smoothstep(0.0, 0.26, h));
  c = mix(c, skyTop, smoothstep(0.14, 0.8, h));
  float s = max(dot(d, sunDir), 0.0);
  return c + sunColor * (pow(s, 5.0) * 0.16 + pow(s, 60.0) * 0.26);
}
float grain(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}`;

const SKY_FRAGMENT = `${COMMON}
uniform vec3 cloudColor;
uniform vec3 cloudShade;
uniform float cover;
uniform float stars;
void main() {
  vec3 d = normalize(vPos - eye);
  vec3 c = skyAt(vec3(d.x, max(d.y, 0.0), d.z));
  float s = max(dot(d, sunDir), 0.0);
  if (stars > 0.0 && d.y > 0.0) {
    vec3 q = d * 190.0;
    vec3 cell = floor(q);
    float r = fract(sin(dot(cell, vec3(12.99, 78.23, 37.72))) * 43758.55);
    float near = 1.0 - smoothstep(0.05, 0.42, length(fract(q) - 0.5));
    float on = step(0.988, r) * near * (0.35 + 0.65 * fract(r * 511.0));
    c += vec3(0.85, 0.9, 1.0) * on * stars * smoothstep(0.02, 0.3, d.y);
  }
  c += sunColor * smoothstep(0.99958, 0.99978, s) * 1.3;
  if (d.y > 0.004 && simple < 0.5) {
    vec2 uv = d.xz / (d.y + 0.14) * 0.05;
    float n = texture2D(waves, uv + time * 0.00035).a * 0.62
      + texture2D(waves, uv * 2.7 - time * 0.0006).a * 0.26
      + texture2D(waves, uv * 7.1 + time * 0.0009).a * 0.12;
    float edge = 0.86 - cover * 0.56;
    float a = smoothstep(edge, edge + 0.2, n) * smoothstep(0.004, 0.16, d.y);
    float lit = texture2D(waves, uv + sunDir.xz * 0.012 + time * 0.00035).a;
    vec3 k = mix(cloudShade, cloudColor, clamp(0.55 + (n - lit) * 2.6 + pow(s, 8.0) * 0.5, 0.0, 1.0));
    c = mix(c, k, a * 0.78);
  }
  c += (grain(gl_FragCoord.xy) - 0.5) / 170.0;
  gl_FragColor = vec4(c, 1.0);
}`;

const SEA_FRAGMENT = `${COMMON}
uniform vec3 deep;
uniform vec3 shallow;
uniform float haze;
void main() {
  vec3 view = eye - vPos;
  float dist = length(view);
  view /= dist;
  vec2 p = vPos.xz;
  vec4 a = texture2D(waves, p * 0.0017 + time * vec2(0.0022, 0.0035));
  vec4 b = texture2D(waves, p * 0.0071 + time * vec2(-0.009, 0.007));
  vec4 c = simple < 0.5 ? texture2D(waves, p * 0.031 + time * vec2(0.024, -0.02)) : b.yxzw;
  float near = 1.0 - smoothstep(60.0, 700.0, dist);
  vec2 slope = (a.xy - 0.5) * 0.34 + (b.xy - 0.5) * 0.42 + (c.xy - 0.5) * 0.5 * near;
  float calm = 1.0 / (1.0 + dist * 0.0012);
  vec3 n = normalize(vec3(-slope.x * calm, 0.72, -slope.y * calm));
  vec3 r = reflect(-view, n);
  r.y = abs(r.y);
  float fresnel = 0.03 + 0.9 * pow(1.0 - max(dot(n, view), 0.0), 4.2);
  float crest = a.z * 0.45 + b.z * 0.35 + c.z * 0.2;
  vec3 water = mix(deep, shallow, smoothstep(0.42, 0.82, crest) * 0.62);
  vec3 col = mix(water, skyAt(r) * 0.92, clamp(fresnel, 0.0, 1.0));
  float glint = max(dot(r, sunDir), 0.0);
  col += sunColor * (pow(glint, 180.0) * 0.9 + pow(glint, 26.0) * 0.1);
  float foam = smoothstep(0.7, 0.82, b.z * 0.55 + c.z * 0.45) * near;
  col = mix(col, mix(skyHorizon, vec3(1.0), 0.35), foam * 0.24);
  float f = 1.0 - exp(-dist * dist * haze * haze);
  col = mix(col, skyAt(vec3(-view.x, 0.0, -view.z)), f);
  col += (grain(gl_FragCoord.xy) - 0.5) / 170.0;
  gl_FragColor = vec4(col, 1.0);
}`;

const UNIFORMS = [
  'world',
  'viewProjection',
  'eye',
  'sunDir',
  'sunColor',
  'skyTop',
  'skyMid',
  'skyHorizon',
  'time',
  'cloudColor',
  'cloudShade',
  'cover',
  'stars',
  'deep',
  'shallow',
  'haze',
  'simple',
];

function shader(name: string, scene: Scene, fragmentSource: string, waves: RawTexture) {
  const mat = new ShaderMaterial(
    name,
    scene,
    { vertexSource: VERTEX, fragmentSource },
    { attributes: ['position'], uniforms: UNIFORMS, samplers: ['waves'] },
  );
  mat.setTexture('waves', waves);
  mat.setFloat('simple', 0);
  mat.backFaceCulling = false;
  return mat;
}

export const skyMaterial = (scene: Scene, waves: RawTexture) =>
  shader('jet-sky', scene, SKY_FRAGMENT, waves);
export const seaMaterial = (scene: Scene, waves: RawTexture) =>
  shader('jet-sea', scene, SEA_FRAGMENT, waves);

export function applySky(mats: readonly ShaderMaterial[], s: Sky) {
  const c = (hex: string) => Color3.FromHexString(hex);
  for (const m of mats) {
    m.setVector3('sunDir', new Vector3(...s.sun).normalize());
    m.setColor3('sunColor', c(s.sunColor));
    m.setColor3('skyTop', c(s.top));
    m.setColor3('skyMid', c(s.mid));
    m.setColor3('skyHorizon', c(s.horizon));
    m.setColor3('cloudColor', c(s.cloud));
    m.setColor3('cloudShade', c(s.cloudShade));
    m.setFloat('cover', s.cover);
    m.setFloat('stars', s.stars);
    m.setColor3('deep', c(s.deep));
    m.setColor3('shallow', c(s.shallow));
    m.setFloat('haze', s.haze);
  }
}
