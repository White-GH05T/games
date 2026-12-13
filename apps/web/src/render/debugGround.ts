import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { CreateLineSystem } from '@babylonjs/core/Meshes/Builders/linesBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';

/**
 * DEV SCAFFOLDING (Phase 1): a flat tiled ground with orientation markers, so the camera,
 * lighting and shadows can be exercised before procedural terrain arrives in Phase 2.
 * Returns the meshes that should cast shadows.
 */
export function createDebugGround(scene: Scene, size: number): Mesh[] {
  const ground = CreateGround(
    'debug-ground',
    { width: size, height: size, subdivisions: 1 },
    scene,
  );
  ground.position.set(size / 2, 0, size / 2);
  const groundMat = new StandardMaterial('debug-ground-mat', scene);
  groundMat.diffuseColor = new Color3(0.36, 0.47, 0.3);
  groundMat.specularColor = Color3.Black();
  ground.material = groundMat;
  ground.receiveShadows = true;
  ground.isPickable = false;

  const lines: Vector3[][] = [];
  const step = 4;
  for (let i = 0; i <= size; i += step) {
    lines.push([new Vector3(i, 0.02, 0), new Vector3(i, 0.02, size)]);
    lines.push([new Vector3(0, 0.02, i), new Vector3(size, 0.02, i)]);
  }
  const grid = CreateLineSystem('debug-grid', { lines }, scene);
  grid.color = new Color3(0.2, 0.28, 0.18);
  grid.alpha = 0.55;
  grid.isPickable = false;

  // Coloured pillars on each edge make the four rotation steps easy to tell apart.
  const markers: [string, Color3, number, number][] = [
    ['north', new Color3(0.85, 0.3, 0.25), size / 2, size - 6],
    ['east', new Color3(0.9, 0.75, 0.3), size - 6, size / 2],
    ['south', new Color3(0.35, 0.55, 0.85), size / 2, 6],
    ['west', new Color3(0.85, 0.85, 0.85), 6, size / 2],
  ];
  const casters: Mesh[] = [];
  for (const [name, color, x, z] of markers) {
    const pillar = CreateBox(`marker-${name}`, { width: 2, depth: 2, height: 6 }, scene);
    pillar.position.set(x, 3, z);
    const mat = new StandardMaterial(`marker-${name}-mat`, scene);
    mat.diffuseColor = color;
    mat.specularColor = new Color3(0.1, 0.1, 0.1);
    pillar.material = mat;
    casters.push(pillar);
  }
  const camp = CreateBox('marker-camp', { width: 3, depth: 3, height: 1.5 }, scene);
  camp.position.set(size / 2, 0.75, size / 2);
  const campMat = new StandardMaterial('marker-camp-mat', scene);
  campMat.diffuseColor = new Color3(0.55, 0.38, 0.22);
  campMat.specularColor = Color3.Black();
  camp.material = campMat;
  casters.push(camp);

  scene.clearColor = new Color4(0.06, 0.08, 0.1, 1);
  return casters;
}
