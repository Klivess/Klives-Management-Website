import { expect, test, type Page } from '@playwright/test';
import { dashboardTestOrigin, installDashboardApiMock } from './fixtures/dashboard-api';
import type { OverviewSnapshot, OverviewSteward } from '../../composables/useDemiurgeOverview';

const names = ['Instagram audience growth', 'AI freelance services', 'Digital products on Gumroad', 'Hackforums research', 'Omnipotent testing', 'TikTok publishing', 'Market research lab', 'Client delivery pipeline', 'Product launch'];
function fixture(count = 9): OverviewSnapshot {
  const now = new Date();
  const series = Array.from({ length: 24 }, (_, i) => ({ date: new Date(+now - (23-i)*3600000).toISOString(), spendUsd: +(0.4 + (i%7)*0.15).toFixed(2), moneySpendUsd: i === 16 ? 2 : 0, completedSteps: i%3 === 0 ? 1 : 0, completed: i%4, failed: i === 12 ? 1 : 0, deferred: i%5 === 0 ? 1 : 0, cancelled: i === 7 ? 1 : 0 }));
  const stewards: OverviewSteward[] = Array.from({ length: count }, (_, i) => ({
    stewardID: `steward-${i}`, name: names[i] ?? `Operation ${i}`, status: i === 2 ? 'Blocked' : i === 4 ? 'Planning' : i === 6 ? 'Paused' : 'Active', halted: i === 6,
    executionDisposition: i === 2 ? 'Waiting' : 'Running', executionHealth: 'Healthy', blocker: i === 2 ? 'Payment account needs verification' : null,
    nextRetryAt: null, pendingApprovals: i === 1 ? 2 : 0,
    currentWork: ['Publishing the next audience-tested reel', 'Preparing a client delivery proposal', 'Waiting for account verification', 'Comparing feasible revenue opportunities'][i%4],
    currentWorkSource: 'Active step', currentWorkAt: new Date(+now - i * 3_600_000).toISOString(), workingAgents: i%3 === 0 ? 0 : 2, activityPhase: 'tool', subAgentCap: 5,
    tokenSpendUsd: 25+i*9, tokenBudgetUsd: i === 0 ? 999999 : 100, moneySpendUsd: 0, moneyBudgetUsd: 10, rangeSpendUsd: +(2.7+i*1.3).toFixed(2), rangeMoneySpendUsd: i%2,
    completedSteps: i%6, historicalAt: now.toISOString(), series,
    result: { observableID: `metric-${i}`, name: ['Audience reached', 'Revenue earned', 'Products published', 'Opportunities qualified'][i%4],
      selection: 'commander', direction: 'higher', rationale: 'Measures a concrete outcome tied to the Steward goal.', value: i%4 === 1 ? 120+i : 450+i*80,
      format: i%4 === 1 ? 'Currency' : 'Count', unit: null, delta: 24+i, observedAt: now.toISOString(), stale: i === 3, validity: i === 4 ? 'Unknown' : 'Valid', source: 'Agent',
      evidenceEventSequence: 123, evidenceArtifactIDs: ['result-report'], history: series.map((p,j) => ({ timestamp:p.date, value:200+j*10+i })) },
    resultOptions: [{ observableID: `metric-${i}`, name: 'Primary outcome' }, { observableID: `alternative-${i}`, name: 'Alternative outcome' }],
  }));
  if (count) stewards.push({ ...stewards[0], stewardID:'archived-steward', name:'Shelved experiment', status:'Archived', halted:false, workingAgents:0, series:[] });
  return { liveAt:now.toISOString(), historicalAt:now.toISOString(), range:{ key:'24h', fromUtc:new Date(+now-86400000).toISOString(), toUtc:now.toISOString(), label:'Last 24 hours', bucket:'hour' }, scope:'All unshelved Stewards', workingStewards:stewards.filter(p => p.workingAgents).length, completedSteps:stewards.filter(p=>p.status!=='Archived').reduce((n,p)=>n+p.completedSteps,0), modelSpendUsd:64.2, externalSpendUsd:12,
    execution:{ productiveRate:76, coveragePct:92, observedWakes:92, outcomes:100 }, series:count?series:[], stewards,
    attention: count ? [{ stewardID:'steward-1', name:names[1], kind:'approval', label:'2 approval(s) pending' },{ stewardID:'steward-2', name:names[2], kind:'blocked', label:'Payment account needs verification' }] : [] };
}

