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
      visionEnabled: true, containersEnabled: true, liveActivityStreaming: true, desktopImage: 'omnipotent/demiurge-desktop:latest',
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
        state.playbooks = [...state.playbooks.filter(p => p.domain !== body.domain), { ...state.playbooks.find(p => p.domain === body.domain), ...body, updatedBy: 'klives', updatedAt: new Date().toISOString(), verifiedAt: body.verified ? new Date().toISOString() : null, revisions: 1 }];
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
  await expect(page.getByRole('region', { name: 'Right now' })).toContainText('List the first ten products');
  await expect(page.getByRole('group', { name: 'Milestones' }).locator('.dstone')).toHaveCount(3);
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

  await page.getByRole('textbox', { name: 'Message the Commander' }).fill('Prioritise the mugs');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect.poll(() => state.mutations.find(m => m.path === '/demiurge/message')?.body)
    .toEqual({ stewardID: 'storefront', text: 'Prioritise the mugs' });
  expect(errors).toEqual([]);
});

test('a message he sends from the overview shows once, and sending the same words twice shows two', async ({ page }) => {
  await workspace(page);
  // The server sends every message back over the live connection; the first time it arrives before the reply to the send, then after.
  let push: (e: any) => void = () => {};
  await page.routeWebSocket('wss://klive.dev/demiurge/**', ws => { push = event => ws.send(JSON.stringify({ kind: 'event', event })); });
  await page.goto('/demiurge/storefront');
  const box = page.getByRole('textbox', { name: 'Message the Commander' }), mine = page.locator('.po-messages').getByText('send me a link to the page', { exact: true });
  const echo = (sequence: number) => push({ sequence, eventID: `e${sequence}`, type: 'klives-message', author: 'klives', agentID: 'commander', text: 'send me a link to the page', timestamp: new Date().toISOString() });
  await expect(box).toBeVisible();

  await box.fill('send me a link to the page');
  await box.press('Enter');
  await expect(box).toHaveValue('');
  await expect(mine).toHaveCount(1);
  echo(20);
  await page.waitForTimeout(300);
  await expect(mine).toHaveCount(1);

  await box.fill('send me a link to the page');
  await page.route('https://klive.dev/demiurge/message', async route => { echo(21); await new Promise(r => setTimeout(r, 300)); await route.fallback(); });
  await box.press('Enter');
  await expect(box).toHaveValue('');
  await page.waitForTimeout(300);
  await expect(mine).toHaveCount(2);
});

test('the page asks its sockets for new events only, and after a drop for what it missed', async ({ page }) => {
  await workspace(page);
  const opened: { since: string | null; send: (frame: any) => void; close: () => void }[] = [];
  await page.routeWebSocket('wss://klive.dev/demiurge/**', ws => {
    const query = new URL(ws.url()).searchParams, since = query.get('since');
    if (!query.get('stewardID')) return; // the fleet's socket, which has no start
    const send = (frame: any) => ws.send(JSON.stringify(frame));
    opened.push({ since, send, close: () => ws.close({ code: 1001 }) });
    if (since === 'latest') setTimeout(() => send({ kind: 'cursor', sequence: 12 }), 50);
  });
  await page.goto('/demiurge/storefront');
  const starts = (from: number) => opened.slice(from).map(s => s.since).sort();
  // The chat panel goes on from the events it loaded; the overview and the page start at the newest.
  await expect.poll(() => starts(0), { timeout: 30_000 }).toEqual(['10', 'latest', 'latest']);
  await expect(page.locator('.po-messages')).toContainText('Not yet');

  // One of the two that started at the newest has seen event 14 when all three drop.
  await page.waitForTimeout(300);
  opened.find(s => s.since === 'latest')!.send({ kind: 'event', event: { sequence: 14, eventID: 'e14', type: 'wake-completed', author: 'system', agentID: 'commander', text: '', timestamp: new Date().toISOString() } });
  await page.waitForTimeout(200);
  opened.slice(0, 3).forEach(s => s.close());
  await expect.poll(() => starts(3), { timeout: 10_000 }).toEqual(['10', '12', '14']);
});

for (const [when, drops] of [['while the page opens', 0], ['while its sockets are still failing', 2]] as const) {
  test(`an approval asked for ${when} is on the overview as soon as they listen`, async ({ page }) => {
    let gates: any[] = [], reads = 0;
    await workspace(page, path => { if (path !== '/demiurge/gates') return undefined; reads++; return gates; });
    let opened = 0;
    const waiting: (() => void)[] = [];
    await page.routeWebSocket('wss://klive.dev/demiurge/**', ws => {
      if (new URL(ws.url()).searchParams.get('since') !== 'latest') return;
      if (++opened <= drops) { ws.close({ code: 1001 }); return; }
      waiting.push(() => ws.send(JSON.stringify({ kind: 'cursor', sequence: 13 })));
    });
    await page.goto('/demiurge/storefront');
    await expect.poll(() => waiting.length, { timeout: 30_000 }).toBe(2);
    await expect.poll(() => reads).toBeGreaterThanOrEqual(2);
    // Event 13, after the page's own reads and before the server listens for it: the cursor is past it already.
    gates = [{ gateID: 'g9', kind: 'action', title: 'First visit to stripe.com', description: '', rationale: '', createdAt: new Date().toISOString() }];
    waiting.forEach(cursor => cursor());
    // Sooner than the fifteen-second poll.
    await expect(page.getByRole('region', { name: 'Approvals waiting for you' })).toContainText('First visit to stripe.com', { timeout: 4_000 });
  });
}

