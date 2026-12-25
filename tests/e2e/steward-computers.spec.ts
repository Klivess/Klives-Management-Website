import { expect, test, type Page } from '@playwright/test';
import { dashboardTestOrigin, installDashboardApiMock } from './fixtures/dashboard-api';

/** A computer as /demiurge/computers/list reports it. */
function computer(over: Record<string, any> = {}) {
  return {
    containerID: 'computer-1', stewardID: 'computers-test', agentID: 'commander', width: 1280, height: 800,
    createdAt: '2026-09-18T12:00:00Z', lastUsedAt: new Date(Date.now() - 120_000).toISOString(),
    state: 'running', vncConnected: true, actionInFlight: false, controlledBy: null,
    daemon: {
      protocol: 2, uptimeSeconds: 5400, authConfigured: true, imageVersion: '14',
      components: { display: true, xvfb: true, x11vnc: true, windowManager: true, panel: true, session: true, browserCdp: true },
      browser: { up: true, process: true, tabs: 3, processes: 9 },
      memory: { usedMB: 1480, limitMB: 2048, availableMB: 560, oomKills: 1 },
      load: 0.4, cpus: 2, diskFreeMB: 18_000,
      events: [{ seq: 4, at: new Date(Date.now() - 600_000).toISOString(), kind: 'oom-kill', message: 'The kernel killed a renderer for memory.' }],
    },
    ...over,
  };
}

async function computers(page: Page, options: { unavailable?: boolean; suspended?: boolean; repairError?: string } = {}) {
  await installDashboardApiMock(page, 'Klives');
  await page.context().addCookies([{ name: 'password', value: 'e2e-klives', url: dashboardTestOrigin }]);
  let suspended = options.suspended ?? true;
  const resumeCalls: any[] = [];
  const repairCalls: any[] = [];
  await page.routeWebSocket('wss://klive.dev/demiurge/**', () => {});
  await page.route('https://klive.dev/demiurge/**', async route => {
    const url = new URL(route.request().url());
    const json = (value: any) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(value) });
    if (url.pathname === '/demiurge/get') return json({
      stewardID: 'computers-test', name: 'Computer test', goal: 'Work', status: 'Active',
      createdAt: '2026-09-18T12:00:00Z', tokenBudgetUsd: 10, moneyBudgetUsd: 0, subAgentCap: 1,
    });
    if (url.pathname === '/demiurge/computers/health') return json({
      daemonProblem: options.unavailable ? 'Docker engine is unreachable.' : null,
      recoveryStatus: 'Checking host dependencies; computer data is preserved.',
    });
    if (url.pathname === '/demiurge/computers/list') return json([
      suspended ? computer({ state: 'asleep', vncConnected: false, daemon: null }) : computer(),
    ]);
    if (url.pathname === '/demiurge/computers/resume') {
      resumeCalls.push(route.request().postDataJSON());
      suspended = false;
      return json({ resumed: true });
    }
    if (url.pathname === '/demiurge/computers/repair') {
      repairCalls.push(route.request().postDataJSON());
      if (options.repairError) return route.fulfill({
        status: 500, contentType: 'application/json', body: JSON.stringify({ error: options.repairError, route: url.pathname }),
      });
      return json({ ok: true, outcome: 'Browser restarted; sign-ins kept.' });
    }
    if (url.pathname === '/demiurge/computers/diagnostics') return json({
      containerID: 'computer-1', health: { ok: true, protocol: 2 }, logs: { 'browser-service': 'started' },
    });
    if (url.pathname === '/demiurge/events') return json({ events: [], lastSequence: 0 });
    if (url.pathname === '/demiurge/ledger') return json({ tokenSpendUsd: 0, moneySpendUsd: 0 });
    if (url.pathname === '/demiurge/grandplan') return json({ current: null, versions: [] });
    if (url.pathname === '/demiurge/digest') return json({});
    return json([]);
  });
  await page.goto('/demiurge/computers-test');
  await expect(page.getByRole('heading', { name: 'Computer test' })).toBeVisible();
  await page.getByRole('tab', { name: 'Computers' }).click();
  return { resumeCalls, repairCalls };
}

test('sleeping computers preserve their setup and resume explicitly', async ({ page }) => {
  const { resumeCalls } = await computers(page);
  // A Steward whose ID starts with "computers" is still a workspace, not the fleet page.
  const nav = page.getByRole('navigation', { name: 'Demiurge sections' });
  await expect(nav.getByRole('link', { name: 'Map', exact: true })).toHaveClass(/active/);
  await expect(nav.getByRole('link', { name: 'Computers', exact: true })).not.toHaveClass(/active/);
  await expect(page.getByText('Asleep. Its apps and files are kept.')).toBeVisible();
  await expect(page.locator('.dmpc__watch')).toHaveCount(0);
  await page.getByRole('button', { name: 'Resume Commander' }).click();
  await expect(page.locator('.dmpc__watch .live-desktop')).toHaveCount(1);
  expect(resumeCalls).toEqual([{ containerID: 'computer-1' }]);
});

