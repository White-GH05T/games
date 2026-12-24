import type { Page } from '@playwright/test';

/**
 * Clicks a square of the 3D chess board. Pieces are clicked halfway up, clear of those in front
 * of them; empty squares on the ground, or the click may land on the next one. `side` is the
 * colour at the bottom of the screen.
 */
export async function clickSquare(
  page: Page,
  square: string,
  on: 'piece' | 'ground' = 'piece',
  side: 'white' | 'black' = 'white',
) {
  const box = (await page.getByLabel(/3D chess board/).boundingBox())!;
  const aspect = box.width / box.height;
  // The board's camera (see `fit` in the chess scene).
  const half = Math.tan(0.8 / 2);
  const away = Math.max(12.5, 5.6 / (half * Math.max(0.3, aspect)));
  const tilt = aspect < 1.1 ? 0.55 : 0.82;
  const facing = side === 'white' ? 1 : -1;
  const [x, y, z] = [
    (square.charCodeAt(0) - 97 - 3.5) * facing,
    (on === 'piece' ? 0.5 : 0.2) - away * Math.cos(tilt),
    (Number(square[1]) - 4.5) * facing + away * Math.sin(tilt),
  ];
  const depth = -y * Math.cos(tilt) + z * Math.sin(tilt);
  const right = x / (depth * half * aspect);
  const up = (y * Math.sin(tilt) + z * Math.cos(tilt)) / (depth * half);
  await page.mouse.click(
    box.x + ((right + 1) / 2) * box.width,
    box.y + ((1 - up) / 2) * box.height,
  );
}
