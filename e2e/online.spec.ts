import { expect as baseExpect, test, type Browser, type Page } from '@playwright/test';
import { clickSquare } from './board';

// Two browsers share the machine, and each draws its game without a graphics card.
const expect = baseExpect.configure({ timeout: 25_000 });

/** What each visitor's page went through, printed when a test fails. */
let visitors: { page: Page; notes: string[]; waiting: Set<string> }[] = [];

function follow(page: Page) {
  const started = Date.now();
  const notes: string[] = [];
  const note = (text: string) =>
    notes.push(`${((Date.now() - started) / 1000).toFixed(1)}s ${text.slice(0, 160)}`);
  page.on('pageerror', (e) => note(`error ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && note(`console ${m.text()}`));
  page.on('framenavigated', (f) => f === page.mainFrame() && note(`at ${f.url()}`));
  const waiting = new Set<string>();
  page.on('request', (r) => waiting.add(r.url()));
  page.on('requestfinished', (r) => waiting.delete(r.url()));
  page.on('requestfailed', (r) => {
    waiting.delete(r.url());
    note(`failed ${r.url()} ${r.failure()?.errorText}`);
  });
  page.on('websocket', (ws) => {
    note('socket opening');
    ws.on('framesent', (f) => note(`sent ${String(f.payload).replace(/"secret":"[^"]*",/, '')}`));
    ws.on('framereceived', (f) => note(`got ${String(f.payload)}`));
    ws.on('socketerror', (e) => note(`socket error ${e}`));
    ws.on('close', () => note('socket closed'));
  });
  visitors.push({ page, notes, waiting });
}

test.afterEach(async ({ browserName: _ }, info) => {
  const seen = visitors;
  visitors = [];
  if (info.status === info.expectedStatus) return;
  for (const [i, { page, notes, waiting }] of seen.entries()) {
    const text = await page
      .locator('body')
      .innerText({ timeout: 5000 })
      .catch((e: Error) => `(no text: ${e.message.split('\n')[0]})`);
    const loaded = await page
      .evaluate(() =>
        performance
          .getEntriesByType('resource')
          .slice(-12)
          .map((r) => `${Math.round(r.startTime)}+${Math.round(r.duration)}ms ${r.name}`),
      )
      .catch(() => ['(page gone)']);
    console.log(
      [
        `Visitor ${i + 1}`,
        ...notes.slice(-40),
        `Still waiting for: ${[...waiting].join(', ') || 'nothing'}`,
        ...loaded.map((r) => `Loaded ${r}`),
        `On screen: ${text}`,
      ].join('\n  '),
    );
  }
});

/** Someone on their own device, visiting for the first time. */
async function visitor(browser: Browser, address = '/', phone = false): Promise<Page> {
  const context = await browser.newContext({
    baseURL: 'http://localhost:4173',
    storageState: { cookies: [], origins: [] },
    ...(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true } : {}),
  });
  const page = await context.newPage();
  follow(page);
  await page.goto(address);
  return page;
}

async function signUp(page: Page, name: string, picture: string, button = 'Create my code') {
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: `Picture ${picture}` }).click();
  await page.getByRole('button', { name: button }).click();
}

/** Opens a game for a friend and returns the code to join it with. */
async function openGame(page: Page, game: 'chess-3d' | 'carrom' | 'pinball') {
  await page.goto(`/#/${game}`);
  await page.getByRole('button', { name: 'Online' }).click();
  await page.getByTestId('online-host').click();
  return (await page.getByTestId('room-code').textContent())!.trim();
}

async function resign(page: Page) {
  await page.getByTestId('chess-resign').click();
  await page.getByTestId('chess-resign-confirm').click();
}

