import { expect, test, type Page } from '@playwright/test';
import { dashboardTestOrigin, installDashboardApiMock } from './fixtures/dashboard-api';

/**
 * The Demiurge workspace on the Demiurge console design: the Steward Overview (decisions first), the
 * fleet Computers page, site Playbooks, Chat, wake triggers and the autonomy limits in Settings. Every
 * route is mocked; these tests pin what Klives sees and the exact contracts the buttons send.
 */

const now = Date.now();
const iso = (msAgo: number) => new Date(now - msAgo).toISOString();

function computer(over: Record<string, any> = {}) {
  return {
    containerID: 'c-commander-0001', stewardID: 'storefront', agentID: 'commander', width: 1280, height: 800,
    createdAt: iso(86_400_000), lastUsedAt: iso(60_000), state: 'running', vncConnected: true, actionInFlight: false, controlledBy: null,
    daemon: {
      protocol: 2, uptimeSeconds: 7200, authConfigured: true, imageVersion: '14',
      components: { display: true, x11vnc: true, windowManager: true, panel: false, session: true, browserProcess: true, browserCdp: true },
      browser: { up: true, process: true, tabs: 2, processes: 7 },
      memory: { usedMB: 900, limitMB: 2048, availableMB: 1100, oomKills: 0 },
      load: 0.3, cpus: 2, diskFreeMB: 20_000, events: [],
    },
    ...over,
  };
}

const fleet = [
  computer(),
  computer({ containerID: 'c-scraper-0002', agentID: 'w1', state: 'asleep', vncConnected: false, daemon: null }),
  computer({ containerID: 'c-writer-0003', stewardID: 'newsletter', agentID: 'w7', state: 'unreachable', vncConnected: false, daemon: null }),
];

type Mutation = { path: string; body: any };