type CacheHaltFixture = { engaged: boolean; engagedAt: string | null; reason: string; haltedStewardIDs: string[] };
async function setup(page: Page, count = 9, options: { startupResponses?: number; cacheHalt?: CacheHaltFixture; slowFleet?: boolean; holdList?: Promise<void> } = {}) {
  await installDashboardApiMock(page, 'Klives');
  await page.context().addCookies([{ name:'password', value:'e2e-klives', url:dashboardTestOrigin }]);
  const gateAge = new Date(Date.now() - 23 * 86_400_000).toISOString();
  const state = { snapshot:fixture(count), startupResponses:options.startupResponses ?? 0, mutations:[] as { path:string; body:any }[],
    cacheHalt: options.cacheHalt ?? { engaged:false, engagedAt:null, reason:'', haltedStewardIDs:[] as string[] },
    gates: [
      { gateID:'gate-old', stewardID:'steward-1', kind:'action', title:'Pick the unblock for the page: drop the seed, or authorize a new account', description:'The account has been frozen for six weeks. Two options were checked live; both are described in the plan.', rationale:'Unblocks the goal.', createdAt:gateAge },
      { gateID:'gate-new', stewardID:'steward-1', kind:'budget', title:'Raise the external budget to $25', description:'Ads test.', rationale:'', createdAt:new Date().toISOString() },
    ] };
  await page.routeWebSocket('wss://klive.dev/demiurge/events/stream**', () => {});
  await page.route('https://klive.dev/demiurge/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/demiurge/overview') {
      if (state.startupResponses > 0) {
        state.startupResponses--;
        await route.fulfill({ status:503, headers:{ 'Retry-After':'1' }, contentType:'application/json', body:JSON.stringify({ ready:false, stage:'Opening Steward history and runtime state' }) }); return;
      }
      const snapshot = structuredClone(state.snapshot); snapshot.range.key = url.searchParams.get('range') ?? '24h';
      await route.fulfill({ contentType:'application/json', body:JSON.stringify(snapshot) }); return;
    }
    if (url.pathname === '/demiurge/gates') {
      await route.fulfill({ contentType:'application/json', body:JSON.stringify(state.gates.filter(g => g.stewardID === url.searchParams.get('stewardID'))) }); return;
    }
    if (url.pathname === '/demiurge/cache-health') {
      await route.fulfill({ contentType:'application/json', body:JSON.stringify({ halt:state.cacheHalt, window:{ weightedHitRatePct:78.3, measuredRequests:20 }, settings:{} }) }); return;
    }
    if (url.pathname === '/demiurge/computers/health') {
      await route.fulfill({ contentType:'application/json', body:JSON.stringify({ available:true, daemonProblem:null, restartRequired:false }) }); return;
    }
    if (url.pathname === '/demiurge/list') {
      await options.holdList;
      await route.fulfill({ contentType:'application/json', body:JSON.stringify(state.snapshot.stewards.map(p => ({ stewardID:p.stewardID, name:p.name, status:p.status, halted:p.halted, executionDisposition:p.executionDisposition, pendingApprovals:p.pendingApprovals }))) }); return;
    }
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON() ?? {}; state.mutations.push({ path:url.pathname, body });
      const p = state.snapshot.stewards.find(x => x.stewardID === body.stewardID);
      if (url.pathname === '/demiurge/cache-health/clear') {
        state.cacheHalt = { engaged:false, engagedAt:null, reason:'', haltedStewardIDs:[] };
        if (body.unhalt) state.snapshot.stewards.forEach(x => x.halted = false);
        await route.fulfill({ contentType:'application/json', body:JSON.stringify({ ok:true, pending:false, cleared:true, restored:body.unhalt ? 5 : 0, stewardIDs:[], halt:state.cacheHalt }) }); return;
      }
      if (url.pathname === '/demiurge/halt-all') {
        if (options.slowFleet) { await route.fulfill({ status:202, contentType:'application/json', body:JSON.stringify({ ok:true, pending:true, halted:3, stewardIDs:[], step:'cancel-wake' }) }); return; }
        state.snapshot.stewards.forEach(x => { if (x.status !== 'Archived') { x.halted = true; x.workingAgents = 0; } });
        await route.fulfill({ contentType:'application/json', body:JSON.stringify({ ok:true, pending:false, halted:8, stewardIDs:[] }) }); return;
      }
      if (url.pathname === '/demiurge/gates/resolve') {
        state.gates = state.gates.filter(g => g.gateID !== body.gateID);
        if (p) p.pendingApprovals = state.gates.filter(g => g.stewardID === p.stewardID).length;
        await route.fulfill({ contentType:'application/json', body:JSON.stringify({ ok:true }) }); return;
      }
      if (url.pathname === '/demiurge/result-pin' && p) { p.result.selection = body.observableID ? 'pinned' : 'commander'; p.result.observableID = body.observableID ?? `metric-${p.stewardID.split('-')[1]}`; }
      if (url.pathname === '/demiurge/unarchive' && p) p.status = 'Paused';
      if (url.pathname === '/demiurge/pause' && p) p.status = 'Paused';
      await route.fulfill({ contentType:'application/json', body:JSON.stringify(p ?? { ok:true }) }); return;
    }
    await route.fallback();
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.goto('/demiurge/board', { waitUntil:'domcontentloaded' });
    try { await expect(page.getByTestId('fleet-verdict')).toBeVisible({ timeout:20_000 }); break; }
    catch (e) { if (attempt === 2) throw e; } // the dev server's first compile can leave the page blank
  }
  return state;
}