test('host outages have a diagnosis instead of an endless connecting screen', async ({ page }) => {
  const { resumeCalls } = await computers(page, { unavailable: true });
  await expect(page.getByText('The computer host is down')).toBeVisible();
  await expect(page.getByText('Docker engine is unreachable.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resume Commander' })).toBeDisabled();
  await expect(page.locator('.dmpc__watch')).toHaveCount(0);
  expect(resumeCalls).toHaveLength(0);
});

test('a running computer leads with its screen; its facts and repairs are inside', async ({ page }, testInfo) => {
  const { repairCalls } = await computers(page, { suspended: false });
  const card = page.locator('[data-container-id="computer-1"]');
  await expect(card).toContainText('Commander');
  await expect(card).toContainText('On · used 2 minutes ago');
  await expect(card.locator('.dmpc__watch .live-desktop')).toHaveCount(1);
  await expect(card.getByRole('img', { name: 'Memory: 1.4 GB of 2 GB' })).toBeVisible();
  // Technical facts and ids stay off the card.
  expect(await card.innerText()).not.toMatch(/computer-1|VNC|Daemon|OOM|MB/);
  await page.screenshot({ path: testInfo.outputPath('computers-tab.png'), fullPage: true });

  await card.getByRole('button', { name: 'Look inside Commander' }).click();
  const inside = page.getByRole('dialog', { name: 'Commander', exact: true });
  await expect(inside).toContainText('3 tabs');
  await expect(inside).toContainText('of 2 GB, ran out once');
  await expect(inside).toContainText('Screen sharing');
  await expect(inside).toContainText('The kernel killed a renderer for memory.');
  await expect(inside).toContainText('Browser service');
  expect(await inside.innerText()).not.toContain('computer-1');
  await page.screenshot({ path: testInfo.outputPath('computer-inside.png') });
  await inside.getByRole('button', { name: 'Restart browser' }).click();
  await expect.poll(() => repairCalls).toEqual([{ containerID: 'computer-1', action: 'restart-browser' }]);
  await expect(page.getByText('Commander: Browser restarted; sign-ins kept.')).toBeVisible();

  // The picture inside is also the way to take control.
  await inside.getByRole('button', { name: 'Take control of Commander' }).click();
  await expect(inside).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Control Commander' })).toBeVisible();
});

