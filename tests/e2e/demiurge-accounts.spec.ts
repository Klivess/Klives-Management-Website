import { expect, test, type Page } from '@playwright/test';
import { dashboardTestOrigin, installDashboardApiMock } from './fixtures/dashboard-api';
import { mePayload } from './fixtures/permissions';

/*
 * Reported 2026-11-11: a profile without the permission could tick "Reveal secrets" on Accounts and
 * read every agent password. The page now reveals one secret at a time, only for a profile holding
 * accounts.secrets.reveal, and the server refuses everyone else (AccountSecretsRevealGateTests).
 */

const accounts = [
  { accountID: 'acc-1', serviceKey: 'example-social.test', serviceDisplay: 'Example Social', username: 'studio_one', email: 'studio.one@klive.dev', description: 'Publishing account for the studio page.', notes: '', status: 'Active', createdBy: 'steward:p-1', owners: ['steward:p-1', 'KliveAgent'], createdAt: new Date(Date.now() - 20 * 86_400_000).toISOString(), updatedAt: new Date().toISOString(), lastUsedAt: new Date(Date.now() - 3_600_000).toISOString(), secrets: [{ name: 'password', value: '••••••', placeholder: '{account:example-social.test/studio_one/password}', updatedAt: new Date().toISOString() }] },
  { accountID: 'acc-2', serviceKey: 'example-shop.test', serviceDisplay: 'Example Shop', username: 'seller@klive.dev', email: 'seller@klive.dev', description: '', notes: 'Payouts need a verified email.', status: 'Banned', createdBy: 'steward:p-2', owners: [], createdAt: new Date(Date.now() - 40 * 86_400_000).toISOString(), updatedAt: new Date().toISOString(), secrets: [{ name: 'password', value: '••••••', placeholder: '{account:example-shop.test/seller@klive.dev/password}', updatedAt: new Date().toISOString() }] },
];

async function setup(page: Page, permissions?: string[]) {
  const overrides = permissions
    ? { '/KMProfiles/me': mePayload({ rank: 4, permissions, userId: 'e2e-viewer', name: 'Viewer Fixture' }) }
    : {};
  await installDashboardApiMock(page, permissions ? 'Admin' : 'Klives', overrides);
  await page.context().addCookies([{ name: 'password', value: permissions ? 'e2e-admin' : 'e2e-klives', url: dashboardTestOrigin }]);
  const state = { requested: [] as string[], mutations: [] as { path: string; body: any }[] };
  await page.route('https://klive.dev/accounts/**', async route => {
    const url = new URL(route.request().url());
    state.requested.push(url.pathname + url.search);
    const json = (value: any, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
    if (url.pathname === '/accounts/list') return json(accounts);
    if (url.pathname === '/accounts/secret') return json({ accountID: url.searchParams.get('accountID'), name: url.searchParams.get('name'), value: 'fixture-pass-1' });
    if (route.request().method() === 'POST') { state.mutations.push({ path: url.pathname, body: route.request().postDataJSON() }); return json({ updated: true, deleted: true }); }
    return route.fallback();
  });
  await page.route('https://klive.dev/demiurge/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/demiurge/list') return route.fulfill({ contentType: 'application/json', body: JSON.stringify([{ stewardID: 'p-1', name: 'Studio page', status: 'Active' }]) });
    if (url.pathname === '/demiurge/computers/health') return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ available: true }) });
    return route.fallback();
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.goto('/demiurge/accounts', { waitUntil: 'domcontentloaded' });
    try { await expect(page.getByTestId('accounts-table')).toBeVisible({ timeout: 20_000 }); break; }
    catch (e) { if (attempt === 2) throw e; }
  }
  return state;
}

test('the owner reveals one secret at a time, copies it and manages records', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  const state = await setup(page);
  const row = page.locator('[data-account-id="acc-1"]');
  await expect(row).toContainText('Studio page');
  await expect(row.getByLabel('password for example-social.test', { exact: true })).toHaveText('••••••••');
  await row.getByRole('button', { name: 'Reveal the password for example-social.test' }).click();
  await expect(row.getByLabel('password for example-social.test', { exact: true })).toHaveText('fixture-pass-1');
  expect(state.requested.filter(p => p.startsWith('/accounts/secret'))).toEqual(['/accounts/secret?accountID=acc-1&name=password']);
  expect(state.requested.some(p => p.includes('revealSensitive'))).toBe(false);
  await page.screenshot({ path: testInfo.outputPath('accounts.png'), fullPage: true });
  await row.getByRole('button', { name: 'Hide the password for example-social.test' }).click();
  await expect(row.getByLabel('password for example-social.test', { exact: true })).toHaveText('••••••••');

  await page.locator('[data-account-id="acc-2"]').getByRole('button', { name: 'Delete example-shop.test seller@klive.dev' }).click();
  await page.getByRole('dialog', { name: 'Delete this account record?' }).getByRole('button', { name: 'Delete' }).click();
  await expect.poll(() => state.mutations.at(-1)).toEqual({ path: '/accounts/delete', body: { accountID: 'acc-2' } });
  await expect(page.locator('[data-account-id="acc-2"]')).toHaveCount(0);
});