async function workspace(page: Page, extra: (path: string, url: URL) => any = () => undefined) {
  await installDashboardApiMock(page, 'Klives');
  await page.context().addCookies([{ name: 'password', value: 'e2e-klives', url: dashboardTestOrigin }]);
  const state = {
    mutations: [] as Mutation[],
    gates: [{ gateID: 'g1', kind: 'action', title: 'First visit to paypal.com', description: 'The scraper wants to open paypal.com to connect payouts.', rationale: 'paypal.com is on your ask-first list.' }],
    playbooks: [
      { domain: 'etsy.com', summary: 'Listing products and replying to buyers.', steps: ['Open Shop Manager', 'Add a listing'], pitfalls: ['Photos must be 2000px wide'], urls: [{ label: 'Shop manager', url: 'https://www.etsy.com/your/shops/me' }], updatedBy: 'steward:storefront/w1', updatedAt: iso(3_600_000), verifiedAt: iso(3_600_000), revisions: 3 },
      { domain: 'tiktok.com', summary: 'Posting short videos.', steps: ['Upload from /project/outputs'], pitfalls: [], urls: [], updatedBy: 'klives', updatedAt: iso(86_400_000), verifiedAt: null, revisions: 1 },
    ] as any[],
    settings: {
      commanderRoutes: ['anthropic/claude-sonnet-4.5'], utilityRoutes: ['openai/gpt-4.1-mini'], councilRoutes: ['anthropic/claude-sonnet-4.5'],
      tierTextRoutes: ['openai/gpt-4.1-mini'], tierTextImageRoutes: ['openai/gpt-4.1'], tierTextImageVideoRoutes: ['anthropic/claude-sonnet-4.5'],
      tierTextImageVideoAudioRoutes: ['google/gemini-2.5-pro'], stimulusFreeRoutes: ['openai/gpt-4.1-mini'], stimulusFallbackRoutes: ['openai/gpt-4.1-mini'],
      routeParameters: {}, visionEnabled: true, containersEnabled: true, liveActivityStreaming: true, desktopImage: 'omnipotent/demiurge-desktop:latest',
      blockedDomains: ['facebook.com'], askFirstDomains: [], allowHostShell: true, allowOutboundEmail: true, allowAccountCreation: true,
    } as Record<string, any>,
  };
  await page.routeWebSocket('wss://klive.dev/demiurge/**', () => {});
  await page.route('https://klive.dev/demiurge/**', async route => {
    const url = new URL(route.request().url());
    const json = (value: any, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
    const custom = extra(url.pathname, url);
    if (custom !== undefined) return custom?.__status ? json(custom.__body ?? {}, custom.__status) : json(custom);
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON();
      state.mutations.push({ path: url.pathname, body });
      if (url.pathname === '/demiurge/gates/resolve') state.gates = state.gates.filter(g => g.gateID !== body.gateID);
      if (url.pathname === '/demiurge/playbooks/save') {
        state.playbooks = [...state.playbooks.filter(p => p.domain !== body.domain), { ...body, updatedBy: 'klives', updatedAt: new Date().toISOString(), verifiedAt: body.verified ? new Date().toISOString() : null, revisions: 1 }];
        return json({ ok: true, playbook: body });
      }
      if (url.pathname === '/demiurge/playbooks/delete') { state.playbooks = state.playbooks.filter(p => p.domain !== body.domain); return json({ ok: true }); }
      if (url.pathname === '/demiurge/settings/update') {
        Object.assign(state.settings, body);
        return json({ applied: Object.keys(body).filter(k => k !== 'stewardID'), unknown: [], settings: state.settings, desktopAllocation: 'PerAgentContainers' });
      }
      if (url.pathname === '/demiurge/computers/repair') return json({ ok: true, outcome: 'Desktop components restarted; the browser kept running.' });
      return json({ ok: true });
    }
    switch (url.pathname) {
      case '/demiurge/get': return json({ stewardID: 'storefront', name: 'Etsy storefront', goal: 'Run a profitable print-on-demand storefront and report weekly.', status: 'Active', createdAt: iso(5 * 86_400_000), tokenBudgetUsd: 50, moneyBudgetUsd: 20, moneyAutonomousThresholdUsd: 5, subAgentCap: 4 });
      case '/demiurge/gates': return json(state.gates);
      case '/demiurge/steps': return json({ steps: [
        { stepID: 's0', title: 'Register the shop', status: 'Done' },
        { stepID: 's1', title: 'List the first ten products', status: 'Active', attempts: 2, nextConcreteAction: 'Upload the mug photos from outputs/photos' },
        // StewardStepStatus is Queued/Active/Done/Abandoned/Blocked; this fixture once said 'Pending', which
        // hid that the overview's "up next" never matched a real queued step.
        { stepID: 's2', title: 'Write the about page', status: 'Queued', order: 2 },
      ] });
      case '/demiurge/timings': return json({ days: 7, summary: [
        { kind: 'agent-start', case: 'worker', count: 14, failed: 0, medianMs: 6_200, p95Ms: 19_000, maxMs: 25_000, stages: [{ name: 'model', meanMs: 5_100, medianMs: 5_000, p95Ms: 15_000 }, { name: 'reading its brief', meanMs: 1_400, medianMs: 1_300, p95Ms: 2_000 }] },
        { kind: 'computer-start', case: 'created', count: 5, failed: 1, medianMs: 11_300, p95Ms: 21_800, maxMs: 21_800, stages: [{ name: 'first screen', meanMs: 7_900, medianMs: 7_600, p95Ms: 14_000 }, { name: 'start container', meanMs: 2_800, medianMs: 2_700, p95Ms: 4_000 }, { name: 'credentials', meanMs: 20, medianMs: 20, p95Ms: 30 }] },
      ], recent: [
        { kind: 'computer-start', case: 'created', stewardID: 'storefront', stewardName: 'Storefront', agentID: 'commander', agentName: 'Commander', startedAt: iso(120_000), totalMs: 11_300, ok: true, stages: [] },
        { kind: 'computer-start', case: 'not started', stewardID: 'storefront', stewardName: 'Storefront', agentID: '3f2a9c1b7d4e', agentName: 'Copywriter', startedAt: iso(300_000), totalMs: 45_000, ok: false, error: 'Docker is not reachable', stages: [] },
      ] });
      case '/demiurge/computers/list': return json(url.searchParams.get('stewardID') ? fleet.filter(c => c.stewardID === url.searchParams.get('stewardID')) : fleet);
      case '/demiurge/computers/health': return json({ available: true, daemonProblem: null, endpoint: 'npipe://./pipe/docker_engine', lastSupervisionUtc: iso(30_000),
        capacity: { daemonMemoryGB: 8, desktopMemoryLimitGB: 2, maxRunningDesktops: 3, running: 1, stopped: 1, idleSuspendMinutes: 30 } });
      case '/demiurge/computers/diagnostics': return json({ containerID: url.searchParams.get('containerID'),
        health: { ok: true, protocol: 2, uptimeSeconds: 7200, browserUp: true, components: fleet[0].daemon!.components, browser: { tabs: 2, processCount: 7 },
          resources: { memory: { usedMB: 900, limitMB: 2048, availableMB: 1100, oomKills: 0 }, load1: 0.3, cpus: 2, rootFreeMB: 20000 }, image: { version: '14' } },
        topMemory: [{ pid: 41, comm: 'chromium', rssMB: 610 }, { pid: 7, comm: 'Xvfb', rssMB: 90 }],
        events: [{ seq: 1, at: iso(7_000_000), kind: 'started', message: 'klive-computerd started.' }], logs: { 'browser-service': 'listening on 5902' } });
      case '/demiurge/list': return json([{ stewardID: 'storefront', name: 'Etsy storefront' }, { stewardID: 'newsletter', name: 'Newsletter' }]);
      case '/demiurge/agents': return json([
        { agentID: 'commander', role: 'commander', isCommander: true, awake: true, objective: 'Coordinate the storefront.', lastReportAt: iso(120_000) },
        { agentID: 'w1', role: 'scraper', isCommander: false, awake: false, objective: 'Collect competitor prices.', lastReportAt: iso(3_600_000) },
      ]);
      case '/demiurge/observables': return json([{ observableID: 'o1', name: 'Revenue this week', type: 'Numeric', displayValue: '$120.00', updatedAt: iso(600_000),
        // The server's ObservableSample shape: numericValue, no `value` (a `value` here once hid sparklines that never drew live).
        history: Array.from({ length: 8 }, (_, i) => ({ timestamp: iso((8 - i) * 3_600_000), numericValue: 40 + i * 10, updatedBy: 'commander' })) }]);
      case '/demiurge/digest': return json({ currentFocus: 'Get the first ten listings live before the weekend.' });
      case '/demiurge/ledger': return json({ tokenSpendUsd: 12.5, moneySpendUsd: 3 });
      case '/demiurge/grandplan': return json({ current: { version: 2, content: { milestones: [
        { id: 'm1', title: 'Shop registered', status: 'Done' }, { id: 'm2', title: 'Ten listings live', status: 'InProgress' }, { id: 'm3', title: 'First sale', status: 'Pending' },
      ] } }, versions: [] });
      case '/demiurge/events': return json({ events: [
        { sequence: 10, eventID: 'e10', type: 'commander-message', author: 'commander', agentID: 'commander', text: 'Two listings are live; photos for the rest are uploading.', timestamp: iso(900_000) },
        { sequence: 11, eventID: 'e11', type: 'klives-message', author: 'klives', agentID: 'commander', text: 'Is the about page done?', timestamp: iso(120_000) },
        { sequence: 12, eventID: 'e12', type: 'commander-message', author: 'commander', agentID: 'commander', text: 'Not yet — it is queued right after the listings; I will report when it is up.', payloadJson: '{"instant":true,"directiveID":"d1"}', timestamp: iso(115_000) },
      ], lastSequence: 10 });
      case '/demiurge/playbooks': return json(state.playbooks);
      case '/demiurge/schedule': return json({
        now: new Date(now).toISOString(),
        agents: [
          { agentID: 'commander', label: 'Commander', state: 'waiting', detail: 'The Commander is waiting for LLM capacity (6 of 6 live conversations). It starts by itself the moment a slot frees.', nextWakeAt: null },
          { agentID: 'w1', label: 'scraper', state: 'sleeping', detail: 'Between wakes; checks back in about 12 minutes unless the Commander, a hook or you wake it sooner.', nextWakeAt: iso(-12 * 60_000) },
        ],
        router: { inFlight: 3, slots: 3, waiting: 4, reservedSlots: 0, mode: 'Enforce' },
        liveConversations: 6, conversationBudget: 6, budgetSource: 'measured', deferredWakes: 3,
      });
      case '/demiurge/settings': return json(state.settings);
      default: return json([]);
    }
  });
  return state;
}