test('an agent that stopped while the connection was down is not shown as working after it', async ({ page }) => {
  let working = true, pageReads = 0;
  await workspace(page, path => {
    if (path === '/demiurge/get') pageReads++;
    if (path !== '/demiurge/activity') return undefined;
    const at = new Date().toISOString();
    return working ? [{ agentID: 'commander', role: 'commander', phase: 'thinking', startedAt: at, updatedAt: at }] : [];
  });
  const opened: { since: string | null; close: () => void }[] = [];
  await page.routeWebSocket('wss://klive.dev/demiurge/**', ws => {
    const query = new URL(ws.url()).searchParams, since = query.get('since');
    if (!query.get('stewardID')) return; // the fleet's socket, which has no start
    opened.push({ since, close: () => ws.close({ code: 1001 }) });
    if (since === 'latest') ws.send(JSON.stringify({ kind: 'cursor', sequence: 12 }));
  });
  await page.goto('/demiurge/storefront');
  const team = page.getByRole('list', { name: 'Agent schedule' });
  await expect(team).toContainText('Thinking', { timeout: 30_000 });
  await expect.poll(() => opened.length).toBe(3);
  await page.waitForTimeout(300);

  // Nothing was appended meanwhile, so the sockets have nothing to replay and nobody says that it stopped.
  working = false;
  const before = pageReads;
  opened.slice(0, 3).forEach(s => s.close());
  await expect.poll(() => opened.slice(3).map(s => s.since).sort()).toEqual(['10', '12', '12']);
  await expect(team).not.toContainText('Thinking');
  await expect.poll(() => pageReads).toBe(before + 1);
});

test('a server that still replays old events causes one read of the approvals, not one for each', async ({ page }) => {
  let reads = 0;
  await workspace(page, path => { if (path === '/demiurge/gates') reads++; return undefined; });
  let replayed = 0;
  await page.routeWebSocket('wss://klive.dev/demiurge/**', ws => {
    if (new URL(ws.url()).searchParams.get('since') !== 'latest') return;
    setTimeout(() => {
      for (let i = 1; i <= 30; i++) ws.send(JSON.stringify({ kind: 'event', event: { sequence: i, eventID: `old${i}`, type: 'approval-requested', author: 'commander', agentID: 'commander', text: 'Old', timestamp: iso(9 * 86_400_000) } }));
      replayed++;
    }, 50);
  });
  await page.goto('/demiurge/storefront');
  await expect(page.getByRole('region', { name: 'Right now' })).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => replayed).toBe(2);
  await page.waitForTimeout(1500);
  // The overview's and the chat panel's own first reads, and one or two for the burst.
  expect(reads).toBeLessThanOrEqual(4);
});

const OLD_TITLE = "72h re-measure of the first ORIGINAL post (video 7698489597700885782, 'me at 2am') and make the pivot decision: if it has ANY real distribution/engagement (vs the 42-day scraped baseline of 0) → origi…";
const OLD_NOTE = 'BLOCKED on Docker daemon wedge (2026-10-30 22:24Z: docker ps timed out 90s, host shell alive — known wedge pattern; directive 0d8ad427 = Klives is fixing it, do not touch). o1 re-measure already done (11d flat, recorded 19:36Z). NEXT ON DOCKER RECOVERY (900s docker-up-detect hook bd6f0a6601814a8a961bf04c238cc1c9 will fire): wake desktop, clean any stale lock in /ho…';
const withStep = (step: any) => (path: string) => path === '/demiurge/steps' ? { steps: [{ stepID: 's1', status: 'Active', ...step }] } : undefined;

test('"Right now" is a short thought, and an old "blocked" note is not shown as the present', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1750, height: 1000 });
  await workspace(page, withStep({ title: OLD_TITLE, nextConcreteAction: OLD_NOTE, updatedAt: new Date().toISOString() }));
  await page.goto('/demiurge/storefront');
  const card = page.getByRole('region', { name: 'Right now' });
  await expect(card.locator('.dov__doing')).toHaveText(/^72h re-measure of the first ORIGINAL post and make the pivot decision: /);
  await expect(card).not.toContainText('7698489597700885782');
  await expect(card.locator('.dov__doing')).not.toContainText('…');
  await expect(card).not.toContainText(/blocked|held up|docker/i);
  await page.screenshot({ path: testInfo.outputPath('right-now.png') });
});

test('a hold-up from today is still said, and a step nobody has touched for days is not called "right now"', async ({ page }) => {
  await workspace(page, withStep({ title: 'Publish the shop', nextConcreteAction: 'BLOCKED on the payment account (directive 0d8ad427). Ask again tomorrow.', updatedAt: new Date().toISOString() }));
  await page.goto('/demiurge/storefront');
  const card = page.getByRole('region', { name: 'Right now' });
  await expect(card.locator('.dov__next')).toHaveText('Held up: the payment account');
  await expect(card.getByRole('heading')).toContainText('Right now');
});

test('a step last touched days ago says so', async ({ page }) => {
  await workspace(page, withStep({ title: 'Publish the shop', nextConcreteAction: 'Upload the photos', updatedAt: iso(4 * 86_400_000) }));
  await page.goto('/demiurge/storefront');
  const card = page.getByRole('region', { name: 'Right now' });
  await expect(card.getByRole('heading')).toContainText('Last worked on, 4 days ago');
  await expect(card.locator('.dov__next')).toHaveCount(0);
});

test('he never picks a kind of message: a plain question is marked, everything else is left to the server', async ({ page }) => {
  const state = await workspace(page);
  const sent = () => state.mutations.filter(m => m.path === '/demiurge/message').map(m => m.body);
  await page.goto('/demiurge/storefront?tab=conversation');
  await expect(page.getByRole('group', { name: 'Message kind' })).toHaveCount(0);
  const box = page.getByRole('textbox', { name: 'Message the Commander' });
  for (const text of ['How many mugs are live?', 'Can you write the about page?', 'What about a second shop?', 'Never open Facebook.']) {
    await box.fill(text);
    await box.press('Enter');
    await expect(box).toHaveValue('');
  }
  await expect.poll(() => sent().length).toBe(4);
  expect(sent().map(m => m.kind)).toEqual(['steering', undefined, undefined, undefined]);
});

