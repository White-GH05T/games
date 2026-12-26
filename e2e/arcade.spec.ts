import { expect, test } from '@playwright/test';
import { clickSquare, squareAt } from './board';

test('home page lists every game in the "My games" panel', async ({ page }) => {
  await page.goto('/');
  const panel = page.getByTestId('games-panel');
  await expect(panel.getByRole('heading', { name: 'My games' })).toBeVisible();
  for (const title of [
    'Frontier',
    'Carrom',
    'Hole It',
    'Sticky Fight',
    'Nova Strike',
    'Chess 3D',
    'Thunder Pinball',
    'Jet Ace',
  ]) {
    await expect(panel.getByRole('heading', { name: title })).toBeVisible();
  }
});

test('home page lists only games; Frontier keeps its options on its own page', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Aruran Games', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New game' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Settings' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Play Frontier' }).click();
  await expect(page).toHaveURL(/#\/frontier-menu$/);
  await expect(page.getByRole('heading', { name: 'Frontier', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Back to games' }).click();
  await expect(page.getByTestId('games-panel')).toBeVisible();
});

test('the site can be installed as an app', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    'href',
    '/manifest.webmanifest',
  );
  const manifest = (await (await request.get('/manifest.webmanifest')).json()) as {
    name: string;
    display: string;
    icons: { src: string; sizes: string }[];
  };
  expect(manifest.name).toBe('Aruran Games');
  expect(manifest.display).toBe('standalone');
  for (const icon of manifest.icons) expect((await request.get(icon.src)).ok()).toBe(true);
  expect((await request.get('/sw.js')).ok()).toBe(true);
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

test('carrom: two players can share one device', async ({ page }) => {
  await page.goto('/#/carrom');
  await page.getByRole('button', { name: '2 Players' }).click();
  await expect(page.getByTestId('carrom-message')).toContainText('Player 1 breaks');
  await expect(page.getByTestId('carrom-card-player2')).toContainText('Player 2');
  await expect(page.getByTestId('carrom-card-computer')).toHaveCount(0);
  // The choice is remembered.
  await page.reload();
  await expect(page.getByTestId('carrom-card-player2')).toBeVisible();
  await page.getByRole('button', { name: 'vs Computer' }).click();
  await expect(page.getByTestId('carrom-card-computer')).toContainText('Computer');
  await expect(page.getByTestId('carrom-message')).toContainText('Your break');
});

test('carrom madness: up to eight players, each with a side of the board and a colour', async ({
  page,
}) => {
  await page.goto('/#/carrom');
  await page.getByRole('button', { name: 'Madness' }).click();
  await expect(page.getByRole('heading', { name: 'Carrom Madness' })).toBeVisible();
  await page.getByRole('button', { name: '8 players, Octagon' }).click();
  await expect(page.getByLabel('Name of player 8')).toHaveValue('Nina');

  // Taking somebody's colour gives them the old one, so that no two are the same.
  await page.getByRole('button', { name: 'Colour of player 1: Ruby' }).click();
  await page.getByRole('button', { name: 'Sky', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Colour of player 1: Sky' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Colour of player 2: Ruby' })).toBeVisible();

  await page.getByLabel('Name of player 1').fill('Asha');
  await page.getByRole('button', { name: 'Player 2 is a computer. Change' }).click();
  await expect(page.getByLabel('Name of player 2')).toHaveValue('Player 2');
  await page.getByTestId('madness-start').click();
  await expect(page.getByTestId('madness-player-0')).toContainText('Asha');
  await expect(page.getByTestId('madness-player-7')).toContainText('5');

  // Madness and the open game are still there after a refresh.
  await page.reload();
  await page.getByTestId('madness-resume').click();
  await expect(page.getByTestId('madness-player-0')).toContainText('Asha');
  await expect(page.getByTestId('madness-message')).toContainText(/goes on|starts/);
  await page.getByRole('button', { name: 'Players and new game' }).click();
  await page.getByRole('button', { name: 'vs Computer' }).click();
  await expect(page.getByTestId('carrom-card-computer')).toContainText('Computer');
});

test('carrom madness: finishing a task gives a choice of powers', async ({ page }) => {
  // A game on the triangle with a marked coin on the way from the first player's line to a corner.
  const discs = Array.from({ length: 25 }, (_, i) => [
    Math.cos(i * 2.4) * (i === 0 ? 0 : 40 + i * 3.4),
    Math.sin(i * 2.4) * (i === 0 ? 0 : 40 + i * 3.4) - 20,
    0,
  ]);
  discs[1] = [323, 212, 0];
  discs.push([0, 0, 0]);
  const game = {
    v: 1,
    players: ['Asha', 'Ben', 'Chitra'].map((name, i) => ({ name, color: i, computer: false })),
    level: 'easy',
    seed: 5,
    turn: 0,
    turns: 5,
    phase: 'aim',
    offer: [],
    keep: false,
    winner: null,
    lives: [0, 0, 0],
    effects: [],
    tasks: [{ kind: 'pot', coin: 1, pocket: null, left: 9 }],
    discs,
  };
  await page.addInitScript((state) => {
    localStorage.setItem('carrom.madness.on', '1');
    if (localStorage.getItem('carrom.madness')) return;
    localStorage.setItem(
      'carrom.madness',
      JSON.stringify({ count: 3, level: 'easy', game: state }),
    );
  }, game);
  await page.goto('/#/carrom');
  await page.getByTestId('madness-resume').click();
  await expect(page.getByTestId('madness-player-0')).toContainText('8');
  await page.getByLabel('Striker position').fill('190');

  // Pull back anywhere on the board: only the direction and the length count. A soft shot, so
  // that the striker doesn't follow the coin down.
  const box = (await page.getByTestId('madness-canvas').boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + 30;
  await page.mouse.move(x, y);
  await page.mouse.down();
  const pull = (56 * box.height) / 912;
  await page.mouse.move(x - pull * 0.96, y - pull * 0.277, { steps: 5 });
  await page.mouse.up();
  const powers = page.getByTestId('madness-powers');
  await expect(powers.getByRole('button')).toHaveCount(3, { timeout: 20_000 });
  await expect(page.getByTestId('madness-player-0')).toContainText('7');
  const first = powers.getByRole('button').first();
  await expect(first).toContainText('Extra Life');
  // The choice is still open after a refresh.
  await page.reload();
  await page.getByTestId('madness-resume').click();
  await first.click();
  await expect(powers).toHaveCount(0);
  await expect(page.getByTestId('madness-news')).toContainText('Extra Life');
  await expect(page.getByTestId('madness-player-0')).toHaveAttribute('aria-current', 'true');
  await expect(page.getByLabel('1 extra life')).toBeVisible();
});

// The 3D games render with software graphics on CI machines, a few frames a second, and their
// clocks advance per frame, so these checks wait much longer than on a real device.
const SLOW = { timeout: 45_000 };

test('hole it: the round starts and the clock runs', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play Hole It' }).click();
  await expect(page).toHaveURL(/#\/hole-it$/);
  await expect(page.getByRole('button', { name: 'Stage 1: City' })).toBeVisible(SLOW);
  await expect(page.getByRole('button', { name: 'Stage 2 (locked)' })).toBeDisabled();
  await expect(page.getByTestId('holeit-world')).toContainText('City');
  await expect(page.getByTestId('holeit-world')).toContainText('cars');
  await page.getByRole('button', { name: /^Start stage/ }).click();
  await expect(page.getByTestId('holeit-stage')).toHaveText('1');
  await expect(page.getByTestId('holeit-mission')).toContainText('0/25');
  await expect(page.getByTestId('holeit-time')).toHaveText('2:00', SLOW);
  await expect(page.getByTestId('holeit-time')).not.toHaveText('2:00', SLOW);
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
});

test('sticky fight: the fight starts, the clock runs, and quitting can save the run', async ({
  page,
}) => {
  test.setTimeout(150_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play Sticky Fight' }).click();
  await expect(page).toHaveURL(/#\/sticky-fight$/);
  await expect(page.getByRole('heading', { name: 'Sticky Fight' })).toBeVisible();
  // Pick a mode: it is remembered and shown during the fight.
  await expect(page.getByRole('button', { name: /^Normal mode/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: /^Difficult mode/ }).click();
  await expect(page.getByRole('button', { name: /^Difficult mode/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Start fighting' }).click();
  await expect(page.getByTestId('sticky-mode')).toHaveText('Difficult');
  await expect(page.getByTestId('sticky-time')).toContainText('0:0');
  await expect(page.getByTestId('sticky-time')).not.toContainText('0:00', SLOW);
  await expect(page.getByTestId('sticky-hp')).toContainText('/ 100');
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();

  // Quitting asks whether to keep the run's gold and kills.
  await page.getByRole('button', { name: 'Quit', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Leave this fight?' })).toBeVisible();
  await expect(page.getByTestId('sticky-quit-kills')).toHaveText(/^\d+$/);
  await page.getByRole('button', { name: 'Keep fighting' }).click();
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await page.getByRole('button', { name: 'Quit', exact: true }).click();
  const gold = Number(await page.getByTestId('sticky-quit-gold').innerText());
  await page.getByRole('button', { name: 'Save & quit' }).click();
  await expect(page).not.toHaveURL(/sticky-fight/);
  await page.getByRole('button', { name: 'Play Sticky Fight' }).click();
  await expect(page.getByTestId('sticky-bank')).toHaveText(String(gold));
});

test('sticky fight: two players fight together, and each picks their own skill', async ({
  page,
}) => {
  test.setTimeout(150_000);
  await page.goto('/');
  // Bows, and Magnet Pulse to fetch the energy, so the first level-up comes quickly even though
  // nobody moves.
  await page.evaluate(() =>
    localStorage.setItem('sticky.save', JSON.stringify({ armory: { bow: 5, magnetpulse: 5 } })),
  );
  await page.getByRole('button', { name: 'Play Sticky Fight' }).click();
  await expect(page.getByRole('button', { name: '1 Player' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: '2 Players' }).click();
  await page.getByRole('button', { name: /^Easy mode/ }).click();
  // Player 2 has their own starting weapon.
  await page
    .getByRole('group', { name: 'Starting weapon for' })
    .getByRole('button', { name: 'Player 2' })
    .click();
  await page.getByRole('button', { name: 'Start with Katana' }).click();
  await page.getByRole('button', { name: 'Start fighting' }).click();
  await expect(page.getByTestId('sticky-hp')).toContainText('/ 100');
  await expect(page.getByTestId('sticky-hp-2')).toContainText('/ 100');
  await expect(page.locator('[title="Ancient Blade"]')).toHaveCount(1);
  await expect(page.locator('[title="Katana"]')).toHaveCount(1);

  // The first level-up: player 1 picks, then player 2, then the fight goes on.
  await expect(page.getByTestId('sticky-choosing')).toHaveText('Player 1, your pick', {
    timeout: 90_000,
  });
  await page.getByTestId('sticky-choice').first().click();
  await expect(page.getByTestId('sticky-choosing')).toHaveText('Player 2, your pick');
  await expect(async () => {
    await page.getByTestId('sticky-choice').first().click({ timeout: 1000 });
    await expect(page.getByTestId('sticky-choosing')).toBeHidden({ timeout: 500 });
  }).toPass({ timeout: 20_000 });
  await expect(page.getByTestId('sticky-hp-2')).toBeVisible();
});

test('sticky fight: gold buys costumes and Armory skills that start the next run', async ({
  page,
}) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('sticky.save', JSON.stringify({ gold: 5000 })));
  await page.getByRole('button', { name: 'Play Sticky Fight' }).click();
  await expect(page.getByTestId('sticky-bank')).toHaveText('5000');

  await page.getByRole('tab', { name: 'Wardrobe' }).click();
  await page.getByRole('button', { name: 'Buy Ninja costume' }).click();
  await expect(page.getByTestId('sticky-bank')).toHaveText('4500');
  await expect(page.getByRole('button', { name: 'Wear Ninja' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // Switching back to an owned costume is free.
  await page.getByRole('button', { name: 'Wear Classic' }).click();
  await expect(page.getByTestId('sticky-bank')).toHaveText('4500');

  await page.getByRole('tab', { name: 'Armory' }).click();
  await page.getByRole('button', { name: 'Buy Toxic Flask' }).click();
  await expect(page.getByTestId('sticky-bank')).toHaveText('4200');
  await page.getByRole('button', { name: 'Upgrade Toxic Flask' }).click();
  await expect(page.getByTestId('sticky-bank')).toHaveText('3660');

  await page.getByRole('button', { name: 'Start fighting' }).click();
  await expect(page.locator('[title="Toxic Flask"]')).toBeVisible();
});

test('nova strike: the hangar sells upgrades and a flight starts', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() =>
    localStorage.setItem('nova.save', JSON.stringify({ coins: 2000, unlocked: 2 })),
  );
  await page.getByRole('button', { name: 'Play Nova Strike' }).click();
  await expect(page).toHaveURL(/#\/nova-strike$/);
  await expect(page.getByTestId('nova-hangar')).toBeVisible();
  await expect(page.getByTestId('nova-bank')).toContainText('2000');
  await expect(page.getByTestId('nova-level')).toContainText('Level 2');

  // Buy a ship and an upgrade; the bank goes down.
  await page.getByRole('button', { name: 'Buy Viper' }).click();
  await expect(page.getByTestId('nova-bank')).toContainText('1100');
  await page.getByTestId('nova-tab-upgrades').click();
  await page.getByRole('button', { name: 'Upgrade Armor' }).click();
  await expect(page.getByTestId('nova-bank')).toContainText('950');

  await page.getByTestId('nova-launch').click();
  await expect(page.getByTestId('nova-flight-level')).toContainText('Lv 2');
  await expect(page.getByTestId('nova-hp')).toContainText('95');
  await expect(page.getByRole('button', { name: 'Use Phase Dash' })).toBeVisible();
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await page.getByRole('button', { name: 'Hangar' }).click();
  await expect(page.getByTestId('nova-hangar')).toBeVisible();
});

test('jet ace: the hangar sells jets and a mission starts step by step', async ({ page }) => {
  test.slow();
  await page.goto('/');
  await page.evaluate(() =>
    localStorage.setItem('jet.save', JSON.stringify({ credits: 2000, unlocked: 2 })),
  );
  await page.getByRole('button', { name: 'Play Jet Ace' }).click();
  await expect(page).toHaveURL(/#\/jet-ace$/);
  await expect(page.getByTestId('jet-hangar')).toBeVisible();
  await expect(page.getByTestId('jet-bank')).toContainText('2000');
  await expect(page.getByTestId('jet-mission')).toContainText('First contact');

  // Buy a jet and an upgrade; the bank goes down.
  await page.getByTestId('jet-tab-jets').click();
  await page.getByRole('button', { name: 'Buy the Stormhawk' }).click();
  await expect(page.getByTestId('jet-bank')).toContainText('1100');
  await page.getByTestId('jet-tab-upgrades').click();
  await page.getByRole('button', { name: 'Upgrade Armour' }).click();
  await expect(page.getByTestId('jet-bank')).toContainText('1010');
  await page.getByRole('button', { name: 'Hell mode, credits ×4' }).click();

  // The briefing lists the steps; taking off completes the first one.
  await page.getByTestId('jet-launch').click();
  await expect(page.getByTestId('jet-briefing')).toContainText('Hell');
  await expect(page.getByTestId('jet-briefing').getByRole('listitem')).toHaveCount(4);
  await expect(page.getByTestId('jet-step')).toContainText('Step 1 of 4');
  await page.getByTestId('jet-takeoff').click();
  await expect(page.getByTestId('jet-step')).toContainText('Step 2 of 4', { timeout: 60_000 });

  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await page.getByTestId('jet-quit').click();
  await expect(page.getByTestId('jet-hangar')).toBeVisible();
  await expect(page.getByTestId('jet-bank')).toContainText('1010');
});

test('chess 3d: the board is redrawn only while something moves', async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 640, height: 480 });
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    const draw = gl.drawElements;
    const seen = window as unknown as { draws: number };
    seen.draws = 0;
    gl.drawElements = function (...args) {
      seen.draws++;
      return draw.apply(this, args);
    };
  });
  const draws = () => page.evaluate(() => (window as unknown as { draws: number }).draws);
  /** Waits until half a second passes without drawing. */
  const still = () =>
    expect(async () => {
      const before = await draws();
      await page.waitForTimeout(500);
      expect(await draws()).toBe(before);
    }).toPass({ timeout: 20_000 });

  await page.goto('/#/chess-3d');
  await page.getByRole('button', { name: '2 Players' }).click();
  await page.getByTestId('chess-start').click();
  await expect(page.getByTestId('chess-status')).toHaveText('White (Player 1) to move');
  await still();
  const canvas = page.getByLabel(/3D chess board/);
  const before = await canvas.screenshot();

  // Turning the board and zooming still work after a rest.
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + 60, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 160, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  await still();
  const turned = await canvas.screenshot();
  expect(turned.equals(before)).toBe(false);
  await page.mouse.wheel(0, 300);
  await still();
  expect((await canvas.screenshot()).equals(turned)).toBe(false);
});

test('chess 3d: the computer opens as white, and resigning ends the game', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play Chess 3D' }).click();
  await expect(page).toHaveURL(/#\/chess-3d$/);
  await expect(page.getByTestId('chess-crowns')).toHaveText('0');
  await page.getByRole('button', { name: 'Difficult level, win 60 crowns' }).click();
  await page.getByRole('button', { name: 'Black' }).click();
  await page.getByTestId('chess-start').click();
  // The computer plays white's first move in its worker, then it's our turn.
  await expect(page.getByTestId('chess-moves')).toContainText('1.', { timeout: 15_000 });
  await expect(page.getByTestId('chess-status')).toHaveText('Your move');
  await expect(page.getByTestId('chess-player-w')).toContainText('Computer · Difficult');
  await page.getByTestId('chess-resign').click();
  await page.getByTestId('chess-resign-confirm').click();
  await expect(page.getByTestId('chess-result')).toHaveText('You lose');

  // Two players on one device: White starts.
  await page.getByRole('button', { name: 'Setup' }).click();
  await page.getByRole('button', { name: '2 Players' }).click();
  await page.getByTestId('chess-start').click();
  await expect(page.getByTestId('chess-status')).toHaveText('White (Player 1) to move');
  await expect(page.getByTestId('chess-player-b')).toContainText('Player 2');
});

test('madness chess: two players split coins in secret, bribe, buy, break and rage', async ({
  page,
}) => {
  test.slow();
  await page.setViewportSize({ width: 480, height: 800 });
  await page.goto('/#/chess-3d');
  await page.getByRole('button', { name: 'Madness' }).click();
  await page.getByRole('button', { name: '2 Players' }).click();
  await page.getByRole('checkbox', { name: 'Turn the board for each player' }).uncheck();
  await page.getByTestId('chess-start').click();

  // Each player splits 250 coins while the other looks away.
  const pass = page.getByTestId('pass-device');
  const ready = page.getByTestId('pass-ready');
  await expect(pass).toContainText('Pass the device to Player 1');
  await ready.click();
  await expect(page.getByTestId('split-storage')).toHaveText('70');
  await page.getByRole('button', { name: 'pawn on the a-file' }).click();
  await page.getByRole('button', { name: '5 more' }).click();
  await expect(page.getByTestId('split-amount')).toHaveText('12');
  await expect(page.getByTestId('split-storage')).toHaveText('65');
  await page.getByTestId('split-done').click();
  await expect(pass).toContainText('Pass the device to Player 2');
  await ready.click();
  await page.getByRole('button', { name: 'Big storage' }).click();
  await expect(page.getByTestId('split-storage')).toHaveText('138');
  await page.getByTestId('split-done').click();
  await expect(pass).toContainText('White moves first');
  await ready.click();

  const status = page.getByTestId('chess-status');
  const message = page.getByTestId('madness-message');
  const storage = page.getByTestId('madness-storage');
  const peek = page.getByTestId('madness-peek');
  const log = page.getByTestId('chess-moves');
  const use = (name: string) =>
    page.getByRole('group', { name: 'Actions' }).getByRole('button', { name }).click();
  const move = async (from: string, to: string, next: string) => {
    await clickSquare(page, from);
    await expect(message).toContainText(`on ${from}`);
    await clickSquare(page, to, 'ground');
    await expect(status).toContainText(next);
  };

  // Coins are hidden until a player peeks, and hidden again when their turn ends.
  await expect(status).toHaveText('White (Player 1) to move');
  await expect(storage).toHaveText('•••');
  await peek.click();
  await expect(storage).toHaveText('65');
  // Bribes need one of your own pieces within reach, and nobody is close yet.
  await use('Bribe');
  await expect(message).toHaveText('None of your pieces can reach an enemy piece to bribe.');
  await move('e2', 'e4', 'Black');
  await expect(storage).toHaveText('•••');
  await peek.click();
  await expect(storage).toHaveText('138');
  await peek.click();

  // Black's knight is worth 8, so its second move frustrates it and it takes a bribe. The pawn
  // on d4 can reach it.
  await move('b8', 'c6', 'White');
  await move('d2', 'd4', 'Black');
  await move('c6', 'e5', 'White');
  await use('Bribe');
  await clickSquare(page, 'e5');
  await expect(page.getByTestId('madness-sheet')).toContainText('It has moved 2 times.');
  await expect(page.getByTestId('madness-amount')).toHaveText('10');
  await page.getByTestId('madness-confirm').click();
  await expect(message).toHaveText(
    'The black knight on e5 took the bribe and joins White! Black can rage now!',
  );

  // Black rages: two moves in one turn.
  await use('Rage');
  await clickSquare(page, 'g8');
  await clickSquare(page, 'f6', 'ground');
  await expect(status).toHaveText('Rage! Black (Player 2) moves again');
  await clickSquare(page, 'f6');
  await clickSquare(page, 'e4');
  await expect(status).toHaveText('White (Player 1) to move');
  await expect(log).toContainText('Nxe4');

  // Donating keeps the turn; an offer waits for the other player's answer.
  await use('Donate');
  await clickSquare(page, 'd4');
  await page.getByTestId('madness-confirm').click();
  await expect(message).toHaveText('Coins given. It is still your turn.');
  await use('Donate');
  await expect(message).toHaveText('You can donate once per turn.');
  await use('Buy');
  await clickSquare(page, 'e4');
  await page.getByTestId('madness-confirm').click();
  await expect(page.getByTestId('madness-offer')).toHaveText(
    'Player 2: sell your knight on e4 for 10 coins?',
  );
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(message).toHaveText('Black said no. White still has a turn.');

  // A broken square costs 20 coins and the turn.
  await use('Break');
  await clickSquare(page, 'd5', 'ground');
  await page.getByTestId('madness-confirm').click();
  await expect(message).toHaveText('White broke d5.');
  await expect(page.getByRole('img', { name: '2 squares left to break' })).toBeVisible();
  await expect(status).toHaveText('Black (Player 2) to move');

  await page.getByTestId('chess-resign').click();
  await page.getByTestId('chess-resign-confirm').click();
  await expect(page.getByTestId('chess-result')).toHaveText('White wins!');
  await page.getByTestId('chess-again').click();
  await expect(pass).toContainText('Pass the device to Player 1');

  // The choice of rules is remembered, and classic chess is one tap away.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Madness Chess' })).toBeVisible();
  await page.getByRole('button', { name: 'Classic' }).click();
  await expect(page.getByRole('heading', { name: 'Chess 3D' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Computer' })).toBeVisible();
});

test('madness chess: on a slow device, taps still count for what is under them', async ({
  page,
}) => {
  // Two or three pictures a second, as on a weak phone. The camera is still turning, and the
  // board hasn't heard of its new size yet, when the player taps.
  await page.addInitScript(() => {
    window.requestAnimationFrame = (draw) => window.setTimeout(() => draw(performance.now()), 400);
    window.cancelAnimationFrame = (id) => window.clearTimeout(id);
  });
  await page.setViewportSize({ width: 480, height: 800 });
  await page.goto('/#/chess-3d');
  await page.getByRole('button', { name: 'Madness' }).click();
  await page.getByRole('button', { name: 'White' }).click();
  await page.getByTestId('chess-start').click();
  await page.getByTestId('split-done').click();
  await expect(page.getByTestId('chess-status')).toHaveText('Your move');

  const canvas = page.getByLabel(/3D chess board/);
  const { width } = (await canvas.boundingBox())!;
  for (const [height, square, piece] of [
    [240, 'g1', 'knight on g1'],
    [460, 'd2', 'pawn on d2'],
  ] as const) {
    await canvas.evaluate(
      (el: HTMLElement, { height, x, y }) => {
        el.style.height = `${height}px`;
        const box = el.getBoundingClientRect();
        const at = { clientX: box.left + x, clientY: box.top + y, pointerId: 1 };
        el.dispatchEvent(new PointerEvent('pointerdown', at));
        el.dispatchEvent(new PointerEvent('pointerup', at));
      },
      { height, ...squareAt({ width, height }, square) },
    );
    await expect(page.getByTestId('madness-message')).toContainText(piece);
  }
});

test('madness chess: against the computer', async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 800 });
  await page.goto('/#/chess-3d');
  await page.getByRole('button', { name: 'Madness' }).click();
  await page.getByRole('button', { name: 'Easy level, win 10 crowns' }).click();
  await page.getByRole('button', { name: 'White' }).click();
  await page.getByTestId('chess-start').click();

  // Nobody to pass the device to: split, then play.
  await expect(page.getByTestId('split-title')).toHaveText('Split your coins');
  await page.getByTestId('split-done').click();
  const status = page.getByTestId('chess-status');
  const log = page.getByTestId('chess-moves');
  await expect(status).toHaveText('Your move');
  await expect(page.getByTestId('madness-storage')).toHaveText('70');
  await expect(page.getByTestId('chess-player-b')).toContainText('Easy');
  await clickSquare(page, 'e2');
  await clickSquare(page, 'e4', 'ground');
  await expect(log).toContainText('e4');

  // Whatever the computer does with its turn, it comes back; an offer only needs an answer.
  const keep = page.getByRole('button', { name: 'Keep it' });
  await expect(async () => {
    if (await keep.isVisible()) await keep.click();
    await expect(status).toHaveText('Your move', { timeout: 500 });
  }).toPass({ timeout: 30_000 });
  // My own coins stay in view; the computer's never show.
  await expect(page.getByTestId('madness-storage')).toHaveText('70');

  await page.getByTestId('chess-resign').click();
  await page.getByTestId('chess-resign-confirm').click();
  await expect(page.getByTestId('chess-result')).toHaveText('You lose');
  await page.getByRole('button', { name: 'Setup' }).click();
  await expect(page.getByText('Your record: 0 won, 1 lost, 0 drawn.')).toBeVisible();
});

test('pinball: launch, play a whole game on Hell, and take turns with a friend', async ({
  page,
}) => {
  // The table is drawn without a graphics card here, so the balls roll in slow motion.
  test.slow();
  await page.setViewportSize({ width: 360, height: 480 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play Thunder Pinball' }).click();
  await expect(page).toHaveURL(/#\/pinball$/);
  const table = page.getByLabel(/Pinball table/);
  const waiting = page.locator('canvas[data-waiting="true"]');
  const message = page.getByTestId('pinball-message');
  const launch = async () => {
    await expect(waiting).toBeVisible({ timeout: 60_000 });
    const box = (await table.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(700);
    await page.mouse.up();
    await expect(waiting).toHaveCount(0);
  };

  await page.getByRole('button', { name: 'Hell level, points times 5' }).click();
  await page.getByTestId('pinball-start').click();
  await expect(message).toHaveText(/Hold to pull the plunger/);
  await launch();
  await expect(message).toContainText('Ball lost', { timeout: 60_000 });
  await launch();
  await expect(message).toContainText('Ball lost', { timeout: 60_000 });
  // The last one with the keyboard.
  await expect(waiting).toBeVisible({ timeout: 60_000 });
  await page.keyboard.down('Space');
  await page.waitForTimeout(700);
  await page.keyboard.up('Space');
  await expect(waiting).toHaveCount(0);
  await expect(page.getByTestId('pinball-result')).toHaveText('New best score!', {
    timeout: 60_000,
  });
  const score = (await page.getByTestId('pinball-score').textContent())!;
  expect(Number(score.replaceAll(',', ''))).toBeGreaterThan(0);

  // The best score is kept for that level.
  await page.reload();
  // Without a graphics card, a slow machine is busy for seconds with the table's first picture.
  await expect(page.getByTestId('pinball-best')).toHaveText(score, { timeout: 30_000 });

  // Two players on one device: a lost ball passes the table on.
  await page.getByRole('button', { name: '2 Players' }).click();
  await page.getByTestId('pinball-start').click();
  await expect(message).toContainText('Player 1 starts.');
  await launch();
  await expect(message).toContainText('Player 2, your ball.', { timeout: 60_000 });
  await expect(page.getByTestId('pinball-score-2')).toHaveText('0');
  await page.getByRole('button', { name: 'Back to games' }).click();
  await expect(page.getByTestId('games-panel')).toBeVisible();
});

test("each game has its own page, and the browser's Back button returns to the games list", async ({
  page,
}) => {
  await page.goto('/');
  for (const [title, path] of [
    ['Carrom', 'carrom'],
    ['Hole It', 'hole-it'],
    ['Sticky Fight', 'sticky-fight'],
    ['Nova Strike', 'nova-strike'],
    ['Chess 3D', 'chess-3d'],
    ['Thunder Pinball', 'pinball'],
    ['Jet Ace', 'jet-ace'],
  ] as const) {
    await page.getByRole('button', { name: `Play ${title}` }).click();
    await expect(page).toHaveURL(new RegExp(`#/${path}$`));
    await page.goBack();
    await expect(page.getByTestId('games-panel')).toBeVisible();
    await expect(page).not.toHaveURL(/#\//);
  }
  // A game's address opens that game directly.
  await page.goto('/#/carrom');
  await expect(page.getByTestId('carrom-canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Back to games' }).click();
  await expect(page.getByTestId('games-panel')).toBeVisible();
});
