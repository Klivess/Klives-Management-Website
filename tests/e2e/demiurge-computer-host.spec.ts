import { expect, test, type Page } from '@playwright/test';
import { dashboardTestOrigin, installDashboardApiMock } from './fixtures/dashboard-api';

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const ID = (n: number) => `${n}`.repeat(64);

function computer(n: number, state: string, agentID = 'commander') {
  return {
    containerID: ID(n), stewardID: 'shop', agentID, width: 1280, height: 800, createdAt: ago(9000), lastUsedAt: ago(n * 30),
    state, vncConnected: false, actionInFlight: false, controlledBy: null, daemon: null,
  };
}

const failed = (minutes: number, what: string, outcome: string, seconds: number) => ({ atUtc: ago(minutes), what, seconds, worked: false, outcome });
const HISTORY = [
  failed(14, 'Restart Docker Desktop, WSL and its Windows services', 'Its engine did not answer within 10 minutes.', 611),
  failed(28, 'Restart Docker Desktop and WSL', 'Its engine did not answer within 10 minutes.', 609),
  failed(40, 'Restart Docker Desktop', 'Docker Desktop closed again by itself.', 75),
  { ...failed(3000, 'Start Docker Desktop', '', 48), worked: true, outcome: null },
];

/** The page of every Steward's computers, with the host in the given state. */
async function open(page: Page, recovery: Record<string, any> | null, list = [computer(1, 'unreachable'), computer(2, 'asleep', 'worker')], capacity: Record<string, any> = {}) {
  await installDashboardApiMock(page, 'Klives');
  await page.context().addCookies([{ name: 'password', value: 'e2e-klives', url: dashboardTestOrigin }]);
  const calls: string[] = [];
  let current = recovery;
  await page.routeWebSocket('wss://klive.dev/demiurge/**', () => {});
  await page.route('https://klive.dev/demiurge/**', async route => {
    const url = new URL(route.request().url());
    const json = (value: any) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(value) });
    if (url.pathname === '/demiurge/computers/recover') {
      calls.push(route.request().method());
      current = { ...current, state: 'repairing', doing: 'Restarting Docker Desktop and WSL.', nextAttemptUtc: null };
      return json({ ok: true, outcome: 'Trying to bring Docker back now.' });
    }
    if (url.pathname === '/demiurge/computers/health') return json({
      endpoint: 'npipe://./pipe/docker_engine', daemonProblem: current && current.state !== 'up' ? current.doing : null,
      restartRequired: current?.state === 'needs-restart', recoveryInProgress: current?.state === 'repairing', recoveryStatus: current?.doing,
      diagnostics: 'Docker Desktop 4.2.0; Windows build 19042', lastSupervisionUtc: ago(1), recovery: current,
      capacity: { daemonMemoryGB: 8, desktopMemoryLimitGB: 1.5, maxRunningDesktops: 5, running: 0, stopped: 1, idleSuspendMinutes: 30, ...capacity },
    });
    if (url.pathname === '/demiurge/computers/list') return json(list);
    if (url.pathname === '/demiurge/list') return json([{ stewardID: 'shop', name: 'Shop', status: 'Active' }]);
    if (url.pathname === '/demiurge/agents') return json([{ agentID: 'worker', role: 'researcher' }]);
    return json([]);
  });
  await page.goto('/demiurge/computers');
  await expect(page.getByRole('region', { name: 'Computers', exact: true })).toBeVisible();
  return { calls, set: (r: Record<string, any>) => { current = r; } };
}

const base = { downSinceUtc: ago(45), doing: '', doingSinceUtc: ago(2), nextAttemptUtc: null, cause: null, attempts: HISTORY };
const nav = (page: Page) => page.getByRole('navigation', { name: 'Demiurge sections' }).getByRole('link', { name: 'Computers' });

