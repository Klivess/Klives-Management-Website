import { deflateSync, crc32 } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { dashboardTestOrigin, installDashboardApiMock } from './fixtures/dashboard-api';

const H = 3_600_000, D = 24 * H;
const iso = (offset: number) => new Date(Date.now() + offset).toISOString();

/** A small real PNG, so the pictures go through the same path as live ones. */
function png(seed: number): Buffer {
  const w = 160, h = 100, raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = y * (w * 3 + 1) + 1 + x * 3;
    raw[o] = (60 + seed * 47 + x) % 256; raw[o + 1] = (90 + seed * 29 + y) % 256; raw[o + 2] = 150;
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]), len = Buffer.alloc(4), crc = Buffer.alloc(4);
    len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const names = ['Digital products on Gumroad', 'Instagram audience growth', 'AI freelance services', 'TikTok publishing', 'Hackforums research', 'Market research lab', 'Omnipotent testing', 'A Steward with an unusually long name that cannot fit on one line of the map'];
const titles = ['Pick a niche', 'Open the store', 'First 10 listings', '50 listings live', 'First 100 sales', 'A second store'];

function steward(i: number, old: boolean) {
  const planning = i === 6;
  const row: Record<string, unknown> = {
    stewardID: `steward-${i}`, name: names[i] ?? `Operation ${i}`, status: planning ? 'Planning' : i === 2 ? 'Blocked' : 'Active', halted: false,
    executionDisposition: 'Running', executionHealth: 'Healthy', blocker: i === 2 ? 'Payment account needs verification' : null, nextRetryAt: null, pendingApprovals: 0,
    currentWork: 'Writing listing 38 of 50', currentWorkSource: 'Active step', currentWorkAt: iso(-H), workingAgents: i % 2 ? 0 : 2, activityPhase: null, subAgentCap: 5,
    tokenSpendUsd: 20, tokenBudgetUsd: 100, moneySpendUsd: 0, moneyBudgetUsd: 10, rangeSpendUsd: 2, rangeMoneySpendUsd: 0, completedSteps: 1, historicalAt: iso(0), series: [], resultOptions: [],
    result: { observableID: 'm', name: 'Products published', selection: 'commander', direction: 'higher', rationale: '', value: 37, format: 'Count', unit: null, delta: 2, observedAt: iso(0), stale: false, validity: 'Valid', source: 'Agent', evidenceEventSequence: 1, evidenceArtifactIDs: [], history: [] },
  };
  if (old) return row;
  const done = [3, 2, 1, 5, 6, 0, 0, 2][i % 8];
  return { ...row, summary: 'Selling printable planners on Gumroad, with 37 of 50 listings live.', summarySource: 'commander',
    progress: i % 3 === 0 ? { name: 'Listings live', value: 37, target: 50, format: 'Count', unit: null, percent: 74, observedAt: iso(0), stale: false } : null,
    milestones: planning ? [] : titles.map((title, k) => ({ title, status: k < done ? 'Done' : k === done ? 'InProgress' : 'Pending' })), expectedFinishAt: iso(40 * D), agents: [{ agentID: 'a1', name: 'Researcher', state: 'sleeping', nextWakeAt: iso(22 * 60_000 + 5_000) }, { agentID: 'a2', name: 'Designer', state: 'working', nextWakeAt: null }],
    latestMade: i % 3 === 2 ? null : { kind: 'highlight', title: 'Cover', detail: '', at: iso(-H), count: 1, by: null, artifactID: `pic-${i}`, filePath: null, mimeType: null }, madeTotal: 3, budgetDaysRemaining: 20 };
}

