import { expect, test } from '@playwright/test';
import { dashboardTestOrigin, installDashboardApiMock } from './fixtures/dashboard-api';

test.use({ timezoneId: 'Europe/London' });

test('a report still being built shows a building state, then the stale report, then the fresh one', async ({ page }) => {
  // Live to 13 Nov 2026 the fleet report took 77–732 s on the request and 16 of 17 visits gave up.
  // The server now answers 202 {pending} for a report never built, or the last one with rebuilding: true.
  await page.clock.install({ time: Date.now() });
  await installDashboardApiMock(page, 'Klives');
  await page.context().addCookies([{ name: 'password', value: 'e2e-klives', url: dashboardTestOrigin }]);
  const report = (wakes: number, extra: Record<string, unknown>) => ({
    scope: 'all', generatedAt: new Date().toISOString(), range: { key: '24h', bucket: 'hour', label: 'Last 24 hours' },
    summary: { wakes, successfulWakes: wakes, failedWakes: 0, deferredWakes: 0, cancelledWakes: 0, events: wakes * 4, productiveActions: wakes },
    outcomes: [], series: [], ...extra,
  });
  const answers = [
    { status: 202, body: { pending: true, retryAfterSeconds: 4 } },
    { status: 200, body: report(40, { stale: true, rebuilding: true }) },
    { status: 200, body: report(41, { stale: false, rebuilding: false }) },
  ];
  let served = 0;
  await page.route('https://klive.dev/demiurge/analytics/all?**', async route => {
    const answer = answers[Math.min(served++, answers.length - 1)];
    await route.fulfill({ status: answer.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(answer.body) });
  });

  await page.goto('/demiurge/analytics');
  await expect(page.getByTestId('analytics-building')).toContainText('reading every Steward');
  await page.clock.runFor(4_500);
  await expect(page.getByTestId('analytics-stale')).toBeVisible();
  await expect(page.getByTestId('analytics-verdict')).toContainText('40 agent turns');
  await page.clock.runFor(5_500);
  await expect(page.getByTestId('analytics-verdict')).toContainText('41 agent turns');
  await expect(page.getByTestId('analytics-stale')).toHaveCount(0);
  expect(served).toBe(3);
});

