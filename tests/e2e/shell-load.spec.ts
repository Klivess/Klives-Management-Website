import { expect, test, type Page } from '@playwright/test';
import { installDashboardApiMock, openDashboard } from './fixtures/dashboard-api';

/* What the site loads around a page: its font, its logo, and the code of pages that are not open yet. */

test('the font comes from the site, every subset of it, and Google is not asked', async ({ page }) => {
  const google: string[] = [];
  await page.route(/fonts\.(googleapis|gstatic)\.com/, route => { google.push(route.request().url()); return route.abort(); });
  await openDashboard(page, 'Klives');
  // One character of each subset: latin, latin-ext, vietnamese, cyrillic, cyrillic-ext, greek, greek-ext, math, symbols.
  const loaded = await page.evaluate(async () => {
    const found: number[] = [];
    for (const character of ['a', 'ł', 'ạ', 'Я', 'Ѡ', 'Ω', 'ἀ', '∑', '⌘']) {
      const faces = await document.fonts.load('500 16px Roboto', character);
      found.push(faces.filter(face => face.status === 'loaded').length);
    }
    return { found, faces: [...document.fonts].filter(face => /Roboto/.test(face.family)).length };
  });
  expect(loaded.found.every(count => count > 0), JSON.stringify(loaded.found)).toBe(true);
  expect(loaded.faces).toBe(9);
  expect(google).toEqual([]);
});

test('the logo is the small copy, in the menu and on the sign-in page', async ({ page }) => {
  await openDashboard(page, 'Klives');
  const width = (selector: string) => page.locator(selector).evaluate(async image => { await (image as HTMLImageElement).decode(); return (image as HTMLImageElement).naturalWidth; });
  expect(await width('.vnav-logo')).toBe(156);
  await page.context().clearCookies();
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  expect(await width('.login-logo')).toBe(156);
});

/** The code of a page as the dev server names it, when it starts and when it is there. */
function watchPageCode(page: Page) {
  const log: Array<{ page: string; at: 'start' | 'end' }> = [];
  const name = (url: string) => /\/_nuxt\/pages\/(.+)\.vue$/.exec(url)?.[1];
  page.on('request', request => { const found = name(request.url()); if (found) log.push({ page: found, at: 'start' }); });
  const ended = (request: { url(): string }) => { const found = name(request.url()); if (found) log.push({ page: found, at: 'end' }); };
  page.on('requestfinished', ended);
  page.on('requestfailed', ended);
  return { log, started: () => log.filter(entry => entry.at === 'start').map(entry => entry.page) };
}

test('pages load three at a time at most, the most visited first', async ({ page }) => {
  const code = watchPageCode(page);
  await openDashboard(page, 'Klives', { visits: [{ path: '/tripwires', score: 9 }, { path: '/klivetools', score: 5 }, { path: '/botSchedule', score: 3 }] });
  await expect.poll(() => code.started().length, { timeout: 40_000 }).toBeGreaterThanOrEqual(7);
  const others = code.started().filter(name => name !== 'dashboard');
  expect(others.slice(0, 3)).toEqual(['tripwires', 'klivetools', 'botSchedule']);
  let open = 0;
  let most = 0;
  for (const entry of code.log) {
    open += entry.at === 'start' ? 1 : -1;
    most = Math.max(most, open);
  }
  expect(most, JSON.stringify(code.log)).toBe(3);
});

test('a page linked only from a list that answers late is loaded ahead too', async ({ page }) => {
  test.setTimeout(150_000);
  const code = watchPageCode(page);
  await openDashboard(page, 'Klives');
  let answer!: () => void;
  const answered = new Promise<void>(resolve => { answer = resolve; });
  await page.route(/\/klivelink\/v2\/agents(\?|$)/, async route => {
    await answered;
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json',
      body: JSON.stringify([{ AgentId: 'late-one', MachineName: 'LATE-PC', IsConnected: true, LastSeen: new Date().toISOString() }]),
    });
  });
  await page.locator('.vnav-item[href="/klivelink"]').click();
  await expect(page.locator('.kl-fleet')).toBeVisible({ timeout: 40_000 });
  // Everything there is to load has been loaded: no page's code asked for in 8 seconds.
  let count = -1;
  await expect.poll(async () => {
    const before = count;
    count = code.started().length;
    return count === before;
  }, { timeout: 90_000, intervals: [8_000] }).toBe(true);
  const isAgentPage = (name: string) => decodeURIComponent(name).startsWith('klivelink/[agentId]/');
  expect(code.started().filter(isAgentPage)).toEqual([]);

  answer();
  await expect(page.locator('a[href="/klivelink/late-one/overview"]').first()).toBeVisible();
  await expect.poll(() => code.started().filter(isAgentPage).length, { timeout: 15_000 }).toBe(1);
});