const rows = (page: Page) => page.getByTestId('steward-board').locator('.dmx-row');

test('the board leads with one verdict, the figures and every live Steward', async ({ page }, testInfo) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width:1600, height:1000 });
  await setup(page);
  await expect(page.getByTestId('fleet-verdict')).toContainText('of 9 Stewards working');
  await expect(page.getByRole('region', { name:'Fleet summary' })).toContainText('$76.20');
  await expect(rows(page)).toHaveCount(9);
  await expect(page.getByRole('region', { name:'Needs you' })).toContainText('waiting 23 days');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  await page.screenshot({ path:testInfo.outputPath('operations.png'), fullPage:true });
  expect(errors).toEqual([]);
});

test('an approval is decided from the board, oldest first, with an optional comment', async ({ page }) => {
  const state = await setup(page);
  const card = page.getByTestId('need-steward-1');
  await expect(card).toContainText('Pick the unblock for the page');
  await expect(card).toContainText('+1 more in the Steward');
  await card.getByRole('button', { name:'Add a comment' }).click();
  await card.getByLabel('Comment for AI freelance services').fill('Go with the new account.');
  await card.getByRole('button', { name:'Approve' }).click();
  await expect.poll(() => state.mutations.find(m => m.path === '/demiurge/gates/resolve')?.body)
    .toEqual({ stewardID:'steward-1', gateID:'gate-old', decision:'Approve', comment:'Go with the new account.' });
  await expect(page.getByTestId('need-steward-1')).toContainText('Raise the external budget');
});

test('a blocked Steward is unblocked from the needs queue', async ({ page }) => {
  const state = await setup(page);
  await page.getByTestId('need-steward-2').getByRole('button', { name:'Unblock' }).click();
  await expect.poll(() => state.mutations.at(-1)).toEqual({ path:'/demiurge/resume', body:{ stewardID:'steward-2' } });
});

