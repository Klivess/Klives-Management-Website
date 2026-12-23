import { expect, test, type Page } from '@playwright/test';
import { openDashboard } from './fixtures/dashboard-api';

// What a page puts in <head>, and the scroll to the top, go with the page, whichever way it was left (plugins/page-leave.client.ts).
const go = (page: Page, path: string) => page.evaluate(to => (document.querySelector('#__nuxt') as any).__vue_app__.$nuxt.$router.push(to), path);
const waiting = (page: Page) => page.evaluate(() => Boolean((document.querySelector('#__nuxt') as any).__vue_app__.$nuxt['~transitionPromise']));

test('an old KliveGames link does not leave its title on the pages opened after it', async ({ page }) => {
  await openDashboard(page, 'Klives');
  await page.goto('/klivegames/abc');
  await expect(page).toHaveURL(/\/klivegames(\?|$)/);
  await expect(page).toHaveTitle('KliveGames');
  await go(page, '/account');
  await expect(page).toHaveTitle('KM: Account');
  await go(page, '/admin');
  await expect(page).toHaveTitle('KM: Admin');
  await expect.poll(() => waiting(page)).toBe(false);
});

test('Demiurge takes its title and colours with it when the next page has another layout', async ({ page }) => {
  await openDashboard(page, 'Klives');
  await go(page, '/omnitrader');
  await expect(page).toHaveURL(/\/omnitrader/);
  await go(page, '/demiurge');
  await expect(page.locator('html')).toHaveClass(/dmx-theme/);
  await go(page, '/shared/abc');
  await expect(page).toHaveURL(/\/shared\/abc/);
  await expect(page.locator('html')).not.toHaveClass(/dmx-theme/);
  await go(page, '/account');
  await expect(page).toHaveTitle('KM: Account');
  await expect.poll(() => waiting(page)).toBe(false);
});