test('a guest gets the code of the pages a guest may open, and of no others', async ({ page }) => {
  const code = watchPageCode(page);
  await openDashboard(page, 'Guest', { visits: [{ path: '/omniscience', score: 9 }, { path: '/account', score: 1 }] });
  await expect.poll(() => code.started(), { timeout: 40_000 }).toContain('account');
  await expect.poll(() => code.started(), { timeout: 40_000 }).toContain('klivecloud');
  await page.waitForTimeout(3_000);
  expect(code.started().filter(name => /^(omniscience|omnidefence|kliveagent|demiurge|klivemail|klivetech|klivelink|klivellm)/.test(name))).toEqual([]);
});

test('the sign-in page loads no other page', async ({ page }) => {
  await installDashboardApiMock(page, 'Klives');
  const code = watchPageCode(page);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('login-password')).toBeVisible();
  await page.waitForTimeout(2_500);
  expect(code.started().filter(name => name !== 'index')).toEqual([]);
});

test('a visitor who saves data gets only the page that is open', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true, effectiveType: '4g' } }));
  const code = watchPageCode(page);
  await openDashboard(page, 'Klives');
  await page.waitForTimeout(3_000);
  expect(code.started().filter(name => name !== 'dashboard')).toEqual([]);
});

test('nothing is loaded ahead while a page is being opened, and it goes on afterwards', async ({ page }) => {
  const code = watchPageCode(page);
  // The first page loaded ahead and the page he opens both hang until they are let go.
  let releaseAhead!: () => void;
  let releaseOpened!: () => void;
  const ahead = new Promise<void>(resolve => { releaseAhead = resolve; });
  const opened = new Promise<void>(resolve => { releaseOpened = resolve; });
  await page.route(/\/_nuxt\/pages\/tripwires\.vue$/, async route => { await ahead; await route.continue(); });
  await page.route(/\/_nuxt\/pages\/klivetools\.vue$/, async route => { await opened; await route.continue(); });
  await openDashboard(page, 'Klives', { visits: [{ path: '/tripwires', score: 9 }] });
  await expect.poll(() => code.started(), { timeout: 40_000 }).toContain('tripwires');

  await page.locator('.vnav-item[href="/klivetools"]').click();
  await expect.poll(() => code.started()).toContain('klivetools');
  const during = code.started();
  releaseAhead();
  await page.waitForTimeout(1_500);
  expect(code.started()).toEqual(during);

  releaseOpened();
  await expect(page).toHaveURL(/\/klivetools$/);
  await expect.poll(() => code.started().length, { timeout: 20_000 }).toBeGreaterThan(during.length + 2);
});

test('a stylesheet that failed while its page was loaded ahead is asked for again when the page is opened', async ({ page }) => {
  // The dev server puts styles in scripts; only a build has files of them.
  test.skip(!process.env.PLAYWRIGHT_BASE_URL, 'needs a build');
  let down = true;
  const lost = new Set<string>();
  await page.route(/\/_nuxt\/.*\.css/, route => {
    if (!down || route.request().frame().url() === 'about:blank') return route.continue();
    lost.add(route.request().url());
    return route.fulfill({ status: 502, body: '' });
  });
  await openDashboard(page, 'Klives', { visits: [{ path: '/klivellm', score: 9 }] });
  await expect.poll(() => [...lost].length, { timeout: 40_000 }).toBeGreaterThan(3);
  await page.waitForTimeout(3_000);
  down = false;
  const again = new Set<string>();
  page.on('requestfinished', request => { if (lost.has(request.url())) again.add(request.url()); });
  await page.locator('a[href="/klivellm"]').first().click();
  await expect(page).toHaveURL(/klivellm/, { timeout: 15_000 });
  await expect.poll(() => [...lost].filter(url => !again.has(url))).toEqual([]);
});
