import { expect, test, type Page, type Route } from '@playwright/test';
import { blameOf, incidentLane, lowerFirst, type Consumer, type HardwareReport, type HealthNow, type HistoryReport, type Incident, type IncidentReport } from '../../scripts/serverHealth';
import { openAdmin, type AdminApiMock } from './fixtures/admin-api';
import { healthNow, wentDownLately, type HealthMachine, type HealthVariant } from './fixtures/server-health-api';

const PATH = '/administration/server-health';
const NOW = '/serverhealth/now';

const reads = (api: AdminApiMock) => api.directGets.filter(path => path.startsWith(NOW)).length;
const open = (page: Page, health: HealthVariant | undefined, options: { query?: string; role?: 'Klives' | 'Guest'; ready?: string } = {}) =>
  openAdmin(page, { health, role: options.role ?? 'Klives', path: `${PATH}${options.query ?? ''}`, ready: options.ready ?? '[data-testid="shx-answer"]' });

/** A machine of the fixture with something changed in what it answers. */
const changed = (machine: HealthMachine, edits: { now?: (now: HealthNow) => void; history?: (history: HistoryReport) => void; hardware?: (hardware: HardwareReport) => void; incidents?: (report: IncidentReport) => void }): HealthVariant => ({
  machine,
  change: (path, answer) => { (edits as Record<string, ((body: any) => void) | undefined>)[path.replace('/serverhealth/', '')]?.(answer.body); },
});
const refusing = (status: number, body: unknown): HealthVariant => ({ machine: 'busy', change: () => ({ status, body }) });

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const trouble = (id: number, severity: string, title: string, minutesAgo: number, lasted: number | null = null): Incident => ({
  id, kind: 'cpu', subject: '', severity, title, detail: '', advice: null, startedMs: Date.now() - minutesAgo * MINUTE, endedMs: lasted == null ? null : Date.now() - (minutesAgo - lasted) * MINUTE,
  peak: null, unit: null, causes: [], notified: false,
});
const service = (name: string, cpu5mPct: number, alloc5mMBPerSec: number): Consumer => ({
  key: `service:${name}`, kind: 'service', name, cpuPct: cpu5mPct, cpu5mPct, allocMBPerSec: alloc5mMBPerSec, alloc5mMBPerSec, processes: 0, threads: 0, startedByOmnipotent: false, activities: [],
});
const prefer = (page: Page, range: string) => page.addInitScript(value => window.localStorage.setItem('shx:prefs', JSON.stringify({ range: value, live: true })), range);

async function expectNoSidewaysScroll(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: 'the page must not scroll sideways', timeout: 3_000 })
    .toBeLessThanOrEqual(1);
}

/** Cuts the server off, and lets it be reached again. `tries` counts what was asked in vain. */
async function cutOff(page: Page) {
  const line = { away: true, tries: 0 };
  await page.route(url => url.pathname.startsWith('/serverhealth') || url.pathname === '/batch', async route => {
    if (!line.away) return route.fallback();
    if (new URL(route.request().url()).pathname === NOW) line.tries++;
    return route.abort();
  });
  return line;
}