test('a host that is down says why, what was tried and when it goes on, and can be tried now', async ({ page }, testInfo) => {
  const { calls } = await open(page, {
    ...base, state: 'waiting', cause: 'Windows is almost out of memory (0.4 GB free).',
    nextAttemptUtc: new Date(Date.now() + 11.5 * 60_000).toISOString(), doing: 'raw server words',
  });
  await expect(page.getByTestId('computers-verdict')).toContainText('The computer host is down');
  const banner = page.getByTestId('host-trouble');
  await expect(banner).toContainText('Windows is almost out of memory (0.4 GB free).');
  await expect(banner).toContainText('Down for 45 minutes, 3 repairs tried, next try in 12 minutes.');
  await expect(banner).not.toContainText('raw server words');
  await expect(banner.getByText('Docker Desktop closed again by itself.')).toBeHidden();
  await banner.getByText('What was tried').click();
  await expect(banner.getByRole('listitem')).toHaveCount(4);
  await expect(banner.getByRole('listitem').nth(2)).toContainText('Docker Desktop closed again by itself. after 75 seconds');
  await expect(banner.getByRole('listitem').nth(3)).toContainText('Worked after 48 seconds');
  await page.screenshot({ path: testInfo.outputPath('host-down.png'), fullPage: true });

  // A computer that only lost its host needs no look of its own.
  await expect(page.getByRole('button', { name: '0 computers need attention: show them' })).toBeVisible();
  await expect(page.locator(`[data-container-id="${ID(1)}"]`)).toContainText('Waiting for its host');
  await expect(nav(page).locator('.dmx-nav__badge')).toHaveCount(1);

  await banner.getByRole('button', { name: 'Try now' }).click();
  await expect(page.getByText('Trying to bring Docker back now.')).toBeVisible();
  await expect(page.getByTestId('computers-verdict')).toContainText('Bringing the computer host back');
  await expect(banner).toContainText('Restarting Docker Desktop and WSL.');
  await expect(banner.getByRole('button', { name: 'Try now' })).toHaveCount(0);
  expect(calls).toEqual(['POST']);
  await page.screenshot({ path: testInfo.outputPath('host-repairing.png'), fullPage: true });
});

test('a repair under way is calm, and computers that still answer stay usable', async ({ page }) => {
  await open(page, { ...base, state: 'watching', downSinceUtc: ago(2), attempts: [], doing: 'Docker is not answering, but running computers still work.' }, [computer(1, 'running'), computer(2, 'asleep', 'worker')]);
  await expect(page.getByTestId('computers-verdict')).toHaveAttribute('data-tone', 'work');
  await expect(page.getByTestId('computers-verdict')).toContainText('Computers that still answer go on working.');
  const banner = page.getByTestId('host-trouble');
  await expect(banner).toContainText('Docker is not answering, but running computers still work.');
  await expect(banner).toContainText('Down for 2 minutes.');
  await expect(nav(page).locator('.dmx-nav__badge')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Take control of Commander' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resume Researcher' })).toBeDisabled();
});

test('the page says how sharing goes: who waits now, and how often a computer stopped mid-task', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  const day = (date: string, waited: number, waitedSeconds: number, waitedInVain: number, stoppedMidWork: number) => ({ date, waited, waitedSeconds, waitedInVain, handedOver: 1, stoppedMidWork });
  await open(page, null, [computer(1, 'running'), computer(2, 'asleep', 'worker')], {
    turnMinutes: 30, line: [{ stewardID: 'shop', agentID: 'worker', since: ago(3) }], sharing: [day('2026-12-29', 3, 90, 1, 0), day('2026-12-30', 1, 70, 1, 0)],
  });
  const figure = page.getByTestId('computers-sharing');
  await expect(figure).toContainText(/Stopped mid-task\s*0\s*this week/);
  await expect(figure).toContainText('6 waits for a place, 40 s each');
  await expect(page.getByRole('region', { name: 'Computer host summary' })).toContainText('1 agent waiting');
  await page.screenshot({ path: testInfo.outputPath('computers-sharing.png'), fullPage: true });
});

test('a server from before the turns shows no figure for them', async ({ page }) => {
  await open(page, null);
  await expect(page.getByRole('region', { name: 'Computer host summary' })).toContainText('Running');
  await expect(page.getByTestId('computers-sharing')).toHaveCount(0);
});

test('only a needed Windows restart asks for a person', async ({ page }, testInfo) => {
  const host = await open(page, { ...base, state: 'needs-restart', cause: 'Restarting Docker and the parts of Windows it runs in did not help.', nextAttemptUtc: new Date(Date.now() + 30_000).toISOString() });
  await expect(page.getByTestId('computers-verdict')).toHaveAttribute('data-tone', 'need');
  const banner = page.getByTestId('host-trouble');
  await expect(page.getByTestId('computers-verdict')).toContainText('Windows needs one restart');
  await expect(banner).toContainText('did not help. Omnipotent never restarts Windows itself');
  await expect(banner).toContainText('next try within a minute');
  await page.setViewportSize({ width: 390, height: 844 });
  await banner.getByText('What was tried').click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: testInfo.outputPath('host-needs-restart-phone.png'), fullPage: true });

  host.set({ ...base, state: 'waiting' });
  await page.keyboard.press('r');
  await expect(banner).toContainText('The last repair (restart Docker Desktop, WSL and its Windows services) did not work.');
  host.set({ ...base, state: 'up', downSinceUtc: null, doing: 'Docker answers again after 47 minutes.' });
  await page.keyboard.press('r');
  await expect(banner).toHaveCount(0);
});