function story(id: string, many = false) {
  const stones = many ? Array.from({ length: 18 }, (_, i) => `Milestone number ${i + 1} with some words`) : titles;
  const active = many ? 11 : 3;
  return {
    stewardID: id, name: names[Number(id.split('-')[1])], status: 'Active', generatedAt: iso(0),
    summary: 'Selling printable planners on Gumroad, with 37 of 50 listings live.', summarySource: 'commander', summaryAt: iso(-H),
    strategy: [{ title: 'Small, cheap, many', why: 'Low prices bring reviews, and reviews bring search traffic.' }, { title: 'One style per week', why: 'A steady look makes the store easy to recognise.' }], strategySource: 'commander', strategyAt: iso(-D),
    progress: { name: 'Listings live', value: 37, target: 50, format: 'Count', unit: null, percent: 74, observedAt: iso(0), stale: false },
    now: { text: 'Designing the cover for a budget planner', since: iso(-H), by: 'Designer', artifactID: 'screen', pictureAt: iso(-2 * 60_000), next: [] },
    milestones: stones.map((title, i) => ({
      milestoneID: `m-${i}`, title, detail: i === 4 ? 'Reach one hundred paid orders.' : title, status: i < active ? 'Done' : i === active ? 'InProgress' : 'Pending', owner: i === active ? 'Lister' : null, ownerAgentID: null,
      after: i ? [stones[i - 1]] : [], obstacle: null, reachedAt: i < active ? iso((i - active - 8) * D) : null, expectedAt: i === active ? iso(9 * D) : i === active + 1 ? iso(40 * D) : null,
      expectedBasis: i === active ? 'pace' : i === active + 1 ? 'target' : null, target: i === 5 ? 'once the first store pays for itself' : null, overdue: false, artifactID: i === 0 ? 'pic-1' : null,
    })), expectedFinishAt: iso(60 * D),
    made: [
      { kind: 'file', title: 'Price list', detail: '', at: iso(-H), count: 1, by: 'Lister', artifactID: null, filePath: 'out/prices.csv', mimeType: 'text/csv' },
      { kind: 'highlight', title: 'Budget planner', detail: 'Our best seller so far.', at: iso(-2 * H), count: 1, by: 'Designer', artifactID: 'pic-1', filePath: null, mimeType: null },
      { kind: 'highlight', title: 'Store banner', detail: '', at: iso(-D), count: 1, by: null, artifactID: null, filePath: 'out/banner.png', mimeType: null },
      { kind: 'milestone', title: 'First 10 listings', detail: '', at: iso(-9 * D), count: 1, by: null, artifactID: null, filePath: null, mimeType: null },
      { kind: 'highlight', title: 'Expired picture', detail: '', at: iso(-20 * D), count: 1, by: null, artifactID: 'expired', filePath: null, mimeType: null },
    ], madeTotal: 5, waitingForKlives: [], warnings: [],
  };
}