test('filters, search and the keyboard narrow and open Stewards', async ({ page }) => {
  await setup(page);
  const show = page.getByRole('group', { name:'Show' });
  await show.getByRole('button', { name:/Needs you/ }).click();
  await expect(rows(page)).toHaveCount(2);
  await show.getByRole('button', { name:/Shelved/ }).click();
  await expect(rows(page)).toHaveCount(1);
  await show.getByRole('button', { name:/^All/ }).click();
  await page.keyboard.press('/');
  await expect(page.getByLabel('Find a Steward')).toBeFocused();
  await page.getByLabel('Find a Steward').fill('gumroad');
  await expect(rows(page)).toHaveCount(1);
  await page.getByLabel('Find a Steward').fill('');
  await page.getByLabel('Find a Steward').blur();
  await page.keyboard.press('ArrowDown');
  const first = await rows(page).first().getAttribute('data-steward-id');
  await expect(rows(page).first()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/demiurge/${first}$`));
});

test('peeking a Steward shows its result and pins another one', async ({ page }) => {
  const state = await setup(page);
  await rows(page).filter({ hasText:'AI freelance services' }).locator('.dmx-row__work').click();
  const sheet = page.getByTestId('steward-sheet');
  await expect(sheet).toContainText('Revenue earned');
  await expect(sheet).toContainText('backed by 1 file');
  await sheet.getByLabel('Primary result').selectOption('alternative-1');
  await sheet.getByLabel('Favourable direction').selectOption('lower');
  await sheet.getByRole('button', { name:'Save selection' }).click();
  await expect.poll(() => state.mutations.at(-1)?.body).toEqual({ stewardID:'steward-1', observableID:'alternative-1', direction:'lower' });
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
});

test('right-click on a Steward in the list offers what can be done to it', async ({ page }) => {
  const state = await setup(page);
  await rows(page).filter({ hasText:'TikTok publishing' }).click({ button:'right' });
  const menu = page.getByRole('menu', { name:'TikTok publishing' });
  await expect(menu.getByRole('menuitem')).toContainText(['Open its story', 'Open its workspace', 'Open in a new tab', 'Message']);
  await menu.getByRole('menuitem', { name:'Pause' }).click();
  await expect.poll(() => state.mutations.at(-1)).toEqual({ path:'/demiurge/pause', body:{ stewardID:'steward-5' } });
});

/** Answers a broadcast as the server does: at once, then one more Steward done at each look, as far as `upTo`. */
async function answerBroadcast(page: Page, end: (i: number) => { state: string; reason?: string }) {
  const seen = { body: null as any, looks: 0, upTo: Infinity, hold: Promise.resolve() as Promise<void>, gone: false };
  const who = names.map((name, i) => ({ stewardID:`steward-${i}`, name }));
  const progress = () => {
    const done = Math.max(0, Math.min(who.length, seen.upTo, seen.looks - 1));
    const recipients = who.map((w, i) => ({ ...w, reason: null as string | null, ms: null, ...(i < done ? end(i) : { state: seen.looks && i < done + 3 ? 'Sending' : 'Waiting' }) }));
    const count = (state: string) => recipients.filter(r => r.state === state).length;
    return { broadcastID:'cast-1', pending: done < who.length, total: who.length, done, delivered: count('Delivered'), deferred: count('Deferred'), rejected: count('Rejected'), skipped: 1, recipients };
  };
  await page.route('https://klive.dev/demiurge/broadcast**', async route => {
    if (route.request().method() === 'POST') {
      seen.body = route.request().postDataJSON();
      await seen.hold;
      await route.fulfill({ status:202, contentType:'application/json', body:JSON.stringify({ ok:true, pending:true, broadcastID:'cast-1', receipts:[], progress:progress() }) }); return;
    }
    if (seen.gone) { await route.fulfill({ status:404, body:'unknown broadcastID' }); return; }
    seen.looks++;
    await route.fulfill({ contentType:'application/json', body:JSON.stringify(progress()) });
  });
  return seen;
}
async function sendToAll(page: Page, text: string) {
  await page.getByRole('button', { name:'Message all' }).click();
  await page.getByLabel('Message', { exact:true }).fill(text);
  await page.keyboard.press('Control+Enter');
}

test('a broadcast shows at once who it is going to, then how far it is and who reads it later', async ({ page }, testInfo) => {
  await setup(page);
  let answer!: () => void;
  const cast = await answerBroadcast(page, i => i === 6 ? { state:'Deferred' } : i === 3 ? { state:'Rejected', reason:'It could not be sent: the disk is full' } : { state:'Delivered' });
  cast.hold = new Promise(resolve => { answer = resolve; });
  cast.upTo = 4;
  await sendToAll(page, 'One line on how it goes.');
  // The server has not said a word yet.
  const sending = page.getByRole('dialog', { name:'Sending to 9 Stewards' });
  await expect(sending).toBeVisible();
  await expect(sending.getByRole('listitem')).toHaveCount(9);
  await expect(sending.getByRole('progressbar')).toHaveAttribute('data-starting', 'true');
  await expect(sending.getByRole('button', { name:'Close' })).toBeFocused();
  await page.screenshot({ path:testInfo.outputPath('starting.png') });
  answer();
  await expect(sending.getByRole('status')).toHaveText('4 of 9');
  await page.screenshot({ path:testInfo.outputPath('sending.png') });
  cast.upTo = Infinity;
  const sent = page.getByRole('dialog', { name:'Sent to 8 of 9 Stewards' });
  await expect(sent.getByRole('status')).toHaveText('8 of 9');
  await expect(sent.getByRole('listitem').filter({ hasText:'Hackforums research' })).toContainText('the disk is full');
  await expect(sent.getByRole('listitem').filter({ hasText:'Market research lab' })).toContainText('Reads it on waking');
  await page.screenshot({ path:testInfo.outputPath('sent.png') });
  expect(cast.body).toEqual({ text:'One line on how it goes.', background:true });
  await page.keyboard.press('Escape');
  await expect(sent).toBeHidden();
  // The next one starts from an empty field, ready to type in.
  await page.getByRole('button', { name:'Message all' }).click();
  await expect(page.getByLabel('Message', { exact:true })).toBeFocused();
  await expect(page.getByLabel('Message', { exact:true })).toHaveValue('');
});

test('a broadcast that reaches everyone closes by itself, and one that was closed says how it ended', async ({ page }) => {
  await setup(page);
  let asleep = -1;
  const cast = await answerBroadcast(page, i => ({ state: i === asleep ? 'Deferred' : 'Delivered' }));
  await sendToAll(page, 'Hello.');
  await expect(page.getByRole('dialog', { name:'Sent to all 9 Stewards' })).toBeVisible();
  await expect(page.getByText('Sent to all 9 Stewards.')).toBeVisible();
  await expect(page.getByRole('dialog')).toBeHidden();

  cast.looks = 0; asleep = 4;
  await sendToAll(page, 'Hello again.');
  await page.getByRole('dialog', { name:'Sending to 9 Stewards' }).getByRole('button', { name:'Close' }).click();
  await page.getByRole('button', { name:'Message all' }).click(); // the one on its way, not a second one
  await expect(page.getByRole('dialog', { name:'Sending to 9 Stewards' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Sent to all 9 Stewards: 1 will read it on waking.')).toBeVisible();
});

test('a broadcast the server refuses keeps the words, and one it forgets is not called sent', async ({ page }) => {
  await setup(page);
  await page.route('https://klive.dev/demiurge/broadcast', route => route.fulfill({ status:500, contentType:'application/json', body:JSON.stringify({ error:'The Steward store is unavailable.' }) }));
  await sendToAll(page, 'Keep these words.');
  await expect(page.getByText('The Steward store is unavailable.')).toBeVisible();
  await expect(page.getByLabel('Message', { exact:true })).toHaveValue('Keep these words.');
  await expect(page.getByLabel('Message', { exact:true })).toBeFocused();

  const cast = await answerBroadcast(page, () => ({ state:'Delivered' }));
  cast.gone = true;
  await page.keyboard.press('Control+Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('The server restarted while this was being sent');
  await expect(dialog.getByRole('listitem').first()).toContainText('Not known');
  await expect(dialog).not.toContainText('Sent to');
});

test('a server that answers only when everyone has it still shows who got it', async ({ page }) => {
  await setup(page);
  await page.route('https://klive.dev/demiurge/broadcast', route => route.fulfill({ contentType:'application/json', body:JSON.stringify({ ok:true, broadcastID:'old', accepted:9, delivered:8, deferred:1, rejected:1,
    receipts:[...names.map((_, i) => ({ stewardID:`steward-${i}`, status: i === 6 ? 'deferred' : 'delivered' })), { stewardID:'archived-steward', status:'rejected' }] }) }));
  await sendToAll(page, 'Hello.');
  const dialog = page.getByRole('dialog', { name:'Sent to all 9 Stewards' });
  await expect(dialog.getByRole('listitem').filter({ hasText:'Delivered' })).toHaveCount(8);
  await expect(dialog.getByRole('listitem').filter({ hasText:'Reads it on waking' })).toHaveCount(1);
});

test('halt all asks first and halts the fleet', async ({ page }) => {
  const state = await setup(page);
  await page.getByTestId('fleet-halt').click();
  const dialog = page.getByRole('dialog', { name:'Halt every Steward?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name:'Halt all' }).click();
  await expect.poll(() => state.mutations.at(-1)?.path).toBe('/demiurge/halt-all');
  await expect(page.getByText('Halted 8 Stewards.')).toBeVisible();
  await expect(page.getByTestId('fleet-verdict')).toContainText('Fleet halted');
  await expect(page.getByTestId('fleet-unhalt')).toBeVisible();
});

test('a halt that is still settling says so instead of hanging', async ({ page }) => {
  await setup(page, 9, { slowFleet:true });
  await page.getByTestId('fleet-halt').click();
  await page.getByRole('dialog', { name:'Halt every Steward?' }).getByRole('button', { name:'Halt all' }).click();
  await expect(page.getByText(/Halting the fleet: 3 done so far, the rest finish by themselves \(now: cancel-wake\)/)).toBeVisible();
});

test('the prompt-cache guard is the verdict and is cleared from it', async ({ page }) => {
  const state = await setup(page, 9, { cacheHalt:{ engaged:true, engagedAt:new Date(Date.now() - 3_600_000).toISOString(), reason:'Weighted hit rate 57.3% under the 80% floor.', haltedStewardIDs:['steward-0'] } });
  await expect(page.getByTestId('fleet-verdict')).toContainText('The prompt-cache guard has stopped the fleet');
  await expect(page.getByTestId('fleet-verdict')).toContainText('57.3%');
  await page.getByRole('button', { name:'Clear halt & resume' }).click();
  await expect.poll(() => state.mutations.at(-1)).toEqual({ path:'/demiurge/cache-health/clear', body:{ unhalt:true } });
});

test('the board waits through a Demiurge start-up and then opens', async ({ page }) => {
  await setup(page, 9, { startupResponses:2 });
  await expect(rows(page)).toHaveCount(9);
});

test('the palette jumps to a Steward', async ({ page }) => {
  await setup(page);
  await page.keyboard.press('Control+K');
  const palette = page.getByRole('dialog', { name:'Jump to' });
  await expect(palette).toBeVisible();
  await palette.getByLabel('Search Stewards, pages and actions').fill('tiktok');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/demiurge\?steward=steward-5$/);
});

test('Enter in the palette before the Stewards are in opens the match once they are', async ({ page }) => {
  let release = () => {};
  await setup(page, 9, { holdList:new Promise<void>(resolve => { release = resolve; }) });
  await expect(rows(page)).toHaveCount(9);
  await page.keyboard.press('Control+K');
  const palette = page.getByRole('dialog', { name:'Jump to' });
  const status = palette.getByTestId('palette-status');
  await palette.getByLabel('Search Stewards, pages and actions').fill('tiktok');
  await expect(status).toHaveText('Reading Stewards…');
  await page.keyboard.press('Enter');
  await expect(status).toContainText('the first match opens when they are in');
  release();
  await expect(page).toHaveURL(/\/demiurge\?steward=steward-5$/);
});

test('a phone gets the same board without sideways scrolling', async ({ page }, testInfo) => {
  await page.setViewportSize({ width:390, height:844 });
  await setup(page);
  await expect(rows(page)).toHaveCount(9);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  await page.screenshot({ path:testInfo.outputPath('operations-phone.png'), fullPage:true });
});

test('the list reads nothing for events behind a hidden tab, and once on return', async ({ page }) => {
  let push = () => {}, reads = 0;
  page.on('request', r => { if (r.url().includes('/demiurge/overview')) reads++; });
  await setup(page);
  // The connection setup() mocks says nothing: the page's next one is this.
  await page.routeWebSocket('wss://klive.dev/demiurge/events/stream**', ws => { push = () => ws.send(JSON.stringify({ kind:'steward-event', stewardID:'steward-0', type:'tool-call' })); });
  const hide = (hidden: boolean) => page.evaluate(value => {
    Object.defineProperty(document, 'hidden', { configurable:true, get:() => value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await page.reload();
  await expect(page.getByTestId('fleet-verdict')).toBeVisible({ timeout:20_000 });
  await page.waitForTimeout(2500);
  reads = 0;
  push();
  await expect.poll(() => reads).toBe(1);

  await hide(true);
  for (let i = 0; i < 5; i++) { push(); await page.waitForTimeout(600); }
  expect(reads).toBe(1);
  await hide(false);
  await expect.poll(() => reads, { timeout:1_000 }).toBe(2);
  await page.waitForTimeout(1500);
  expect(reads).toBe(2);
});

// ── the settings of several Stewards at once ──

const BASE = {
  visionEnabled:true, containersEnabled:true, liveActivityStreaming:true, instantRepliesEnabled:true, momentumEnabled:true, planApprovalRequired:false,
  desktopImage:'omnipotent/demiurge-desktop:latest', allowHostShell:true, allowWorkerHostShell:false, allowOutboundEmail:true, allowAccountCreation:true,
  blockedDomains:['facebook.com'], askFirstDomains:[] as string[], workSliceTokenBudget:1_000_000, contextLimitCeiling:208_000, desktopAllocation:'PerAgentContainers',
};
async function withSettings(page: Page, own: Record<string, object>) {
  const state = await setup(page);
  const settings: Record<string, any> = {}, posts: any[] = [], refuse = new Set<string>();
  const slow = { wait:Promise.resolve() }; // what a save waits for before it is answered
  await page.route(/https:\/\/klive\.dev\/demiurge\/settings(\/update)?(\?|$)/, async route => {
    const body = route.request().method() === 'POST' ? route.request().postDataJSON() : null;
    const id = body?.stewardID ?? new URL(route.request().url()).searchParams.get('stewardID');
    settings[id] ??= { ...structuredClone(BASE), ...own[id] };
    if (!body) { await route.fulfill({ contentType:'application/json', body:JSON.stringify(settings[id]) }); return; }
    await slow.wait;
    if (refuse.has(id)) { await route.fulfill({ status:500, contentType:'application/json', body:JSON.stringify({ error:'The disk is full.' }) }); return; }
    const { stewardID, ...patch } = body;
    posts.push(body); Object.assign(settings[id], patch);
    await route.fulfill({ contentType:'application/json', body:JSON.stringify({ applied:Object.keys(patch), unknown:[], settings:settings[id], desktopAllocation:settings[id].desktopAllocation }) });
  });
  return { state, settings, posts, refuse, slow };
}
const tick = (page: Page, at: number) => rows(page).nth(at).getByRole('checkbox');
const idOf = (page: Page, at: number) => rows(page).nth(at).getAttribute('data-steward-id') as Promise<string>;

test('settings are changed for the selected Stewards only, and only what was touched', async ({ page }, testInfo) => {
  await page.setViewportSize({ width:1600, height:1000 });
  const first = await setup(page).then(async () => [await idOf(page, 0), await idOf(page, 1), await idOf(page, 2)]);
  const { posts, settings } = await withSettings(page, {
    [first[1]]: { allowOutboundEmail:false, workSliceTokenBudget:150_000, blockedDomains:['facebook.com', 'reddit.com'] },
  });
  await tick(page, 0).click(); await tick(page, 1).click(); await tick(page, 2).click();
  const bar = page.getByRole('region', { name:'Selected Stewards' });
  await expect(bar).toContainText('3 selected');
  await page.screenshot({ path:testInfo.outputPath('list-selected.png') });
  await bar.getByRole('button', { name:'Change settings' }).click();

  const sheet = page.getByRole('dialog', { name:'Settings of 3 Stewards' });
  await expect(sheet).toContainText('is set for all 3 Stewards');
  await expect(sheet).toContainText('On for 2 of 3');
  await expect(sheet).toContainText('From 150,000 to 1,000,000 now.');
  await expect(sheet).toContainText('1 has more of their own');
  await expect(sheet.getByLabel('Blocked sites')).toHaveValue('facebook.com');
  expect(await sheet.getByLabel('Send email').evaluate((x: HTMLInputElement) => x.indeterminate)).toBe(true);
  await expect(sheet.getByRole('button', { name:/^Save/ })).toHaveCount(0); // nothing touched, nothing to save
  await page.screenshot({ path:testInfo.outputPath('several-settings.png') });

  await sheet.getByLabel('Vision').click({ force:true });
  await sheet.getByLabel('Blocked sites').fill('instagram.com');
  await sheet.getByLabel('Context limit').fill('400000');
  await expect(sheet.getByTestId('context-ceiling')).toContainText('Their models take no more than 208,000');
  await sheet.getByRole('button', { name:'Save for all 3 Stewards' }).click();
  await expect(sheet.getByRole('button', { name:'Saved' })).toBeDisabled();
  expect(posts.map(p => p.stewardID).sort()).toEqual([...first].sort());
  for (const post of posts) expect(post).toEqual({
    stewardID:post.stewardID, visionEnabled:false, workSliceTokenBudget:400_000,
    blockedDomains:post.stewardID === first[1] ? ['instagram.com', 'reddit.com'] : ['instagram.com'], // its own site stays
  });
  expect(settings[first[1]].allowOutboundEmail).toBe(false); // they still differ where he left it alone
  await expect(sheet).toContainText('On for 2 of 3');
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(bar).toContainText('3 selected');
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
});

test('a Steward that cannot be saved is named, and saving again tries it once more', async ({ page }) => {
  const { posts, refuse } = await withSettings(page, {});
  const id = await idOf(page, 1), name = (await rows(page).nth(1).locator('.dmx-row__title').textContent())!.trim();
  refuse.add(id);
  await tick(page, 0).click(); await tick(page, 1).click();
  await page.getByRole('button', { name:'Change settings' }).click();
  const sheet = page.getByRole('dialog', { name:'Settings of 2 Stewards' });
  await sheet.getByLabel('Send email').click({ force:true });
  await sheet.getByRole('button', { name:'Save for all 2 Stewards' }).click();
  await expect(sheet.getByRole('alert')).toContainText(`Saved for 1 of 2. Not for ${name}: The disk is full.`);
  refuse.clear(); posts.length = 0;
  await sheet.getByRole('button', { name:'Save for all 2 Stewards' }).click();
  await expect(sheet.getByRole('button', { name:'Saved' })).toBeDisabled();
  expect(posts.find(p => p.stewardID === id)).toEqual({ stewardID:id, allowOutboundEmail:false });
});

async function openFor(page: Page, count: number) {
  for (let i = 0; i < count; i++) await tick(page, i).click();
  await page.getByRole('button', { name:'Change settings' }).click();
  const sheet = page.getByRole('dialog', { name:`Settings of ${count} Stewards` });
  await expect(sheet.getByLabel('Send email')).toBeAttached();
  return sheet;
}

test('changes that are not saved are not thrown away by a key or a click beside the sheet', async ({ page }, testInfo) => {
  const { posts } = await withSettings(page, {});
  const sheet = await openFor(page, 2);
  await sheet.getByLabel('Send email').click({ force:true });
  await page.keyboard.press('Escape');
  await expect(sheet).toContainText('Your changes are not saved.');
  await expect(sheet.getByRole('button', { name:'Go on editing' })).toBeFocused();
  await page.screenshot({ path:testInfo.outputPath('not-saved.png') });
  await page.keyboard.press('Escape');
  await expect(sheet).not.toContainText('Your changes are not saved.');
  await expect(sheet.getByRole('button', { name:'Save for all 2 Stewards' })).toBeEnabled();
  await page.locator('.dmx-scrim').click({ position:{ x:5, y:5 } });
  await sheet.getByRole('button', { name:'Close without saving' }).click();
  await expect(sheet).toHaveCount(0);
  expect(posts).toEqual([]);
});

test('closed while it saves, the page still says which one was not saved', async ({ page }) => {
  const { refuse, slow } = await withSettings(page, {});
  const name = (await rows(page).nth(1).locator('.dmx-row__title').textContent())!.trim();
  refuse.add(await idOf(page, 1));
  const sheet = await openFor(page, 2);
  await sheet.getByLabel('Send email').click({ force:true });
  let answer = () => {}; slow.wait = new Promise<void>(done => { answer = done; });
  await sheet.getByRole('button', { name:'Save for all 2 Stewards' }).click();
  await expect(sheet.getByRole('button', { name:/^Saving/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  answer();
  await expect(page.locator('.dmx-toasts')).toContainText(`Settings not saved. Saved for 1 of 2. Not for ${name}: The disk is full.`);
});

test('what is changed while it saves stays, and is still to be saved', async ({ page }) => {
  const { posts, slow } = await withSettings(page, {});
  const sheet = await openFor(page, 2);
  await sheet.getByLabel('Send email').click({ force:true });
  let answer = () => {}; slow.wait = new Promise<void>(done => { answer = done; });
  await sheet.getByRole('button', { name:'Save for all 2 Stewards' }).click();
  await sheet.getByLabel('Vision').click({ force:true });
  answer();
  await sheet.getByRole('button', { name:'Save for all 2 Stewards' }).click();
  await expect(sheet.getByRole('button', { name:'Saved' })).toBeDisabled();
  await expect(sheet.getByLabel('Vision')).not.toBeChecked();
  expect(posts.slice(2).map(p => p.visionEnabled)).toEqual([false, false]);
});

test('a site another page added meanwhile is not taken out again', async ({ page }) => {
  const { settings } = await withSettings(page, {});
  const [a, b] = [await idOf(page, 0), await idOf(page, 1)];
  const sheet = await openFor(page, 2);
  settings[a].askFirstDomains = ['paypal.com']; settings[b].blockedDomains = []; // saved in another tab since
  await sheet.getByLabel('Ask-first sites').fill('x.com');
  await sheet.getByLabel('Blocked sites').fill('facebook.com\nreddit.com');
  await sheet.getByRole('button', { name:'Save for all 2 Stewards' }).click();
  await expect(sheet.getByRole('button', { name:'Saved' })).toBeDisabled();
  expect(settings[a].askFirstDomains).toEqual(['x.com', 'paypal.com']);
  expect(settings[b].askFirstDomains).toEqual(['x.com']);
  expect(settings[a].blockedDomains).toEqual(['facebook.com', 'reddit.com']);
  expect(settings[b].blockedDomains).toEqual(['reddit.com']);
});

test('Escape closes what lies on top, and right after a tick it clears the selection', async ({ page }) => {
  await withSettings(page, {});
  const sheet = await openFor(page, 2);
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name:'Jump to' });
  await expect(palette.locator('input')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(palette).toHaveCount(0);
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name:'Close' }).click();
  await expect(sheet).toHaveCount(0);
  await tick(page, 2).click();
  await expect(page.getByRole('region', { name:'Selected Stewards' })).toContainText('3 selected');
  await page.keyboard.press('Escape'); // the tick box still has the focus
  await expect(page.getByRole('region', { name:'Selected Stewards' })).toHaveCount(0);
});

test('a range, all of a filter, and a selection that outlives the filter', async ({ page }) => {
  await page.setViewportSize({ width:390, height:844 });
  await withSettings(page, {});
  await tick(page, 1).click(); await tick(page, 4).click({ modifiers:['Shift'] });
  const bar = page.getByRole('region', { name:'Selected Stewards' });
  await expect(bar).toContainText('4 selected');
  await expect(page.locator('.dmx-sheet')).toHaveCount(0); // ticking a row does not open it
  await page.getByRole('group', { name:'Show' }).getByRole('button', { name:/Needs you/ }).click();
  await expect(bar).toContainText('not shown here');
  await page.getByRole('group', { name:'Show' }).getByRole('button', { name:/^All/ }).click();
  await bar.getByRole('button', { name:/Select all/ }).click();
  await expect(bar).toContainText(`${await rows(page).count()} selected`);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});
