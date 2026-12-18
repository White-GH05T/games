import type { SeasonDef } from '@frontier/game-data';

export type RGB = readonly [number, number, number];

export interface Daylight {
  /** Direction the sunlight travels (from the sun towards the ground), normalized. */
  readonly lightDirection: { x: number; y: number; z: number };
  readonly lightIntensity: number;
  readonly lightColor: RGB;
  readonly ambientIntensity: number;
  readonly skyColor: RGB;
  readonly groundColor: RGB;
  /** 0 at night, 1 in full day; useful for fading effects. */
  readonly dayFactor: number;
}

const NIGHT_SKY: RGB = [0.04, 0.06, 0.12];
const DAWN_SKY: RGB = [0.86, 0.55, 0.36];
const DAY_SKY: RGB = [0.62, 0.74, 0.82];
const SUN_DAY: RGB = [1, 0.94, 0.82];
const SUN_LOW: RGB = [1, 0.64, 0.38];
const MOON: RGB = [0.55, 0.65, 0.95];

const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/**
 * Sun position and lighting for an hour of day (fractional, 0–24) in a season. Longer
 * days put the sun higher at noon, so summer light is bright and winter light low. The
 * sun stays fairly low and to one side even at noon, so buildings and trees cast long,
 * diagonal shadows that give the scene depth; the sky's ambient light keeps the shaded
 * side readable.
 */
export function computeDaylight(hour: number, season: SeasonDef): Daylight {
  const dayLength = season.sunsetHour - season.sunriseHour;
  const progress = (hour - season.sunriseHour) / dayLength;
  const maxElevation = ((22 + clamp01((dayLength - 8) / 8) * 30) * Math.PI) / 180;

  if (progress > 0 && progress < 1) {
    const elevation = Math.sin(Math.PI * progress) * maxElevation;
    const azimuth = Math.PI * progress; // east at sunrise → west at sunset
    const sun = {
      x: Math.cos(azimuth) * Math.cos(elevation),
      y: Math.sin(elevation),
      z: 0.65 * Math.cos(elevation),
    };
    const len = Math.hypot(sun.x, sun.y, sun.z);
    const height = clamp01(sun.y / 0.35); // how far above the horizon, saturating early
    return {
      lightDirection: { x: -sun.x / len, y: -sun.y / len, z: -sun.z / len },
      lightIntensity: 0.3 + 0.9 * height,
      lightColor: mix(SUN_LOW, SUN_DAY, height),
      ambientIntensity: 0.38 + 0.3 * height,
      skyColor: mix(DAWN_SKY, DAY_SKY, height),
      groundColor: mix([0.22, 0.16, 0.1], [0.36, 0.33, 0.24], height),
      dayFactor: height,
    };
  }

  // Night: dim, cool moonlight from a fixed high angle. Blend sky colour near twilight.
  const hoursFromTwilight = Math.min(
    Math.abs(hour - season.sunsetHour),
    Math.abs(hour + 24 - season.sunsetHour),
    Math.abs(hour - season.sunriseHour),
    Math.abs(hour - 24 - season.sunriseHour),
  );
  const twilight = clamp01(1 - hoursFromTwilight / 1.25);
  return {
    lightDirection: { x: 0.3, y: -0.85, z: 0.43 },
    lightIntensity: 0.22,
    lightColor: MOON,
    ambientIntensity: 0.22 + 0.08 * twilight,
    skyColor: mix(NIGHT_SKY, DAWN_SKY, twilight * 0.6),
    groundColor: [0.05, 0.05, 0.08],
    dayFactor: 0,
  };
}
