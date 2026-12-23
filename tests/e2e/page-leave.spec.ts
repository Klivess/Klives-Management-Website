import { expect, test, type Page } from '@playwright/test';
import { openDashboard } from './fixtures/dashboard-api';

test.describe.configure({ timeout: 150_000 });
const LOAD = { timeout: 30_000 }; // the dev server compiles a page when it is first opened

// What a page puts in <head> goes with the page, whichever way it was left (plugins/page-leave.client.ts).
const go = (page: Page, path: string) => page.evaluate(to => (document.querySelector('#__nuxt') as any).__vue_app__.$nuxt.$router.push(to), path);
const waiting = (page: Page) => page.evaluate(() => Boolean((document.querySelector('#__nuxt') as any).__vue_app__.$nuxt['~transitionPromise']));

// The account page draws a list of sessions; one that breaks while drawing stops every later page change on the dev server.
const open = async (page: Page) => {
  page.on('pageerror', error => console.log(`page error at ${page.url()}: ${error.message}`));
  await openDashboard(page, 'Klives', { overrides: { '/KMProfiles/sessions/mine': [], '/KMProfiles/sessions': [] } });
};

test('an old KliveGames link does not leave its title on the pages opened after it', async ({ page }) => {
  await open(page);
  await page.goto('/klivegames/abc');
  await expect(page).toHaveURL(/\/klivegames(\?|$)/, LOAD);
  await expect(page).toHaveTitle('KliveGames', LOAD);
  await go(page, '/account');
  await expect(page).toHaveTitle('KM: Account', LOAD);
  await expect.poll(() => waiting(page)).toBe(false);
});

test('Demiurge takes its title and colours with it when the next page has another layout', async ({ page }) => {
  await open(page);
  await go(page, '/omnitrader');
  await expect(page).toHaveURL(/\/omnitrader/, LOAD);
  await go(page, '/demiurge');
  await expect(page.locator('html')).toHaveClass(/dmx-theme/, LOAD);
  await go(page, '/shared/abc');
  await expect(page).toHaveURL(/\/shared\/abc/, LOAD);
  await expect(page.locator('html')).not.toHaveClass(/dmx-theme/);
  await go(page, '/account');
  await expect(page).toHaveTitle('KM: Account', LOAD);
  await expect.poll(() => waiting(page)).toBe(false);
});
