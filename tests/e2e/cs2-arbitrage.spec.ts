import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { CS2_TEST_SECRET, openCs2 } from './fixtures/cs2-api';

/**
 * The CS2 Arbitrage console (.cs2x) against a fake of the bot shaped like the live server on 2026-11-13: buying off,
 * the Steam exit's bar at 888%, the Steam login dead for 16 days, one relist up 25 days that should have sold ~54 times,
 * and an exit model that turned down all but one of today's screen passes.
 */

test.describe('CS2 Arbitrage console', () => {
  test('says what the bot is doing and what needs Klives, from one batch', async ({ page }) => {
    const api = await openCs2(page);
    const verdict = page.getByTestId('cs2x-verdict');
    await expect(verdict).toContainText('Watching, not buying: auto-buy is off.');
    await expect(verdict).toContainText('the exit model passed 1 of 46 it checked today');
    await expect(verdict).toContainText('Auto-buy off');
    await expect(verdict).toContainText('Steam exit off (bar 888%)');
    await expect(page.getByTestId('need-stuck-buy-stuck')).toContainText('Relist not selling');
    await expect(page.getByTestId('need-steam-login')).toContainText('Steam login needs approving');

    // Status and the deal flow travel together; the analytics are the compact ones (no order books).
    await expect.poll(() => api.batchCalls.some((b) => b.includes('/cs2arbitragebot/status') && b.some((p) => p.startsWith('/cs2arbitragebot/opportunities')))).toBe(true);
    expect(api.requestedPaths).toContain('/cs2arbitragebot/getscanalytics?compact=1');
    expect(api.requestedPaths).not.toContain('/cs2arbitragebot/getscanalytics');

    await expect(page.getByTestId('kpi-bankroll')).toContainText('Steam stale');
    await expect(page.getByTestId('kpi-open')).toContainText('1 need you');
    await expect(page.getByTestId('kpi-made')).toContainText('+£0.40');
  });

  test('says in plain words what holds buying back', async ({ page }) => {
    await openCs2(page);
    const buying = page.getByTestId('cs2x-buying');
    await expect(buying.getByTestId('limit-buying-off')).toContainText('26 deals worth buying went by in the last 7 days');
    await expect(buying.getByTestId('limit-slow-resales')).toContainText('6.0× longer than predicted');
    await expect(buying).toContainText('Last bought 4d ago · up to $11.03 an item now');
    await expect(page.getByTestId('loop-sweep')).toContainText('every minute');
  });

  test('a sold item needs Klives only when the bot can not send it', async ({ page }) => {
    await openCs2(page);
    const row = page.getByTestId('sale-sending');
    await expect(row).toContainText('by hand');
    await expect(row.getByRole('button', { name: 'needs your Steam identity secret' })).toBeVisible();
    await expect(page.getByTestId('need-sending')).toHaveCount(0); // sending by hand is a choice, not a fault

    await openCs2(page, { sold: 'blocked' });
    await expect(row).toContainText('not working');
    await expect(page.getByTestId('need-send-buy-stuck')).toContainText("The bot couldn't: Steam refused the identity secret");

    await openCs2(page, { sold: 'sent' });
    await expect(row).toContainText('automatic');
    await expect(row).toContainText('last sent 18m ago');
    await expect(page.getByTestId('need-send-buy-stuck')).toHaveCount(0);
    await expect(page.getByTestId('cs2x-positions')).toContainText('trade offer sent, waiting for the buyer to accept');
  });

  test('takes the identity secret out of an authenticator file, and sends nothing else from it', async ({ page }) => {
    const api = await openCs2(page);
    await page.getByTestId('enter-secret').click();
    const dialog = page.getByTestId('cs2x-secret-dialog');
    await expect(dialog.getByTestId('secret-save')).toBeDisabled();
    await dialog.getByText("I don't have that file yet").click();
    await expect(dialog).toContainText('15 days without trades or Market sales');
    await expect(dialog.getByTestId('secret-steps').locator('li')).toHaveCount(8);
    await expect(dialog.getByTestId('secret-save')).toBeInViewport(); // however long the instructions are
    const [config] = await Promise.all([page.waitForEvent('download'), dialog.getByTestId('secret-config').click()]);
    expect(config.suggestedFilename()).toBe('Main.json');
    expect(JSON.parse(await readFile((await config.path())!, 'utf8'))).toEqual({ Enabled: true, FarmingPreferences: 1 });

    const choose = (name: string, text: string) => dialog.getByTestId('secret-file').setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(text) });
    await choose('manifest.json', '{"version":1,"entries":[{"filename":"someone.maFile","steam_id":76561197960287930}]}');
    await expect(dialog.getByTestId('secret-problem')).toContainText('only the list of accounts');
    await choose('someone.maFile', 'q83vEjRWeJCrze8SNFZ4kKvN7xI0VniQq83vEjRWeJCrze8SNFZ4kKvN7xI0VniQ');
    await expect(dialog.getByTestId('secret-problem')).toContainText('encrypted');
    await expect(dialog.getByTestId('secret-save')).toBeDisabled();

    await choose('Main.maFile.NEW', `{"account_name":"someone","steam_id":76561197960287930,"revocation_code":"R12345","shared_secret":"FBMSERAPDg0MCwoJCAcGBQQDAgE=","identity_secret":"${CS2_TEST_SECRET}"}`);
    await expect(dialog.getByTestId('secret-problem')).toHaveCount(0);
    await expect(dialog.getByTestId('secret-drop')).toContainText('Steam account 76561197960287930');
    await dialog.getByTestId('secret-save').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('cs2x-toast')).toContainText('The bot now sends and confirms sold items itself');
    expect(api.posts.filter((p) => p.path.endsWith('identity-secret')).map((p) => p.body)).toEqual([{ secret: CS2_TEST_SECRET, steamId: '76561197960287930' }]);
    await expect(page.getByTestId('sale-sending')).toContainText('automatic', { timeout: 10_000 });
  });

  test('a pasted secret Steam refuses is not lost silently, and is gone once the form closes', async ({ page }) => {
    const api = await openCs2(page, { sold: 'blocked' });
    await page.getByTestId('enter-secret').click();
    const paste = page.getByTestId('secret-paste');
    await paste.fill('R12345');
    await page.getByTestId('secret-save').click();
    await expect(page.getByTestId('secret-problem')).toContainText('28 characters');
    expect(api.posts).toEqual([]);

    await paste.fill('"FBMSERAPDg0MCwoJCAcGBQQDAgE="'); // the other secret in the file, copied with its quotes
    await paste.press('Enter');
    await expect(page.getByTestId('secret-problem')).toContainText('not shared_secret');
    await page.keyboard.press('Escape');
    await page.getByTestId('enter-secret').click();
    await expect(paste).toHaveValue('');
    await paste.fill(CS2_TEST_SECRET);
    await paste.press('Enter');
    await expect(page.getByTestId('cs2x-secret-dialog')).toHaveCount(0);
    await expect(page.getByTestId('sale-sending')).toContainText('automatic', { timeout: 10_000 });
  });

  test('a lost answer never says the secret was not saved, or that it is gone', async ({ page }) => {
    const api = await openCs2(page);
    api.loseSecretAnswer = true;
    await page.getByTestId('enter-secret').click();
    await page.getByTestId('secret-paste').fill(CS2_TEST_SECRET);
    await page.getByTestId('secret-save').click();
    await expect(page.getByTestId('secret-problem')).toContainText('may or may not have been saved');
    await expect(page.getByTestId('secret-kept')).toContainText('kept, encrypted', { timeout: 10_000 }); // the page looked again
    await page.keyboard.press('Escape');

    await page.getByTestId('remove-secret').click();
    await page.getByTestId('remove-secret-confirm').click();
    await expect(page.getByTestId('cs2x-toast').filter({ hasText: 'No answer from the server' })).toHaveCount(1);
    await expect(page.getByTestId('secret-kept')).toHaveCount(0, { timeout: 10_000 });
  });

  test('the secret can be removed while the bot is still starting', async ({ page }) => {
    const api = await openCs2(page, { scenario: 'starting', secretSaved: true });
    await expect(page.getByTestId('secret-kept')).toContainText('kept, encrypted');
    await page.getByTestId('remove-secret').click();
    await page.getByTestId('remove-secret-confirm').click();
    await expect(page.getByTestId('cs2x-toast')).toContainText('gone from the server');
    expect(api.posts.map((p) => p.path)).toEqual(['/cs2arbitragebot/steam/identity-secret/remove']);
  });

  test('the identity secret is removed in two clicks, and never shown', async ({ page }) => {
    const api = await openCs2(page, { sold: 'sent' });
    await expect(page.getByTestId('secret-kept')).toContainText('kept, encrypted');
    await page.getByTestId('remove-secret').click();
    const dialog = page.getByTestId('cs2x-remove-secret-dialog');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    expect(api.posts).toEqual([]);

    await page.getByTestId('remove-secret').click();
    await page.getByTestId('remove-secret-confirm').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('cs2x-toast')).toContainText('gone from the server');
    expect(api.posts.map((p) => p.path)).toEqual(['/cs2arbitragebot/steam/identity-secret/remove']);
    await expect(page.getByTestId('secret-kept')).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByTestId('sale-sending')).toContainText('by hand');
  });

  test('asks for a Steam login in one click and then says it is waiting for approval', async ({ page }) => {
    const api = await openCs2(page);
    await page.getByTestId('need-action-steam-login').click();
    await expect(page.getByTestId('cs2x-toast')).toContainText('Approve the sign-in request in the Steam app');
    expect(api.posts.map((p) => p.path)).toContain('/cs2arbitragebot/steam/login');
    await expect(page.getByTestId('need-steam-login')).toContainText('Steam login waiting for you', { timeout: 10_000 });
    await expect(page.getByTestId('steam-session')).toContainText('waiting for you');
  });

  test('a stuck relist is checked on CSFloat and settles into the track record', async ({ page }) => {
    const api = await openCs2(page);
    await page.getByTestId('need-action-stuck-buy-stuck').click();
    await expect(page.getByTestId('cs2x-toast')).toContainText('Sold and delivered');
    expect(api.posts.find((p) => p.path === '/cs2arbitragebot/positions/recheck')?.body).toEqual({ id: 'buy-stuck' });
    await expect(page.getByTestId('need-stuck-buy-stuck')).toHaveCount(0);
    const record = page.getByTestId('cs2x-record');
    await expect(record).toContainText('Sticker | Censored (Foil)');
    await expect(record).toContainText('inferred from listing');
    await expect(record).toContainText('made on 4 sales');
  });

  test('a position opens in its sheet with its lock, decision and timeline, and keeps the link', async ({ page }) => {
    await openCs2(page);
    await page.getByTestId('pos-buy-locked').click();
    const sheet = page.getByTestId('cs2x-sheet');
    await expect(sheet).toContainText('Sticker | Vitality (Holo) | Austin 2025');
    await expect(sheet.getByTestId('cs2-lock-note')).toContainText(/Trade-locked for 3d [34]h/);
    await expect(sheet).toContainText('planned at purchase');
    await expect(sheet.getByTestId('cs2-exit-decision')).toContainText('CSFloat at $0.92');
    await expect(sheet).toContainText('Trade protection lifts');
    await expect(page).toHaveURL(/pos=buy-locked/);

    // ] steps to the next position in the list; Esc closes and drops the link.
    await page.keyboard.press(']');
    await expect(sheet).not.toContainText('Austin 2025');
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(page).not.toHaveURL(/pos=/);
  });

  test('a shared link opens its position straight away', async ({ page }) => {
    await openCs2(page, { path: '/schemery/cs2arbitragebot?pos=buy-stuck' });
    const sheet = page.getByTestId('cs2x-sheet');
    await expect(sheet).toContainText('Sticker | Censored (Foil)');
    await expect(sheet.getByTestId('cs2-relist-state')).toContainText('54.4 expected sales passed');
  });

  test('closing a position by hand records the sale price and refuses a bad one', async ({ page }) => {
    const api = await openCs2(page, { path: '/schemery/cs2arbitragebot?pos=buy-stuck' });
    await page.getByTestId('sheet-close').click();
    const dialog = page.getByTestId('cs2x-close-dialog');
    await expect(dialog.getByTestId('close-price')).toHaveValue('2.94'); // pre-filled from the relist
    await dialog.getByTestId('close-price').fill('abc');
    await dialog.getByTestId('close-confirm').click();
    await expect(dialog).toContainText('Enter the price it sold for');
    expect(api.posts.filter((p) => p.path === '/cs2arbitragebot/positions/close')).toHaveLength(0);

    await dialog.getByTestId('close-price').fill('2.94');
    await dialog.getByTestId('close-note').fill('sold it myself');
    await dialog.getByTestId('close-confirm').click();
    await expect(dialog).toHaveCount(0);
    expect(api.posts.find((p) => p.path === '/cs2arbitragebot/positions/close')?.body).toEqual({ id: 'buy-stuck', note: 'sold it myself', soldForCents: 294 });
    await expect(page.getByTestId('cs2x-toast')).toContainText('sold for $2.94');
  });

  test('the deal flow separates the exit model\'s verdict from the quick screen', async ({ page }) => {
    await openCs2(page);
    const deals = page.getByTestId('cs2x-deals');
    await expect(deals.getByTestId('deals-buy')).toContainText('1');
    await expect(deals.getByTestId('deals-model')).toContainText('1');
    await expect(deals.getByTestId('deals-screen')).toContainText('1');

    const row = deals.getByTestId('deal-deal-luck');
    await expect(row).toContainText('+12.0%'); // the screen's estimate, struck through
    await expect(row).toContainText('-12.5%'); // the model's value
    await expect(row).toContainText('Rejected');
    await row.click();
    const detail = deals.getByTestId('deal-detail-deal-luck');
    await expect(detail).toContainText('Relist on CSFloat');
    await expect(detail).toContainText('~41d');
    await expect(detail).toContainText('Steam: Steam at £2.77');

    await deals.getByTestId('deals-buy').click();
    await expect(deals.getByTestId('deal-deal-ence')).toBeVisible();
    await expect(deals.getByTestId('deal-deal-luck')).toHaveCount(0);
    await deals.getByTestId('deals-all').click();
    await page.keyboard.press('/');
    await page.keyboard.type('mac-10');
    await expect(deals.getByTestId('deal-deal-mac')).toBeVisible();
    await expect(deals.getByTestId('deal-deal-ence')).toHaveCount(0);
  });

  test('the funnel, the balances and the engine say what the old page hid', async ({ page }) => {
    await openCs2(page);
    const funnel = page.getByTestId('cs2x-funnel');
    await expect(funnel.getByTestId('funnel-totals')).toContainText('of 46 confirmed by the model');
    await expect(funnel).toContainText('buying off × 1');
    await expect(funnel.getByTestId('funnel-note')).toContainText("exit model's own counts start");
    await expect(page.getByTestId('balance-carried')).toContainText('carries the last known £60.84 forward');
    const engine = page.getByTestId('cs2x-engine');
    await expect(engine.getByTestId('steam-misses')).toContainText('81 lookups saved');
    await expect(engine).toContainText('Souvenir PP-Bizon');
    await expect(engine).toContainText('loading positions and scan history');
    await expect(engine.getByTestId('engine-alert')).toHaveCount(2);
    await expect(engine.getByTestId('engine-alert').first()).toContainText('relist overdue');
    const model = page.getByTestId('cs2-exit-model');
    await expect(model).toContainText('lifts 07:00 UTC');
    await expect(model).toContainText('last 100 purchases and 0 sales');
  });

  test('the command palette jumps to a position', async ({ page }) => {
    await openCs2(page);
    await page.keyboard.press('Control+K');
    const palette = page.getByTestId('cs2x-palette');
    await palette.getByTestId('palette-input').fill('censored');
    await page.keyboard.press('Enter');
    await expect(palette).toHaveCount(0);
    await expect(page.getByTestId('cs2x-sheet')).toContainText('Sticker | Censored (Foil)');
  });

  test('Enter in the palette before the positions are in opens the match once they are', async ({ page }) => {
    let release = () => {};
    const holdPositions = new Promise<void>((resolve) => { release = resolve; });
    await openCs2(page, { holdPositions });
    await page.keyboard.press('Control+K');
    const palette = page.getByTestId('cs2x-palette');
    await palette.getByTestId('palette-input').fill('vitality');
    await expect(palette.getByTestId('palette-status')).toHaveText('Reading positions…');
    await page.keyboard.press('Enter');
    await expect(palette.getByTestId('palette-status')).toContainText('the first match opens when they are in');
    // Typing something else takes the first Enter back.
    await palette.getByTestId('palette-input').fill('censored');
    await expect(palette.getByTestId('palette-status')).toHaveText('Reading positions…');
    await page.keyboard.press('Enter');
    release();
    await expect(palette).toHaveCount(0);
    await expect(page.getByTestId('cs2x-sheet')).toContainText('Sticker | Censored (Foil)');
  });

  test('while the positions are read, Enter on a loose match waits and Enter on a command runs it', async ({ page }) => {
    let release = () => {};
    const holdPositions = new Promise<void>((resolve) => { release = resolve; });
    const api = await openCs2(page, { holdPositions });
    const palette = page.getByTestId('cs2x-palette');
    const status = palette.getByTestId('palette-status');
    const scans = () => api.posts.filter((p) => p.path === '/cs2arbitragebot/scanNow').length;

    // A command that has the typed word in it runs at once.
    await page.keyboard.press('Control+K');
    await palette.getByTestId('palette-input').fill('scan');
    await expect(status).toHaveText('Reading positions…');
    await page.keyboard.press('Enter');
    await expect(palette).toHaveCount(0);
    await expect.poll(scans).toBe(1);

    // "scar" is in "Scan the market now" only as letters in order.
    await page.keyboard.press('Control+K');
    await palette.getByTestId('palette-input').fill('scar');
    await expect(palette.getByTestId('cmd-scan')).toBeVisible();
    await expect(status).toHaveText('Reading positions…');
    await page.keyboard.press('Enter');
    await expect(status).toContainText('the first match opens when they are in');

    // As is "case" in "From listing to purchase"; the position wins once it is there.
    await palette.getByTestId('palette-input').fill('case');
    await expect(palette.getByTestId('cmd-go-funnel')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(status).toContainText('the first match opens when they are in');
    release();
    await expect(palette).toHaveCount(0);
    await expect(page.getByTestId('cs2x-sheet')).toContainText('Gamma 2 Case');
    expect(scans()).toBe(1);
  });

  test('an arrow key on the empty palette list does not lose the kept Enter', async ({ page }) => {
    let release = () => {};
    const holdPositions = new Promise<void>((resolve) => { release = resolve; });
    await openCs2(page, { holdPositions });
    await page.keyboard.press('Control+K');
    const palette = page.getByTestId('cs2x-palette');
    await palette.getByTestId('palette-input').fill('vitality');
    await expect(palette.getByTestId('palette-status')).toHaveText('Reading positions…');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(palette.getByTestId('palette-status')).toContainText('the first match opens when they are in');
    release();
    await expect(palette).toHaveCount(0);
    await expect(page.getByTestId('cs2x-sheet')).toContainText('Sticker | Vitality (Holo)');
  });

  test('a kept Enter runs nothing when the positions cannot be read', async ({ page }) => {
    let fail = () => {};
    const holdPositions = new Promise<'unreadable'>((resolve) => { fail = () => resolve('unreadable'); });
    const api = await openCs2(page, { holdPositions });
    await page.keyboard.press('Control+K');
    const palette = page.getByTestId('cs2x-palette');
    await palette.getByTestId('palette-input').fill('scar');
    await page.keyboard.press('Enter');
    await expect(palette.getByTestId('palette-status')).toContainText('the first match opens when they are in');
    fail();
    await expect(palette.getByTestId('palette-status')).toHaveCount(0);
    await expect(palette.getByTestId('cmd-scan')).toBeVisible();
    expect(api.posts.filter((p) => p.path === '/cs2arbitragebot/scanNow')).toEqual([]);
  });

  test('when the bot failed to start the palette does not wait for positions', async ({ page }) => {
    await openCs2(page, { scenario: 'failed' });
    await expect(page.getByTestId('cs2x-verdict')).toContainText('The bot could not start and is trying again.');
    await page.keyboard.press('Control+K');
    const palette = page.getByTestId('cs2x-palette');
    await palette.getByTestId('palette-input').fill('vitality');
    await expect(palette.getByTestId('palette-status')).toHaveText('Nothing matches.');
    await page.keyboard.press('Enter');
    await expect(palette.getByTestId('palette-status')).toHaveText('Nothing matches.');
  });

  test('a viewer sees the bot but none of the Klives-only controls', async ({ page }) => {
    await openCs2(page, { role: 'Guest' });
    await expect(page.getByTestId('cs2x-verdict')).toContainText('Watching, not buying');
    await expect(page.getByTestId('cs2x-scan')).toHaveCount(0);
    await expect(page.getByTestId('cs2x-settings-open')).toHaveCount(0);
    await expect(page.getByTestId('need-action-steam-login')).toHaveCount(0);
    await expect(page.getByTestId('need-action-stuck-buy-stuck')).toHaveCount(0);
    await page.getByTestId('pos-buy-stuck').click();
    await expect(page.getByTestId('cs2x-sheet')).toBeVisible();
    await expect(page.getByTestId('sheet-close')).toHaveCount(0);
  });

  test('while the bot starts it says so and waits instead of erroring', async ({ page }) => {
    const api = await openCs2(page, { scenario: 'starting' });
    await expect(page.getByTestId('cs2x-verdict')).toContainText('Starting up: loading positions and scan history.');
    await expect(page.getByTestId('cs2x-starting')).toBeVisible();
    // The first batch can't know yet; after it, only status is asked for, and never the history routes.
    await expect.poll(() => api.batchCalls.length, { timeout: 15_000 }).toBeGreaterThan(1);
    expect(api.batchCalls.slice(1).flat().filter((p) => !p.startsWith('/cs2arbitragebot/status'))).toEqual([]);
    expect(api.requestedPaths.filter((p) => /getscanalytics|scanresults|latestliquidityplan|balanceHistory/.test(p))).toEqual([]);
    await expect(page.getByTestId('cs2x-deals')).not.toContainText('starting up');
  });

  test('the Schemes card says what the exit model confirmed and that buying is off', async ({ page }) => {
    const api = await openCs2(page);
    // In-app navigation (a second goto can exhaust the dev server's sockets).
    await page.getByLabel('Back to schemes').click();
    const card = page.locator('.scheme-card', { hasText: 'CS2 Arbitrage Bot' });
    await expect(card).toContainText('Watching');
    await expect(card).toContainText('Worth buying');
    await expect(card.locator('.stat-item', { hasText: 'Worth buying' })).toContainText('1');
    await expect(card).not.toContainText('4,543');
    expect(api.requestedPaths.filter((p) => p.startsWith('/cs2arbitragebot/getscanalytics')).every((p) => p.includes('compact=1'))).toBe(true);
  });

  test('the seller failure-rate check is tuned and switched off from the settings drawer', async ({ page }) => {
    const api = await openCs2(page);
    const verdict = page.getByTestId('cs2x-verdict');
    await expect(verdict).not.toContainText('Seller failure check off');

    await page.getByTestId('cs2x-settings-open').click();
    const drawer = page.getByTestId('cs2x-settings');
    await expect(drawer).toContainText('Seller checks');
    const limit = drawer.getByTestId('setting-CS2ArbitrageMaxSellerFailurePercent');
    await expect(limit).toContainText('Highest failure rate allowed');
    await expect(limit.locator('input')).toHaveValue('5');
    await expect(drawer.getByTestId('setting-CS2ArbitrageSellerFailureMinimumTrades').locator('input')).toHaveValue('20');

    // A limit below zero is refused before anything is sent.
    await limit.locator('input').fill('-1');
    await limit.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toContainText("Highest failure rate allowed can't be below 0.");
    expect(api.posts.filter((p) => p.path === '/OmniGlobalSettings/Set')).toHaveLength(0);

    await limit.locator('input').fill('10');
    await limit.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toContainText('Saved: Highest failure rate allowed.');
    expect(api.posts.find((p) => p.path === '/OmniGlobalSettings/Set')?.body).toMatchObject({ name: 'CS2ArbitrageMaxSellerFailurePercent', value: '10' });

    // Switching the check off is said on the page, since off is the unusual state.
    const gate = drawer.getByTestId('setting-CS2ArbitrageRejectHighFailureSellers');
    await expect(gate.locator('input')).toBeChecked();
    await gate.locator('input').uncheck();
    await gate.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toContainText('Saved: Refuse sellers who fail trades.');
    expect(api.posts.filter((p) => p.path === '/OmniGlobalSettings/Set').at(-1)?.body).toMatchObject({ name: 'CS2ArbitrageRejectHighFailureSellers', value: 'false' });
    await drawer.getByLabel('Close settings').click();
    await expect(verdict).toContainText('Seller failure check off', { timeout: 15_000 });
  });

  test('the Steam exit is switched off from the settings drawer', async ({ page }) => {
    const api = await openCs2(page);
    const verdict = page.getByTestId('cs2x-verdict');
    await expect(verdict).toContainText('Steam exit off (bar 888%)');
    await page.getByTestId('cs2x-settings-open').click();
    const drawer = page.getByTestId('cs2x-settings');
    const row = drawer.getByTestId('setting-CS2ArbitrageAllowSteamExit');
    await expect(row).toContainText('Allow Steam exit');
    await expect(row.locator('input')).toBeChecked();
    await row.locator('input').uncheck();
    await row.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toContainText('Saved: Allow Steam exit.');
    expect(api.posts.filter((p) => p.path === '/OmniGlobalSettings/Set').at(-1)?.body).toMatchObject({ name: 'CS2ArbitrageAllowSteamExit', value: 'false' });
    await drawer.getByLabel('Close settings').click();
    // Its own switch, no longer the unreachable bar.
    await expect(verdict).not.toContainText('bar 888%', { timeout: 15_000 });
    await expect(verdict).toContainText('Steam exit off');
  });

  test('asks for no approval while the bot is only waiting for Steam to answer', async ({ page }) => {
    await openCs2(page, { steamUnreachableForMs: 10 * 60_000 });
    await expect(page.getByTestId('steam-session')).toContainText('retrying');
    await expect(page.getByTestId('need-stuck-buy-stuck')).toBeVisible();
    await expect(page.getByTestId('need-steam-login')).toHaveCount(0);
  });

  test('says so when Steam has not answered for hours, still with nothing to approve', async ({ page }) => {
    await openCs2(page, { steamUnreachableForMs: 3 * 3_600_000 });
    await expect(page.getByTestId('need-steam-login')).toContainText('Steam not reachable');
    await expect(page.getByTestId('need-steam-login')).toContainText('Nothing for you to approve');
    await expect(page.getByTestId('need-action-steam-login')).toHaveCount(0);
  });

  test('an older bot build degrades: no funnel counts, and new actions explain themselves', async ({ page }) => {
    await openCs2(page, { scenario: 'legacy' });
    await expect(page.getByTestId('funnel-totals')).toContainText('model not counted yet');
    await page.getByTestId('need-action-steam-login').click();
    await expect(page.getByTestId('cs2x-toast')).toContainText('does not have that yet');
    // It has no seller-check settings and says nothing about a check it does not report.
    await expect(page.getByTestId('cs2x-verdict')).not.toContainText('Seller failure check');
    await page.getByTestId('cs2x-settings-open').click();
    await expect(page.getByTestId('cs2x-settings')).toContainText('Buying thresholds');
    await expect(page.getByTestId('cs2x-settings')).not.toContainText('Seller checks');
  });
});