async function setup(page: Page, options: { count?: number; old?: boolean; many?: boolean; path?: string; storyStatus?: number } = {}) {
  const { count = 8, old = false, many = false, path = '/demiurge' } = options;
  await installDashboardApiMock(page, 'Klives');
  await page.context().addCookies([{ name: 'password', value: 'e2e-klives', url: dashboardTestOrigin }]);
  const posts: { path: string; body: any }[] = [];
  const stewards: any[] = Array.from({ length: count }, (_, i) => steward(i, old));
  if (count) stewards.push({ ...steward(0, old), stewardID: 'shelved', name: 'Shelved experiment', status: 'Archived' });
  const blocked = count > 2;
  await page.routeWebSocket('wss://klive.dev/demiurge/events/stream**', () => {});
  await page.route('https://klive.dev/demiurge/**', async route => {
    const url = new URL(route.request().url());
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON() ?? {}; posts.push({ path: url.pathname, body });
      const p = stewards.find(x => x.stewardID === body.stewardID);
      if (p && url.pathname === '/demiurge/pause') p.status = 'Paused';
      return json(p ?? { ok: true });
    }
    switch (url.pathname) {
      case '/demiurge/overview': return json({ liveAt: iso(0), historicalAt: iso(0), range: { key: '24h', fromUtc: iso(-D), toUtc: iso(0), label: 'Last 24 hours', bucket: 'hour' }, scope: '', workingStewards: 4, completedSteps: 3, modelSpendUsd: 4, externalSpendUsd: 0, execution: { productiveRate: 76, coveragePct: 92, observedWakes: 9, outcomes: 9 }, series: [], stewards, attention: blocked ? [{ stewardID: 'steward-2', name: names[2], kind: 'blocked', label: 'Payment account needs verification' }] : [] });
      case '/demiurge/story': return old ? json('Not found', 404) : options.storyStatus ? json('no', options.storyStatus) : json(story(url.searchParams.get('stewardID')!, many));
      case '/demiurge/artifacts/get': { const id = url.searchParams.get('artifactID')!; return id === 'expired' ? json('gone', 410) : route.fulfill({ contentType: 'image/png', body: png(id === 'screen' ? 9 : Number(id.split('-')[1])) }); }
      case '/demiurge/files/download': return route.fulfill({ contentType: 'image/png', body: png(5) });
      case '/demiurge/gates': return json([]);
      case '/demiurge/cache-health': return json({ halt: { engaged: false, engagedAt: null, reason: '', haltedStewardIDs: [] } });
      case '/demiurge/computers/health': return json({ available: true, daemonProblem: null, restartRequired: false });
      case '/demiurge/list': return json(stewards.map(p => ({ stewardID: p.stewardID, name: p.name, status: p.status, halted: p.halted, pendingApprovals: 0 })));
    }
    return route.fallback();
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    try { await expect(page.locator('.dmap, .dmap-empty, [data-testid=steward-board]').first()).toBeVisible({ timeout: 20_000 }); break; }
    catch (e) { if (attempt === 2) throw e; } // the dev server's first compile can leave the page blank
  }
  return posts;
}

const nodes = (page: Page) => page.getByTestId('fleet-map').locator('.dmap-node');
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

/** Pairs of Stewards that overlap, plus any that cover You or leave the map. */
const collisions = (page: Page) => page.evaluate(() => {
  const map = document.querySelector('.dmap')!.getBoundingClientRect(), you = document.querySelector('.dmap__you')!.getBoundingClientRect();
  const boxes = [...document.querySelectorAll('.dmap-node')].map(n => ({ name: n.textContent!.trim(), r: n.getBoundingClientRect() }));
  const hit = (a: DOMRect, b: DOMRect) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const out: string[] = [];
  document.querySelectorAll('.dmap-node').forEach(n => { if (n.querySelector('.dmap-node__text')!.getBoundingClientRect().bottom > n.getBoundingClientRect().bottom + 3) out.push(`${n.textContent!.trim()} spills out`); });
  boxes.forEach((a, i) => {
    if (hit(a.r, you)) out.push(`${a.name} covers You`);
    if (a.r.left < map.left - 1 || a.r.right > map.right + 1 || a.r.top < map.top - 1 || a.r.bottom > map.bottom + 1) out.push(`${a.name} leaves the map`);
    boxes.slice(i + 1).forEach(b => { if (hit(a.r, b.r)) out.push(`${a.name} / ${b.name}`); });
  });
  return out;
});