test('a profile that may only view the registry gets no way to reveal or edit', async ({ page }) => {
  const state = await setup(page, ['accounts.registry.read', 'demiurge.overview.view']);
  const row = page.locator('[data-account-id="acc-1"]');
  await expect(row).toContainText('studio_one');
  await expect(row.getByRole('button', { name: /Reveal the password/ })).toHaveCount(0);
  await expect(row.getByRole('button', { name: /Copy the password for/ })).toHaveCount(0);
  await expect(row.getByRole('button', { name: /Delete/ })).toHaveCount(0);
  await expect(page.getByText('Your profile can see which accounts exist, not their secrets.')).toBeVisible();
  // The placeholder (what agents type) is not a secret and stays copyable.
  await expect(row.getByRole('button', { name: 'Copy the password placeholder for example-social.test' })).toBeVisible();
  expect(state.requested.some(p => p.startsWith('/accounts/secret') || p.includes('revealSensitive'))).toBe(false);
  const text = await page.getByTestId('accounts-table').innerText();
  expect(text).not.toMatch(/steward:|p-1|acc-1/);
});

test('right-click on an account offers what its buttons do, and never shows a secret', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 1500, height: 1000 });
  const state = await setup(page);
  const row = page.locator('[data-account-id="acc-1"]');
  const menu = page.getByTestId('menu'), item = (name: string) => menu.getByRole('menuitem', { name, exact: true });
  const secret = row.getByLabel('password for example-social.test', { exact: true });

  await row.click({ button: 'right' });
  await expect(menu).toContainText('Example Social · studio_one');
  await expect(item('Open Studio page')).toHaveAttribute('href', '/demiurge/p-1');
  await expect(item('Open its mailbox')).toHaveAttribute('href', /klivemail\?mailbox=studio/);
  await item('Reveal the password').click();
  await expect(secret).toHaveText('fixture-pass-1');
  expect(state.requested.filter(p => p.startsWith('/accounts/secret'))).toEqual(['/accounts/secret?accountID=acc-1&name=password']);

  // While it is on screen the menu still only names it.
  await row.click({ button: 'right' });
  await expect(item('Hide the password')).toBeVisible();
  expect(await menu.evaluate(el => el.outerHTML)).not.toContain('fixture-pass-1');
  await item('Hide the password').click();
  await expect(secret).toHaveText('••••••••');

  // Copying fetches it without showing it.
  await row.click({ button: 'right' });
  await item('Copy the password').click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('fixture-pass-1');
  await expect(secret).toHaveText('••••••••');
  await row.click({ button: 'right' });
  await item('Copy the password placeholder').click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('{account:example-social.test/studio_one/password}');

  await row.click({ button: 'right' });
  await expect(item('Mark as active')).toHaveCount(0);
  await item('Mark as dead').click();
  await expect.poll(() => state.mutations.at(-1)).toEqual({ path: '/accounts/update', body: { accountID: 'acc-1', status: 'Dead' } });
  await row.click({ button: 'right' });
  await item('Delete…').click();
  await expect(page.getByRole('dialog', { name: 'Delete this account record?' })).toBeVisible();
  expect(state.mutations.some(m => m.path === '/accounts/delete')).toBe(false);
});

test('right-click gives a view-only profile nothing its page does not', async ({ page }) => {
  const state = await setup(page, ['accounts.registry.read', 'demiurge.overview.view']);
  await page.locator('[data-account-id="acc-1"]').click({ button: 'right' });
  const menu = page.getByTestId('menu');
  await expect(menu.getByRole('menuitem', { name: 'Copy the password placeholder', exact: true })).toBeVisible();
  for (const name of [/^Reveal/, /^Hide/, /^Copy the password$/, /^Mark as/, /^Delete/, /^Notes/]) await expect(menu.getByRole('menuitem', { name })).toHaveCount(0);
  expect(state.requested.some(p => p.startsWith('/accounts/secret'))).toBe(false);
});