test('right-click works on the Steward, its team and its messages', async ({ page }) => {
  const state = await workspace(page);
  await page.goto('/demiurge/storefront');
  await page.locator('.dws-head__goal').click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Etsy storefront' });
  await expect(menu.getByRole('menuitem')).toContainText(['Open its story', 'Open in a new tab', 'Message', 'Change its budgets', 'Rename', 'Pause', 'Shelve', 'Refresh now']);
  await menu.getByRole('menuitem', { name: 'Change its budgets' }).click();
  await expect(page.getByRole('dialog', { name: 'Budgets' }).getByLabel('Model budget ($)')).toHaveValue('50');
  await page.keyboard.press('Escape');
  // The page scrolls down to the team first. That must not close the menu; scrolling away from it does.
  const worker = page.getByRole('list', { name: 'Agent schedule' }).getByText('scraper'), openTeam = page.getByRole('menuitem', { name: 'Open the team' });
  await worker.click({ button: 'right' });
  await page.waitForTimeout(300);
  await expect(openTeam).toBeVisible();
  await page.evaluate(() => window.scrollBy(0, -200));
  await expect(openTeam).toHaveCount(0);
  await worker.click({ button: 'right' });
  await openTeam.click();
  await expect(page.getByRole('tab', { name: 'Agents' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Chat' }).click();
  await page.locator('.cp-event', { hasText: 'Two listings are live' }).click({ button: 'right' });
  await expect(page.getByRole('menu', { name: 'Commander' }).getByRole('menuitem')).toHaveText(['Copy text', 'Show details', 'Answer it']);
  expect(state.mutations).toEqual([]);
});

test('a very wide window is filled: the chat has company, and the team is joined by its lines', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 2940, height: 1397 });
  await workspace(page);
  await page.goto('/demiurge/storefront');
  await page.getByRole('tab', { name: 'Chat' }).click();
  await expect(page.getByRole('complementary', { name: 'Beside the chat' })).toContainText('Team');
  const box = (await page.getByRole('textbox', { name: 'Message the Commander' }).boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(1397);
  expect(box.y + box.height).toBeGreaterThan(1397 - 90);
  await page.screenshot({ path: testInfo.outputPath('chat-wide.png') });
  await page.getByRole('tab', { name: 'Agents' }).click();
  const line = page.locator('.dteam__lines path').first();
  await expect(line).toBeAttached();
  // The line starts under the Commander, wherever the window's scale puts it.
  const off = await page.evaluate(() => {
    const l = document.querySelector('.dteam__lines path')!.getBoundingClientRect(), c = document.querySelector('.ap-item .dface')!.getBoundingClientRect(), mid = c.x + c.width / 2;
    return mid >= l.left - 4 && mid <= l.right + 4;
  });
  expect(off).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('team-wide.png') });
  for (const tab of ['Overview', 'Plan', 'Timeline', 'Files', 'Results', 'Settings']) {
    await page.getByRole('tab', { name: tab }).click();
    await page.waitForTimeout(250);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), tab).toBeLessThanOrEqual(0);
  }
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
  await page.getByRole('button', { name: 'Exact settings' }).click();
  const spec = page.getByLabel('Source spec');
  await spec.fill('{"intervalSeconds": 60');
  await expect(page.getByText('not valid JSON')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create trigger' })).toBeDisabled();
  await spec.fill('{"intervalSeconds": 60}');
  await expect(page.getByLabel('Every how many minutes')).toHaveValue('1');
  await page.getByRole('button', { name: 'Create trigger' }).click();
  await expect.poll(() => state.mutations.find(m => m.path === '/demiurge/hooks/create')?.body).toEqual({
    stewardID: 'storefront', sourceKind: 'timer', recognitionCriterion: '', sourceSpecJson: '{"intervalSeconds":60}',
  });
});

test('a wake trigger reads as a sentence and is deleted only after a second click', async ({ page }) => {
  const agentID = '3f2a9c1b7d4e4f0aa1b2c3d4e5f60718';
  const state = await workspace(page, path => path === '/demiurge/hooks' ? [
    { hookID: 'h1', sourceKind: 'timer', sourceSpecJson: '{"intervalSeconds":7200}', recognitionCriterion: '', enabled: true, armState: 'Armed', armDetail: '', destinationAgentID: 'commander' },
    { hookID: 'h2', sourceKind: 'email', sourceSpecJson: '{"to":"orders@klive.dev","subjectContains":"quote"}', recognitionCriterion: 'a supplier replied with a price', enabled: true, armState: 'Armed', armDetail: '', destinationAgentID: agentID },
  ] : undefined);
  await page.goto('/demiurge/storefront?tab=settings');
  const mail = page.getByRole('listitem').filter({ hasText: 'When mail arrives at orders@klive.dev with “quote” in the subject' });
  await expect(page.getByText('Every 2 hours')).toBeVisible();
  await expect(mail).toContainText('only if: a supplier replied with a price');
  await expect(mail).not.toContainText(agentID.slice(0, 8));

  await mail.click({ button: 'right' });
  await page.getByTestId('menu').getByRole('menuitem', { name: 'Delete' }).click();
  expect(state.mutations).toEqual([]);
  const sent = page.waitForRequest(r => r.url().includes('/demiurge/hooks/delete') && r.url().includes('hookID=h2'));
  await mail.getByRole('button', { name: 'Delete', exact: true }).click();
  await sent;
});

const files = [
  { fileID: 'f1', stewardID: 'storefront', path: 'outputs', kind: 'Directory', size: 0, mimeType: '', important: false, origin: 'AgentTool', createdBy: { type: 'Agent', id: 'w1-3f2a9c1b', displayName: 'Designer' }, modifiedUtc: iso(3_600_000) },
  { fileID: 'f2', stewardID: 'storefront', path: 'mug.png', kind: 'File', size: 48_000, mimeType: 'image/png', important: false, origin: 'AgentTool', createdBy: { type: 'Agent', id: 'w1-3f2a9c1b', displayName: 'Designer' }, modifiedUtc: iso(7_200_000) },
  { fileID: 'f3', stewardID: 'storefront', path: 'prices.csv', kind: 'File', size: 2_100, mimeType: 'text/csv', description: 'Competitor prices', important: true, origin: 'UserUpload', createdBy: { type: 'User', id: 'u-77', displayName: 'Klives' }, modifiedUtc: iso(86_400_000) },
];