async function setHidden(page: Page, hidden: boolean) {
  await page.evaluate(value => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (value ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

test.describe('Server health', () => {
  test('says first whether the server is all right, whose fault it is, and what to do', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await open(page, 'busy');

    await expect(page.getByTestId('shx-verdict')).toHaveText('The processor has been full for 47 minutes, mostly OmniscienceV3 and Omnipotent\'s garbage collection');
    await expect(page.getByTestId('shx-advice')).toContainText('pause or slow down enrich job: embeddings in OmniscienceV3');
    await expect(page.getByTestId('shx-answer')).toContainText('47m so far');
    // What nobody can read is not a zero and not good news.
    await expect(page.getByTestId('shx-answer')).toContainText('Hottest sensorNot known');
    // The other two things going on, each a way to its entry in the list.
    await page.getByRole('button', { name: /C: is almost full/ }).first().click();
    await expect(page.getByTestId('shx-incident-398')).toHaveAttribute('data-flash', 'true');
    await expect(page.getByTestId('shx-incident-398')).toBeInViewport();

    // One small read, and one batch for everything slower.
    expect(api.batchCalls).toEqual([['/serverhealth/history?range=24h', '/serverhealth/incidents?days=30', '/serverhealth/storage', '/serverhealth/hardware']]);
    await expect(page.getByTestId('shx-cost')).toHaveText('Watching the server costs 0.3% of its processor. 97% of Omnipotent’s own use could be put to a name.');
    await expectNoSidewaysScroll(page);
  });

  test('the bar is the whole machine: its blocks fill it, and each opens who it stands for', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await open(page, 'busy');

    await expect(page.getByTestId('shx-figure')).toHaveText('100%of the processor');
    await expect(page.locator('.shx-lead')).toContainText('on average over the last five minutes');
    const widths = await page.getByTestId('shx-bar').evaluate(bar => {
      const box = bar.getBoundingClientRect();
      const of = (key: string) => bar.querySelector(`[data-testid="shx-block-${key}"]`)?.getBoundingClientRect().width ?? 0;
      return { all: [...bar.children].reduce((sum, block) => sum + block.getBoundingClientRect().width, 0) / box.width, first: of('service:OmniscienceV3') / box.width, gc: of('runtime:gc') / box.width };
    });
    expect(widths.all).toBeGreaterThan(0.95);
    expect(widths.first).toBeCloseTo(0.41, 1);
    expect(widths.gc).toBeCloseTo(0.22, 1);

    // The largest is open to begin with; its routes and jobs are named.
    const detail = page.getByTestId('shx-detail');
    await expect(detail).toContainText('OmniscienceV3');
    await expect(detail).toContainText('enrich job: embeddings');
    await expect(detail).toContainText('That is 1.6 of its 4 cores.');
    await expect(detail.getByRole('link', { name: 'GET /omniscience/people' })).toHaveAttribute('href', /api-telemetry\?tab=routes&route=\/omniscience\/people/);

    await page.getByTestId('shx-block-runtime:gc').click();
    await expect(detail).toContainText('Who makes the work for it');
    await expect(detail).toContainText('Code called GC.Collect: 88 times, all of them full');
    await page.getByTestId('shx-row-program:chrome').click();
    await expect(detail).toContainText('Started by');
    await expect(detail).toContainText('31 processes, 604 threads');

    // Ten are enough to start with; the rest are one press away, however long their names.
    await expect(page.locator('[data-testid^="shx-row-"]')).toHaveCount(10);
    await page.getByTestId('shx-more').click();
    await expect(page.locator('[data-testid^="shx-row-"]')).toHaveCount(29);
    await expect(page.getByTestId('shx-row-service:Omnipotent Service Monitoring and Uptime Records (KM)')).toBeVisible();
    await expectNoSidewaysScroll(page);
  });

  test('nobody shares a colour with somebody else', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await open(page, 'busy');
    await page.getByTestId('shx-more').click();
    const paints = await page.locator('[data-testid^="shx-row-service:"], [data-testid^="shx-row-program:"]').evaluateAll(rows => rows.map(row => (row as HTMLElement).style.getPropertyValue('--paint')));
    const counts = new Map<string, number>();
    paints.forEach(paint => counts.set(paint, (counts.get(paint) ?? 0) + 1));
    // Two muted tones may repeat: "one of the other services" and "one of the other programs".
    expect([...counts.values()].filter(count => count > 1).length).toBeLessThanOrEqual(2);
    // The chart gives them the same ones as the list.
    const swatch = await page.locator('.shx-read', { hasText: 'Demiurge' }).locator('.shx-swatch').evaluate(node => (node as HTMLElement).style.getPropertyValue('--paint'));
    const row = await page.getByTestId('shx-row-service:Demiurge').evaluate(node => (node as HTMLElement).style.getPropertyValue('--paint'));
    expect(swatch).toBe(row);
  });

  test('memory shows Omnipotent as one block and says why; churn says who allocates', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await open(page, 'busy');
    await page.getByTestId('shx-mode-memory').click();
    await expect(page).toHaveURL(/\?show=memory$/);
    await expect(page.getByTestId('shx-figure')).toHaveText('93%of memory');
    await expect(page.locator('.shx-lead')).toContainText('This one is not an average.');
    await expect(page.getByTestId('shx-block-omnipotent')).toContainText('6.7 GB');
    await expect(page.locator('.shx-usage .shx-note').first()).toContainText('its services share one memory');
    await expect(page.locator('[data-testid^="shx-row-service:"]')).toHaveCount(0);
    for (const group of ['omnipotent', 'program', 'system', 'cache', 'free']) await expect(page.getByTestId(`shx-group-${group}`)).toBeVisible();

    await page.getByRole('button', { name: 'See who allocates' }).click();
    await expect(page).toHaveURL(/\?show=churn$/);
    await expect(page.getByTestId('shx-row-service:OmniscienceV3')).toContainText('486 MB/s');
    await expect(page.locator('.shx-lead')).toContainText('42 full collections a minute');

    // The address opens the same view, and the plain address is the processor.
    await page.getByTestId('shx-mode-cpu').click();
    await expect(page).toHaveURL(new RegExp(`${PATH}$`));
  });

  test('over time: one crosshair through every chart, by mouse and by keyboard', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await open(page, 'busy');
    const stack = page.getByTestId('shx-stack');
    await stack.scrollIntoViewIfNeeded();
    await expect(page.getByTestId('shx-moment')).toHaveText('average of the last 24 hours');
    await expect(page.locator('.shx-layer')).toHaveCount(11);
    // What the machine cannot say is left out here; it is listed under "Not known" below.
    await expect(page.getByTestId('shx-track-heat')).toHaveCount(0);

    const box = (await stack.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.4, box.y + 80);
    await expect(page.getByTestId('shx-moment')).toHaveText(/\d\d:\d\d$/);
    await expect(page.locator('.shx-plot__cross')).toHaveCount(8);
    const at = await page.locator('.shx-plot__cross').evaluateAll(lines => [...new Set(lines.map(node => node.getAttribute('x1')))]);
    expect(at).toHaveLength(1);

    // Over the power cut there is nothing to read, and it says so.
    await page.mouse.move(box.x + box.width * (1 - 9 / 24), box.y + 80);
    await expect(page.getByTestId('shx-moment')).toContainText('nothing measured');
    await expect(page.getByTestId('shx-read-cpu')).toHaveText('Not known');
    await page.mouse.move(box.x + box.width / 2, box.y - 200);
    await expect(page.locator('.shx-plot__cross')).toHaveCount(0);

    await stack.focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(stack).toHaveAttribute('aria-valuetext', /processor \d+(\.\d+)?%\. OmniscienceV3 \d+/);
    await page.keyboard.press('Escape');
    await expect(page.locator('.shx-plot__cross')).toHaveCount(0);

    await page.getByTestId('shx-range-7d').click();
    await expect(page.getByTestId('shx-moment')).toHaveText('average of the last 7 days');
    expect(api.batchCalls[api.batchCalls.length - 1]).toEqual(['/serverhealth/history?range=7d']);
    await page.getByTestId('shx-table-toggle').click();
    await expect(page.getByTestId('shx-totals').getByRole('row', { name: /OmniscienceV3/ })).toContainText('%');
  });

  test('incidents: open ones first, each with when, how long, how bad and who', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page, 'busy');
    await expect(page.getByTestId('shx-incident-count')).toHaveText('3 going on, 13 in the last 30 days');
    const rows = page.locator('#shx-incidents [data-testid^="shx-incident-"][data-open]');
    await expect(rows).toHaveCount(6);
    expect(await rows.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-open')))).toEqual(['true', 'true', 'true', 'false', 'false', 'false']);
    const full = page.getByTestId('shx-incident-412');
    await expect(full).toContainText('47m so far');
    await expect(full).toContainText('worst so far 100%');
    await expect(full).toContainText(/OmniscienceV3\s*41%\s*enrich job: embeddings/);
    await page.getByRole('button', { name: 'Show all 13' }).click();
    await expect(rows).toHaveCount(13);
    await expect(page.getByTestId('shx-incident-396')).toContainText('Lasted 8m');
    await expect(page.getByTestId('shx-incident-390')).toContainText('Memory was almost full on and off for 6 hours');
    // Something that was over the moment it happened has no length.
    await expect(page.getByTestId('shx-incident-381')).toContainText('Omnipotent crashed');
    await expect(page.getByTestId('shx-incident-381')).not.toContainText('Lasted');

    // A bar above the charts leads to its entry.
    await page.getByTestId('shx-lane').getByRole('button', { name: /The processor was full/ }).click();
    await expect(page.getByTestId('shx-incident-409')).toHaveAttribute('data-flash', 'true');
  });

  test('disks, space and the machine, with what is not known said out loud', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await open(page, 'busy');
    await expect(page.getByTestId('shx-volume-C:')).toContainText('Full in 11 days at 1.4 GB a day.');
    await expect(page.getByTestId('shx-volume-C:')).toContainText('Almost full');
    await expect(page.getByTestId('shx-volume-D:')).toContainText('Not filling up');
    await expect(page.locator('.shx-folder').first()).toContainText('OmniscienceV3+5.8 GB61.4 GB');
    await expect(page.getByTestId('shx-restart')).toContainText('Windows Update needs a restart to finish');
    await expect(page.getByTestId('shx-disk-0')).toContainText('87% of its rated life');
    await expect(page.getByTestId('shx-disk-0')).toContainText('41 °C, too hot from 70 °C');
    await expect(page.getByTestId('shx-disk-1')).toContainText('WornNot known');
    await expect(page.getByTestId('shx-events')).toContainText('Omnipotent crashed');
    await expect(page.getByTestId('shx-events').locator('li').first()).toContainText('down for 8m');
    await expect(page.getByTestId('shx-not-known')).toContainText('The processor\'s temperature');
    // Only disks have a sensor here, and theirs stand with the disks.
    await expect(page.locator('#shx-hardware').getByRole('heading', { name: 'Temperatures' })).toHaveCount(0);
  });

  test('a healthy server is calm, not empty', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await open(page, 'calm');
    await expect(page.getByTestId('shx-verdict')).toHaveText('The server is healthy');
    await expect(page.getByTestId('shx-answer')).toContainText('The last problem ended 7d 4h ago: the server stopped without shutting down');
    await expect(page.getByTestId('shx-advice')).toHaveCount(0);
    await expect(page.getByTestId('shx-group-free')).toContainText('88%');
    await expect(page.getByTestId('shx-restart')).toHaveCount(0);
    await expect(page.getByTestId('shx-stack')).toBeVisible();
  });

  test('just after a start it says how little it has seen', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await open(page, 'just-started');
    await expect(page.locator('.shx-lead')).toContainText('since Omnipotent started 1m');
    await expect(page.getByTestId('shx-consumers')).toContainText('Since start');
    await expect(page.getByTestId('shx-incident-count')).toHaveText(/^since \d\d:\d\d today$/);
    await expect(page.getByTestId('shx-hardware-pending')).toContainText('reading its own hardware');
    await expect(page.locator('#shx-storage')).toContainText('that takes about four days of readings');
    await expect(page.locator('#shx-storage')).toContainText('The folders have not been measured yet');
    // The hardware is asked for again until it is there.
    api.health = 'calm';
    await expect(page.getByTestId('shx-disk-0')).toBeVisible({ timeout: 20_000 });
  });

  test('when the server goes quiet the last figures stay, with their age', async ({ page }) => {
    await page.clock.install();
    await page.setViewportSize({ width: 1600, height: 1000 });
    await open(page, 'busy');
    await page.route(url => url.pathname.startsWith('/serverhealth') || url.pathname === '/batch', route => route.abort());
    await page.clock.runFor(8_000);
    await expect(page.getByTestId('shx-live')).toContainText('Late');
    await page.clock.runFor(25_000);
    await expect(page.getByTestId('shx-offline')).toContainText('The server is not answering');
    await expect(page.getByTestId('shx-offline')).toContainText(/\d\ds ago/);
    await expect(page.getByTestId('shx-figure')).toHaveText('100%of the processor');
    await expect(page.locator('.shx-main')).toHaveAttribute('data-stale', 'true');
    // Nobody knows whether it is still going on, so its time does not run on.
    await page.clock.runFor(180_000);
    await expect(page.getByTestId('shx-answer')).toContainText('47m so far');
  });

  test('a server from before this page is told apart from one that is down', async ({ page }) => {
    await open(page, undefined, { ready: '[data-testid="shx-blank"]' });
    await expect(page.getByTestId('shx-blank')).toContainText('This server does not watch its own health yet');
    await expect(page.getByTestId('shx-live')).toContainText('Not available');
  });

  test('before the first reading it waits, instead of showing a machine at 0%', async ({ page }) => {
    const api = await open(page, 'warming', { ready: '[data-testid="shx-blank"]' });
    await expect(page.getByTestId('shx-blank')).toContainText('It is taking its first look at the machine');
    await expect(page.getByTestId('shx-figure')).toHaveCount(0);
    api.health = 'just-started';
    await expect(page.getByTestId('shx-verdict')).toHaveText('Omnipotent is starting up', { timeout: 12_000 });
  });

  test('nothing is read while the tab is hidden, or while it is paused', async ({ page }) => {
    await page.clock.install();
    const api = await open(page, 'busy');
    await setHidden(page, true);
    await page.clock.runFor(1_000);
    const before = reads(api);
    const batches = api.batchCalls.length;
    await page.clock.runFor(120_000);
    expect(reads(api)).toBe(before);
    expect(api.batchCalls.length).toBe(batches);
    await setHidden(page, false);
    await expect.poll(() => reads(api)).toBe(before + 1);

    await page.getByTestId('shx-live').click();
    await expect(page.getByTestId('shx-live')).toContainText('Paused');
    const paused = reads(api);
    await page.clock.runFor(60_000);
    expect(reads(api)).toBe(paused);
  });

  test('leaving before the first answers have come leaves nothing running', async ({ page }) => {
    await page.clock.install();
    const api = await openAdmin(page, { health: 'busy', role: 'Klives' });
    let held = 0;
    let letGo = () => {};
    const answered = new Promise<void>(resolve => { letGo = resolve; });
    const hold = async (route: Route) => { held++; await answered; await route.fallback(); };
    await page.route(url => url.pathname === NOW, hold);
    await page.getByTestId('launch-health').click();
    await expect(page.getByTestId('shx-root')).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => held).toBe(1);
    await page.locator('.shx-back').click();
    await expect(page.getByTestId('adm-root')).toBeVisible();
    letGo();
    await expect.poll(() => reads(api)).toBe(1);
    for (let i = 0; i < 6; i++) await page.clock.runFor(5_000);
    expect(reads(api)).toBe(1);
  });

  test('overlapping troubles tint the charts once, the serious one on top', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await prefer(page, '1h');
    const open4 = [trouble(1, 'warn', 'One', 25), trouble(2, 'crit', 'Two', 22), trouble(3, 'warn', 'Three', 20), trouble(4, 'warn', 'Four', 12)];
    await open(page, changed('busy', { now: now => { now.open = open4; }, history: history => { history.incidents = open4; } }));
    const bands = page.getByTestId('shx-track-memory').locator('.shx-plot__band');
    await expect(bands).toHaveCount(4);
    const paint = await bands.evaluateAll(nodes => ({ each: nodes.map(node => getComputedStyle(node).opacity), together: getComputedStyle(nodes[0].parentElement!).opacity, last: nodes[nodes.length - 1].getAttribute('data-tone') }));
    expect(paint).toEqual({ each: ['1', '1', '1', '1'], together: '0.17', last: 'crit' });
  });

  test('every trouble has a bar of its own, and a serious one is never hidden under another', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await prefer(page, '1h');
    const many = [1, 2, 3, 4, 5, 6, 7, 8].map(id => trouble(id, id === 6 ? 'crit' : 'warn', `Trouble ${id}`, 40 - id));
    await open(page, changed('busy', { now: now => { now.open = many; }, history: history => { history.incidents = many; } }));
    const lane = page.getByTestId('shx-lane');
    await expect(lane.getByRole('button')).toHaveCount(8);
    const rows = await lane.getByRole('button').evaluateAll(nodes => nodes.map(node => (node as HTMLElement).style.top));
    expect(rows).toEqual(['0px', '9px', '18px', '27px', '36px', '45px', '45px', '45px']);
    await lane.scrollIntoViewIfNeeded();
    const hit = await lane.evaluate(node => {
      const box = node.querySelector('[data-tone="crit"]')!.getBoundingClientRect();
      return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.getAttribute('aria-label') ?? '';
    });
    expect(hit).toContain('Trouble 6');
    // Two that do not meet share a row.
    expect(incidentLane([trouble(1, 'warn', '', 50, 10), trouble(2, 'warn', '', 30, 10)], Date.now() - 60 * MINUTE, Date.now(), 1000).map(mark => mark.row)).toEqual([0, 0]);
  });

  test('the bars are one stop for the Tab key, and moving over the charts leaves them alone', async ({ page }) => {
    await page.clock.install();
    await page.setViewportSize({ width: 1600, height: 1000 });
    await prefer(page, '1y');
    const year = Array.from({ length: 300 }, (_, index) => trouble(1000 + index, 'warn', `Trouble ${index}`, (300 - index) * 24 * 60, 90));
    await open(page, changed('busy', { history: history => { history.incidents = year; } }));
    const bars = page.getByTestId('shx-lane').getByRole('button');
    await expect(bars).toHaveCount(300);
    await expect(page.getByTestId('shx-lane').locator('[tabindex="0"]')).toHaveCount(1);
    // From the ranges into the bars, along them, and on to the chart.
    await page.getByTestId('shx-range-1y').focus();
    await page.keyboard.press('Tab');
    await expect(bars.last()).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(bars.nth(297)).toBeFocused();
    await page.keyboard.press('Home');
    await expect(bars.first()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('shx-stack')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(bars.first()).toBeFocused();

    // Each bar's title has a time in it: writing 300 of them again on every move is what made the line lag.
    await page.clock.pauseAt(new Date(Date.now() + 10 * MINUTE));
    await page.evaluate(() => {
      const write = Date.prototype.toLocaleTimeString;
      (window as any).written = 0;
      Date.prototype.toLocaleTimeString = function (...args: any[]) { (window as any).written++; return write.apply(this, args as any); };
    });
    const box = (await page.getByTestId('shx-stack').boundingBox())!;
    for (const part of [0.3, 0.5, 0.7]) await page.mouse.move(box.x + box.width * part, box.y + 60);
    await expect(page.locator('.shx-plot__cross').first()).toBeAttached();
    expect(await page.evaluate(() => (window as any).written)).toBeLessThan(100);
  });

  test('a start is one line, however many fall on the same spot, and none stays behind', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await prefer(page, '7d');
    let later = 0;
    await open(page, changed('busy', { history: history => { history.starts = [0, 0.0001, 0.0002, 700].map(minutes => history.toMs - DAY + (minutes - later) * MINUTE); } }));
    const lines = page.getByTestId('shx-track-memory').locator('.shx-plot__start');
    await expect(lines).toHaveCount(2);
    for (later of [60, 120, 180]) {
      const before = await lines.first().getAttribute('x1');
      await page.getByTestId('shx-refresh').click();
      await expect(lines.first()).not.toHaveAttribute('x1', before!);
      await expect(lines).toHaveCount(2);
    }
  });

  test('Omnipotent’s memory and its full collections can be looked back at, and the heat where the machine tells it', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await open(page, changed('busy', { history: history => { history.avg.temperatureC = history.t.map(() => 53); history.peak.temperatureC = history.avg.temperatureC; } }));
    await expect(page.locator('.shx-charts .shx-plot')).toHaveCount(9);
    const label = (text: string) => page.locator('.shx-read--track', { hasText: text });
    await expect(label('Omnipotent’s memory')).toContainText(/\d\.\d GB/);
    await expect(page.getByTestId('shx-track-omnipotent-memory')).toContainText('10 GB');
    await expect(label('Full collections a minute')).toContainText(/\d\d/);
    await expect(label('Wait for the busiest disk')).toBeVisible();
    // Only a disk has a sensor: the line says it is the hottest one, not the processor's.
    await expect(label('Temperature')).toHaveText(/^Temperature\s*hottest 53 °C$/);
    await page.getByTestId('shx-table-toggle').click();
    await expect(page.getByRole('row', { name: /^Omnipotent’s memory/ })).toContainText('GB');
    await expect(page.getByTestId('shx-totals').getByRole('row').last()).toContainText('Other services');
  });

  test('a reading that stays the same is not called live', async ({ page }) => {
    await page.clock.install();
    await page.setViewportSize({ width: 1600, height: 1000 });
    const stoppedAt = Date.now() - 3 * 60 * MINUTE;
    const api = await open(page, changed('calm', { now: now => { now.atMs = stoppedAt; } }));
    await expect(page.getByTestId('shx-live')).toHaveText('Live');
    for (let i = 0; i < 9; i++) await page.clock.runFor(5_000);
    await expect(page.getByTestId('shx-live')).toHaveText(/^Last reading from \d\d:\d\d$|^Last reading from \w{3} \d\d:\d\d$/);
    await expect(page.getByTestId('shx-offline')).toContainText('The server has stopped watching itself');
    // Nobody knows whether it is still up, so that stops counting too.
    const up = await page.locator('.shx-fact').first().textContent();
    await page.clock.fastForward(3 * 60 * MINUTE);
    await page.clock.runFor(2_000);
    expect(await page.locator('.shx-fact').first().textContent()).toBe(up);
    // One question that fails in between does not make the old reading a fresh one.
    api.health = refusing(500, { error: 'The reading could not be prepared. The service log has the reason.' });
    const failed = page.waitForResponse(response => new URL(response.url()).pathname === NOW && response.status() === 500);
    await page.clock.runFor(5_000);
    await failed;
    await page.clock.runFor(2_000);
    await expect(page.getByTestId('shx-live')).toContainText('Last reading from');
    expect(await page.locator('.shx-fact').first().textContent()).toBe(up);

    api.health = 'calm';
    await page.clock.runFor(5_000);
    await expect(page.getByTestId('shx-live')).toHaveText('Live');
    await expect(page.getByTestId('shx-offline')).toHaveCount(0);
    // Nothing arrives during a pause, which says nothing about the server.
    await page.getByTestId('shx-live').click();
    await page.clock.fastForward(10 * MINUTE);
    const asked = reads(api);
    await page.getByTestId('shx-live').click();
    await expect.poll(() => reads(api)).toBe(asked + 1);
    await expect(page.getByTestId('shx-live')).toHaveText('Live');
  });

  test('while the server is away the button asks at once, and never stops the page', async ({ page }) => {
    await page.clock.install();
    await page.setViewportSize({ width: 1600, height: 1000 });
    await open(page, 'busy');
    const button = page.getByTestId('shx-live');
    const line = await cutOff(page);
    for (let i = 0; i < 7; i++) await page.clock.runFor(5_000);
    await expect(button).toContainText('Offline');
    const tries = line.tries;
    await button.click();
    await expect.poll(() => line.tries).toBe(tries + 1);
    await expect(button).toContainText('Offline');
    line.away = false;
    await page.clock.runFor(5_000);
    await expect(button).toHaveText('Live');
    await expect(page.getByTestId('shx-offline')).toHaveCount(0);
  });

  test('a paused page does not claim to go on asking', async ({ page }) => {
    await page.clock.install();
    await page.setViewportSize({ width: 1600, height: 1000 });
    await open(page, 'busy');
    const button = page.getByTestId('shx-live');
    const notice = page.getByTestId('shx-offline');
    await button.click();
    await expect(button).toHaveText('Paused');
    const line = await cutOff(page);
    await page.keyboard.press('r');
    await expect(notice).toContainText('The server gave no new reading');
    await expect(notice).toContainText('The page is paused, so it does not ask again by itself.');
    await expect(button).toHaveText('Paused');
    await page.clock.runFor(MINUTE);
    expect(line.tries).toBe(1);
    line.away = false;
    await button.click();
    await expect(button).toHaveText('Live');
    await expect(notice).toHaveCount(0);
  });

  test('a page that was left paused still waits for its first reading, and then stands still', async ({ page }) => {
    await page.clock.install();
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.addInitScript(() => window.localStorage.setItem('shx:prefs', JSON.stringify({ range: '24h', live: false })));
    const api = await open(page, refusing(504, ''), { ready: '[data-testid="shx-blank"]' });
    await expect(page.getByTestId('shx-blank')).toContainText('It is asked again every five seconds.');
    api.health = 'busy';
    await page.clock.runFor(5_000);
    await expect(page.getByTestId('shx-figure')).toHaveText('100%of the processor');
    await expect(page.getByTestId('shx-live')).toHaveText('Paused');
    // Everything else on the page is read this once too.
    for (const id of ['shx-stack', 'shx-incident-412', 'shx-disk-0']) await expect(page.getByTestId(id)).toBeVisible();
    await expect(page.locator('.shx-folder').first()).toBeVisible();
    const asked = [reads(api), api.batchCalls.length];
    await page.clock.runFor(MINUTE);
    expect([reads(api), api.batchCalls.length]).toEqual(asked);
  });

  test('after a restart it waits for the first reading, and does not call the server stuck', async ({ page }) => {
    await page.clock.install();
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await open(page, 'busy');
    const line = await cutOff(page);
    for (let i = 0; i < 9; i++) await page.clock.runFor(5_000);
    await expect(page.getByTestId('shx-live')).toContainText('Offline');
    line.away = false;
    api.health = 'warming';
    await page.clock.runFor(5_000);
    const notice = page.getByTestId('shx-offline');
    await expect(notice).toContainText('Omnipotent has just started');
    await expect(notice).toContainText('Everything below is from');
    await expect(page.getByTestId('shx-live')).toHaveText('Connecting');
    await expect(page.getByTestId('shx-figure')).toHaveText('100%of the processor');
    api.health = 'just-started';
    await page.clock.runFor(5_000);
    await expect(page.getByTestId('shx-live')).toHaveText('Live');
    await expect(notice).toHaveCount(0);
  });

  test('what is over leaves the list as soon as it leaves the headline', async ({ page }) => {
    await page.clock.install();
    await page.setViewportSize({ width: 1600, height: 1000 });
    const full = trouble(601, 'crit', 'The processor has been full for 12 minutes', 12);
    const over: Incident = { ...full, title: 'The processor was full for 12 minutes', endedMs: Date.now() };
    let isOver = false;
    let listKnows = false;
    const api = await open(page, changed('calm', {
      now: now => { if (!isOver) { now.open = [full]; now.verdict = { tone: 'crit', title: full.title, detail: '' }; } },
      incidents: report => { report.incidents = [listKnows ? over : full]; },
    }));
    const count = page.getByTestId('shx-incident-count');
    await expect(count).toHaveText('1 going on, 1 in the last 30 days');

    // It ends while the list is on its way, with the state of before.
    let letGo = () => {};
    const release = new Promise<void>(resolve => { letGo = resolve; });
    let held = 0;
    await page.route(url => url.pathname === '/batch', async route => { held++; await release; await route.fallback(); });
    for (let i = 0; i < 13; i++) await page.clock.runFor(5_000);
    await expect.poll(() => held).toBe(1);
    isOver = true;
    await page.clock.runFor(5_000);
    await expect(page.getByTestId('shx-verdict')).toHaveText('The server is healthy');
    letGo();
    await expect.poll(() => api.batchCalls.length).toBe(2);
    listKnows = true;
    await page.clock.runFor(10_000);
    await expect(count).toHaveText('1 in the last 30 days');

    // Without that bad luck it is asked for at once.
    isOver = listKnows = false;
    await page.clock.runFor(5_000);
    await expect(count).toHaveText('1 going on, 1 in the last 30 days');
    isOver = listKnows = true;
    await page.clock.runFor(5_000);
    await expect(count).toHaveText('1 in the last 30 days');
    expect(api.batchCalls[api.batchCalls.length - 1]).toEqual(['/serverhealth/incidents?days=30']);
    await expect(page.getByTestId('shx-incident-601')).toContainText('The processor was full for 12 minutes');
  });

  test('an answer that stops halfway is given up, and the page goes on asking', async ({ page }) => {
    await page.clock.install();
    await open(page, 'busy');
    await page.evaluate(() => {
      const real = window.fetch;
      Object.assign(window, { half: true, halves: 0 });
      window.fetch = (input, init) => {
        const state = window as any;
        if (!state.half || !String(input).includes('/serverhealth/now')) return real(input, init);
        state.halves++;
        return Promise.resolve(new Response(new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"atMs":'));
            init?.signal?.addEventListener('abort', () => controller.error(new DOMException('Aborted', 'AbortError')));
          },
        })));
      };
    });
    for (let i = 0; i < 9; i++) await page.clock.runFor(5_000);
    expect(await page.evaluate(() => (window as any).halves)).toBeGreaterThanOrEqual(2);
    await expect(page.getByTestId('shx-live')).toContainText('Offline');
    await page.evaluate(() => { (window as any).half = false; });
    for (let i = 0; i < 4; i++) await page.clock.runFor(5_000);
    await expect(page.getByTestId('shx-live')).toHaveText('Live');
  });

  test('an answer without a reading is not a server that is down', async ({ page }) => {
    await page.clock.install();
    const failing = refusing(500, { error: 'The reading could not be prepared. The service log has the reason.' });
    const api = await open(page, failing, { ready: '[data-testid="shx-blank"]' });
    await expect(page.getByRole('heading', { level: 2, name: 'The server answered, but could not give a reading' })).toBeVisible();
    await expect(page.getByTestId('shx-live')).toContainText('No reading');
    api.health = 'busy';
    await page.clock.runFor(5_000);
    await expect(page.getByTestId('shx-figure')).toHaveText('100%of the processor');
    api.health = failing;
    for (let i = 0; i < 6; i++) await page.clock.runFor(5_000);
    await expect(page.getByTestId('shx-offline')).toContainText('The server answers, but cannot give a reading');
  });

  test('a profile that may no longer see it is told so, and nothing more is asked', async ({ page }) => {
    await page.clock.install();
    const api = await open(page, 'busy');
    api.health = refusing(403, { error: 'AccessDenied', reason: 'MissingPermission', message: 'Needs system.health.view' });
    await page.clock.runFor(5_000);
    await expect(page.getByTestId('shx-blank')).toContainText('This profile may not see the server’s health');
    await expect(page.getByTestId('shx-live')).toContainText('Not allowed');
    await expect(page.getByTestId('shx-figure')).toHaveCount(0);
    const asked = reads(api);
    const batches = api.batchCalls.length;
    await page.clock.runFor(2 * MINUTE);
    expect(reads(api)).toBe(asked);
    expect(api.batchCalls.length).toBe(batches);
    // Given back, one press starts it again.
    api.health = 'busy';
    await page.getByTestId('shx-refresh').click();
    await expect(page.getByTestId('shx-live')).toHaveText('Live');
    const again = reads(api);
    await page.clock.runFor(5_000);
    await expect.poll(() => reads(api)).toBe(again + 1);
  });

  test('memory churn is of everything allocated, with a row for what has no name', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const mostlyNobody = (now: HealthNow) => {
      Object.assign(now.runtime, { allocMBPerSec: 310, alloc5mMBPerSec: 300, fullGcPerMin: 0.999 });
      now.consumers = [service('KliveChat', 20, 28), service('OmniTrader', 10, 12), ...now.consumers.filter(consumer => consumer.kind !== 'service')];
    };
    await open(page, changed('busy', { now: mostlyNobody }), { query: '?show=churn' });
    await expect(page.getByTestId('shx-figure')).toHaveText('300MB allocated a second');
    await expect(page.locator('.shx-lead')).toContainText('1 full collection a minute');
    await expect(page.getByTestId('shx-row-unplaced')).toContainText('Not put to a service');
    await expect(page.getByTestId('shx-row-unplaced')).toContainText('260 MB/s');
    await expect(page.getByTestId('shx-group-rest')).toContainText('Not put to a service 260 MB/s');
    // What is open to begin with is somebody.
    const detail = page.getByTestId('shx-detail');
    await expect(detail).toContainText('9.3% of the total');
    await page.getByTestId('shx-block-unplaced').click();
    await expect(detail).toContainText('260 MB/s over the last five minutes, 87% of the total.');
    await page.getByTestId('shx-mode-cpu').click();
    await page.getByTestId('shx-row-service:KliveChat').click();
    await expect(detail).toContainText('28 MB/s, 9.3% of the churn');
    await page.getByTestId('shx-row-runtime:gc').click();
    await expect(detail.locator('.shx-part').first()).toContainText('Not put to a service87%');

    // The Admin page has nobody to name then, and one who has a third of it is not "most of it".
    const now = healthNow('busy');
    mostlyNobody(now);
    expect(blameOf(now)!.churn).toBeNull();
    now.runtime.alloc5mMBPerSec = 90;
    expect(blameOf(now)!.churn).toBe('Of all services KliveChat (31%) and OmniTrader (13%) allocated the most of what it clears up.');
    now.runtime.alloc5mMBPerSec = null;
    expect(blameOf(now)!.churn).toBe('Most of what it clears up was allocated by KliveChat (70%) and OmniTrader (30%).');
  });

  test('who is behind it reads as a sentence, whatever the row is called', () => {
    const blamed = (key: string, name: string, cpu5mPct = 60) => {
      const now = healthNow('busy');
      now.consumers = [{ ...service(name, cpu5mPct, 0), key, kind: key.split(':')[0] }];
      return blameOf(now)!.cpu;
    };
    expect(blamed('runtime:unassigned', 'Omnipotent, unassigned')).toBe('Mostly Omnipotent work that could not be put to a service (60%).');
    expect(blamed('system:short-lived', 'Programs that came and went')).toBe('Mostly small programs that came and went (60%).');
    expect(blamed('program:other-programs', 'Small programs')).toBe('Mostly many small programs (60%).');
    expect(blamed('system:interrupts', 'Hardware interrupts')).toBe('Mostly devices interrupting the processor (60%).');
    expect(blamed('runtime:gc', 'Garbage collection')).toBe('Mostly Omnipotent’s garbage collection (60%).');
    expect(blamed('program:chrome', 'Chrome', 12)).toBe('Shared by many, led by Chrome (12%).');
    expect(lowerFirst('Everything on the server froze for 14 seconds')).toBe('everything on the server froze for 14 seconds');
    expect(lowerFirst('Omnipotent froze for 12 seconds to collect garbage')).toBe('Omnipotent froze for 12 seconds to collect garbage');
    expect(lowerFirst('C: was almost full: 15 GB of 223 GB left')).toBe('C: was almost full: 15 GB of 223 GB left');
  });

  test('what Omnipotent has claimed is told apart from what of it is in memory', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await open(page, 'busy', { query: '?show=memory' });
    const detail = page.getByTestId('shx-detail');
    await expect(detail).toContainText('It has claimed 7.7 GB. 6.7 GB of that is in memory now, 42% of all there is.');
    await expect(detail).toContainText('What it has claimed');
    expect(await detail.locator('.shx-part__value').allTextContents()).toEqual(['3.6 GB', '1.2 GB', '2.9 GB']);
    await page.getByTestId('shx-row-program:chrome').click();
    await expect(detail).toContainText('In memory2.1 GB');
    await expect(detail).toContainText('Claimed from Windows2.7 GB');
  });

  test('memory that could not be read is not shown as used', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const unread = { totalMB: null, availableMB: null, usedPct: null, commitMB: null, commitLimitMB: null, commitCeilingMB: null, cacheMB: null, kernelMB: null };
    const api = await open(page, changed('busy', { now: now => { Object.assign(now.memory, unread); } }), { query: '?show=memory' });
    await expect(page.getByTestId('shx-figure')).toHaveText('Not knownhow much is in use');
    const lead = page.locator('.shx-lead');
    await expect(lead).toContainText('Windows did not say at the last reading. Below is what the programs report themselves.');
    await expect(lead).not.toContainText(' of 16');
    // What is left of the bar is nobody's, and neither used nor free.
    await expect(page.getByTestId('shx-block-unknown')).toContainText('Not known');
    await expect(page.getByTestId('shx-group-free')).toHaveText(/^\s*Not known \d\.\d GB$/);
    for (const key of ['rest', 'cache', 'free']) await expect(page.getByTestId(`shx-block-${key}`)).toHaveCount(0);
    await expect(page.getByTestId('shx-row-omnipotent')).toContainText('6.7 GB');
    const width = await page.getByTestId('shx-block-omnipotent').evaluate(block => block.getBoundingClientRect().width / block.parentElement!.getBoundingClientRect().width);
    expect(width).toBeCloseTo(6830 / 16344, 1);

    api.health = changed('busy', { now: now => { Object.assign(now.memory, unread, { omnipotentMB: null }); } });
    await page.getByTestId('shx-refresh').click();
    const row = page.getByTestId('shx-row-omnipotent');
    await expect(row.locator('.shx-row__value')).toHaveText('Not known');
    await expect(row.locator('.shx-table__second')).toHaveText('Not known');
    await row.click();
    await expect(page.getByTestId('shx-detail')).toContainText('It has claimed 7.7 GB. How much of that is in memory now is not known.');

    await page.setViewportSize({ width: 390, height: 900 });
    await expect.poll(() => lead.evaluate(node => node.querySelector('small')!.getBoundingClientRect().right - node.getBoundingClientRect().right)).toBeLessThanOrEqual(0);
  });

  test('what programs may still claim counts the page file at its largest', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await open(page, 'busy', { query: '?show=memory' });
    const lead = page.locator('.shx-lead');
    await expect(lead).toContainText('23.3 GB promised to programs, of 36.0 GB with the page file at its largest');
    // One that cannot grow, and a server that does not say.
    for (const ceiling of [27_520, undefined]) {
      api.health = changed('busy', { now: now => { now.memory.commitCeilingMB = ceiling; } });
      await page.getByTestId('shx-refresh').click();
      await expect(lead).toContainText(/of 26\.9 GB with the page file(?! at)/);
      await expect(lead).not.toContainText('at its largest');
      api.health = 'busy';
      await page.getByTestId('shx-refresh').click();
      await expect(lead).toContainText('at its largest');
    }
  });

  test('a disk that is too hot says so beside its temperature, and its errors are counted in words', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const kinds: Incident[] = [
      { ...trouble(701, 'crit', 'The disk with C: is too hot: 74 °C', 120), kind: 'disk-heat', subject: 'C:', peak: 74, unit: '°C' },
      { ...trouble(702, 'crit', 'The disk with D: is failing', 90), kind: 'disk-health', subject: 'D:', peak: 12, unit: 'errors' },
      { ...trouble(703, 'warn', 'The disk with E: is failing', 80), kind: 'disk-health', subject: 'E:', peak: 1, unit: 'errors' },
      trouble(704, 'warn', 'The processor has been full', 60),
    ];
    await open(page, changed('busy', {
      now: now => { now.open = kinds; },
      history: history => { history.incidents = kinds; },
      hardware: hardware => {
        Object.assign(hardware.disks[0], { health: 'ok', healthDetail: null, temperatureC: 74, saysTooHot: true });
        Object.assign(hardware.disks[1], { temperatureC: null, saysTooHot: true });
      },
    }));
    await expect(page.getByTestId('shx-disk-0')).toContainText('74 °C, which the disk says is too hot');
    await expect(page.getByTestId('shx-disk-0')).toContainText('Healthy');
    await expect(page.getByTestId('shx-disk-1')).toContainText('Too hot, says the disk');
    await expect(page.getByTestId('shx-incident-701')).toContainText('worst so far 74 °C');
    await expect(page.getByTestId('shx-incident-702')).toContainText('worst so far 12 errors');
    await expect(page.getByTestId('shx-incident-703')).toContainText(/worst so far 1 error$/);
    // The heat of one disk is no line on the charts, any more than its health is.
    await expect(page.getByTestId('shx-lane').getByRole('button')).toHaveCount(4);
    await expect(page.getByTestId('shx-track-memory').locator('.shx-plot__band')).toHaveCount(1);
  });

  test('where the row of incidents is not complete, it says until when', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await prefer(page, '1y');
    const from = Date.now() - 40 * DAY;
    const day = new Date(from).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
    let start: number | null = from;
    await open(page, changed('busy', { history: history => { history.incidentsFromMs = start; } }));
    const note = page.getByTestId('shx-lane-note');
    await expect(note).toHaveText(`Before ${day} only the most serious and the longest are shown.`);
    // Nothing left out, or only from before what is shown.
    for (start of [null, Date.now() - 400 * DAY]) {
      await page.getByTestId('shx-refresh').click();
      await expect(note).toHaveCount(0);
      start = from;
      await page.getByTestId('shx-refresh').click();
      await expect(note).toHaveCount(1);
    }
  });

  test('a row of incidents that could not be read does not look like a time without trouble', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    let unread = true;
    await open(page, changed('busy', { history: history => { history.incidentsUnread = unread; history.incidents = []; } }));
    const note = page.getByTestId('shx-lane-note');
    const chartAt = async () => { const { x, width } = (await page.getByTestId('shx-stack').boundingBox())!; return { x, width }; };
    await expect(note).toHaveText('The earlier ones could not be read, so some may be missing.');
    await expect(page.getByTestId('shx-lane')).toHaveCount(0);
    const withNote = await chartAt();
    unread = false;
    await page.getByTestId('shx-refresh').click();
    await expect(note).toHaveCount(0);
    // The note takes a row of its own and leaves the charts where they are.
    expect(withNote).toEqual(await chartAt());
  });

  test('a program that was busy and has ended keeps its five minutes, and says so', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await open(page, 'busy');
    await page.getByTestId('shx-more').click();
    const row = page.getByTestId('shx-row-program:dotnet');
    await expect(row).toContainText('has ended or gone quiet since');
    await expect(row).toContainText('0.4%0%');
    await row.click();
    await expect(page.getByTestId('shx-detail')).toContainText('Right nowEnded, or doing next to nothing');
    await expect(page.getByTestId('shx-detail')).not.toContainText('In memory');
    await page.getByTestId('shx-mode-memory').click();
    await expect(page.getByTestId('shx-row-program:chrome')).toBeVisible();
    await expect(page.getByTestId('shx-row-program:dotnet')).toHaveCount(0);
  });

  test('what is just over is still the news, with a way to its entry', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await open(page, changed('calm', { now: now => { now.lately = [wentDownLately(Date.now())]; now.verdict = { tone: 'crit', title: 'The server went down without warning 5 hours ago', detail: 'The server stopped without shutting down (power cut, freeze or reset). It was back after 6 minutes. Processor 12%, memory 52%.' }; } }));
    await expect(page.getByTestId('shx-verdict')).toHaveText('The server went down without warning 5 hours ago');
    await expect(page.getByTestId('shx-advice')).toContainText('check the power supply');
    await expect(page.getByTestId('shx-answer')).not.toContainText('so far');
    await page.getByRole('list', { name: 'Just over' }).getByRole('button').click();
    await expect(page.getByTestId('shx-incident-431')).toHaveAttribute('data-flash', 'true');
    await expect(page.getByTestId('shx-incident-431')).toHaveAttribute('data-open', 'false');
  });

  test('the advice is about what the headline speaks of', async ({ page }) => {
    // Freezes shortly after one another are one incident: it began before the crash and ended after it, and the server goes by the end.
    const froze: Incident = { ...trouble(501, 'warn', 'Everything on the server froze for 14 seconds', 12, 11), kind: 'stall', advice: 'Look at what OmniscienceV3 did at the time.' };
    const crashed: Incident = { ...trouble(502, 'warn', 'Omnipotent crashed', 6, 0), kind: 'omnipotent-crash', advice: 'If it happens again, the cause has to be found in the code.' };
    const verdict = { tone: 'warn', title: 'The server froze 4 times in the last hour', detail: 'The longest took 14 seconds, and the last was 1 minute ago. Omnipotent crashed 6 minutes ago. Processor 12%, memory 52%.' };
    const lately = [froze, crashed];
    const api = await open(page, changed('calm', { now: now => { Object.assign(now, { lately, verdict }); } }));
    await expect(page.getByTestId('shx-verdict')).toHaveText(verdict.title);
    await expect(page.getByTestId('shx-advice')).toHaveText('What to do Look at what OmniscienceV3 did at the time.');
    await expect(page.getByRole('list', { name: 'Just over' }).getByRole('button')).toHaveText([/froze for 14 seconds/, /crashed/]);

    // A serious one goes first, however long it has been over.
    lately.push({ ...wentDownLately(Date.now()), endedMs: Date.now() - 50 * MINUTE });
    verdict.title = 'The server went down without warning 5 hours ago';
    api.health = changed('calm', { now: now => { Object.assign(now, { lately, verdict }); } });
    await page.getByTestId('shx-refresh').click();
    await expect(page.getByTestId('shx-advice')).toContainText('check the power supply');
  });

  test('what came again is told by its last time, and a shutdown by when the server went down', async ({ page }) => {
    const time = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const disk: Incident = { ...trouble(503, 'crit', 'A disk has a part that can no longer be read', 5 * 24 * 60, 5 * 24 * 60 - 20), kind: 'hardware-error' };
    const down: Incident = { ...trouble(504, 'crit', 'Windows crashed with a blue screen', 200, 30), kind: 'shutdown' };
    await open(page, changed('calm', { now: now => { now.lately = [disk, down]; now.verdict = { tone: 'crit', title: 'A disk has a part that can no longer be read, reported 20 minutes ago', detail: '' }; } }));
    const times = page.getByRole('list', { name: 'Just over' }).locator('.shx-also__since');
    await expect(times).toHaveText([new RegExp(`${time(disk.endedMs!)}$`), new RegExp(`${time(down.startedMs)}$`)]);
    expect(await times.first().textContent()).not.toContain(new Date(disk.startedMs).toLocaleDateString('en-GB', { weekday: 'short' }));
  });

  test('an old bar brings its entry from the charts into the list, where it stays', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await prefer(page, '1y');
    await open(page, 'busy');
    await expect(page.getByTestId('shx-incident-212')).toHaveCount(0);
    await page.getByTestId('shx-lane').getByRole('button', { name: /almost full for 3 hours/ }).click();
    const old = page.getByTestId('shx-incident-212');
    await expect(old).toHaveAttribute('data-flash', 'true');
    await expect(old).toBeInViewport();
    // It is not one of the last 30 days, and is still there to be read when the flash has gone.
    await expect(page.getByTestId('shx-incident-count')).toHaveText('3 going on, 13 in the last 30 days');
    await expect(old).toHaveAttribute('data-flash', 'false', { timeout: 5_000 });
    await expect(old).toBeVisible();
    // The same for one of this month that is further down than the first few.
    const further = page.getByTestId('shx-incident-377');
    await expect(further).toHaveCount(0);
    await page.getByTestId('shx-lane').getByRole('button', { name: /held to 61% of its speed/ }).click();
    await expect(further).toHaveAttribute('data-flash', 'true');
    await expect(further).toHaveAttribute('data-flash', 'false', { timeout: 5_000 });
    await expect(further).toBeVisible();
  });

  test('an empty list speaks only for the time that was watched', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const quiet = (sinceMs: number | null, eventsFromMs: number | null) => changed('calm', {
      incidents: report => { report.incidents = []; report.sinceMs = sinceMs; },
      hardware: hardware => { hardware.eventsFromMs = eventsFromMs; },
    });
    const day = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
    const twoDays = Date.now() - 2 * DAY;
    const api = await open(page, quiet(twoDays, twoDays));
    await expect(page.getByTestId('shx-answer')).toContainText(`Nothing has gone wrong since ${day(twoDays)}.`);
    await expect(page.locator('#shx-incidents .adm-empty')).toHaveText(`Nothing has gone wrong since ${day(twoDays)}.`);
    await expect(page.getByTestId('shx-no-events')).toHaveText(`None since ${day(twoDays)}.`);

    api.health = quiet(Date.now() - 90 * DAY, Date.now() - 30 * DAY);
    await page.getByTestId('shx-refresh').click();
    await expect(page.getByTestId('shx-answer')).toContainText('Nothing has gone wrong in the last 30 days.');
    await expect(page.getByTestId('shx-no-events')).toHaveText('None in the last 30 days.');

    api.health = quiet(null, null);
    await page.getByTestId('shx-refresh').click();
    await expect(page.getByTestId('shx-answer')).toContainText('No problem has been written down.');
    await expect(page.getByTestId('shx-no-events')).toHaveText('Not known');
  });

  test('the first day already shows in the long ranges', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await prefer(page, '1y');
    await open(page, changed('busy', { history: history => {
      const last = history.t.length - 1;
      for (const lines of [history.avg, history.peak]) for (const key of Object.keys(lines)) lines[key] = lines[key].map((value, index) => (index === last ? value : null));
      for (const series of history.usage.series) series.cpuPct = series.cpuPct.map((value, index) => (index === last ? value : null));
    } }));
    await expect(page.getByTestId('shx-stack')).toContainText(/Nothing measured before/);
    expect(await page.getByTestId('shx-track-memory').locator('.shx-line').evaluate(line => (line as SVGPathElement).getBBox().width)).toBeGreaterThan(1);
    await page.getByTestId('shx-table-toggle').click();
    await expect(page.getByTestId('shx-totals')).toContainText('OmniscienceV3');
  });

  test('a processor with two threads a core is not said to have twice the cores', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await open(page, changed('busy', { now: now => { Object.assign(now.machine, { cores: 12, logicalProcessors: 24 }); } }));
    await expect(page.locator('#shx-hardware')).toContainText('12 cores, which Windows counts as 24');
  });

  test('the answer is a heading, and is read out only when it turns to something else', async ({ page }) => {
    let minutes = 47;
    let lead = 412;
    await open(page, changed('busy', { now: now => { now.verdict.title = `The processor has been full for ${minutes} minutes`; now.open[0].id = lead; } }));
    await expect(page.getByRole('heading', { level: 2, name: 'The processor has been full for 47 minutes' })).toBeVisible();
    const spoken = page.getByTestId('shx-spoken');
    await expect(spoken).toHaveAttribute('role', 'status');
    minutes = 48;
    await page.getByTestId('shx-refresh').click();
    await expect(page.getByTestId('shx-verdict')).toHaveText('The processor has been full for 48 minutes');
    await expect(spoken).toHaveText('The processor has been full for 47 minutes');
    [minutes, lead] = [49, 500];
    await page.getByTestId('shx-refresh').click();
    await expect(spoken).toHaveText('The processor has been full for 49 minutes');
  });

  test('a server that does not send the newer figures yet still fills the page', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width: 1600, height: 1000 });
    const drop = (value: any, ...keys: string[]) => { for (const key of keys) delete value[key]; };
    await open(page, changed('calm', {
      now: now => { drop(now, 'lately'); Object.assign(now.monitor, { serviceAccountingPaused: true }); drop(now.runtime, 'alloc5mMBPerSec'); drop(now.memory, 'commitCeilingMB'); now.disks.forEach(disk => drop(disk, 'busy5mPct', 'wait5mMs', 'moved5mMBPerSec')); now.consumers.forEach(consumer => drop(consumer, 'claimedMB', 'gone')); },
      history: history => { for (const lines of [history.avg, history.peak]) drop(lines, 'machineTemperatureC', 'omnipotentMB', 'fullGcPerMin'); drop(history, 'incidentsFromMs'); },
      incidents: report => { drop(report, 'sinceMs'); report.incidents = []; },
      hardware: hardware => { drop(hardware, 'eventsFromMs'); hardware.disks.forEach(disk => drop(disk, 'warnAtC', 'saysTooHot')); hardware.temperatures.forEach(reading => drop(reading, 'isDisk')); },
    }));
    await expect(page.getByTestId('shx-answer')).toContainText('No problem has been written down.');
    await expect(page.getByTestId('shx-no-events')).toHaveText('Not known');
    await expect(page.getByTestId('shx-track-omnipotent-memory')).toContainText('The machine does not say');
    await page.getByTestId('shx-mode-churn').click();
    await expect(page.getByTestId('shx-figure')).toHaveText('64MB allocated a second');
    await expect(page.getByTestId('shx-row-unplaced')).toHaveCount(0);
    await expect(page.getByTestId('shx-root')).not.toContainText(/paused|switched off/i);
    expect(errors).toEqual([]);
  });

  test('without the permission the page stays shut and nothing is asked for', async ({ page }) => {
    const api = await openAdmin(page, { health: 'busy', role: 'Guest', path: PATH, ready: 'body' });
    await expect(page.getByTestId('shx-root')).toHaveCount(0);
    await page.waitForTimeout(1_500);
    expect(reads(api)).toBe(0);
    expect(api.batchCalls.flat().filter(path => path.startsWith('/serverhealth'))).toEqual([]);
  });

  for (const width of [1280, 768, 390]) {
    test(`fits ${width} px, and a row opens in place where there is no room beside it`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await open(page, 'busy');
      await expectNoSidewaysScroll(page);
      const row = page.getByTestId('shx-row-service:Demiurge');
      await row.getByRole('button').click();
      await expect(page.getByTestId('shx-detail')).toContainText('Steward Atlas');
      if (width < 1180) await expect(page.locator('.shx-row__drawer')).toBeVisible();
      await page.getByTestId('shx-more').click();
      await expectNoSidewaysScroll(page);
      await page.getByTestId('shx-mode-memory').click();
      await expectNoSidewaysScroll(page);
      await page.getByTestId('shx-table-toggle').click();
      await expect(page.getByTestId('shx-totals')).toBeVisible();
      await expectNoSidewaysScroll(page);
    });
  }
});