test('a restart that fails says why in words, not in the shape the server sent it', async ({ page }) => {
  const { repairCalls } = await computers(page, { suspended: false, repairError: 'The browser is still closing.' });
  await page.locator('[data-container-id="computer-1"]').click({ button: 'right' });
  await page.getByTestId('menu').getByRole('menuitem', { name: 'Restart browser', exact: true }).click();
  await expect.poll(() => repairCalls).toHaveLength(1);
  await expect(page.getByText('The browser is still closing.')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('"route"');
});

test('right-click offers everything a computer can do', async ({ page }) => {
  const { repairCalls, resumeCalls } = await computers(page);
  const card = page.locator('[data-container-id="computer-1"]');
  const menu = page.getByTestId('menu'), item = (name: string) => menu.getByRole('menuitem', { name, exact: true });
  await card.click({ button: 'right' });
  await expect(menu).toContainText('Commander');
  await expect(item('Take control')).toHaveCount(0);
  await item('Resume').click();
  await expect.poll(() => resumeCalls).toEqual([{ containerID: 'computer-1' }]);
  await expect(card.locator('.dmpc__watch .live-desktop')).toHaveCount(1);

  await card.click({ button: 'right' });
  await expect(item('Resume')).toHaveCount(0);
  for (const name of ['Look inside', 'Restart browser', 'Restart desktop', 'Restart computer', 'Refresh helpers']) await expect(item(name)).toBeEnabled();
  expect(await menu.innerText()).not.toContain('computer-1');
  await item('Restart desktop').click();
  await expect.poll(() => repairCalls).toEqual([{ containerID: 'computer-1', action: 'restart-components' }]);
  await card.click({ button: 'right' });
  await item('Take control').click();
  await expect(page.getByRole('dialog', { name: 'Control Commander' })).toBeVisible();
});

test('nothing on the right-click menu acts on a computer while its host is down', async ({ page }) => {
  await computers(page, { unavailable: true });
  await page.locator('[data-container-id="computer-1"]').click({ button: 'right', position: { x: 12, y: 12 } });
  const menu = page.getByTestId('menu');
  await expect(menu.getByRole('menuitem', { name: 'Resume', exact: true })).toBeDisabled();
  await expect(menu.getByRole('menuitem', { name: 'Restart computer', exact: true })).toBeDisabled();
});

/** The server's half of a screen: what each connection is sent, and how many there were. */
async function screens(page: Page, serve: (socket: { note: (n: any) => void; picture: (width: number) => void; answers: () => number }, nth: number) => void) {
  const pictures = new Map<number, Buffer>();
  for (const width of [64, 640, 1280]) {
    pictures.set(width, Buffer.from(await page.evaluate(w => {
      const c = document.createElement('canvas'); c.width = w; c.height = w * 9 / 16;
      const g = c.getContext('2d')!; g.fillStyle = '#1f6f78'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#f2f2f2'; g.fillRect(c.width / 4, c.height / 4, c.width / 2, c.height / 2);
      return c.toDataURL('image/jpeg').split(',')[1];
    }, width), 'base64'));
  }
  const seen = { opened: 0, closed: 0 };
  await page.routeWebSocket(/\/demiurge\/containers\/screen\/stream/, ws => {
    let answers = 0;
    ws.onClose(() => { seen.closed++; });
    ws.onMessage(() => { answers++; });
    serve({ answers: () => answers, note: n => ws.send(JSON.stringify(n)), picture: w => ws.send(pictures.get(w)!) }, ++seen.opened);
  });
  return seen;
}
const agoIso = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const widthOf = (page: Page, selector: string) => page.locator(selector).evaluate((i: HTMLImageElement & HTMLCanvasElement) => i.naturalWidth ?? i.width).catch(() => 0);

test('a tile shows the last picture at once, and opening it starts with that picture', async ({ page }, testInfo) => {
  await computers(page, { suspended: false });
  let live = () => {};
  const seen = await screens(page, (socket, nth) => {
    if (nth === 1) { socket.note({ live: false, takenAt: agoIso(1), asleep: false }); socket.picture(640); }
    // The opened computer has not answered at all yet.
    else live = () => { socket.note({ live: true }); socket.picture(1280); };
  });
  await page.goto('/demiurge/computers');
  await expect.poll(() => widthOf(page, '.dmpc__watch img')).toBe(640);
  await expect.poll(() => seen.closed).toBe(1); // one picture was enough: no stream is left running

  await page.getByRole('button', { name: 'Take control of Commander' }).click();
  const viewer = page.getByRole('dialog', { name: 'Control Commander' });
  await expect(viewer.locator('.crd-frame')).toBeVisible({ timeout: 1_000 });
  await expect(viewer).toContainText('Picture from 1 minute ago. The live one is on its way.');
  await expect(viewer.getByRole('status')).toContainText('Connecting…');
  const before = await viewer.locator('.crd-frame').boundingBox();
  await page.screenshot({ path: testInfo.outputPath('viewer-stored.png') });

  await expect.poll(() => seen.opened).toBe(2);
  live();
  await expect(viewer.getByRole('status')).toContainText('Watching live');
  await expect(viewer.locator('.crd-stored')).toHaveCount(0);
  await expect.poll(() => widthOf(page, '.crd-frame')).toBe(1280);
  expect(before!.width).toBeGreaterThan(640); // not a small picture that jumps to full size
});

test('nothing is typed or clicked into a computer while only an earlier picture of it shows', async ({ page }) => {
  await computers(page, { suspended: false });
  let live = () => {};
  const seen = await screens(page, socket => {
    socket.note({ live: false, takenAt: agoIso(1), asleep: false }); socket.picture(640);
    live = () => { socket.note({ live: true }); socket.picture(1280); };
  });
  const sent: any[] = [];
  let inputs = 0;
  await page.routeWebSocket(/\/containers\/remote\/input/, ws => { inputs++; ws.onMessage(m => { sent.push(JSON.parse(String(m))); }); });
  await page.goto('/demiurge/computers');
  await expect.poll(() => seen.closed).toBe(1);
  await page.getByRole('button', { name: 'Take control of Commander' }).click();
  const viewer = page.getByRole('dialog', { name: 'Control Commander' });
  await viewer.getByRole('button', { name: 'Take control' }).click();
  await expect.poll(() => inputs).toBe(1);
  const act = async (letter: string) => {
    await viewer.locator('.crd-frame').click();
    await page.keyboard.press(letter);
    await page.mouse.wheel(0, 100);
  };
  await act('a');
  await page.waitForTimeout(300);
  expect(sent.filter(m => m.t !== 'up')).toEqual([]);

  live();
  await expect(viewer.getByRole('status')).toContainText('You are in control');
  await act('b');
  await expect.poll(() => sent.map(m => m.t)).toEqual(expect.arrayContaining(['down', 'up', 'text', 'scroll']));
  expect(sent.filter(m => m.t === 'text').map(m => m.text)).toEqual(['b']);
});

test('a sleeping computer shows what it last had on its screen', async ({ page }, testInfo) => {
  await computers(page);
  await screens(page, socket => { socket.note({ live: false, takenAt: agoIso(420), asleep: true }); socket.picture(640); });
  await page.reload();
  await page.getByRole('tab', { name: 'Computers' }).click();
  await expect.poll(() => widthOf(page, '.dmpc__before img')).toBe(640);
  await expect(page.getByText('Asleep. Its apps and files are kept.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resume Commander' })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('asleep.png') });
});