test('the front page is one map of every live Steward around Klives', async ({ page }, info) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 1500, height: 940 });
  await setup(page);
  await expect(nodes(page)).toHaveCount(8);
  await expect(page.locator('.dmap__you')).toContainText('1 waiting');
  await expect(nodes(page).filter({ hasText: 'Gumroad' })).toContainText('37 of 50 listings live');
  await expect(nodes(page).filter({ hasText: 'AI freelance' })).toContainText('Payment account needs verification');
  await expect(page.getByTestId('need-steward-2')).toBeVisible();
  // Under what is waiting: the newest pictures of the fleet, each a way to the Steward that made it.
  await expect(page.getByTestId('fresh').getByRole('listitem')).toHaveCount(4);
  await expect(page.getByTestId('fresh').getByRole('link').first()).toHaveAttribute('href', /\/demiurge\?steward=steward-\d/);
  await expect(page.locator('.dmap-node img').first()).toBeVisible();
  await expect(page.getByTestId('fleet-figures')).toContainText('Spent');
  await expect(page.getByTestId('fleet-figures')).toContainText('$4.00');
  await expect(nodes(page).filter({ hasText: 'Gumroad' })).toContainText('$2.00 · 2 agents');
  await expect(nodes(page).filter({ hasText: 'Gumroad' }).locator('.dmap-ring path')).toHaveCount(6);
  expect(await collisions(page)).toEqual([]);
  expect(await sideways(page)).toBe(0);
  expect(await page.locator('main, .dmx-main').first().innerText()).not.toMatch(/steward-\d|pic-\d/);
  await page.screenshot({ path: info.outputPath('map.png'), fullPage: true });
  expect(errors).toEqual([]);
});

for (const [count, width] of [[1, 1500], [2, 1500], [3, 1100], [10, 1500], [14, 1300], [25, 1500], [50, 1500], [11, 2940], [50, 2940], [9, 390], [50, 390]] as const) {
  test(`${count} Stewards at ${width}px never overlap`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await setup(page, { count });
    await expect(nodes(page)).toHaveCount(count);
    await page.waitForTimeout(700);
    expect(await collisions(page)).toEqual([]);
    expect(await sideways(page)).toBe(0);
    await page.screenshot({ path: info.outputPath(`map-${count}-${width}.png`), fullPage: true });
  });
}

for (const [width, height] of [[1500, 940], [1920, 1080], [2940, 1397]] as const) {
  test(`the map fills a ${width} by ${height} window`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await setup(page, { count: 11 });
    await expect(nodes(page)).toHaveCount(11);
    await page.waitForTimeout(700);
    const box = (await page.locator('.dmap').boundingBox())!, main = (await page.locator('.dmx-main').boundingBox())!;
    expect(main.width).toBeGreaterThan(width - 260); // all of it but the menu on the left
    expect(box.y + box.height).toBeGreaterThan(height - 60);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    // The Stewards reach towards every edge of it, and its lines still end on them.
    const reach = await nodes(page).evaluateAll(all => { const b = all.map(e => e.getBoundingClientRect()); return { top: Math.min(...b.map(r => r.top)), bottom: Math.max(...b.map(r => r.bottom)), left: Math.min(...b.map(r => r.left)), right: Math.max(...b.map(r => r.right)) }; });
    expect((reach.bottom - reach.top) / box.height).toBeGreaterThan(0.8);
    expect((reach.right - reach.left) / box.width).toBeGreaterThan(0.8);
    expect(await collisions(page)).toEqual([]);
    expect(await sideways(page)).toBe(0);
    // The menu opens at the pointer, and stays inside the window at its far corner.
    const menu = page.getByTestId('menu'), one = nodes(page).first(), at = (await one.boundingBox())!;
    await page.mouse.click(at.x + 60, at.y + 40, { button: 'right' });
    await expect(menu).toBeVisible();
    const opened = (await menu.boundingBox())!;
    expect(Math.abs(opened.x - at.x - 60) + Math.abs(opened.y - at.y - 40)).toBeLessThan(4);
    await page.keyboard.press('Escape');
    await page.mouse.click(width - 30, height - 14, { button: 'right' });
    await expect(menu).toBeVisible();
    const corner = (await menu.boundingBox())!;
    expect(corner.x + corner.width).toBeLessThanOrEqual(width);
    expect(corner.y + corner.height).toBeLessThanOrEqual(height);
    await page.keyboard.press('Escape');
    await page.screenshot({ path: info.outputPath(`fills-${width}.png`) });
  });
}

