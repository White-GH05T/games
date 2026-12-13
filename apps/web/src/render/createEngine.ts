import { Engine } from '@babylonjs/core/Engines/engine';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import type { RendererPreference } from '../state/settingsStore';

export interface CreatedEngine {
  engine: AbstractEngine;
  /** Human-readable backend name, shown in settings/diagnostics. */
  name: 'WebGPU' | 'WebGL2' | 'WebGL';
}

/** Creates a WebGPU engine where supported and requested, falling back to WebGL. */
export async function createEngine(
  canvas: HTMLCanvasElement,
  preference: RendererPreference,
  antialias: boolean,
): Promise<CreatedEngine> {
  if (preference !== 'webgl' && 'gpu' in navigator) {
    try {
      if (await WebGPUEngine.IsSupportedAsync) {
        const engine = new WebGPUEngine(canvas, {
          antialias,
          adaptToDeviceRatio: false,
          powerPreference: 'high-performance',
        });
        await engine.initAsync();
        return { engine, name: 'WebGPU' };
      }
    } catch (error) {
      console.warn('[renderer] WebGPU unavailable, falling back to WebGL:', error);
    }
  }
  const engine = new Engine(
    canvas,
    antialias,
    { stencil: true, powerPreference: 'high-performance', preserveDrawingBuffer: false },
    false,
  );
  return { engine, name: engine.webGLVersion >= 2 ? 'WebGL2' : 'WebGL' };
}