test('an old picture says how old it is', async ({ page }) => {
  await computers(page, { suspended: false });
  await screens(page, socket => { socket.note({ live: false, takenAt: agoIso(12), asleep: false }); socket.picture(640); });
  await page.reload();
  await page.getByRole('tab', { name: 'Computers' }).click();
  await expect(page.getByText('Picture from 12 minutes ago')).toBeVisible();
});

/** Opens the only computer and takes control of it, with a server that says what `serve` sends. */
async function controlled(page: Page) {
  await computers(page, { suspended: false });
  let server!: { note: (n: any) => void; picture: (width: number) => void; answers: () => number };
  await screens(page, socket => { server = socket; socket.note({ live: true }); socket.picture(1280); });
  const sent: any[] = [];
  let input!: { send: (m: string) => void };
  await page.routeWebSocket(/\/containers\/remote\/input/, ws => { input = ws; ws.onMessage(m => { sent.push(JSON.parse(String(m))); }); });
  await page.goto('/demiurge/computers');
  await page.getByRole('button', { name: 'Take control of Commander' }).click();
  const viewer = page.getByRole('dialog', { name: 'Control Commander' });
  await viewer.getByRole('button', { name: 'Take control' }).click();
  await expect(viewer.getByRole('status')).toContainText('You are in control');
  return { viewer, server: () => server, sent, input: () => input };
}

test('a part of the screen is painted where it changed, and every live picture is answered', async ({ page }) => {
  const { viewer, server } = await controlled(page);
  const screen = viewer.locator('.crd-frame');
  const colour = (x: number, y: number) => screen.evaluate((c: HTMLCanvasElement, at) => Array.from(c.getContext('2d')!.getImageData(at[0], at[1], 1, 1).data.slice(0, 3)), [x, y]);
  await expect.poll(() => widthOf(page, '.crd-frame')).toBe(1280);
  await expect.poll(() => server().answers()).toBe(1);
  const before = await colour(660, 340);
  expect(before[0]).toBeGreaterThan(220); // the light middle of the whole picture

  server().note({ part: { x: 656, y: 336 } });
  server().picture(64);
  await expect.poll(() => server().answers()).toBe(2);
  expect((await colour(660, 340))[0]).toBeLessThan(60); // the part's own dark edge
  expect(await colour(600, 340)).toEqual(await colour(610, 340));
  expect((await colour(600, 340))[0]).toBeGreaterThan(220); // beside it nothing changed
  expect(await widthOf(page, '.crd-frame')).toBe(1280);
});

test('small turns of a trackpad add up, and a drag may end beside the picture', async ({ page }) => {
  const { viewer, sent } = await controlled(page);
  const box = (await viewer.locator('.crd-frame').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 10; i++) await page.mouse.wheel(0, 30);
  await expect.poll(() => sent.filter(m => m.t === 'scroll').reduce((n, m) => n + m.dy, 0)).toBe(-3);
  await page.waitForTimeout(100);
  expect(sent.filter(m => m.t === 'scroll').reduce((n, m) => n + m.dy, 0)).toBe(-3);

  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, 1, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => sent.at(-1)?.t).toBe('up');
  expect(sent.at(-1).y).toBe(0);
});

test('the viewer says when an agent is still busy with the computer', async ({ page }) => {
  const { viewer, input } = await controlled(page);
  input().send(JSON.stringify({ waiting: true }));
  await expect(viewer.getByRole('status')).toContainText('Its agent is finishing something. You are next…');
  input().send(JSON.stringify({ waiting: false }));
  await expect(viewer.getByRole('status')).toContainText('You are in control');
});