test('files show as pictures or as a list, and right-click offers what the buttons do', async ({ page }) => {
  const state = await workspace(page, path => path === '/demiurge/files/list' ? { entries: files, total: 3, limit: 100 } : undefined);
  await page.goto('/demiurge/storefront?tab=files');
  await expect(page.getByRole('list', { name: 'Folders' }).getByRole('button', { name: /outputs/ })).toBeVisible();
  const mug = page.getByRole('list', { name: 'Files', exact: true }).getByRole('button', { name: /mug\.png/ });
  await expect(mug).toContainText('Designer · 2h ago');
  await expect(page.locator('.dmx-fs')).not.toContainText('3f2a9c1b');

  const menu = page.getByTestId('menu');
  await mug.click({ button: 'right' });
  await expect(menu.getByRole('menuitem')).toHaveText(['Open picture', 'Save picture', 'Copy picture', 'Notes for the agents', 'Mark as important', 'Move or rename', 'Make a copy', 'Copy its location', 'Delete']);
  await menu.getByRole('menuitem', { name: 'Delete' }).click();
  expect(state.mutations).toEqual([]);
  const confirm = page.getByRole('dialog', { name: 'Delete mug.png?' });
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect.poll(() => state.mutations).toEqual([{ path: '/demiurge/files/delete', body: { stewardID: 'storefront', path: 'mug.png', recursive: false } }]);

  await page.getByRole('group', { name: 'Files view' }).getByRole('button', { name: 'List' }).click();
  const row = page.getByRole('row', { name: /prices\.csv/ });
  await expect(row).toContainText('Competitor prices');
  await row.click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'No longer important' }).click();
  await expect.poll(() => state.mutations.at(-1)).toEqual({ path: '/demiurge/files/metadata', body: { stewardID: 'storefront', path: 'prices.csv', description: 'Competitor prices', important: false } });
});

test('a finished Steward offers no change to its files', async ({ page }) => {
  await workspace(page, path => path === '/demiurge/files/list' ? { entries: files, total: 3, limit: 100 }
    : path === '/demiurge/get' ? { stewardID: 'storefront', name: 'Etsy storefront', goal: 'x', status: 'Completed', createdAt: iso(5 * 86_400_000), tokenBudgetUsd: 50, moneyBudgetUsd: 20, moneyAutonomousThresholdUsd: 5, subAgentCap: 4 } : undefined);
  await page.goto('/demiurge/storefront?tab=files');
  await page.getByRole('button', { name: /prices\.csv/ }).click({ button: 'right' });
  await expect(page.getByTestId('menu').getByRole('menuitem')).toHaveText(['Open details', 'Download', 'Copy its location']);
  await expect(page.getByRole('button', { name: 'Upload' })).toHaveCount(0);
});

test('a result opens its chart, and right-click deletes it only after a second click', async ({ page }) => {
  const state = await workspace(page);
  await page.goto('/demiurge/storefront?tab=observables');
  const revenue = page.locator('.dmx-ob__tile').filter({ hasText: 'Revenue this week' });
  await expect(revenue).toContainText('$120.00');
  await revenue.click();
  const detail = page.getByRole('region', { name: 'Revenue this week in detail' });
  await expect(detail.locator('canvas')).toBeVisible();
  await revenue.click({ button: 'right' });
  await page.getByTestId('menu').getByRole('menuitem', { name: 'Delete' }).click();
  expect(state.mutations).toEqual([]);
  await expect(detail).toContainText('Delete it and its history?');
  await detail.getByRole('button', { name: 'Delete' }).click();
  await expect.poll(() => state.mutations).toEqual([{ path: '/demiurge/observables/delete', body: { stewardID: 'storefront', name: 'Revenue this week' } }]);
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

test('the context limit is set in tokens, and says when the model holds less', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const state = await workspace(page);
  await page.goto('/demiurge/storefront?tab=settings');
  await expect(page.getByLabel('Send email')).toBeVisible();
  await expect(page.getByLabel('Context limit')).toHaveCount(0); // a server that does not send it

  Object.assign(state.settings, { workSliceTokenBudget: 1_000_000, contextLimitCeiling: 208_000 });
  await page.reload();
  const limit = page.getByLabel('Context limit');
  await expect(limit).toHaveValue('1000000');
  await expect(page.getByTestId('context-ceiling')).toContainText('208,000');
  await page.screenshot({ path: testInfo.outputPath('context-limit.png'), fullPage: true });

  await limit.fill('5');
  await expect(page.getByRole('alert')).toContainText('from 16,000 to 2,000,000');
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await limit.fill('150000');
  await expect(page.getByTestId('context-ceiling')).toHaveCount(0);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => state.mutations.find(m => m.path === '/demiurge/settings/update')?.body).toEqual({ stewardID: 'storefront', workSliceTokenBudget: 150000 });
});

