import type { WeatherKindDef } from '@frontier/game-data';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { ParticleSystem } from '@babylonjs/core/Particles/particleSystem';
import '@babylonjs/core/Particles/particleSystemComponent';
import type { Scene } from '@babylonjs/core/scene';

/** The visual state of the sky, eased towards the current weather's targets. */
export interface SkyState {
  /** 0 (clear) to 1 (overcast): dims the sun and greys the sky. */
  clouds: number;
  /** 0 to 1: scene fog. */
  fog: number;
  /** Extra ambient light from a lightning flash, decaying quickly. */
  flash: number;
}

/** Half the width of the falling-weather box around the camera's focus, in tiles. */
const SPAN = 40;
/** Seconds for the sky and the precipitation to settle on a new weather. */
const EASE_SECONDS = 4;

function rainTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('rain-streak', { width: 8, height: 64 }, scene, false);
  const ctx = tex.getContext();
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(255,255,255,1)');
  ctx.fillStyle = g;
  ctx.fillRect(3, 0, 2, 64);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

function snowTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('snow-flake', { width: 32, height: 32 }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.7)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

/**
 * Rain, snow, cloud cover, fog and lightning. Purely visual: it shows the weather the
 * simulation reports and never affects the game. Precipitation falls in a box that follows
 * the camera's focus, so its cost does not grow with the map.
 */
export class WeatherView {
  readonly sky: SkyState = { clouds: 0, fog: 0, flash: 0 };
  private readonly rain: ParticleSystem;
  private readonly snow: ParticleSystem;
  private target: WeatherKindDef['visual'] | null = null;
  private rainLevel = 0;
  private snowLevel = 0;
  /** 0.5 on low quality: fewer particles. */
  private density = 1;
  private nextFlash = 5;

  constructor(private readonly scene: Scene) {
    this.rain = this.makeRain();
    this.snow = this.makeSnow();
  }

  private makeRain(): ParticleSystem {
    const ps = new ParticleSystem('rain', 9000, this.scene);
    ps.particleTexture = rainTexture(this.scene);
    ps.emitter = Vector3.Zero();
    ps.createBoxEmitter(
      new Vector3(-0.08, -1, 0.05),
      new Vector3(-0.04, -1, 0.1),
      new Vector3(-SPAN, 14, -SPAN),
      new Vector3(SPAN, 18, SPAN),
    );
    ps.minLifeTime = 0.8;
    ps.maxLifeTime = 1.0;
    ps.minEmitPower = 18;
    ps.maxEmitPower = 22;
    ps.minSize = 1.1;
    ps.maxSize = 1.5;
    ps.minScaleX = 0.05;
    ps.maxScaleX = 0.06;
    ps.billboardMode = ParticleSystem.BILLBOARDMODE_Y;
    ps.color1 = new Color4(0.75, 0.82, 0.95, 0.55);
    ps.color2 = new Color4(0.65, 0.72, 0.85, 0.4);
    ps.colorDead = new Color4(0.65, 0.72, 0.85, 0);
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ps.emitRate = 0;
    ps.start();
    return ps;
  }

  private makeSnow(): ParticleSystem {
    const ps = new ParticleSystem('snow', 8000, this.scene);
    ps.particleTexture = snowTexture(this.scene);
    ps.emitter = Vector3.Zero();
    ps.createBoxEmitter(
      new Vector3(-0.3, -1, -0.3),
      new Vector3(0.3, -1, 0.3),
      new Vector3(-SPAN, 12, -SPAN),
      new Vector3(SPAN, 16, SPAN),
    );
    ps.minLifeTime = 6;
    ps.maxLifeTime = 8;
    ps.minEmitPower = 1.6;
    ps.maxEmitPower = 2.4;
    ps.minSize = 0.14;
    ps.maxSize = 0.26;
    ps.minAngularSpeed = -1;
    ps.maxAngularSpeed = 1;
    ps.color1 = new Color4(1, 1, 1, 0.95);
    ps.color2 = new Color4(0.9, 0.94, 1, 0.8);
    ps.colorDead = new Color4(1, 1, 1, 0);
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ps.emitRate = 0;
    ps.start();
    return ps;
  }

  /** Shows the given weather; the sky and precipitation ease over to it. */
  setWeather(kind: WeatherKindDef | null): void {
    this.target = kind?.visual ?? null;
  }

  setQuality(quality: 'low' | 'medium' | 'high'): void {
    this.density = quality === 'low' ? 0.4 : quality === 'medium' ? 0.7 : 1;
  }

  /** Moves the precipitation with the camera and eases everything towards the target. */
  update(dt: number, focus: { x: number; y: number; z: number }, dayFactor: number): void {
    const t = this.target;
    const k = Math.min(1, dt / EASE_SECONDS);
    const ease = (from: number, to: number) => from + (to - from) * k;
    const intensity = t?.intensity ?? 0;
    this.rainLevel = ease(this.rainLevel, t?.precipitation === 'rain' ? intensity : 0);
    this.snowLevel = ease(this.snowLevel, t?.precipitation === 'snow' ? intensity : 0);
    this.sky.clouds = ease(this.sky.clouds, t?.clouds ?? 0);
    this.sky.fog = ease(this.sky.fog, t?.fog ?? 0);

    (this.rain.emitter as Vector3).set(focus.x, focus.y, focus.z);
    (this.snow.emitter as Vector3).set(focus.x, focus.y, focus.z);
    this.rain.emitRate = Math.round(9000 * this.rainLevel * this.density);
    this.snow.emitRate = Math.round(1100 * this.snowLevel * this.density);
    // Rain is harder to see at night; keep a faint sheen rather than glowing streaks.
    const alpha = 0.3 + 0.45 * dayFactor;
    this.rain.color1.a = alpha;
    this.rain.color2.a = alpha * 0.75;

    this.sky.flash = Math.max(0, this.sky.flash - dt * 6);
    if (t?.lightning) {
      this.nextFlash -= dt;
      if (this.nextFlash <= 0) {
        this.sky.flash = 1;
        this.nextFlash = 3 + Math.random() * 8;
      }
    }
  }

  dispose(): void {
    for (const ps of [this.rain, this.snow]) {
      ps.particleTexture?.dispose();
      ps.dispose();
    }
  }
}
