import { expect, test, type Page } from '@playwright/test';
import { BOOT, apiOrigin, mockApi } from './fixtures/omnitrader-api';

/** Reducing exposure on the Risk page: what stays open is named, before the orders and after them. */

test.describe.configure({ timeout: 120_000 });

test.beforeEach(async ({ context }) => {
  const origin = new URL(process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${process.env.PLAYWRIGHT_PORT ?? '4173'}`).origin;
  await context.addCookies([{ name: 'km_session', value: 'kms_e2e', url: origin }]);
});

const position = (over: Record<string, unknown>) => ({
  InstrumentId: 'i-btc', DisplayName: 'Bitcoin', Venue: 'Kraken', Environment: 'Live', AccountId: 'main', Quantity: 0.5, ClosingSide: 'Sell',
  Notional: 30_000, UnrealizedPnL: 120, Skip: null, ...over,
});
const held = position({ InstrumentId: 'i-eth', DisplayName: 'Ether', Skip: 'held by a running session' });

async function openRisk(page: Page, answers: { preview: unknown; execute: unknown }) {
  await mockApi(page);
  await page.route(url => url.pathname.startsWith('/api/omnitrader/firm/risk'), async route => {
    const request = route.request();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'Authorization, Content-Type, X-Klive-Client, X-Klive-Page, Cache-Control' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers, body: '' });
    const path = new URL(request.url()).pathname;
    const body = path.endsWith('/reduce/preview') ? answers.preview : path.endsWith('/reduce/execute') ? answers.execute
      : { Controls: { SafeModeActive: false, KillSwitches: [] }, Limits: {}, Portfolio: { ExposureByInstrument: {}, ExposureByVenue: {}, DailyPnLByStrategy: {} }, Utilisation: { Gross: 0, Net: 0, DailyLoss: 0, Drawdown: 0 }, Decisions: [] };
    return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('/omnitrader/risk');
  await expect(page.getByRole('heading', { name: /Risk/ }).first()).toBeVisible(BOOT);
  await page.getByRole('button', { name: /preview/i }).first().click();
}

const preview = (Positions: unknown[], Skipped?: unknown[]) => ({ Positions, Skipped, TotalNotional: 30_000, ExpectedRealized: 120, ConfirmToken: 'tok-1', Warning: 'Closing orders go through the risk engine.' });

test('a book that cannot be closed from here is not called empty', async ({ page }) => {
  await openRisk(page, { preview: preview([], [held]), execute: {} });
  await expect(page.getByTestId('reduce-skipped')).toContainText('Ether on main: held by a running session');
  await expect(page.getByText('Nothing can be closed from here')).toBeVisible();
  await expect(page.getByText('No open positions match this filter.')).toHaveCount(0);
});

test('refused orders and positions left open are not reported as closed', async ({ page }) => {
  await openRisk(page, {
    preview: preview([position({}), position({ AccountId: 'second' })], [held]),
    execute: {
      Requested: 2, Skipped: [held],
      Results: [{ InstrumentId: 'i-btc', AccountId: 'main', Submitted: true }, { InstrumentId: 'i-btc', AccountId: 'second', Submitted: false, Message: 'refused: the kill switch is on' }],
    },
  });
  await page.locator('#reduce-token').fill('tok-1');
  await page.getByRole('button', { name: /^Close 2 position/ }).click();
  const box = page.locator('.swal2-popup');
  await expect(box).toContainText('Not everything is being closed');
  await expect(box).toContainText('1 of 2 closing order(s) went through');
  await expect(box).toContainText('Bitcoin on second: refused: the kill switch is on');
  await expect(box).toContainText('Ether on main: held by a running session');
  await expect(box.locator('.swal2-icon.swal2-warning')).toBeVisible();
});

test('an order the venue rejected is not counted as closing, though it was sent', async ({ page }) => {
  await openRisk(page, {
    preview: preview([position({})]),
    execute: { Requested: 1, Skipped: [], Results: [{ InstrumentId: 'i-btc', AccountId: 'main', Submitted: true, State: 'Rejected', Message: 'EOrder:Insufficient funds' }] },
  });
  await page.locator('#reduce-token').fill('tok-1');
  await page.getByRole('button', { name: /^Close 1 position/ }).click();
  const box = page.locator('.swal2-popup');
  await expect(box).toContainText('No closing order went through');
  await expect(box).toContainText('0 of 1 closing order(s) went through');
  await expect(box.locator('li')).toHaveText(['Bitcoin on main: EOrder:Insufficient funds']);
  await expect(box.locator('.swal2-icon.swal2-warning')).toBeVisible();
});

test('an order whose outcome is unknown is sent to the Execution page, not called open or closed', async ({ page }) => {
  await openRisk(page, {
    preview: preview([position({}), position({ AccountId: 'second' })]),
    execute: {
      Requested: 2, Skipped: [],
      Results: [{ InstrumentId: 'i-btc', AccountId: 'main', Submitted: true, State: 'Filled' }, { InstrumentId: 'i-btc', AccountId: 'second', Submitted: true, State: 'Unknown', Message: 'the request timed out' }],
    },
  });
  await page.locator('#reduce-token').fill('tok-1');
  await page.getByRole('button', { name: /^Close 2 position/ }).click();
  const box = page.locator('.swal2-popup');
  await expect(box).toContainText('Not every closing order is confirmed');
  await expect(box).toContainText('1 of 2 closing order(s) went through');
  await expect(box).toContainText('The outcome could not be confirmed');
  await expect(box).toContainText('check them on the Execution page before trying again');
  await expect(box.locator('li')).toHaveText(['Bitcoin on second: the request timed out']);
  await expect(box).not.toContainText('No closing order went through for');
  await expect(box.locator('.swal2-icon.swal2-warning')).toBeVisible();
});

test('a server from before skipped positions still reports a clean close', async ({ page }) => {
  await openRisk(page, { preview: preview([position({ AccountId: undefined })]), execute: { Requested: 1, Results: [{ InstrumentId: 'i-btc', Submitted: true }] } });
  await page.locator('#reduce-token').fill('tok-1');
  await page.getByRole('button', { name: /^Close 1 position/ }).click();
  await expect(page.locator('.swal2-popup')).toContainText('Closing orders submitted');
  await expect(page.locator('.swal2-popup .swal2-icon.swal2-success')).toBeVisible();
  await expect(page.locator('.swal2-popup li')).toHaveCount(0);
});
