import { expect, test, type Page } from '@playwright/test';

/** Reads the HUD clock ("HH:MM") as minutes since midnight. */
async function clockMinutes(page: Page): Promise<number> {
  const text = (await page.getByTestId('clock').textContent()) ?? '';
  const [h, m] = text.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

async function startGame(page: Page, options: { seed?: string; server?: boolean } = {}) {
  await page.goto('/#/frontier-menu');
  await page.getByRole('button', { name: 'New game' }).click();
  if (options.seed) await page.getByLabel('World seed').fill(options.seed);
  // Small worlds keep software-rendered CI runs fast.
  await page.getByText('Small', { exact: true }).click();
  if (options.server) {
    const serverOption = page.getByText('Game server', { exact: true });
    await expect(page.getByText('Runs on the authoritative server.')).toBeVisible({
      timeout: 20_000,
    });
    await serverOption.click();
  }
  await page.getByRole('button', { name: 'Found settlement' }).click();
  await expect(page.getByTestId('clock')).toBeVisible({ timeout: 30_000 });
}

test('main menu shows game entry points and marks pending features', async ({ page }) => {
  await page.goto('/#/frontier-menu');
  await expect(page.getByRole('heading', { name: 'Frontier', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New game' })).toBeEnabled();
  await expect(page.getByRole('button', { name: /Multiplayer/ })).toBeDisabled();
  await expect(page.getByTestId('service-game-server')).toHaveAttribute('data-state', 'online', {
    timeout: 20_000,
  });
});

test('new game validates the seed', async ({ page }) => {
  await page.goto('/#/frontier-menu');
  await page.getByRole('button', { name: 'New game' }).click();
  await page.getByLabel('World seed').fill('   ');
  await expect(page.getByRole('button', { name: 'Found settlement' })).toBeDisabled();
  await page.getByRole('button', { name: 'Randomize' }).click();
  await expect(page.getByRole('button', { name: 'Found settlement' })).toBeEnabled();
});

test('offline single-player: world renders and the simulation clock advances', async ({ page }) => {
  await startGame(page, { seed: 'e2e-offline' });
  await expect(page.getByTestId('calendar')).toContainText('Spring');
  await expect(page.getByTestId('game-canvas')).toBeVisible();
  // The weather and the temperature show beside the clock.
  await expect(page.getByTestId('weather')).toHaveText(/^\S.* · -?\d+ °C$/);

  const start = await clockMinutes(page);
  await expect.poll(() => clockMinutes(page), { timeout: 10_000 }).toBeGreaterThan(start + 5);

  // Pausing stops the clock.
  await page.getByTestId('pause-button').click();
  await expect(page.getByTestId('pause-button')).toHaveText('Paused');
  const paused = await clockMinutes(page);
  await page.waitForTimeout(1500);
  expect(await clockMinutes(page)).toBe(paused);

  // Speed controls resume at the chosen speed.
  await page.getByRole('button', { name: '4×' }).click();
  await expect(page.getByTestId('pause-button')).toHaveText('Pause');
  await expect.poll(() => clockMinutes(page), { timeout: 10_000 }).toBeGreaterThan(paused + 30);
});

test('world: tiles can be inspected and the minimap moves the camera', async ({ page }) => {
  await startGame(page, { seed: 'e2e-world' });
  await expect(page.getByTestId('minimap')).toBeVisible();

  const canvas = page.getByTestId('game-canvas');
  const box = (await canvas.boundingBox())!;
  // The camera starts centred on the survivor camp: clicking it shows the building. Idle
  // survivors wait around the camp fire and a click on one selects them instead, so this
  // tries a few points on the camp's footprint until one lands on the camp itself.
  const panel = page.getByTestId('building-panel');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const spots = [
    [0, 0],
    [-30, 0],
    [30, 0],
    [0, -12],
    [0, 12],
  ] as const;
  let selected = false;
  for (const [dx, dy] of spots) {
    await page.mouse.click(cx + dx, cy + dy);
    selected = await panel.waitFor({ timeout: 1_500 }).then(
      () => true,
      () => false,
    );
    if (selected) break;
    // Clear whatever was selected (a survivor) before the next try.
    await page.keyboard.press('Escape');
  }
  expect(selected).toBe(true);
  await expect(panel).toContainText('Survivor camp');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  // Away from the camp, clicking inspects the tile.
  await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.8);
  const inspector = page.getByTestId('tile-inspector');
  await expect(inspector).toBeVisible();
  await expect(inspector).toContainText('Tile');
  await page.keyboard.press('Escape');

  // Land near the camp is the settlement's own (a click may land on a survivor instead).
  const territory = inspector.getByTestId('tile-territory');
  let inspected = false;
  for (const [dx, dy] of [
    [-0.18, 0.12],
    [0.18, -0.12],
    [-0.15, -0.15],
    [0.15, 0.15],
  ] as const) {
    await page.mouse.click(cx + box.width * dx, cy + box.height * dy);
    inspected = await territory.waitFor({ timeout: 1_500 }).then(
      () => true,
      () => false,
    );
    if (inspected) break;
    await page.keyboard.press('Escape');
  }
  expect(inspected).toBe(true);
  await expect(territory).toHaveText('Yours');

  // Escape clears the selection before it opens the menu.
  await page.keyboard.press('Escape');
  await expect(inspector).toBeHidden();
  await expect(page.getByRole('dialog', { name: 'Game menu' })).toBeHidden();

  // Clicking the minimap's corner moves the view there; the view footprint follows.
  const map = page.getByTestId('minimap').locator('[role="img"]');
  const before = await map.locator('polygon').getAttribute('points');
  const mapBox = (await map.boundingBox())!;
  await page.mouse.click(mapBox.x + 12, mapBox.y + 12);
  await expect
    .poll(() => map.locator('polygon').getAttribute('points'), { timeout: 5_000 })
    .not.toBe(before);
});

test('in-game menu pauses the game and can exit to the main menu', async ({ page }) => {
  await startGame(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Game menu' })).toBeVisible();
  await expect(page.getByTestId('pause-button')).toHaveText('Paused');
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByTestId('pause-button')).toHaveText('Pause');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Exit to main menu' }).click();
  await expect(page.getByRole('heading', { name: 'Frontier', level: 1 })).toBeVisible();
});

test('saving: a saved game continues from the main menu', async ({ page }) => {
  await startGame(page, { seed: 'e2e-save' });
  await page.getByRole('button', { name: '4×' }).click();
  await expect.poll(() => clockMinutes(page), { timeout: 15_000 }).toBeGreaterThan(7 * 60 + 20);

  await page.keyboard.press('Escape'); // the menu pauses the game
  await expect(page.getByTestId('save-status')).toContainText('Not saved yet');
  await page.getByTestId('save-game').click();
  await expect(page.getByText('Game saved')).toBeVisible();
  await expect(page.getByTestId('save-status')).toContainText('Last saved just now');
  const savedAt = await page.getByTestId('clock').textContent();
  await page.getByRole('button', { name: 'Save and exit to main menu' }).click();

  // Continue resumes exactly where the game was saved, still paused.
  await expect(page.getByRole('heading', { name: 'Frontier', level: 1 })).toBeVisible();
  await page.getByTestId('continue').click();
  await expect(page.getByTestId('clock')).toHaveText(savedAt ?? '', { timeout: 30_000 });
  await expect(page.getByTestId('pause-button')).toHaveText('Paused');

  // The load screen lists the save and can delete it.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save and exit to main menu' }).click();
  await page.getByTestId('load-game').click();
  await expect(page.getByTestId('save-row')).toHaveCount(1);
  await expect(page.getByTestId('save-row')).toContainText('Settlement “e2e-save”');
  // Each save says what it holds: people, food and buildings.
  const contents = page.getByTestId('save-contents');
  await expect(contents).toContainText(/\d+ survivors/);
  await expect(contents).toContainText(/\d+ food/);
  await expect(contents).toContainText(/\d+ building/);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page.getByTestId('no-saves')).toBeVisible();
});

test('server-hosted simulation: clock is driven by the game server', async ({ page }) => {
  await startGame(page, { seed: 'e2e-server', server: true });
  const start = await clockMinutes(page);
  await expect.poll(() => clockMinutes(page), { timeout: 10_000 }).toBeGreaterThan(start + 5);
  await page.keyboard.press('Space');
  await expect(page.getByTestId('pause-button')).toHaveText('Paused');
});

test('resource bar shows live stocks and the ledger explains them', async ({ page }) => {
  await startGame(page, { seed: 'e2e-economy' });
  await expect(page.getByTestId('survivors')).toContainText('8');
  const food = page.getByTestId('resource-food-amount');
  const initial = Number(await food.textContent());
  expect(initial).toBeGreaterThan(0);

  // At 4× the midday meal (12:00) arrives within a few seconds of the 07:00 start.
  await page.keyboard.press('Digit3');
  await expect
    .poll(async () => Number(await food.textContent()), { timeout: 30_000 })
    .toBeLessThan(initial);

  await page.keyboard.press('KeyL');
  const ledger = page.getByTestId('ledger-panel');
  await expect(ledger).toBeVisible();
  await expect(ledger.getByTestId('ledger-food')).toContainText('−');
  await expect(ledger).toContainText('Meals');
  await page.keyboard.press('Escape');
  await expect(ledger).toBeHidden();
});

test('construction: place a building, watch it built, then put it to work', async ({ page }) => {
  test.setTimeout(150_000);
  await startGame(page, { seed: 'e2e-build' });
  await page.getByTestId('pause-button').click();

  await page.keyboard.press('KeyB');
  await expect(page.getByTestId('build-menu')).toBeVisible();
  // The menu counts what is already built; there is no woodcutter's hut yet.
  await expect(page.getByTestId('build-count-woodcutter')).toHaveCount(0);
  // Buildings sit in tabs by category. Outposts claim more land to build on.
  await page.getByTestId('build-tab-territory').click();
  await expect(page.getByTestId('build-outpost')).toContainText('Outpost');
  await page.getByTestId('build-tab-gathering').click();
  await page.getByTestId('build-woodcutter').click();
  const hint = page.getByTestId('placement-hint');
  await expect(hint).toBeVisible();
  await expect(page.getByTestId('placement-legend')).toHaveText(
    'Green tiles fit it: the brighter, the more wood within reach.',
  );

  // Sweep the pointer outwards from the camp until the shared placement check accepts a site.
  const box = (await page.getByTestId('game-canvas').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  let site: { x: number; y: number } | null = null;
  search: for (let r = 60; r < Math.min(box.width, box.height) / 2; r += 30) {
    for (let a = 0; a < 16; a++) {
      const x = cx + Math.cos((a / 16) * Math.PI * 2) * r;
      const y = cy + Math.sin((a / 16) * Math.PI * 2) * r * 0.7;
      await page.mouse.move(x, y);
      if ((await hint.getAttribute('data-state')) === 'valid') {
        site = { x, y };
        break search;
      }
    }
  }
  expect(site, 'a valid woodcutter site near the camp').not.toBeNull();
  await expect(page.getByTestId('placement-reason')).toHaveText('Good site. Click to build.');
  await page.mouse.click(site!.x, site!.y);
  await expect(hint).toBeHidden();

  // The order is paid for and a construction site appears where we clicked.
  await expect(page.getByTestId('resource-wood-amount')).toHaveText('65');
  await page.mouse.click(site!.x, site!.y);
  const panel = page.getByTestId('building-panel');
  await expect(panel).toContainText("Woodcutter's hut");
  await expect(page.getByTestId('building-construction')).toBeVisible();
  // The menu now shows one woodcutter's hut going up.
  await page.keyboard.press('KeyB');
  await expect(page.getByTestId('build-count-woodcutter')).toHaveText('+1');
  await page.keyboard.press('KeyB');

  // Idle survivors build it during working hours; on completion it takes on workers.
  await page.getByRole('button', { name: '4×' }).click();
  await expect(page.getByTestId('building-status')).toHaveText('Working', { timeout: 90_000 });
  await expect(page.getByTestId('building-worker-count')).toHaveText('2 / 2');
  await expect(page.getByTestId('idle-survivors')).toContainText('6');

  // The workers are named; one fewer can be wanted, and the newest hire goes back to idle.
  await expect(page.getByTestId('building-worker-names').getByRole('button')).toHaveCount(2);
  await page.getByRole('button', { name: 'Want one worker fewer' }).click();
  await expect(page.getByTestId('building-worker-count')).toHaveText('1 / 2');
  await expect(page.getByTestId('building-worker-target')).toHaveText('1 wanted');

  // It will move itself to fresh trees when these run out, unless told not to.
  const autoMove = page.getByTestId('building-auto-relocate');
  await expect(autoMove).toBeChecked();
  await autoMove.click();
  await expect(autoMove).not.toBeChecked();
});

test('survivors: list the population and inspect one', async ({ page }) => {
  await startGame(page, { seed: 'e2e-people' });
  await expect(page.getByTestId('survivors')).toContainText('8');

  await page.keyboard.press('KeyP');
  const population = page.getByTestId('population-panel');
  await expect(population).toBeVisible();
  await expect(page.getByTestId('population-summary')).toContainText('8 survivors');
  const rows = page.getByTestId('population-row');
  await expect(rows).toHaveCount(8);
  const name = (await rows.first().locator('td').first().innerText()).trim();

  // Choosing a row selects that survivor and shows everything about them.
  await rows.first().click();
  const panel = page.getByTestId('survivor-panel');
  await expect(panel).toBeVisible();
  await expect(page.getByTestId('survivor-name')).toHaveText(name);
  await expect(page.getByTestId('survivor-profession')).toHaveText('Labourer');
  await expect(page.getByTestId('survivor-needs').locator('li')).toHaveCount(6);
  await expect(page.getByTestId('survivor-skills').locator('li')).toHaveCount(11);

  await page.keyboard.press('Escape'); // closes the list
  await expect(population).toBeHidden();
  await page.keyboard.press('Escape'); // then the selection
  await expect(panel).toBeHidden();
});

test('exploration: the fog of war hides the land until a scout explores it', async ({ page }) => {
  test.setTimeout(120_000);
  await startGame(page, { seed: 'fog-demo' });
  await page.getByTestId('pause-button').click();
  const box = (await page.getByTestId('game-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 3; i++) {
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(150);
  }
  const far = { x: box.x + box.width * 0.3, y: box.y + box.height * 0.6 };

  // Land beyond the camp's surroundings is unexplored.
  await page.mouse.click(far.x, far.y);
  await expect(page.getByTestId('tile-unexplored')).toBeVisible();
  await page.keyboard.press('Escape');

  // Send a survivor scouting there.
  await page.keyboard.press('KeyP');
  await page.getByTestId('population-row').first().click();
  await page.keyboard.press('KeyP');
  await page.getByTestId('survivor-scout').click();
  await expect(page.getByTestId('scout-hint')).toBeVisible();
  await page.mouse.click(far.x, far.y);
  await expect(page.getByTestId('scout-hint')).toBeHidden();
  await page.getByRole('button', { name: '1×' }).click();
  await expect(page.getByTestId('survivor-task')).toContainText('Scouting the land to the');
  await expect(page.getByTestId('survivor-recall')).toBeVisible();

  // Once there, the spot is explored and the scout goes back to their day.
  await page.getByRole('button', { name: '4×' }).click();
  await expect(page.getByTestId('survivor-scout')).toBeVisible({ timeout: 60_000 });
  await page.getByTestId('pause-button').click();
  await page.mouse.click(far.x, far.y);
  await expect(page.getByTestId('tile-inspector')).toBeVisible();
  await expect(page.getByTestId('tile-unexplored')).toHaveCount(0);
});

test('expeditions: plan a party, watch it leave, call it back home', async ({ page }) => {
  await startGame(page, { seed: 'e2e-expedition' });
  const survivors = Number(
    await page.getByTestId('survivors').locator('span').last().textContent(),
  );

  await page.keyboard.press('KeyX');
  const panel = page.getByTestId('expeditions-panel');
  await expect(panel).toBeVisible();
  await panel.getByTestId('destination-riverMeadows').click();
  await expect(panel.getByTestId('expedition-days')).toHaveText('4 days');
  await expect(panel.getByTestId('expedition-problem')).toHaveText('Choose who is to go.');
  await expect(panel.getByTestId('expedition-launch')).toBeDisabled();

  const boxes = panel.getByTestId('expedition-candidates').locator('input:not([disabled])');
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await expect(panel.getByTestId('expedition-launch')).toBeEnabled();
  await panel.getByTestId('expedition-launch').click();

  // The party leaves the settlement and shows as away.
  await expect(panel.getByTestId('expedition-phase')).toHaveText(
    'On the road to the river meadows',
  );
  await expect(page.getByTestId('expeditions-away')).toHaveText('2 away');
  await expect(page.getByTestId('survivors').locator('span').last()).toHaveText(
    String(survivors - 2),
  );

  // Called back, they come home within the hour and the settlement is whole again.
  await panel.getByTestId('expedition-recall').click();
  await expect(page.getByText('The party came home early')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('expeditions-away')).toHaveCount(0);
  await expect(page.getByTestId('survivors').locator('span').last()).toHaveText(String(survivors));
});