test('fifty Stewards fit on one screen, with the ones that need Klives beside You', async ({ page }, info) => {
  await page.setViewportSize({ width: 1500, height: 960 });
  await setup(page, { count: 50 });
  await expect(nodes(page)).toHaveCount(50);
  await page.waitForTimeout(700);
  const seen = await nodes(page).evaluateAll(all => all.filter(n => n.getBoundingClientRect().bottom <= innerHeight).length);
  expect(seen).toBe(50);
  const order = await page.evaluate(() => {
    const mid = (e: Element) => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const you = mid(document.querySelector('.dmap__you')!);
    return [...document.querySelectorAll('.dmap-node')].map(e => ({ asks: e.hasAttribute('data-asks'), d: Math.hypot(mid(e)[0] - you[0], mid(e)[1] - you[1]) })).sort((a, b) => a.d - b.d).map(x => x.asks);
  });
  expect(order.lastIndexOf(true)).toBeLessThan(order.filter(Boolean).length + 1);
  await expect(page.locator('.dmap__spokes path')).toHaveCount(0); // no room for lines: the amber ring marks them
  // The figures left off a small Steward show when it is pointed at, inside the page.
  const one = nodes(page).filter({ hasText: 'Gumroad' });
  await expect(one.locator('.dmap-node__more')).toBeHidden();
  await one.hover();
  await expect(one.locator('.dmap-node__more')).toContainText('$2.00 · 2 agents');
  await expect(one.locator('.dmap-node__more b')).toHaveText(await one.locator('.dmap-node__name').innerText().then(t => t.trim()));
  expect(await sideways(page)).toBe(0);
  await page.screenshot({ path: info.outputPath('hover-50.png') });
  // Beside a story the other forty-nine scroll in their own list, not down the page.
  await nodes(page).last().click();
  await expect(page.getByTestId('story')).toBeVisible();
  await page.waitForTimeout(700);
  await expect(page.locator('.dmap-node[aria-current]')).toBeInViewport();
  expect(await page.locator('.dmap__nodes').evaluate(e => e.getBoundingClientRect().height)).toBeLessThan(600);
  await page.screenshot({ path: info.outputPath('story-50.png') });
});