test('settings pick no model: they lead to the routing in KliveLLM', async ({ page }) => {
  const state = await workspace(page);
  // A server from before the change still sends its lists. They are not shown and never sent back.
  Object.assign(state.settings, { commanderRoutes: ['Qwen3.8'], tierTextRoutes: [], routeParameters: { commander: { temperature: 0.4 } } });
  await page.goto('/demiurge/storefront?tab=settings');
  const models = page.getByRole('region', { name: 'Models' });
  await expect(models).toContainText('the router and model set for Demiurge in KliveLLM');
  await expect(models.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByText('Qwen3.8')).toHaveCount(0);
  await page.getByLabel('Send email').uncheck();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => state.mutations.find(m => m.path === '/demiurge/settings/update')?.body).toEqual({ stewardID: 'storefront', allowOutboundEmail: false });
  await models.getByRole('link', { name: 'Open KliveLLM routing' }).click();
  await expect(page).toHaveURL(/\/klivellm\?tab=routing/);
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
  await expect(summary).toContainText(/1\s*of 3/);
  await expect(page.getByTestId('computers-verdict')).toContainText('1 computer needs attention');
  await expect(page.locator('[data-container-id]')).toHaveCount(3);
  await page.screenshot({ path: testInfo.outputPath('computers-fleet.png'), fullPage: true });

  await page.getByRole('group', { name: 'Filter computers' }).getByRole('button', { name: /Need a look/ }).click();
  await expect(page.locator('[data-container-id]')).toHaveCount(1);
  await expect(page.locator('[data-container-id="c-writer-0003"]')).toContainText('Not answering');

  await page.getByRole('group', { name: 'Filter computers' }).getByRole('button', { name: /All/ }).click();
  // Names, not ids: whose computer it is, and whose Steward.
  await expect(page.locator('[data-container-id="c-scraper-0002"]')).toContainText('Scraper');
  await expect(page.locator('[data-container-id="c-scraper-0002"]')).toContainText('Etsy storefront');
  expect(await page.locator('.dmx-main').innerText()).not.toMatch(/c-commander|c-scraper|\bw1\b|\bw7\b/);
  await page.locator('[data-container-id="c-commander-0001"]').click({ button: 'right' });
  await expect(page.getByTestId('menu').getByRole('menuitem', { name: 'Open Etsy storefront' })).toHaveAttribute('href', '/demiurge/storefront');
  await page.getByTestId('menu').getByRole('menuitem', { name: 'Restart desktop' }).click();
  await expect.poll(() => state.mutations.find(m => m.path === '/demiurge/computers/repair')?.body)
    .toEqual({ containerID: 'c-commander-0001', action: 'restart-components' });
  await expect(page.getByText('Desktop components restarted; the browser kept running.')).toBeVisible();

  await page.locator('[data-container-id="c-commander-0001"]').getByRole('button', { name: 'Look inside Commander' }).click();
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

  // A site opens as the way through it; an agent's signature reads as its Steward's name.
  const etsy = page.locator('.pb-item', { hasText: 'etsy.com' }), menu = page.getByTestId('menu');
  await expect(etsy).toContainText('by Etsy storefront');
  await expect(etsy).toContainText('1 thing to avoid');
  await etsy.click();
  await expect(page.getByRole('dialog', { name: 'etsy.com playbook' })).toContainText('Add a listing');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByLabel('Summary', { exact: true })).toHaveValue('Listing products and replying to buyers.');
  await page.keyboard.press('Escape');
  await etsy.click({ button: 'right' });
  for (const name of ['Open', 'Edit', 'Go to etsy.com', 'Copy the steps', 'Delete…']) await expect(menu.getByRole('menuitem', { name, exact: true })).toBeEnabled();
  await menu.getByRole('menuitem', { name: 'Mark as working' }).click();
  await expect.poll(() => state.mutations.filter(m => m.path === '/demiurge/playbooks/save').at(-1)?.body).toEqual({ domain: 'etsy.com', verified: true });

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
  await expect(schedule).toContainText('Waiting its turn');
  await expect(schedule.locator('li').first()).toHaveAttribute('title', /waiting for LLM capacity/);
  await expect(schedule).toContainText('scraper');
  await expect(schedule).toContainText(/Resting, back in 1[12]m/);
  await expect(page.getByText('The models are busy: 3 of 3 in use, 4 waiting.')).toBeVisible();

  await page.getByRole('tab', { name: 'Chat' }).click();
  const status = page.locator('.cp-status');
  await expect(status).toContainText('Waiting its turn');
  await expect(status).toContainText('starts by itself the moment a slot frees');
  await expect(page.locator('.cp-type', { hasText: 'instant reply' })).toBeVisible();
});

test('timeline lanes are thin quiet lines, not bands', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await workspace(page);
  await page.goto('/demiurge/storefront?tab=timeline');
  const lane = page.locator('line.lane-line.lane-commander').first();
  await expect(lane).toBeAttached();
  // Every lane is one hairline on the page itself. They were once filled bands, which a colour mapping had
  // turned into pale stripes across the timeline.
  expect(await lane.evaluate(el => getComputedStyle(el).stroke)).toBe('rgba(168, 176, 214, 0.2)');
  await expect(page.locator('rect.lane-bg')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('timeline.png'), fullPage: true });
});

// ── what the page asks for, and when ──

async function hide(page: Page, hidden: boolean) {
  await page.evaluate(value => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (value ? 'hidden' : 'visible') });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}
/** The paths asked for, oldest first, without the /demiurge/ in front. */
function watchReads(page: Page) {
  const reads: string[] = [];
  page.on('request', r => { const url = new URL(r.url()); if (r.method() === 'GET' && url.hostname === 'klive.dev' && url.pathname.startsWith('/demiurge/')) reads.push(url.pathname.slice('/demiurge/'.length)); });
  return reads;
}
/** The three sockets of the Steward page; `push` sends an event to all of them, as the server does. */
async function stewardSockets(page: Page) {
  const open: ((frame: any) => void)[] = [];
  let sequence = 100;
  await page.routeWebSocket(/^wss:\/\/klive\.dev\/demiurge\/events\/stream/, ws => {
    if (new URL(ws.url()).searchParams.get('stewardID')) open.push(frame => ws.send(JSON.stringify(frame)));
  });
  const push = (type: string, over: any = {}) => {
    const event = { sequence: ++sequence, eventID: `n${sequence}`, type, author: 'system', agentID: 'w1', text: '', timestamp: new Date().toISOString(), ...over };
    open.forEach(send => send({ kind: 'event', event }));
  };
  return { open, push };
}
const CORE = ['agents', 'digest', 'get', 'ledger'], ALL = ['activity', 'agents', 'councils', 'digest', 'get', 'grandplan', 'ledger', 'observables'];
const of = (reads: string[], names: string[]) => reads.filter(r => names.includes(r)).sort();

