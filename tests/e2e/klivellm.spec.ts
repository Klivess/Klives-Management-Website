import { expect, test, type Page } from '@playwright/test';
import { openLlm, type LlmApiMock, type LlmMockOptions } from './fixtures/klivellm-api';
import { blankScenario, llmUsd, simulateCost } from '../../scripts/kliveLlm';

/**
 * The KliveLLM console against a fake of the /klivellm routes (fixtures/klivellm-api.ts).
 * What it must do: show which service sends what to which router and model; let a route be
 * changed with a preview first; zoom the window in and out; price recorded tokens at other rates;
 * open any call; and read little while nobody is looking.
 */

async function hide(page: Page, hidden: boolean) {
  await page.evaluate(value => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (value ? 'hidden' : 'visible') });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

/** Lets the minute timer read `path`, and holds that one read. `release` answers it, as things were when it was asked. */
async function holdMinuteRead(page: Page, api: LlmApiMock, options: LlmMockOptions, path: string) {
  let open = () => {};
  options.hold = { [path]: new Promise<void>(resolve => { open = resolve; }) };
  const asks = () => api.directGets.filter(p => p === path).length;
  const before = asks();
  for (let i = 0; i < 35 && asks() === before; i++) await page.clock.runFor(2_000);
  await expect.poll(asks).toBe(before + 1);
  options.hold = {};
  return async () => {
    const answered = page.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === 'GET');
    open();
    await (await answered).finished();
    await page.waitForTimeout(300);
  };
}

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('KliveLLM console', () => {
  test('shows every service, where its calls went, and what is in flight', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await openLlm(page);

    await expect(page.getByTestId('llx-verdict')).toBeVisible();
    await expect(page.getByTestId('kpi-calls')).toContainText(/\d/);
    await expect(page.getByTestId('kpi-cost')).toContainText('$');

    // The routing map: lanes on the left, routers in the middle, models on the right.
    const map = page.locator('.llx-flow__svg');
    await expect(map).toContainText('Demiurge › Commander');
    await expect(map).toContainText('AIRouter');
    await expect(map).toContainText('Qwen3.8');
    // Stratum's own service route sends it to OpenRouter's Sonnet.
    await expect(map).toContainText('anthropic/claude-sonnet-5');
    await expect(page.getByTestId('llx-inflight')).toContainText('Commander');
    // A lane label from the routing catalogue when the live feed has none (an older server).
    await expect(page.getByTestId('llx-inflight')).toContainText('Studio agents');

    // The overview rides in a batch with everything else, never as a GET of its own.
    await expect.poll(() => api.batchCalls.length).toBeGreaterThanOrEqual(1);
    expect(api.batchCalls[0].some(p => p.startsWith('/klivellm/overview?'))).toBe(true);
    expect(api.directGets.filter(p => p.startsWith('/klivellm/overview'))).toEqual([]);

    // Ctrl+K finds a tab by a few letters of it.
    await page.keyboard.press('Control+k');
    await expect(page.getByTestId('llx-palette')).toBeVisible();
    await page.keyboard.type('routing');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('llx-routing')).toBeVisible();

    await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(1);

    // The page asked only for routes the server has.
    expect(api.unknownPaths.filter(p => p.startsWith('/klivellm/'))).toEqual([]);
  });

  test('routes a lane to another router: preview first, then apply, and the map follows', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await openLlm(page);
    await page.getByTestId('tab-routing').click();

    const row = page.getByTestId('route-Demiurge/commander');
    await expect(row).toContainText('AIRouter');
    await page.getByTestId('lane-router-Demiurge/commander').selectOption('openrouter');

    const pending = page.getByTestId('routing-pending');
    await expect(pending).toContainText('1 unsaved change');
    await expect(page.getByTestId('tab-routing')).toContainText('1 unsaved');

    await pending.getByTestId('routing-review').click();
    const dialog = page.getByTestId('routing-preview');
    await expect(dialog).toContainText('Demiurge › Commander');
    await expect(dialog).toContainText('OpenRouter');
    // Demiurge holds warm sessions on AIRouter: the preview says they go cold once.
    await expect(dialog).toContainText('warm session');
    expect(api.posts.some(p => p.path === '/klivellm/routing/apply')).toBe(false);

    await dialog.getByTestId('routing-note').fill('Commander to OpenRouter for the weekend');
    await dialog.getByTestId('routing-apply').click();
    await expect(page.getByText('Routing saved as revision 2.')).toBeVisible();
    await expect(page.getByTestId('routing-pending')).toHaveCount(0);

    const apply = api.posts.find(p => p.path === '/klivellm/routing/apply')!;
    expect(apply.body.baseRevision).toBe(1);
    expect(apply.body.document.lanes['Demiurge/commander'].router).toBe('openrouter');
    expect(apply.body.note).toBe('Commander to OpenRouter for the weekend');

    await expect(row).toContainText('OpenRouter');
    await expect(page.getByTestId('routing-history')).toContainText('r2');
    await expect(page.getByTestId('routing-history')).toContainText('Commander to OpenRouter for the weekend');

    await page.getByTestId('tab-overview').click();
    await expect(page.locator('.llx-flow__svg')).toContainText('openai/gpt-5-mini');
  });

  test('zooms the window in and out, and every read follows it', async ({ page }) => {
    const api = await openLlm(page);
    await page.getByTestId('range-7d').click();
    await expect(page.getByTestId('window-label')).toHaveText('Last 7d');
    await expect(page).toHaveURL(/range=7d/);
    await expect.poll(() => api.requestedPaths.some(p => p.startsWith('/klivellm/overview?range=7d'))).toBe(true);

    await page.getByTestId('zoom-in').click();
    await expect(page).toHaveURL(/[?&]from=\d+/);
    await expect.poll(() => api.requestedPaths.filter(p => p.startsWith('/klivellm/overview?from=')).length).toBeGreaterThan(0);
    const zoomed = new URL(api.requestedPaths.filter(p => p.startsWith('/klivellm/overview?from=')).pop()!, 'https://klive.dev');
    const span = Number(zoomed.searchParams.get('to')) - Number(zoomed.searchParams.get('from'));
    expect(span).toBeGreaterThan(3.4 * 86_400_000);
    expect(span).toBeLessThan(3.6 * 86_400_000);

    await page.getByTestId('zoom-out').click();
    await page.getByTestId('zoom-back').click();
    await page.getByTestId('zoom-back').click();
    await expect(page.getByTestId('window-label')).toHaveText('Last 7d');
  });

  test('prices the recorded tokens at other rates in the simulator', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await openLlm(page);
    await page.getByTestId('tab-costs').click();
    const sim = page.getByTestId('llx-simulator');
    await expect(sim.getByTestId('sim-recorded')).toContainText('calls');
    await expect.poll(() => api.lastSimulator != null).toBe(true);

    await sim.getByTestId('scenario-0-input').fill('3');
    await sim.getByTestId('scenario-0-output').fill('15');
    const totals = api.lastSimulator.totals;
    const scenario = { ...blankScenario('a', 'A'), input: 3, output: 15 };
    await expect(sim.getByTestId('scenario-0-cost')).toHaveText(llmUsd(simulateCost(totals, scenario).costUsd));

    // No cache at all costs more: every prompt token is billed as fresh input.
    await sim.getByTestId('scenario-0').locator('select').nth(1).selectOption('none');
    await expect(sim.getByTestId('scenario-0-cost')).toHaveText(llmUsd(simulateCost(totals, { ...scenario, cache: 'none' }).costUsd));

    // A second scenario loads a model's prices from the price book.
    await sim.getByTestId('scenario-add').click();
    await sim.getByTestId('scenario-1-load').selectOption('openrouter|anthropic/claude-sonnet-5');
    await expect(sim.getByTestId('scenario-1-input')).toHaveValue('3');
    await expect(sim.getByTestId('scenario-1-output')).toHaveValue('15');
    await expect(sim.getByTestId('scenario-1')).toContainText('claude-sonnet-5');
    await expect(page.getByTestId('llx-forecast')).toContainText('Next 30 days');
    await expect(page.getByTestId('llx-pricebook')).toContainText('google/gemini-3-flash');
  });

  test('opens a call with its attempts, its timeline and its kept text', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await openLlm(page);
    await page.getByTestId('tab-calls').click();
    await expect(page.getByTestId('calls-table')).toContainText('Commander');

    await page.getByTestId('calls-failed').check();
    await expect.poll(() => api.requestedPaths.some(p => p.startsWith('/klivellm/calls?') && p.includes('failed=1'))).toBe(true);
    await page.getByTestId('calls-table').locator('tbody tr').first().click();
    const dialog = page.getByTestId('llx-call-dialog');
    await expect(dialog.getByTestId('call-outcome')).toHaveText('Router error');
    await expect(dialog).toContainText('Attempts');
    await expect(dialog.locator('table tbody tr')).toHaveCount(3);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    await page.getByTestId('calls-failed').uncheck();
    await page.getByTestId('calls-row-90000').click();
    await dialog.getByTestId('call-show-text').click();
    await expect(dialog.getByTestId('call-reply')).toContainText('Post the next clip');
    await expect(dialog).toContainText('You are the Commander.');
  });

  test('reads on its tiers while looked at, and nothing from a hidden tab', async ({ page }) => {
    await page.clock.install({ time: Date.now() });
    const api = await openLlm(page);
    await expect.poll(() => api.batchCalls.length).toBeGreaterThanOrEqual(1);
    const live = () => api.directGets.filter(p => p.startsWith('/klivellm/live')).length;

    const batches = api.batchCalls.length;
    const lives = live();
    await page.clock.runFor(20_500);
    await expect.poll(() => api.batchCalls.length).toBeGreaterThan(batches);
    expect(live()).toBeGreaterThanOrEqual(lives + 3);

    await hide(page, true);
    const hiddenBatches = api.batchCalls.length;
    const hiddenLives = live();
    await page.clock.runFor(5 * 60_000);
    expect(api.batchCalls.length).toBe(hiddenBatches);
    expect(live()).toBe(hiddenLives);

    await hide(page, false);
    await expect.poll(() => live()).toBeGreaterThan(hiddenLives);
  });

  test('a slow routers list holds up neither the routing nor the overview', async ({ page }) => {
    let release = () => {};
    const api = await openLlm(page, { hold: { '/klivellm/routers': new Promise<void>(resolve => { release = resolve; }) } });
    await page.getByTestId('tab-routing').click();
    await expect(page.getByTestId('lane-router-Demiurge/commander')).toBeVisible();
    await page.getByTestId('tab-routers').click();
    await expect(page.getByText('Reading the routers…')).toBeVisible();
    release();
    await expect(page.getByText('Reading the routers…')).toHaveCount(0);
    expect(api.batchCalls.flat().filter(p => p === '/klivellm/routing' || p === '/klivellm/routers')).toEqual([]);
  });

  test('a routers list that fails says why, and the routing is still there', async ({ page }) => {
    await openLlm(page, { fail: { '/klivellm/routers': 'The ledger is locked.' } });
    await page.getByTestId('tab-routers').click();
    await expect(page.getByText('The ledger is locked.')).toBeVisible();
    await page.getByTestId('tab-routing').click();
    await expect(page.getByTestId('lane-router-Demiurge/commander')).toBeVisible();
  });

  test('a routing read begun before a lane was paused does not show it running again', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.clock.install({ time: Date.now() });
    const options: LlmMockOptions = {};
    const api = await openLlm(page, options);
    await page.getByTestId('tab-services').click();
    await page.getByTestId('lane-Demiurge/commander').click();
    const pause = page.getByTestId('llx-lane-sheet').getByTestId('lane-pause');
    await expect(pause).toContainText('Pause');

    const release = await holdMinuteRead(page, api, options, '/klivellm/routing');
    await pause.click();
    await page.getByTestId('llx-confirm-yes').click();
    await expect(pause).toContainText('Resume');
    await release();
    await expect(pause).toContainText('Resume');
  });

  test('a routers read begun before a router was added does not take it away again', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.clock.install({ time: Date.now() });
    const options: LlmMockOptions = {};
    const api = await openLlm(page, options);
    await page.getByTestId('tab-routers').click();
    await expect(page.getByTestId('router-openrouter')).toBeVisible();

    const release = await holdMinuteRead(page, api, options, '/klivellm/routers');
    await page.getByTestId('router-add').click();
    const dialog = page.getByTestId('llx-router-dialog');
    await dialog.getByTestId('router-name').fill('Groq');
    await dialog.getByTestId('router-url').fill('https://api.groq.example/openai/v1');
    await dialog.getByTestId('router-model').fill('llama-4-70b');
    await dialog.getByTestId('router-save').click();
    await expect(page.getByTestId('router-groq')).toBeVisible();
    await release();
    await expect(page.getByTestId('router-groq')).toBeVisible();
  });

  test('a profile that may look but not change sees the routing read-only', async ({ page }) => {
    await openLlm(page, { permissions: ['klivellm.overview.view', 'klivellm.analytics.read'] });
    await expect(page.getByTestId('tab-calls')).toHaveCount(0);
    await page.getByTestId('tab-routing').click();
    await expect(page.getByTestId('llx-routing')).toContainText('changing it needs');
    await expect(page.getByTestId('lane-router-Demiurge/commander')).toBeDisabled();
    await expect(page.getByTestId('override-set')).toHaveCount(0);
  });

  test('adds a router with its key, then tests it', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await openLlm(page);
    await page.getByTestId('tab-routers').click();
    await expect(page.getByTestId('airouter-envelope')).toContainText('Slots busy');

    await page.getByTestId('router-add').click();
    const dialog = page.getByTestId('llx-router-dialog');
    await dialog.getByTestId('router-name').fill('Groq');
    await dialog.getByTestId('router-url').fill('https://api.groq.example/openai/v1');
    await dialog.getByTestId('router-model').fill('llama-4-70b');
    await dialog.getByTestId('router-key').fill('test-key-not-real');
    await dialog.getByTestId('router-save').click();

    await expect(page.getByTestId('router-groq')).toBeVisible();
    const save = api.posts.find(p => p.path === '/klivellm/routers/save')!;
    expect(save.body.router).toMatchObject({ name: 'Groq', baseUrl: 'https://api.groq.example/openai/v1', defaultModel: 'llama-4-70b', billing: 'PerToken' });
    expect(api.posts.find(p => p.path === '/klivellm/routers/key')!.body).toEqual({ id: 'groq', key: 'test-key-not-real' });

    await page.getByTestId('router-test-groq').click();
    await expect(page.getByTestId('router-groq').getByTestId('router-test-result')).toContainText('Reachable');
  });

  test('changes a built-in router’s default model, and sends it only when changed', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await openLlm(page);
    const saves = () => api.posts.filter(p => p.path === '/klivellm/routers/save').map(p => p.body.router);
    await page.getByTestId('tab-routers').click();
    const card = page.getByTestId('router-airouter');
    const dialog = page.getByTestId('llx-router-dialog');
    await expect(card).toContainText('default model Qwen3.8');

    await card.getByRole('button', { name: 'Edit' }).click();
    const model = dialog.getByTestId('router-model');
    await expect(model).toHaveValue('Qwen3.8');
    await expect(model).toBeFocused();
    // Suggestions come from the router's own list; a model outside it is allowed, with a warning.
    await expect(dialog.locator('#llx-router-models option[value="google/gemini-3-flash"]')).toBeAttached();
    await model.fill('DeepSeek-V9');
    await expect(dialog.getByTestId('router-model-unlisted')).toContainText('AIRouter did not list this model');
    await model.fill('');
    await expect(dialog.getByTestId('router-save')).toBeDisabled();
    await model.fill('google/gemini-3-flash');
    await expect(dialog.getByTestId('router-model-unlisted')).toHaveCount(0);
    await dialog.getByTestId('router-save').click();
    await expect(dialog).toHaveCount(0);
    await expect(card).toContainText('default model google/gemini-3-flash');
    expect(saves()).toHaveLength(1);
    expect(saves()[0]).toMatchObject({ id: 'airouter', builtIn: true, defaultModel: 'google/gemini-3-flash', monthlyFeeUsd: 20, enabled: true });

    // A saved note, or a switch, leaves the model alone.
    await card.getByRole('button', { name: 'Edit' }).click();
    await dialog.getByPlaceholder('What it is for, its limits…').fill('shared key');
    await dialog.getByTestId('router-save').click();
    await expect(dialog).toHaveCount(0);
    expect(saves()[1]).toMatchObject({ id: 'airouter', notes: 'shared key' });
    expect(saves()[1]).not.toHaveProperty('defaultModel');
    await page.getByTestId('router-huggingface').getByRole('button', { name: 'Switch off' }).click();
    await page.getByTestId('llx-confirm-yes').click();
    await expect.poll(() => saves().length).toBe(3);
    expect(saves()[2]).toMatchObject({ id: 'huggingface', enabled: false });
    expect(saves()[2]).not.toHaveProperty('defaultModel');

    // A refused model keeps the dialog open; the local model has none to change.
    await page.getByTestId('router-openrouter').getByRole('button', { name: 'Edit' }).click();
    await model.fill('gpt-5');
    await dialog.getByTestId('router-save').click();
    await expect(dialog.locator('.llx-banner')).toContainText('was not saved');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByTestId('router-openrouter')).toContainText('default model openai/gpt-5-mini');
    await page.getByTestId('router-local').getByRole('button', { name: 'Edit' }).click();
    await expect(dialog).toBeVisible();
    await expect(model).toHaveCount(0);
  });

  test('opens a lane from Services and pauses it after asking', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await openLlm(page);
    await page.getByTestId('tab-services').click();
    await page.getByTestId('lane-Demiurge/commander').click();

    const sheet = page.getByTestId('llx-lane-sheet');
    await expect(sheet).toContainText('Demiurge › Commander');
    await expect(sheet.getByTestId('lane-chain')).toContainText('RemoteLLMProvider');

    await sheet.getByTestId('lane-pause').click();
    await page.getByTestId('llx-confirm-yes').click();
    await expect.poll(() => api.posts.some(p => p.path === '/klivellm/service/pause' && p.body.paused === true && p.body.lane === 'commander')).toBe(true);
    await expect(sheet.getByTestId('lane-pause')).toContainText('Resume');
  });

  test('explores a metric split by router, against the window before', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await openLlm(page);
    await page.getByTestId('tab-analytics').click();
    const explorer = page.getByTestId('analytics-explorer');
    await explorer.getByTestId('analytics-metric').selectOption('totalTokens');
    await explorer.getByTestId('analytics-groupby').selectOption('router');
    await explorer.getByTestId('analytics-compare').check();
    await expect.poll(() => api.requestedPaths.some(p => p.startsWith('/klivellm/series?') && p.includes('metrics=totalTokens') && p.includes('groupBy=router') && p.includes('compare=1'))).toBe(true);
    await expect(explorer).toContainText('the window before');
    await expect(page.locator('.llx-hists')).toContainText('First token');
    await expect(page.locator('.llx-week')).toBeVisible();
  });

  test('another window asks for each changed read once, and the overview waits for no chart', async ({ page }) => {
    const options: LlmMockOptions = {};
    const api = await openLlm(page, options);
    await page.getByTestId('tab-analytics').click();
    await expect(page.locator('.llx-week')).toBeVisible();
    await page.waitForTimeout(500);

    const from = api.batchCalls.length;
    let release = () => {};
    options.hold = { [api.requestedPaths.filter(p => p.startsWith('/klivellm/heatmap')).pop()!.replace('range=30d', 'range=7d')]: new Promise<void>(resolve => { release = resolve; }) };
    const overviewAnswered = page.waitForResponse(async r => new URL(r.url()).pathname === '/batch' && (r.request().postData() ?? '').includes('/klivellm/overview?range=7d'));
    await page.getByTestId('range-7d').click();
    await overviewAnswered; // while the heatmap is still held
    release();
    await page.waitForTimeout(500);
    const asked = api.batchCalls.slice(from).flat();
    expect(asked.filter(p => p.startsWith('/klivellm/overview'))).toHaveLength(1);
    expect(asked.some(p => p.startsWith('/klivellm/heatmap') && p.includes('range=7d'))).toBe(true);
    expect(asked.filter((p, i) => asked.indexOf(p) !== i)).toEqual([]);
    expect(asked.filter(p => p.includes('range=90d'))).toEqual([]);

    // The same window chosen again is a wish for fresh figures: everything is read.
    const again = api.batchCalls.length;
    await page.getByTestId('range-7d').click();
    await expect.poll(() => api.batchCalls.slice(again).flat().filter(p => p.startsWith('/klivellm/heatmap')).length).toBe(1);
  });

  test('a link to a tab and a window reads each path once, and shows that tab from the start', async ({ page }) => {
    // The first visit warms the dev server, so the second is one plain load.
    await openLlm(page);
    const reads: string[] = [];
    page.on('request', r => { if (new URL(r.url()).pathname === '/batch') reads.push(...JSON.parse(r.postData() ?? '[]').map((x: any) => x.path)); });
    await page.goto('/klivellm?tab=analytics&range=7d');
    await expect(page.getByTestId('window-label')).toHaveText('Last 7d');
    await expect(page.locator('.llx-week')).toBeVisible();
    await page.waitForTimeout(500);
    const llm = reads.filter(p => p.startsWith('/klivellm/'));
    expect(llm.filter(p => p.startsWith('/klivellm/overview'))).toEqual(['/klivellm/overview?range=7d']);
    expect(llm.filter((p, i) => llm.indexOf(p) !== i)).toEqual([]);

    const to = Date.now(), from = to - 3 * 3_600_000;
    await page.goto(`/klivellm?tab=costs&from=${from}&to=${to}`);
    await expect(page.getByTestId('tab-costs')).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => reads.some(p => p.startsWith('/klivellm/overview?') && p.includes(`from=${from}`))).toBe(true);
    await expect(page).toHaveURL(new RegExp(`from=${from}`));
  });
});