test('right-click offers what can be done to the thing under the pointer', async ({ page, context }, info) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 1500, height: 960 });
  const posts = await setup(page);
  const menu = page.getByTestId('menu'), item = (name: string | RegExp) => menu.getByRole('menuitem', { name });
  const inside = async () => { const b = (await menu.boundingBox())!; const v = page.viewportSize()!; expect(b.x >= 0 && b.y >= 0 && b.x + b.width <= v.width && b.y + b.height <= v.height).toBe(true); };
  const gumroad = nodes(page).filter({ hasText: 'Gumroad' });

  // A Steward: open it, message it, pause it.
  await gumroad.click({ button: 'right' });
  await expect(menu).toContainText('Digital products on Gumroad');
  await expect(item('Open its story')).toHaveAttribute('href', '/demiurge?steward=steward-0');
  await expect(item('Message')).toHaveAttribute('href', '/demiurge/steward-0?tab=conversation');
  expect(await menu.innerText()).not.toMatch(/steward-\d|Ask|Talk|Rule|Approve/);
  await inside();
  await page.screenshot({ path: info.outputPath('menu-steward.png') });
  // Escape closes only the menu; a press outside closes it without opening what is underneath.
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await gumroad.click({ button: 'right' });
  await nodes(page).filter({ hasText: 'TikTok' }).click({ force: true });
  await expect(menu).toHaveCount(0);
  await expect(page).toHaveURL(/\/demiurge$/);
  // The next right-click elsewhere moves the menu.
  await gumroad.click({ button: 'right' });
  await nodes(page).filter({ hasText: 'AI freelance' }).click({ button: 'right', force: true });
  await expect(menu).toContainText('AI freelance');
  await expect(menu).toHaveCount(1);
  await page.keyboard.press('Escape');
  await gumroad.click({ button: 'right' });
  await item('Pause').click();
  await expect.poll(() => posts.filter(p => p.path === '/demiurge/pause').map(p => p.body.stewardID)).toEqual(['steward-0']);
  await gumroad.click({ button: 'right' });
  await expect(item('Resume')).toBeVisible();
  await page.keyboard.press('Escape');

  // Empty space: the whole fleet. Halt all still asks first.
  const map = (await page.getByTestId('fleet-map').boundingBox())!;
  await page.mouse.click(map.x + 4, map.y + map.height / 2, { button: 'right' });
  await expect(menu).toContainText('Whole fleet');
  await page.screenshot({ path: info.outputPath('menu-fleet.png') });
  await item('Halt all…').click();
  await expect(page.getByRole('dialog')).toContainText('Halt every Steward?');
  expect(posts.some(p => p.path === '/demiurge/halt-all')).toBe(false);
  await page.getByRole('button', { name: 'Cancel' }).click();

  // The keyboard works it: arrows move, Enter opens.
  await gumroad.click({ button: 'right' });
  await page.keyboard.press('ArrowDown');
  await expect(item('Open its story')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/steward=steward-0$/);

  // Something it made: enlarge, save, copy.
  const made = page.locator('.dmade').first();
  await expect(made.locator('img')).toBeVisible();
  await made.click({ button: 'right' });
  await expect(menu).toContainText('Budget planner');
  await page.screenshot({ path: info.outputPath('menu-made.png') });
  const download = page.waitForEvent('download');
  await item('Save picture').click();
  expect((await download).suggestedFilename()).toBe('Budget planner.png');
  await made.click({ button: 'right' });
  await item('Copy picture').click();
  await expect(page.locator('.dmx-toasts')).toContainText('Picture copied.');
  expect(await page.evaluate(async () => (await navigator.clipboard.read())[0].types)).toContain('image/png');
  await made.click({ button: 'right' });
  await item('Enlarge').click();
  await expect(page.getByRole('dialog', { name: 'Budget planner' })).toBeVisible();
  await page.keyboard.press('Escape');

  // A milestone, near the right edge of the road.
  await page.locator('.dstone').last().click({ button: 'right' });
  await inside();
  await item('Copy text').click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\w/);
  // Shift keeps the browser's own menu.
  await made.click({ button: 'right', modifiers: ['Shift'] });
  await expect(menu).toHaveCount(0);
});

test('right-click works on the list too', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 960 });
  await setup(page, { path: '/demiurge/board' });
  await page.getByTestId('steward-board').locator('.dmx-row').first().click({ button: 'right' });
  await expect(page.getByTestId('menu').getByRole('menuitem', { name: 'Open its story' })).toBeVisible();
});