test('wake analytics supports time ranges, honest outcomes and responsive charts', async ({ page }, testInfo) => {
  await installDashboardApiMock(page, 'Klives');
  await page.context().addCookies([{ name: 'password', value: 'e2e-klives', url: dashboardTestOrigin }]);
  const requests: URL[] = [];
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const execution = {
    outcomes: 100, observedWakes: 100, activeWakes: 72, productiveWakes: 53,
    interruptedWakes: 28, providerRetries: 17, providerWaitMs: 125000, loopTrips: 3,
    activeRate: 72, productiveRate: 53, interruptionRate: 28, coveragePct: 100,
    interruptionReasons: { RateLimited: 23, Cancellation: 5 },
  };
  await page.route('https://klive.dev/demiurge/analytics/all?**', async route => {
    const url = new URL(route.request().url());
    requests.push(url);
    await route.fulfill({ status: 200, contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ scope: 'all', generatedAt: '2026-08-01T12:00:00Z',
        range: { key: url.searchParams.get('range'), bucket: url.searchParams.get('bucket') === 'auto' ? 'hour' : url.searchParams.get('bucket'), label: 'Selected time range' },
        summary: { wakes: 100, successfulWakes: 70, failedWakes: 2, deferredWakes: 23, cancelledWakes: 5, events: 400, productiveActions: 88 },
        execution,
        outcomes: [ ['completed', 70], ['failed', 2], ['deferred', 23], ['cancelled', 5] ].map(([key, count]) => ({ key: `wake-${key}`, label: key, count })),
        series: Array.from({ length: 12 }, (_, index) => ({ date: `2026-08-01T${String(index).padStart(2, '0')}:00:00Z`,
          successfulWakes: index + 2, failedWakes: index % 3, deferredWakes: 12 - index, cancelledWakes: index % 2,
          wakes: 16, events: 40, toolCalls: index * 2, productiveActions: index, spendUsd: 0, totalTokens: 0,
          execution: { ...execution, activeRate: 35 + index * 5, productiveRate: 20 + index * 4 },
        })),
      }),
    });
  });
  await page.goto('/demiurge/analytics');
  await expect(page.getByRole('region', { name: 'Agent turns', exact: true })).toBeVisible();
  // The page's one-line verdict comes from the same payload as the charts.
  await expect(page.getByTestId('analytics-verdict')).toContainText('100 agent turns, 53% moved work on');
  await expect(page.getByText('72.0%', { exact: true })).toBeVisible();
  await expect(page.getByText('28.0%', { exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: 'How agent turns ended over time', exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Turns that got going and turns that moved work on over time' })).toBeVisible();
  await expect.poll(() => requests.at(-1)?.searchParams.get('range')).toBe('24h');

  await page.getByRole('button', { name: '1h', exact: true }).click();
  await expect.poll(() => requests.at(-1)?.searchParams.get('range')).toBe('1h');
  await expect(page.getByRole('button', { name: 'Custom', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Custom', exact: true }).click();
  await page.getByLabel('From (local time)').fill('2026-08-01T12:00');
  await page.getByLabel('To (local time)').fill('2026-08-01T13:00');
  await page.getByLabel('Chart interval', { exact: true }).selectOption('5minute');
  await page.getByRole('button', { name: 'Apply range' }).click();
  await expect.poll(() => requests.at(-1)?.searchParams.get('from')).toBe('2026-08-01T11:00:00.000Z');
  expect(requests.at(-1)?.searchParams.get('to')).toBe('2026-08-01T12:00:00.000Z');
  expect(requests.at(-1)?.searchParams.get('bucket')).toBe('5minute');
  await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect.poll(() => requests.at(-1)?.searchParams.get('fresh')).toBe('1');
  expect(requests.at(-1)?.searchParams.get('from')).toBe('2026-08-01T11:00:00.000Z');

  await page.getByRole('group', { name: 'Show agent turns as' }).getByRole('button', { name: 'Share' }).click();
  await expect(page.getByLabel('Chart interval', { exact: true })).toBeEnabled();
  const requestCount = requests.length;
  await page.getByLabel('From (local time)').fill('2026-08-01T14:00');
  await page.getByRole('button', { name: 'Apply range' }).click();
  await expect(page.getByRole('alert')).toContainText('start time before the end time');
  expect(requests.length).toBe(requestCount);
  await page.getByLabel('From (local time)').fill('2026-08-01T12:00');
  await page.getByRole('button', { name: 'Apply range' }).click();
  await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('analytics-desktop.png'), fullPage: true });
  // A window as wide as Klives's shows everything larger: each chart still fills its frame, no more and no less.
  await page.setViewportSize({ width: 2940, height: 1397 });
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.dch-frame')].map(f => {
    const frame = f.getBoundingClientRect(), chart = f.querySelector('canvas')!.getBoundingClientRect();
    return Math.abs(frame.width - chart.width) < 3 && Math.abs(frame.height - chart.height) < 3 && frame.width > 500;
  }).every(Boolean))).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: testInfo.outputPath('analytics-wide.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('img', { name: 'How agent turns ended over time', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(2);
  const overflow = await page.evaluate(() => ({ width: document.documentElement.scrollWidth - window.innerWidth,
    elements: [...document.querySelectorAll('.analytics-dashboard *')].filter(element => element.getBoundingClientRect().right > window.innerWidth + 2)
      .slice(0, 15).map(element => ({ tag: element.tagName, class: element.className, width: element.getBoundingClientRect().width })),
  }));
  expect(overflow.width, JSON.stringify(overflow.elements)).toBeLessThanOrEqual(2);
  await page.screenshot({ path: testInfo.outputPath('analytics-mobile.png'), fullPage: true });
  expect(errors).toEqual([]);
});