/** Opens the page and waits until its own first reads are over. */
async function settled(page: Page, reads: string[], open: unknown[]) {
  await page.goto('/demiurge/storefront');
  await expect(page.locator('.po-messages')).toContainText('Not yet', { timeout: 30_000 });
  await expect.poll(() => open.length).toBe(3);
  await expect.poll(async () => { const before = reads.length; await page.waitForTimeout(700); return reads.length - before; }).toBe(0);
  reads.length = 0;
}

test('events behind a hidden tab are read once, on return, after the approvals', async ({ page }) => {
  await workspace(page);
  const { open, push } = await stewardSockets(page), reads = watchReads(page);
  await settled(page, reads, open);

  push('tool-call', { toolName: 'browser_click' }); // its second of waiting ends behind the hidden tab
  await hide(page, true);
  for (let i = 0; i < 4; i++) { push('tool-call', { toolName: 'browser_click' }); push('wake-completed'); await page.waitForTimeout(700); }
  expect(reads).toEqual([]);

  // An approval is still read while nobody looks, so its card is there at once.
  push('approval-requested', { agentID: 'commander' });
  await expect.poll(() => of(reads, ['gates'])).toHaveLength(2);
  expect(reads).toEqual(['gates', 'gates']);

  reads.length = 0;
  await hide(page, false);
  await expect.poll(() => reads.filter(r => r === 'grandplan').length).toBe(1);
  await page.waitForTimeout(1500);
  expect(of(reads, ALL.filter(r => r !== 'activity'))).toEqual(ALL.filter(r => r !== 'activity'));
  expect(reads.lastIndexOf('gates')).toBeLessThan(reads.indexOf('get'));
  expect(reads.lastIndexOf('gates')).toBeLessThan(reads.indexOf('schedule'));
});

test('an event reads what it can have changed, and nothing else', async ({ page }) => {
  await workspace(page);
  const { open, push } = await stewardSockets(page), reads = watchReads(page);
  await settled(page, reads, open);
  const cases: [string, any, string[]][] = [
    ['tool-call', { toolName: 'browser_click' }, []],
    ['tool-result', { toolName: 'convene_council' }, ['councils']],
    ['observable-changed', {}, ['observables']],
    ['council-verdict', {}, ['councils']],
    ['grand-plan-progress', {}, ['grandplan']],
    ['agent-handover', {}, ['grandplan']],
    ['approval-resolved', {}, ['grandplan']],
    ['wake-completed', {}, ['activity', 'councils', 'grandplan', 'observables']],
  ];
  for (const [type, over, more] of cases) {
    reads.length = 0;
    push(type, over);
    await expect.poll(() => of(reads, ['get']).length, { message: type }).toBe(1);
    await page.waitForTimeout(400);
    expect(of(reads, ALL), type).toEqual([...CORE, ...more].sort()); // a turn that ended: who is working, should the socket have lost that
  }
  // Two in the same second are one refresh with what both need.
  reads.length = 0;
  push('observable-changed'); push('council-statement');
  await expect.poll(() => of(reads, ['get']).length).toBe(1);
  await page.waitForTimeout(400);
  expect(of(reads, ALL)).toEqual([...CORE, 'councils', 'observables'].sort());
});

test('nothing is polled in a hidden tab, and the return to it reads everything once', async ({ page }) => {
  await page.clock.install({ time: Date.now() });
  await workspace(page);
  const { open } = await stewardSockets(page), reads = watchReads(page);
  await page.goto('/demiurge/storefront');
  await expect(page.locator('.po-messages')).toContainText('Not yet', { timeout: 30_000 });
  await expect.poll(() => open.length).toBe(3);
  await page.clock.runFor(6_000);
  await page.waitForTimeout(500);
  await hide(page, true);
  reads.length = 0;
  await page.clock.runFor(65_000);
  await page.waitForTimeout(300);
  expect(reads).toEqual([]);

  await hide(page, false);
  await page.clock.runFor(50);
  // The overview and the chat each have their own approvals and schedule.
  await expect.poll(() => of(reads, ['events', 'gates', 'schedule', 'get'])).toEqual(['events', 'gates', 'gates', 'get', 'schedule', 'schedule']);
  expect(reads.lastIndexOf('gates')).toBeLessThan(reads.indexOf('events'));
  // Visible, they go on as before.
  reads.length = 0;
  await page.clock.runFor(31_000);
  await expect.poll(() => of(reads, ['events']).length).toBe(1);
  expect(of(reads, ['schedule']).length).toBeGreaterThanOrEqual(2);
});

test('leaving before the chat has its events starts nothing behind the next page', async ({ page }) => {
  await workspace(page);
  let release = () => {}, asked = false;
  const held = new Promise<void>(r => { release = r; });
  await page.route('https://klive.dev/demiurge/events?**', async route => { asked = true; await held; await route.fallback(); });
  const { open } = await stewardSockets(page);
  await page.goto('/demiurge/storefront');
  await expect.poll(() => asked, { timeout: 30_000 }).toBe(true);
  await expect.poll(() => open.length).toBe(2); // the page's and the overview's; the chat waits for its events
  await page.evaluate(() => (document.querySelector('#__nuxt') as any).__vue_app__.$nuxt.$router.push('/demiurge/playbooks'));
  await expect(page.getByText('Listing products and replying to buyers.')).toBeVisible({ timeout: 30_000 });
  release();
  await page.waitForTimeout(1500);
  expect(open.length).toBe(2);
});