test('the Steward overview puts decisions first and summarises the work', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  const state = await workspace(page);
  await page.goto('/demiurge/storefront');
  await expect(page.getByRole('heading', { name: 'Etsy storefront', level: 1 })).toBeVisible();

  const approvals = page.getByRole('region', { name: 'Approvals waiting for you' });
  await expect(approvals).toContainText('First visit to paypal.com');
  await expect(page.getByRole('region', { name: 'Steward at a glance' })).toContainText('$12.50');
  await expect(page.getByText('List the first ten products')).toBeVisible();
  await expect(page.getByText('Next: Upload the mug photos from outputs/photos')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Up next' })).toContainText('Write the about page');
  await expect(page.locator('.po-messages')).toContainText('Two listings are live; photos for the rest are uploading.');
  await expect(page.locator('.po-obs')).toContainText('Revenue this week');
  await expect(page.locator('.po-obs').getByRole('img', { name: 'Revenue this week history' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('workspace-overview.png'), fullPage: true });

  await approvals.getByRole('button', { name: 'Approve' }).click();
  await expect.poll(() => state.mutations.find(m => m.path === '/demiurge/gates/resolve')?.body)
    .toEqual({ stewardID: 'storefront', gateID: 'g1', decision: 'Approve', comment: '' });
  await expect(approvals).toHaveCount(0);

  // A one-line steer from the overview goes as Chat (it ages out), not as a durable task.
  await page.getByRole('textbox', { name: 'Message the Commander' }).fill('Prioritise the mugs');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect.poll(() => state.mutations.find(m => m.path === '/demiurge/message')?.body)
    .toEqual({ stewardID: 'storefront', text: 'Prioritise the mugs', kind: 'steering' });
  expect(errors).toEqual([]);
});

test('a message that fails to send goes back in the box', async ({ page }) => {
  await workspace(page, path => path === '/demiurge/message' ? { __status: 500, __body: { error: 'The Steward store is offline.' } } : undefined);
  await page.goto('/demiurge/storefront');
  await page.getByRole('tab', { name: 'Chat' }).click();
  const box = page.getByRole('textbox', { name: 'Message the Commander' });
  await box.fill('Ship the about page today');
  await box.press('Enter');
  await expect(page.getByText("Your message didn't send: The Steward store is offline.")).toBeVisible();
  await expect(box).toHaveValue('Ship the about page today');
  // The optimistic bubble comes off: nothing in the thread pretends the message was sent.
  await expect(page.locator('.cp-event.pending')).toHaveCount(0);
});

test('a wake trigger with a broken spec is refused before it is sent', async ({ page }) => {
  const state = await workspace(page);
  await page.goto('/demiurge/storefront?tab=settings');
  await page.getByRole('button', { name: 'New trigger' }).click();
  const spec = page.getByLabel('Source spec');
  await spec.fill('{"intervalSeconds": 60');
  await expect(page.getByText('not valid JSON')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create trigger' })).toBeDisabled();
  await spec.fill('{"intervalSeconds": 60}');
  await page.getByRole('button', { name: 'Create trigger' }).click();
  await expect.poll(() => state.mutations.find(m => m.path === '/demiurge/hooks/create')?.body).toEqual({
    stewardID: 'storefront', sourceKind: 'timer', recognitionCriterion: '', sourceSpecJson: '{"intervalSeconds":60}',
  });
});

test('old tab links still land on the right section', async ({ page }) => {
  await workspace(page);
  await page.goto('/demiurge/storefront?tab=desktops');
  await expect(page.getByRole('tab', { name: 'Computers' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-container-id="c-commander-0001"]')).toBeVisible();
});

test('autonomy limits save as hard rules the server enforces', async ({ page }) => {
  const state = await workspace(page);
  await page.goto('/demiurge/storefront?tab=settings');
  const blocked = page.getByLabel('Blocked sites');
  await expect(blocked).toHaveValue('facebook.com');
  await blocked.fill('facebook.com\ninstagram.com');
  await page.getByLabel('Ask-first sites').fill('paypal.com');
  await page.getByLabel('Send email').uncheck();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => state.mutations.find(m => m.path === '/demiurge/settings/update')?.body).toEqual({
    stewardID: 'storefront', blockedDomains: ['facebook.com', 'instagram.com'], askFirstDomains: ['paypal.com'], allowOutboundEmail: false,
  });
  await expect(page.getByRole('button', { name: 'Saved' })).toBeDisabled();
});

test('workers get the host shell only from a switch of their own, which an older server does not have', async ({ page }) => {
  const state = await workspace(page);
  await page.goto('/demiurge/storefront?tab=settings');
  const commander = page.getByLabel('Host shell and scripts');
  const workers = page.getByLabel('Host shell for workers too');
  await expect(commander).toBeChecked();
  await expect(workers).toHaveCount(0);

  state.settings.allowWorkerHostShell = false;
  await page.reload();
  await expect(workers).not.toBeChecked();
  await expect(page.getByText('for the Commander. Workers use')).toBeVisible();
  await commander.uncheck();
  await expect(workers).toBeDisabled();
  await commander.check();
  await workers.check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => state.mutations.find(m => m.path === '/demiurge/settings/update')?.body).toEqual({ stewardID: 'storefront', allowWorkerHostShell: true });
});

test('the computers page shows the whole fleet and repairs gently', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const state = await workspace(page);
  await page.goto('/demiurge/computers');
  const summary = page.getByRole('region', { name: 'Computer host summary' });
  await expect(summary).toContainText(/1\s*of 3 slots/);
  await expect(page.getByTestId('computers-verdict')).toContainText('1 computer needs attention');
  await expect(page.locator('[data-container-id]')).toHaveCount(3);
  await page.screenshot({ path: testInfo.outputPath('computers-fleet.png'), fullPage: true });

  await page.getByRole('group', { name: 'Filter computers' }).getByRole('button', { name: /Problems/ }).click();
  await expect(page.locator('[data-container-id]')).toHaveCount(1);
  await expect(page.locator('[data-container-id="c-writer-0003"]')).toContainText('Unreachable');

  await page.getByRole('group', { name: 'Filter computers' }).getByRole('button', { name: /All/ }).click();
  await page.getByLabel('Repair Commander').selectOption('restart-components');
  await expect.poll(() => state.mutations.find(m => m.path === '/demiurge/computers/repair')?.body)
    .toEqual({ containerID: 'c-commander-0001', action: 'restart-components' });
  await expect(page.getByText('Desktop components restarted; the browser kept running.')).toBeVisible();

  await page.locator('[data-container-id="c-commander-0001"]').getByRole('button', { name: 'Diagnose' }).click();
  const drawer = page.getByRole('dialog', { name: /Commander/ });
  await expect(drawer).toContainText('chromium');
  await expect(drawer).toContainText('klive-computerd started.');
});

test('the computers page shows how long starts take and where the time goes', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await workspace(page);
  await page.goto('/demiurge/computers');
  const panel = page.getByRole('region', { name: 'Start-up times' });
  const rows = panel.locator('.st-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('New computer');
  await expect(rows.nth(0)).toContainText('11 s');
  await expect(rows.nth(0)).toContainText('5 timed · 1 did not finish');
  await expect(rows.nth(0)).toContainText('first screen 7.9 s');
  await expect(rows.nth(0)).not.toContainText('credentials');
  await panel.getByText('Latest 2').click();
  await expect(panel).toContainText('New computer · Storefront · Commander');
  await expect(panel).toContainText('Copywriter · did not finish: Docker is not reachable');
  await expect(panel).not.toContainText('3f2a9c1b7d4e');
  await panel.screenshot({ path: testInfo.outputPath('start-times.png') });
});

test('a server that does not time starts yet shows no start-up times', async ({ page }) => {
  await workspace(page);
  await page.route('**/demiurge/timings**', route => route.fulfill({ status: 404, body: 'Not found' }));
  await page.goto('/demiurge/computers');
  await expect(page.locator('[data-container-id]')).toHaveCount(3);
  await expect(page.getByRole('region', { name: 'Start-up times' })).toHaveCount(0);
});

test('playbooks can be searched, written and removed', async ({ page }, testInfo) => {
  const state = await workspace(page);
  await page.goto('/demiurge/playbooks');
  await expect(page.getByText('etsy.com')).toBeVisible();
  await page.getByLabel('Search playbooks').fill('photos');
  await expect(page.locator('.pb-item')).toHaveCount(1);
  await page.getByLabel('Search playbooks').fill('');
  await page.getByRole('group', { name: 'Verification' }).getByRole('button', { name: 'Verified' }).click();
  await expect(page.locator('.pb-item')).toHaveCount(1);
  await page.getByRole('group', { name: 'Verification' }).getByRole('button', { name: 'All' }).click();
  await page.screenshot({ path: testInfo.outputPath('playbooks.png'), fullPage: true });

  await page.getByRole('button', { name: 'New playbook' }).click();
  await page.getByLabel('Site', { exact: true }).fill('gumroad.com');
  await page.getByLabel('Summary', { exact: true }).fill('Selling digital downloads.');
  await page.getByLabel('What worked — one step per line').fill('Open Products\nNew product → Digital');
  await page.getByLabel('Pitfalls — one per line').fill('Payouts need a verified email');
  await page.getByLabel(/Key URLs/).fill('Dashboard | https://app.gumroad.com/dashboard');
  await page.getByLabel('I just confirmed this works').check();
  await page.getByRole('button', { name: 'Save playbook' }).click();
  await expect.poll(() => state.mutations.find(m => m.path === '/demiurge/playbooks/save')?.body).toEqual({
    domain: 'gumroad.com', summary: 'Selling digital downloads.', steps: ['Open Products', 'New product → Digital'],
    pitfalls: ['Payouts need a verified email'], urls: [{ label: 'Dashboard', url: 'https://app.gumroad.com/dashboard' }], verified: true,
  });
  await expect(page.locator('.pb-item')).toHaveCount(3);

  await page.locator('.pb-item', { hasText: 'tiktok.com' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('dialog', { name: 'Delete the tiktok.com playbook?' }).getByRole('button', { name: 'Delete for every Steward' }).click();
  await expect.poll(() => state.mutations.find(m => m.path === '/demiurge/playbooks/delete')?.body).toEqual({ domain: 'tiktok.com' });
  await expect(page.locator('.pb-item')).toHaveCount(2);
});

test('the shell links every Demiurge section', async ({ page }) => {
  await workspace(page);
  await page.goto('/demiurge/playbooks');
  const nav = page.getByRole('navigation', { name: 'Demiurge sections' });
  for (const [name, path] of [['Computers', '/demiurge/computers'], ['Accounts', '/demiurge/accounts'], ['Analytics', '/demiurge/analytics'], ['Costs', '/demiurge/cost-simulator'], ['List', '/demiurge/board'], ['Map', '/demiurge']] as const) {
    await nav.getByRole('link', { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path.replace(/\//g, '\\/')}$`));
  }
});

test('quiet agents say why, and instant replies are labelled', async ({ page }) => {
  await workspace(page);
  await page.goto('/demiurge/storefront');
  const schedule = page.getByRole('list', { name: 'Agent schedule' });
  await expect(schedule).toContainText('Waiting for LLM');
  await expect(schedule).toContainText('waiting for LLM capacity');
  await expect(schedule).toContainText('scraper');
  await expect(page.getByText('3/3 slots busy', { exact: false })).toBeVisible();
  await expect(page.getByText('Commander is waiting for an LLM slot')).toBeVisible();

  await page.getByRole('tab', { name: 'Chat' }).click();
  const status = page.locator('.cp-status');
  await expect(status).toContainText('Waiting for LLM');
  await expect(status).toContainText('starts by itself the moment a slot frees');
  await expect(page.locator('.cp-type', { hasText: 'instant reply' })).toBeVisible();
});

test('timeline lanes sit on the dark surface, not a pale band', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await workspace(page);
  await page.goto('/demiurge/storefront?tab=timeline');
  const lane = page.locator('rect.lane-bg.lane-commander').first();
  await expect(lane).toBeAttached();
  // The Commander's lane is a faint accent tint over the dark card; the colour mapping had turned every
  // lane into the light axis grey, which read as a pale band across the timeline. The tint is the
  // Demiurge console's accent violet.
  const fill = await lane.evaluate(el => getComputedStyle(el).fill);
  expect(fill).toBe('rgba(143, 128, 255, 0.06)');
  expect(fill).not.toBe('rgb(111, 125, 106)');
  await page.screenshot({ path: testInfo.outputPath('timeline.png'), fullPage: true });
});