test('a Steward opens into its story, and Back returns to the map', async ({ page }, info) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 1600, height: 960 });
  await setup(page);
  await nodes(page).filter({ hasText: 'Gumroad' }).click();
  await expect(page).toHaveURL(/\/demiurge\?steward=steward-0$/);
  const view = page.getByTestId('story');
  await expect(view).toContainText('Selling printable planners');
  await expect(view.locator('.dstone')).toHaveCount(6);
  await expect(view.locator('.dstone').nth(3)).toContainText(/About \d+ \w{3}/);
  await expect(view.locator('.dstone').nth(4)).not.toContainText('About');
  await expect(view.locator('.dstone').nth(5)).toContainText('No date yet');
  await expect(view).toContainText('37 of 50 listings live');
  const figures = page.getByTestId('steward-figures');
  await expect(figures).toContainText('$80.00');
  await expect(figures).toContainText('lasts about 20 days');
  await expect(figures).toContainText('3 of 6');
  await expect(page.getByTestId('team')).toContainText('Designer');
  await expect(page.getByTestId('team')).toContainText('Resting, back in 22m');
  await expect(view).toContainText('Small, cheap, many');
  await expect(page.getByTestId('stone')).toContainText('50 listings live');
  await expect(view.locator('.dstory__screen img')).toBeVisible();
  await expect(view.getByRole('button', { name: /^Store banner/ }).locator('img')).toBeVisible();
  await page.waitForTimeout(700);
  expect(await sideways(page)).toBe(0);
  await page.screenshot({ path: info.outputPath('story.png'), fullPage: true });

  await view.locator('.dstone').nth(4).click();
  await expect(page.getByTestId('stone')).toContainText('Reach one hundred paid orders.');
  await view.locator('.dstone').nth(5).click();
  await expect(page.getByTestId('stone')).toContainText('the plan says: once the first store pays for itself');
  await view.getByRole('button', { name: /^Budget planner/ }).click();
  const viewer = page.getByRole('dialog', { name: 'Budget planner' });
  await expect(viewer.locator('img')).toBeVisible();
  await page.screenshot({ path: info.outputPath('viewer.png') });
  await page.keyboard.press('Escape');
  await expect(viewer).toBeHidden();
  await expect(view).toBeVisible();

  await nodes(page).filter({ hasText: 'TikTok' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('TikTok publishing');
  await page.goBack(); await page.goBack();
  await expect(page.locator('.dmap__you')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a story opens straight from its link, pauses, and leads to the workspace', async ({ page }) => {
  const posts = await setup(page, { path: '/demiurge?steward=steward-0' });
  await expect(page.getByTestId('story')).toContainText('The strategy');
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect.poll(() => posts.at(-1)).toEqual({ path: '/demiurge/pause', body: { stewardID: 'steward-0' } });
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
  await page.getByRole('link', { name: 'Workspace' }).click();
  await expect(page).toHaveURL(/\/demiurge\/steward-0$/);
});

test('a long road scrolls inside itself and opens at the current milestone', async ({ page }, info) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await setup(page, { many: true, path: '/demiurge?steward=steward-0' });
  await expect(page.locator('.dstone')).toHaveCount(18);
  await expect(page.locator('.dstone').nth(11)).toBeInViewport();
  // The green line reaches the milestone being worked on, however far the road scrolls.
  expect(await page.evaluate(() => {
    const track = document.querySelector('.dstory__track')!, dot = document.querySelectorAll('.dstone__dot')[11].getBoundingClientRect();
    return Math.abs(track.getBoundingClientRect().left + parseFloat(getComputedStyle(track, '::after').width) - (dot.left + dot.width / 2)) < 2;
  })).toBe(true);
  expect(await sideways(page)).toBe(0);
  await page.screenshot({ path: info.outputPath('long-road.png'), fullPage: true });
});

test('a server without the story feed still gets the map and a plain way on', async ({ page }, info) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await setup(page, { old: true });
  await expect(nodes(page).first()).toContainText('37 products published');
  await page.screenshot({ path: info.outputPath('old-server.png'), fullPage: true });
  await nodes(page).first().click();
  await expect(page.getByTestId('story')).toContainText('The server has no story for this Steward yet');
  await expect(page.getByRole('link', { name: 'Workspace' })).toBeVisible();
});

test('no Stewards shows how to start one', async ({ page }) => {
  await setup(page, { count: 0 });
  await expect(page.locator('.dmap-empty')).toContainText('No Stewards are running');
});

test('a phone gets the story in one column without sideways scrolling', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, { path: '/demiurge?steward=steward-0' });
  await expect(page.getByTestId('story')).toContainText('The strategy');
  expect(await sideways(page)).toBe(0);
  await page.locator('.dstone').nth(4).click();
  await expect(page.getByTestId('stone')).toContainText('First 100 sales');
  await expect(page.getByTestId('stone')).toBeInViewport();
  await page.screenshot({ path: info.outputPath('story-phone.png'), fullPage: true });
});