test('the figures are asked for together with the record', async ({ page }) => {
  await workspace(page);
  const reads = watchReads(page);
  let release = () => {};
  const held = new Promise<void>(r => { release = r; });
  await page.route('https://klive.dev/demiurge/get?**', async route => { await held; await route.fallback(); });
  await page.goto('/demiurge/storefront');
  // A browser has six connections to one server, so the last of them may still wait for the record's.
  await expect.poll(() => of(reads, ['digest', 'ledger', 'agents', 'get']), { timeout: 30_000 }).toEqual(CORE);
  expect(of(reads, ALL)).toEqual(ALL);
  expect(reads.filter(r => ALL.includes(r))[0]).toBe('get');
  release();
  await expect(page.getByRole('region', { name: 'Steward at a glance' })).toContainText('$12.50');
  await page.waitForTimeout(500);
  expect(of(reads, ['digest', 'ledger', 'agents', 'observables', 'councils', 'grandplan', 'get'])).toEqual(ALL.filter(r => r !== 'activity'));
});

test('a server that is starting is asked for the record alone, and then for the rest', async ({ page }) => {
  let starting = 3;
  await workspace(page, path => {
    if (path === '/demiurge/get' && starting > 0) { starting--; return { __status: 503, __body: { ready: false, stage: 'Opening Steward history' } }; }
    return starting > 0 ? { __status: 503, __body: { ready: false } } : undefined;
  });
  const reads = watchReads(page);
  await page.goto('/demiurge/storefront');
  await expect(page.getByText('Opening Steward history…')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('region', { name: 'Steward at a glance' })).toContainText('$12.50');
  await page.waitForTimeout(500);
  expect(of(reads, ['get'])).toHaveLength(4);
  for (const name of ['digest', 'ledger', 'agents', 'observables', 'councils', 'grandplan']) expect(of(reads, [name]), name).toHaveLength(2);
});

test('a figure that failed next to the record is asked for once more', async ({ page }) => {
  let failed = 0;
  await workspace(page, path => path === '/demiurge/ledger' && !failed++ ? { __status: 503, __body: {} } : undefined);
  await page.goto('/demiurge/storefront');
  await expect(page.getByRole('region', { name: 'Steward at a glance' })).toContainText('$12.50', { timeout: 30_000 });
});

test('Chart.js waits until the browser is idle, and the Results tab has it by then', async ({ page }) => {
  await page.addInitScript(() => { const waiting: (() => void)[] = []; (window as any).__idle = waiting; window.requestIdleCallback = (fn: any) => waiting.push(fn); });
  await workspace(page);
  const chart: string[] = [];
  page.on('request', r => { if (/chart[._]+js/i.test(r.url())) chart.push(r.url()); });
  await page.goto('/demiurge/storefront');
  await expect(page.locator('.po-obs')).toContainText('Revenue this week', { timeout: 30_000 });
  await page.waitForTimeout(1000);
  expect(chart).toEqual([]);
  await page.evaluate(() => (window as any).__idle.splice(0).forEach((fn: any) => fn({ didTimeout: false, timeRemaining: () => 50 })));
  await expect.poll(() => chart.length).toBeGreaterThan(0);
  await page.getByRole('tab', { name: 'Results' }).click();
  await expect(page.locator('.dmx-ws-main').getByText('Revenue this week').first()).toBeVisible();
});

// ── live screens ──
/** Counts the open screen streams by frame rate; each sends one picture when it opens. */
async function screens(page: Page) {
  const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const open = new Set<any>();
  let started = 0;
  await page.routeWebSocket(/^wss:\/\/klive\.dev\/demiurge\/containers\/screen\/stream/, ws => {
    started++; open.add(ws); ws.onClose(() => open.delete(ws));
    ws.send(PIXEL);
  });
  return { open, started: () => started };
}

test('a live screen rests while nobody can see it, keeps its picture, and is back at once', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await workspace(page);
  const { open, started } = await screens(page);
  await page.goto('/demiurge/storefront');
  // A computer that sleeps shows its last picture too: one stream that ends with it.
  const picture = page.locator('.dmpc__watch .live-desktop img');
  await expect(picture).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => [open.size, started()]).toEqual([1, 2]);

  // A quick look at another tab changes nothing.
  await hide(page, true);
  await page.waitForTimeout(1500);
  await hide(page, false);
  await page.waitForTimeout(5500);
  expect([open.size, started()]).toEqual([1, 2]);

  await hide(page, true);
  await expect.poll(() => open.size, { timeout: 8_000 }).toBe(0);
  await page.waitForTimeout(2500); // a stream that broke would be tried again by now
  expect([open.size, started()]).toEqual([0, 2]);
  await expect(picture).toBeVisible();
  await hide(page, false);
  await expect.poll(() => open.size, { timeout: 1_500 }).toBe(1);

  // Scrolled well out of the window, and back.
  await page.evaluate(() => { document.querySelector<HTMLElement>('.dmx-ws-main')!.style.paddingBottom = '3000px'; window.scrollTo(0, 2800); });
  await expect.poll(() => open.size, { timeout: 8_000 }).toBe(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(() => open.size, { timeout: 1_500 }).toBe(1);
});

test('somebody who controls a computer keeps it when the tab is hidden', async ({ page }) => {
  await workspace(page);
  const { open, started } = await screens(page);
  await page.goto('/demiurge/storefront?tab=computers');
  await page.getByRole('button', { name: 'Take control of' }).first().click({ timeout: 30_000 });
  await expect(page.getByRole('dialog', { name: /^Control / })).toBeVisible();
  // The small pictures behind it rest, so that this one has the connection to itself.
  await expect.poll(() => [open.size, started() > 1]).toEqual([1, true]);
  const mine = [...open].at(-1), before = started();
  await hide(page, true);
  await page.waitForTimeout(8000); // small pictures rest after five seconds
  expect([...open]).toEqual([mine]);
  expect(started()).toBe(before);
});