test('right-clicking a Steward or the page offers what can be done there, and the tables are one click away', async ({ page }) => {
  await installDashboardApiMock(page, 'Klives');
  await page.context().addCookies([{ name: 'password', value: 'e2e-klives', url: dashboardTestOrigin }]);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const asked: string[] = [];
  const stewards = [['storefront', 'Etsy storefront', 9], ['newsletter', 'Newsletter', 3]].map(([stewardID, name, spend]) => ({
    stewardID, name, status: 'Active', createdAt: '2026-07-01T00:00:00Z', rangeSpendUsd: spend, tokenSpendUsd: 40, budgetUsd: 100, budgetUsedPct: 40, rangeTokens: 1000, wakes: 5, successRate: 90,
  }));
  await page.route('https://klive.dev/demiurge/analytics/all?**', async route => {
    asked.push(new URL(route.request().url()).search);
    await route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({
      scope: 'all', generatedAt: '2026-08-01T12:00:00Z', range: { key: '24h', bucket: 'hour', label: 'Last 24 hours' },
      summary: { wakes: 10, events: 40, rangeSpendUsd: 12, stewardCount: 2, activeStewards: 2 },
      series: [{ date: '2026-08-01T10:00:00Z', spendUsd: 12, events: 40, wakes: 10, successfulWakes: 10, failedWakes: 0 }], stewards, statuses: [{ key: 'active', label: 'Active', count: 2 }],
    }) });
  });
  await page.goto('/demiurge/analytics');
  const rows = page.getByTestId('who-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Etsy storefront');
  await expect(rows.first().getByRole('link')).toHaveAttribute('href', '/demiurge/storefront');

  await rows.first().click({ button: 'right' });
  const menu = page.getByTestId('menu');
  await expect(menu.getByRole('menuitem', { name: 'Open its story' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Open its workspace' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Its analytics' })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Copy figure' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('Etsy storefront: $9.00 in the last 24 hours, 75% of it');

  await page.getByRole('heading', { name: 'When they work' }).click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Last 7 days' }).click();
  await expect.poll(() => asked.at(-1)).toContain('range=7d');

  await expect(page.getByRole('table')).toHaveCount(0);
  await page.getByTestId('analytics-all').click();
  const table = page.getByRole('table').first();
  await expect(table.getByRole('link', { name: 'Newsletter' })).toBeVisible();
  await table.getByRole('button', { name: 'Steward' }).click();
  await expect(table.getByRole('columnheader', { name: 'Steward' })).toHaveAttribute('aria-sort', 'ascending');
});

test('costs put the answer first and price the same usage again as prices change', async ({ page }) => {
  await installDashboardApiMock(page, 'Klives');
  await page.context().addCookies([{ name: 'password', value: 'e2e-klives', url: dashboardTestOrigin }]);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const used = { inputTokens: 2_000_000, cacheReadTokens: 10_000_000, cacheWriteTokens: 1_000_000, outputTokens: 1_000_000, totalTokens: 13_000_000, requests: 40, actualCostUsd: 10, unmeasuredCachePromptTokens: 0, unmeasuredCacheRequests: 0 };
  await page.route('https://klive.dev/demiurge/cost-simulator?**', route => route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({
    generatedAt: '2026-08-01T12:00:00Z', buildDurationMs: 12, range: { key: '30d', label: 'Last 30 days', fromUtc: '', toUtc: '' }, totals: used, silentStewards: 0, note: '', models: [{ key: 'z-ai/glm-5', totalTokens: 13_000_000, requests: 40 }],
    stewards: [{ ...used, stewardID: 'storefront', name: 'Etsy storefront', status: 'Active', agents: [{ ...used, agentID: 'commander', label: 'Commander', role: 'commander', onRoster: true, isCommander: true }] }],
  }) }));
  // This page draws no chart, so it must open without Chart.js (which the link to Analytics fetches later).
  await page.route(/\/_nuxt\/.*(chart[._]+js|ExecutionTrends)/i, route => route.abort());
  await page.goto('/demiurge/cost-simulator');
  const total = page.getByTestId('cost-total');
  await expect(total).toContainText('$10.00');
  await page.getByLabel('Read fresh, dollars for a million tokens').fill('3');
  await page.getByLabel('Written, dollars for a million tokens').fill('15');
  await expect(total).toContainText('$21.00');
  await expect(total).toContainText('110% more');
  // A price for saving to the cache takes those tokens out of the ones read fresh: 1M at $3, 1M at $4, 1M at $15.
  await page.getByLabel('Saved for reuse, dollars for a million tokens').fill('4');
  await expect(total).toContainText('$22.00');
  await page.getByTestId('cost-row').first().click({ button: 'right' });
  await expect(page.getByTestId('menu').getByRole('menuitem', { name: 'Open its workspace' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'All the figures' }).click();
  await page.getByRole('button', { name: 'Show agents for Etsy storefront' }).click();
  await expect(page.getByRole('rowheader', { name: 'Commander' })).toBeVisible();
  expect(errors).toEqual([]);
});