test('home page asks once for a name and picture, makes a code, and lets you edit it', async ({
  browser,
}) => {
  const page = await visitor(browser);
  const dialog = page.getByTestId('profile-dialog');
  await expect(dialog).toBeVisible();
  await page.getByRole('button', { name: 'Create my code' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Type a name first.');
  await signUp(page, 'Arun', '🦁');
  const code = page.getByTestId('my-code');
  await expect(code).toHaveText(/^ARUN-[A-Z0-9]{4}$/);
  const first = (await code.textContent())!;

  // Remembered: no second question.
  await page.reload();
  await expect(code).toHaveText(first);
  await expect(dialog).toHaveCount(0);

  // Editable, and the code friends already have keeps working.
  await page.getByTestId('profile-button').click();
  await signUp(page, 'Captain', '🚀', 'Save');
  await expect(page.getByTestId('profile-button')).toContainText('Captain');
  await expect(code).toHaveText(first);
  await page.reload();
  await expect(page.getByTestId('profile-button')).toContainText('🚀');
  await page.context().close();
});

test('home page takes "Not now" for an answer', async ({ browser }) => {
  const page = await visitor(browser);
  await page.getByRole('button', { name: 'Not now' }).click();
  await page.reload();
  await expect(page.getByTestId('games-panel')).toBeVisible();
  await expect(page.getByTestId('profile-dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Set up my profile' }).click();
  await expect(page.getByTestId('profile-dialog')).toBeVisible();
  await page.context().close();
});

test('chess online: a friend joins with a code, reloads mid-game, and wins', async ({
  browser,
}) => {
  test.slow();
  const host = await visitor(browser);
  await host.setViewportSize({ width: 640, height: 480 });
  await signUp(host, 'Arun', '🦁');
  const code = await openGame(host, 'chess-3d');

  // The friend types the code on the home page; it leads to the right game.
  const friend = await visitor(browser, '/', true);
  await friend.setViewportSize({ width: 360, height: 520 });
  await signUp(friend, 'Bala', '🐯');
  const box = friend.getByLabel("Have a friend's code?");
  await box.fill('ZARA-2345');
  await friend.getByRole('button', { name: 'Join' }).click();
  await expect(friend.getByRole('alert')).toContainText('No game is open on ZARA-2345');
  await box.fill(code.toLowerCase());
  await friend.getByRole('button', { name: 'Join' }).click();
  await expect(friend).toHaveURL(/#\/chess-3d$/);

  await expect(host.getByTestId('chess-status')).toHaveText('Your move');
  await expect(friend.getByTestId('chess-status')).toHaveText('Arun to move');
  await expect(host.getByTestId('chess-player-b')).toContainText('Bala');
  await expect(friend.getByTestId('chess-player-w')).toContainText('Arun');

  // White's king pawn, then the square in front of it, where they are in a 640×480 window.
  // Two taps in quick succession must both count.
  await host.mouse.click(335, 330);
  await host.mouse.click(335, 270);
  const moved = host.getByTestId('chess-moves');
  await expect(moved).toContainText('e3');
  const played = (await moved.textContent())!;
  await expect(friend.getByTestId('chess-moves')).toHaveText(played);
  await expect(friend.getByTestId('chess-status')).toHaveText('Your move');

  // A refreshed page returns to the same game.
  await friend.reload();
  await expect(friend.getByTestId('chess-moves')).toHaveText(played);
  await expect(friend.getByTestId('chess-status')).toHaveText('Your move');

  await resign(host);
  await expect(host.getByTestId('chess-result')).toHaveText('You lose');
  await expect(friend.getByTestId('chess-result')).toHaveText('You win!');
  await expect(friend.getByText('Arun resigned.')).toBeVisible();
  // There is still time for a word after the game.
  await friend.getByRole('button', { name: 'Chat' }).click();
  await friend.getByRole('button', { name: 'Good game!' }).click();
  await expect(host.getByTestId('chat-peek')).toContainText('Good game!');
  await friend.getByRole('button', { name: 'Close chat' }).click();

  // Colours swap in the rematch.
  await host.getByTestId('chess-again').click();
  await expect(friend.getByText('Arun wants a rematch!')).toBeVisible();
  await friend.getByTestId('chess-again').click();
  await expect(friend.getByTestId('chess-status')).toHaveText('Your move');
  await expect(friend.getByTestId('chess-player-w')).toContainText('Bala');

  // Leaving asks first, then tells the friend.
  await host.getByRole('button', { name: 'Back to games' }).click();
  await host.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(host.getByTestId('games-panel')).toBeVisible();
  await expect(friend.getByTestId('online-notice')).toHaveText('Your friend closed the game.');
  await host.context().close();
  await friend.context().close();
});

test('madness chess online: secret splits, a bribe, an offer, a reload and a rematch', async ({
  browser,
}) => {
  test.slow();
  const host = await visitor(browser);
  await host.setViewportSize({ width: 480, height: 800 });
  await signUp(host, 'Arun', '🦁');
  await host.goto('/#/chess-3d');
  await host.getByRole('button', { name: 'Madness' }).click();
  await host.getByRole('button', { name: 'Online' }).click();
  await host.getByTestId('online-host').click();
  const code = (await host.getByTestId('room-code').textContent())!.trim();

  // Everything the server ever tells the friend about the game.
  const friend = await visitor(browser, '/', true);
  interface Told {
    view: { phase: string; worth: (number | null)[]; board: number[]; storage: number };
  }
  const told: Told[] = [];
  friend.on('websocket', (ws) =>
    ws.on('framereceived', ({ payload }) => {
      if (payload === 'pong') return;
      const m = JSON.parse(String(payload)) as { d?: Told; state?: Told };
      const game = m.state ?? m.d;
      if (game?.view) told.push(game);
    }),
  );
  await friend.setViewportSize({ width: 360, height: 640 });
  await signUp(friend, 'Bala', '🐯');
  await friend.getByLabel("Have a friend's code?").fill(code);
  await friend.getByRole('button', { name: 'Join' }).click();

  // Both split at once; whoever is done first waits.
  await expect(friend.getByTestId('split-title')).toBeVisible();
  await expect(host.getByTestId('split-title')).toBeVisible();
  await friend.getByRole('button', { name: 'Big storage' }).click();
  await friend.getByTestId('split-done').click();
  await expect(friend.getByTestId('madness-waiting')).toContainText('Waiting for Arun');
  await host.getByTestId('split-done').click();
  const status = (page: Page) => expect(page.getByTestId('chess-status'));
  await status(host).toHaveText('Your move');
  await status(friend).toHaveText('Arun to move');
  await expect(host.getByTestId('madness-storage')).toHaveText('70');
  await expect(friend.getByTestId('madness-storage')).toHaveText('138');
  await expect(host.getByTestId('chess-player-b')).toContainText('Bala');

  const move = async (page: Page, from: string, to: string) => {
    const side = page === host ? 'white' : 'black';
    await clickSquare(page, from, 'piece', side);
    await clickSquare(page, to, 'ground', side);
    await status(page === host ? friend : host).toHaveText('Your move');
  };
  await move(host, 'e2', 'e4');
  await move(friend, 'b8', 'c6');
  await move(host, 'd2', 'd4');
  await move(friend, 'c6', 'e5');

  // The knight is worth 8 and has moved twice, so it takes a bribe of 10.
  const tool = (page: Page, name: string) =>
    page.getByRole('group', { name: 'Actions' }).getByRole('button', { name }).click();
  await tool(host, 'Bribe');
  await clickSquare(host, 'e5');
  await host.getByTestId('madness-confirm').click();
  await expect(host.getByTestId('madness-message')).toHaveText(
    'The black knight on e5 took the bribe and joins you! Bala can rage now!',
  );
  await expect(friend.getByTestId('madness-message')).toHaveText(
    'The black knight on e5 took the bribe and joins Arun! You can rage now!',
  );
  await expect(host.getByTestId('madness-storage')).toHaveText('60last +8');

  // An offer comes up on the other device, and is still there after a reload.
  await tool(friend, 'Buy');
  await clickSquare(friend, 'g1', 'piece', 'black');
  await friend.getByTestId('madness-confirm').click();
  await status(friend).toHaveText('Your offer is out');
  const offer = host.getByTestId('madness-offer');
  await expect(offer).toHaveText('Bala offers 10 coins for your knight on g1. Sell?');
  await host.reload();
  await expect(offer).toHaveText('Bala offers 10 coins for your knight on g1. Sell?');
  await expect(host.getByTestId('madness-storage').first()).toContainText('60');
  await host.getByRole('button', { name: 'Keep it' }).click();
  await expect(friend.getByTestId('madness-message')).toHaveText(
    'Arun said no. You still have a turn.',
  );

  // Black breaks a square; then White gives up.
  await tool(friend, 'Break');
  await clickSquare(friend, 'e6', 'ground', 'black');
  await friend.getByTestId('madness-confirm').click();
  await expect(host.getByTestId('madness-message')).toHaveText('Bala broke e6.');
  await resign(host);
  await expect(host.getByTestId('chess-result')).toHaveText('You lose');
  await expect(friend.getByTestId('chess-result')).toHaveText('You win!');

  // The friend's browser was never told what any of White's pieces are worth.
  const game = told.filter((t) => t.view.phase !== 'split');
  expect(game.length).toBeGreaterThan(8);
  for (const { view } of game) {
    expect(view.board.filter((p) => p > 0).length).toBeGreaterThan(14);
    expect(view.board.every((p, i) => p < 0 || view.worth[i] === null)).toBe(true);
  }

  // Colours swap in the rematch, and leaving tells the friend.
  await friend.getByTestId('chess-again').click();
  await expect(host.getByText('Bala wants a rematch!')).toBeVisible();
  await host.getByTestId('chess-again').click();
  await expect(host.getByText('You play Black.')).toBeVisible();
  await friend.getByRole('button', { name: 'Back to games' }).click();
  await friend.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(host.getByTestId('online-notice')).toHaveText('Your friend left the game.');
  await host.context().close();
  await friend.context().close();
});

test('carrom online: a friend joins from a link and both see every shot', async ({ browser }) => {
  test.slow();
  const host = await visitor(browser);
  await signUp(host, 'Arun', '🦁');
  const code = await openGame(host, 'carrom');
  const friend = await visitor(browser, `/#/join/${code}`, true);
  await expect(friend.getByText('Your friend invited you to play!')).toBeVisible();
  await signUp(friend, 'Bala', '🐯', 'Join the game');
  await expect(friend.getByTestId('carrom-screen')).toBeVisible();
  await expect(host.getByTestId('carrom-card-player2')).toContainText('Bala');
  await expect(friend.getByTestId('carrom-card-player2')).toContainText('Arun');
  await expect(friend.getByLabel('Striker position')).toBeDisabled();

  // A gentle shot that reaches nothing passes the turn.
  const board = (await host.getByTestId('carrom-canvas').boundingBox())!;
  const x = board.x + board.width / 2;
  const y = board.y + board.height / 2;
  await host.mouse.move(x, y);
  await host.mouse.down();
  await host.mouse.move(x, y + board.height * 0.06, { steps: 4 });
  await host.mouse.up();
  // The coins take their time to settle on a machine without a graphics card.
  await expect(friend.getByTestId('carrom-message')).toHaveText('Your turn.', { timeout: 60_000 });
  await expect(host.getByTestId('carrom-message')).toHaveText("Your friend's turn.");
  await expect(friend.getByLabel('Striker position')).toBeEnabled();

  // A quick reply pops up on the other side; the answer waits for the friend to look.
  await friend.getByRole('button', { name: 'Chat' }).click();
  await friend.getByRole('button', { name: 'Nice shot!' }).click();
  await expect(host.getByTestId('chat-peek')).toContainText('Nice shot!');
  await expect(host.getByTestId('chat-unread')).toHaveText('1');
  await host.getByTestId('chat-peek').click();
  await expect(host.getByTestId('chat-unread')).toHaveCount(0);
  await host.getByLabel('Message', { exact: true }).fill('Thanks, your turn');
  await host.keyboard.press('Enter');
  await expect(friend.getByTestId('chat-lines')).toContainText('Thanks, your turn');
  await friend.getByRole('button', { name: 'Close chat' }).click();

  // The friend's connection drops; the host is told, and the game goes on when it is back.
  await friend.goto('about:blank');
  await expect(host.getByTestId('online-presence')).toContainText('Bala lost connection');
  await host.getByRole('button', { name: 'One moment' }).click();
  await friend.goto('/#/carrom');
  await expect(host.getByTestId('online-presence')).toHaveCount(0);
  await expect(friend.getByLabel('Striker position')).toBeEnabled();
  // Only what was missed counts as new.
  await expect(friend.getByTestId('chat-unread')).toHaveText('1');
  await friend.getByRole('button', { name: 'Chat, 1 new' }).click();
  await expect(friend.getByTestId('chat-lines').getByRole('paragraph')).toHaveText([
    /Nice shot!$/,
    /Thanks, your turn$/,
    /One moment$/,
  ]);
  await host.context().close();
  await friend.context().close();
});

test('pinball online: both play at once, see each other live, and survive a reload', async ({
  browser,
}) => {
  test.slow();
  const host = await visitor(browser);
  await host.setViewportSize({ width: 640, height: 400 });
  await signUp(host, 'Arun', '🦁');
  const code = await openGame(host, 'pinball');
  const friend = await visitor(browser, `/#/join/${code}`, true);
  await friend.setViewportSize({ width: 360, height: 480 });
  await signUp(friend, 'Bala', '🐯', 'Join the game');
  await expect(friend.getByTestId('pinball-friend-table')).toBeVisible();
  await expect(host.getByTestId('pinball-friend-table')).toBeVisible();
  await expect(host.getByTestId('pinball-screen')).toContainText('Bala');
  await expect(friend.getByTestId('pinball-screen')).toContainText('Arun');

  // The host loses a ball without touching a flipper; the friend sees the score grow.
  const map = friend.getByTestId('pinball-friend-table');
  const before = await map.screenshot();
  await host.keyboard.down('Space');
  await host.waitForTimeout(800);
  await host.keyboard.up('Space');
  await expect(host.locator('canvas[data-waiting="true"]')).toHaveCount(0);
  await expect.poll(async () => (await map.screenshot()).equals(before)).toBe(false);
  await expect(host.getByTestId('pinball-message')).toContainText('Ball lost', {
    timeout: 100_000,
  });
  const score = (await host.getByTestId('pinball-score').textContent())!;
  await expect(friend.getByTestId('pinball-score-2')).toHaveText(score);
  await expect(friend.getByRole('img', { name: '2 of 3 balls left' })).toBeVisible();
  await expect(friend.getByTestId('pinball-score')).toHaveText('0');

  // A refreshed page is back in the same game, on the next ball.
  await host.reload();
  await expect(host.getByTestId('pinball-score')).toHaveText(score);
  await expect(host.getByRole('img', { name: '2 of 3 balls left' })).toBeVisible();

  await friend.getByRole('button', { name: 'Chat' }).click();
  await friend.getByRole('button', { name: 'Great score!' }).click();
  await expect(host.getByTestId('chat-peek')).toContainText('Great score!');

  // Leaving asks first, then tells the friend.
  await host.getByRole('button', { name: 'Back to games' }).click();
  await host.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(host.getByTestId('games-panel')).toBeVisible();
  await expect(friend.getByTestId('online-notice')).toHaveText('Your friend closed the game.');
  await host.context().close();
  await friend.context().close();
});

test('madness online: friends share one table, whoever leaves is played by the computer', async ({
  browser,
}) => {
  test.slow();
  const host = await visitor(browser);
  await host.setViewportSize({ width: 640, height: 480 });
  await signUp(host, 'Arun', '🦁');
  await host.goto('/#/carrom');
  await host.getByRole('button', { name: 'Madness' }).click();
  await host.getByTestId('madness-online').click();
  await host.getByTestId('online-host').click();
  const code = (await host.getByTestId('room-code').textContent())!.trim();

  // One friend follows the link; the other types the code in the classic game.
  const bala = await visitor(browser, `/#/join/${code}`, true);
  await bala.setViewportSize({ width: 360, height: 520 });
  await signUp(bala, 'Bala', '🐯', 'Join the game');
  await expect(bala.getByTestId('madness-lobby')).toBeVisible();
  const zara = await visitor(browser);
  await zara.setViewportSize({ width: 640, height: 480 });
  await signUp(zara, 'Zara', '🦊');
  await zara.goto('/#/carrom');
  await zara.getByRole('button', { name: 'Online' }).click();
  await zara.getByLabel("Have a friend's code?").fill(code);
  await zara.getByRole('button', { name: 'Join' }).click();
  await expect(zara.getByTestId('madness-lobby')).toContainText('Waiting for Arun to start');

  // A colour somebody has picked is gone for the others.
  await bala.getByRole('button', { name: 'Violet' }).click();
  await expect(host.getByTestId('madness-seat-1')).toContainText('Violet');
  await expect(zara.getByRole('button', { name: 'Violet, taken' })).toBeDisabled();
  await host.getByTestId('madness-start-online').click();

  const all = [host, bala, zara];
  for (const [i, page] of all.entries()) {
    await expect(page.getByTestId(`madness-player-${i}`)).toContainText('You');
    await expect(page.getByTestId('madness-player-1')).toContainText(i === 1 ? 'You' : 'Bala');
    await expect(page.getByTestId('madness-message')).toContainText('First to clear');
  }

  // Whoever starts shoots, and the others see it.
  const slider = (page: Page) => page.getByRole('slider', { name: 'Striker position' });
  const active = await Promise.all(all.map((page) => slider(page).isEnabled()));
  expect(active.filter(Boolean)).toHaveLength(1);
  const shooter = all[active.indexOf(true)]!;
  const box = (await shooter.getByTestId('madness-canvas').boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await shooter.mouse.move(x, y);
  await shooter.mouse.down();
  await shooter.mouse.move(x + 8, y + 40, { steps: 4 });
  await shooter.mouse.up();
  for (const page of all)
    await expect(page.getByTestId('madness-message')).not.toContainText('First to clear');

  // A refreshed page comes back to its own place.
  await bala.reload();
  await expect(bala.getByTestId('madness-player-1')).toContainText('You');

  await zara.getByRole('button', { name: 'Back to games' }).click();
  await zara.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(zara.getByTestId('games-panel')).toBeVisible();
  for (const page of [host, bala])
    await expect(page.getByTestId('madness-player-2').getByLabel('Now a computer')).toBeVisible();

  await bala.getByRole('button', { name: 'Chat' }).click();
  await bala.getByRole('button', { name: 'Nice shot!' }).click();
  await expect(host.getByTestId('chat-peek')).toContainText('Bala');

  await host.getByRole('button', { name: 'Back to games' }).click();
  await host.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(bala.getByTestId('online-notice')).toHaveText('Your friend closed the game.');
  for (const page of all) await page.context().close();
});
