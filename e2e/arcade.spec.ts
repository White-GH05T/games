import { expect, test } from '@playwright/test';

test('home page lists every game in the "My games" panel', async ({ page }) => {
  await page.goto('/');
  const panel = page.getByTestId('games-panel');
  await expect(panel.getByRole('heading', { name: 'My games' })).toBeVisible();
  for (const title of ['Frontier', 'Carrom', 'Hole It']) {
    await expect(panel.getByRole('heading', { name: title })).toBeVisible();
  }
});

test('carrom: the player can shoot and the turn resolves', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play Carrom' }).click();
  const canvas = page.getByTestId('carrom-canvas');
  await expect(canvas).toBeVisible();
  await expect(page.getByTestId('carrom-message')).toContainText('Your break');

  // Pull back from below the striker to break straight up the board.
  const box = (await canvas.boundingBox())!;
  const scale = Math.min(box.width, box.height) / 844;
  const x = box.x + box.width / 2;
  const y = box.y + (box.height - 740 * scale) / 2 + 638 * scale;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 150, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByTestId('carrom-message')).not.toContainText('Your break', {
    timeout: 20_000,
  });

  await page.getByRole('button', { name: 'Back to games' }).click();
  await expect(page.getByTestId('games-panel')).toBeVisible();
});

test('hole it: the round starts and the clock runs', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play Hole It' }).click();
  await page.getByRole('button', { name: 'Start devouring' }).click();
  await expect(page.getByTestId('holeit-time')).toHaveText('2:00');
  await expect(page.getByTestId('holeit-time')).not.toHaveText('2:00', { timeout: 5_000 });
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
});
