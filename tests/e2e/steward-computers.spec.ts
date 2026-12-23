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

async function computers(page: Page, options: { unavailable?: boolean; suspended?: boolean } = {}) {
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
      available: !options.unavailable,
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
  await expect(page.locator('.live-desktop')).toHaveCount(0);
  await page.getByRole('button', { name: 'Resume Commander' }).click();
  await expect(page.locator('.live-desktop')).toHaveCount(1);
  expect(resumeCalls).toEqual([{ containerID: 'computer-1' }]);
});

test('host outages have a diagnosis instead of an endless connecting screen', async ({ page }) => {
  const { resumeCalls } = await computers(page, { unavailable: true });
  await expect(page.getByText('Steward computers are unavailable')).toBeVisible();
  await expect(page.getByText('Docker engine is unreachable.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resume Commander' })).toBeDisabled();
  await expect(page.locator('.live-desktop')).toHaveCount(0);
  expect(resumeCalls).toHaveLength(0);
});

test('a running computer leads with its screen; its facts and repairs are inside', async ({ page }, testInfo) => {
  const { repairCalls } = await computers(page, { suspended: false });
  const card = page.locator('[data-container-id="computer-1"]');
  await expect(card).toContainText('Commander');
  await expect(card).toContainText('On · used 2 minutes ago');
  await expect(card.locator('.live-desktop')).toHaveCount(1);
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

test('right-click offers everything a computer can do', async ({ page }) => {
  const { repairCalls, resumeCalls } = await computers(page);
  const card = page.locator('[data-container-id="computer-1"]');
  const menu = page.getByTestId('menu'), item = (name: string) => menu.getByRole('menuitem', { name, exact: true });
  await card.click({ button: 'right' });
  await expect(menu).toContainText('Commander');
  await expect(item('Take control')).toHaveCount(0);
  await item('Resume').click();
  await expect.poll(() => resumeCalls).toEqual([{ containerID: 'computer-1' }]);
  await expect(card.locator('.live-desktop')).toHaveCount(1);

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