test('the chat behind another tab loads no pictures, and an open one only those near', async ({ page }) => {
  const shots = Array.from({ length: 50 }, (_, i) => ({ sequence: i + 1, eventID: `s${i}`, type: 'commander-message', author: 'commander', agentID: 'commander', text: `Picture ${i}`, artifactIDs: [`shot-${i}`], timestamp: iso((60 - i) * 60_000) }));
  await workspace(page, path => path === '/demiurge/events' ? { events: shots, lastSequence: 50 } : undefined);
  const asked: string[] = [];
  await page.route('https://klive.dev/demiurge/artifacts/get?**', route => {
    asked.push(new URL(route.request().url()).searchParams.get('artifactID')!);
    return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#456"/></svg>' });
  });
  await page.goto('/demiurge/storefront');
  await expect(page.locator('.po-messages')).toContainText('Picture 49', { timeout: 30_000 });
  await page.waitForTimeout(1000);
  expect(asked).toEqual([]);

  await page.getByRole('tab', { name: 'Chat' }).click();
  await expect(page.getByText('Picture 49', { exact: true })).toBeVisible();
  await expect.poll(() => asked).toContain('shot-49');
  await page.waitForTimeout(700);
  expect(asked.length).toBeLessThan(12);
  expect(asked).not.toContain('shot-0');
  await page.locator('.cp-events').evaluate(el => { el.scrollTop = 0; });
  await expect.poll(() => asked).toContain('shot-0');
  await expect(page.locator('.cp-events .art-img').first()).toBeVisible();
  expect(new Set(asked).size).toBe(asked.length);
});

for (const [step, delay, anchors] of [[500, 400, true], [400, 150, true], [120, 150, true], [120, 150, false]] as const) {
  test(`scrolling up ${step}px at a time past pictures no longer kept moves nothing under the reader${anchors ? '' : ', nor in Safari, which does not hold the text in its place'}`, async ({ page }) => {
    if (!anchors) await page.addInitScript(() => {
      const supports = CSS.supports.bind(CSS) as (...a: string[]) => boolean;
      CSS.supports = ((...a: string[]) => a[0] !== 'overflow-anchor' && supports(...a)) as typeof CSS.supports;
    });
    const shots = Array.from({ length: 80 }, (_, i) => ({ sequence: i + 1, eventID: `s${i}`, type: 'commander-message', author: 'commander', agentID: 'commander', text: `Picture ${i}`, artifactIDs: [`shot-${i}`], timestamp: iso((90 - i) * 60_000) }));
    await workspace(page, path => path === '/demiurge/events' ? { events: shots, lastSequence: 80 } : undefined);
    await page.route('https://klive.dev/demiurge/artifacts/get?**', async route => {
      await new Promise(done => setTimeout(done, delay));
      await route.fulfill({ status: 410, contentType: 'application/json', body: JSON.stringify({ description: 'The shop page with ten mugs.' }) }).catch(() => {});
    });
    await page.goto('/demiurge/storefront?tab=conversation');
    await expect(page.getByText('Picture 79', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.cp-events .art-note').last()).toBeVisible();
    await page.waitForTimeout(delay + 500);
    const rows = () => page.locator('.cp-events').evaluate(el => {
      const box = el.getBoundingClientRect();
      return Object.fromEntries([...el.querySelectorAll('.cp-event')].map(row => [row.querySelector('.cp-text')!.textContent!.trim(), row.getBoundingClientRect()] as const)
        .filter(([, r]) => r.bottom > box.top && r.top < box.bottom).map(([text, r]) => [text, r.top]));
    });
    if (!anchors) await page.addStyleTag({ content: '* { overflow-anchor: none !important; }' });
    await page.locator('.cp-events').hover();
    let compared = 0;
    for (let i = 0; i < 8; i++) {
      await page.mouse.wheel(0, -step);
      await page.waitForTimeout(80); // the wheel has landed, the answers have not
      const before = await rows();
      await page.waitForTimeout(delay + 350);
      const after = await rows();
      for (const text of Object.keys(before)) if (text in after) { compared++; expect(Math.abs(after[text] - before[text]), `${text}, step ${i}`).toBeLessThan(3); }
    }
    expect(compared).toBeGreaterThan(8);
    expect(await page.locator('.cp-events').evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeGreaterThan(120); // not taken back to the newest one
    // Out of sight a row takes only the line it needs again.
    await expect.poll(() => page.getByText('Picture 79', { exact: true }).evaluate(el => el.closest('.cp-event')!.getBoundingClientRect().height)).toBeLessThan(140);
  });
}

test('a chart tab whose code did not arrive offers a reload, which opens that tab', async ({ page }) => {
  await workspace(page);
  let cut = true, asked = 0;
  await page.route(/\/_nuxt\/.*ObservablesPanel\.vue/, route => { asked++; return cut ? route.abort() : route.continue(); });
  await page.goto('/demiurge/storefront');
  await expect(page.locator('.po-obs')).toContainText('Revenue this week', { timeout: 30_000 });
  await expect.poll(() => asked, { timeout: 15_000 }).toBeGreaterThan(0);
  cut = false;
  await page.getByRole('tab', { name: 'Results' }).click();
  await expect(page.getByRole('alert')).toContainText('This tab could not be loaded.');
  await page.getByRole('button', { name: 'Reload the page' }).click();
  await expect(page.locator('.dmx-ws-main').getByText('Revenue this week').first()).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(/tab=observables/);
  await expect(page.getByRole('tab', { name: 'Results' })).toHaveAttribute('aria-selected', 'true');
});

test('events the server had to drop are made good at once', async ({ page }) => {
  await workspace(page);
  const { open } = await stewardSockets(page), reads = watchReads(page);
  await settled(page, reads, open);
  open.forEach(send => send({ kind: 'resync', reason: 'client-fell-behind' }));
  await expect.poll(() => ALL.every(name => reads.includes(name)), { timeout: 5_000 }).toBe(true);
});
