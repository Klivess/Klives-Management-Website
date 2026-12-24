import { expect, test, type Page } from '@playwright/test';
import { teamWorkspace } from './fixtures/demiurge-team';

/**
 * The plan, team and timeline pages: what each picture shows, that names stand where ids used to, and that the
 * right-click menus do exactly what the buttons do.
 */
const menu = (page: Page) => page.getByTestId('menu');
const item = (page: Page, name: string | RegExp) => menu(page).getByRole('menuitem', { name });
async function open(page: Page, tab: string) {
  const posts = await teamWorkspace(page);
  await page.goto(`/demiurge/storefront?tab=${tab}`);
  return posts;
}
const NO_IDS = /\b(m\d|s\d{1,2}|c\d|r\d|a-[0-9a-z]{6}|wake-\w+|h-1)\b/;

test('the plan is a road: the milestone being worked on is open, and any other opens with a click', async ({ page }) => {
  await open(page, 'plan');
  const plan = page.locator('.dplan');
  await expect(plan.locator('.dplan__mission')).toContainText('Build a mug shop');
  await expect(plan.locator('.dstone')).toHaveCount(8);
  await expect(plan.locator('.dstone[aria-pressed="true"]')).toContainText('Fifty listings live');
  await expect(plan.locator('.dplan__count')).toContainText('4 of 8 milestones reached, 3 of 5 success criteria met');

  await plan.locator('.dstone', { hasText: 'A logo people remember' }).click();
  await expect(plan.locator('.dplan__stone')).toContainText('The designer was retired half way');
  await expect(plan.getByRole('region', { name: 'Risks' }).getByRole('img', { name: 'High risk' })).toBeVisible();

  await plan.getByRole('button', { name: 'Version 1' }).click();
  await expect(plan.locator('.dstone')).toHaveCount(3);
  await expect(plan.locator('.dplan__state')).toContainText('Replaced by a later version');
  expect(await plan.innerText()).not.toMatch(NO_IDS);
});

test('a milestone, a risk and a second opinion each have a right-click menu', async ({ page }) => {
  await open(page, 'plan');
  await page.locator('.dstone', { hasText: 'Supplier tested' }).click({ button: 'right' });
  await expect(menu(page)).toContainText('Save picture');
  await item(page, 'Show details').click();
  await expect(page.locator('.dplan__stone')).toContainText('Both samples arrived');

  await page.locator('.dplan__risks li').first().click({ button: 'right' });
  await expect(item(page, 'Copy text')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: /ten designs or forty/ }).click({ button: 'right' });
  await item(page, 'Read what was said').click();
  await expect(page.getByRole('region', { name: 'The verdict' })).toContainText('Start with ten');
  await expect(page.getByRole('region', { name: 'What each one said' }).locator('article')).toHaveCount(3);
});

test('steps read as one path, and their menu sends what the buttons send', async ({ page }) => {
  const posts = await open(page, 'plan');
  const steps = page.locator('.dsteps');
  await expect(steps.getByRole('article', { name: 'Active step' })).toContainText('Put listings 31 to 40 live');
  await expect(steps).toContainText('6 of 12 steps done, 1 blocked');
  await steps.getByRole('button', { name: '6 steps done, 1 dropped' }).click();
  await expect(steps.getByRole('region', { name: 'Closed steps' })).toContainText('The first printer was good enough');
  expect(await steps.innerText()).not.toMatch(NO_IDS);

  const queued = steps.getByRole('list', { name: 'Queued steps' }).getByRole('listitem');
  await queued.nth(0).click({ button: 'right' });
  await expect(item(page, 'Move up')).toBeDisabled();
  await item(page, 'Move down').click();
  await expect.poll(() => posts.at(-1)).toEqual({ path: '/demiurge/steps/reorder', body: { stewardID: 'storefront', stepIDs: ['s10', 's9', 's11', 's12'] } });

  // The queue takes the next action once the last one is saved.
  const ready = () => expect(queued.nth(1).getByRole('button', { name: 'Make this the active step' })).toBeEnabled();
  await ready();
  await queued.nth(1).click({ button: 'right' });
  await item(page, 'Start this one now').click();
  await expect.poll(() => posts.at(-1)).toEqual({ path: '/demiurge/steps/activate', body: { stewardID: 'storefront', stepID: 's10' } });

  await ready();
  await steps.getByRole('article', { name: 'Active step' }).click({ button: 'right' });
  await item(page, 'Mark done').click();
  await expect.poll(() => posts.at(-1)?.body).toMatchObject({ stepID: 's8', result: 'done' });
});

test('the team is drawn with a line to every agent, and choosing one shows its detail', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await open(page, 'agents');
  await expect(page.locator('.ap-item')).toHaveCount(7);
  await expect(page.locator('.dteam__lines path')).toHaveCount(6);
  await expect(page.locator('.ap-detail')).toContainText('Commander');
  await expect(page.locator('.ap-item', { hasText: 'Price watcher' })).toContainText('Resting, back in 3h');
  await expect(page.locator('.ap-item', { hasText: 'Customer support' })).toContainText('Waiting for you');

  await page.locator('.ap-item', { hasText: 'Product photographer' }).getByRole('button').click();
  const detail = page.locator('.ap-detail');
  await expect(detail).toContainText('Retake the four pictures');
  await expect(detail).toContainText('2 milestones');
  await expect(detail).toContainText('Image editor');
  await expect(detail.getByRole('button', { name: 'Watch' })).toBeVisible();
  expect(await page.locator('.dteam').innerText()).not.toMatch(NO_IDS);

  // Every line ends at a face, in whatever row it landed.
  const misses = await page.evaluate(() => {
    const stage = document.querySelector('.dteam__stage')!.getBoundingClientRect();
    const faces = [...document.querySelectorAll('.ap-item:not(.is-commander) .dface')].map(f => { const r = f.getBoundingClientRect(); return [r.left + r.width / 2 - stage.left, r.top - stage.top]; });
    return [...document.querySelectorAll<SVGPathElement>('.dteam__lines path')].filter(p => { const e = p.getPointAtLength(p.getTotalLength()); return !faces.some(([x, y]) => Math.abs(x - e.x) < 2 && Math.abs(y - e.y) < 12); }).length;
  });
  expect(misses).toBe(0);
});

test('the timeline speaks plainly, and an event opens from a click or its menu', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await open(page, 'timeline');
  const mark = page.locator('.tl-mark[data-type="approval-requested"]');
  await expect(page.locator('.tl-names')).toContainText('Product photographer');
  await expect(page.locator('.tl-names')).toContainText('Former agent');
  await mark.hover();
  await expect(page.locator('.tl-say')).toContainText('Asked for your approval');
  await mark.click();
  const sheet = page.getByRole('dialog', { name: /Asked for your approval/ });
  await expect(sheet).toContainText('Refund a buyer $14.50');
  await expect(sheet.getByText('approval-requested')).toBeHidden();
  await sheet.getByText('The raw record').click();
  await expect(sheet.getByText('approval-requested')).toBeVisible();
  await page.keyboard.press('Escape');

  await mark.click({ button: 'right' });
  await item(page, 'Hide “Asked for your approval”').click();
  await expect(mark).toHaveCount(0);
  const family = page.getByRole('button', { name: 'Tools', exact: true });
  await family.click();
  await expect(page.locator('.tl-mark[data-family="tool"]')).toHaveCount(0);
  await family.click({ button: 'right' });
  await item(page, 'Show everything').click();
  await expect(mark).toHaveCount(1);
});

test('pointing at the timeline leaves its marks alone, and a mark still opens its own event after panning', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await open(page, 'timeline');
  const mark = page.locator('.tl-mark[data-type="approval-requested"]'), board = page.locator('.tl-canvas-wrap');
  await expect(mark).toBeVisible({ timeout: 30_000 });
  const box = (await board.boundingBox())!, before = (await mark.boundingBox())!;
  const y = box.y + box.height - 8; // under the lanes, where no mark is
  await page.mouse.move(box.x + 300, y);
  await page.mouse.down();
  await page.mouse.move(box.x + 360, y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await mark.boundingBox())!.x - before.x)).toBeGreaterThan(40); // panned, and no longer following

  // The dev build of Vue keeps an element's last drawing on it: a new one means the mark was drawn again.
  await page.evaluate(() => document.querySelectorAll<any>('.tl-mark').forEach(m => { m.__drawn = m.__vnode; }));
  for (let i = 0; i < 20; i++) await page.mouse.move(box.x + 100 + i * 9, y);
  const hair = page.locator('.tl-svg .hair');
  await expect.poll(async () => Math.abs((await hair.boundingBox())!.x - (box.x + 271))).toBeLessThan(3);
  await expect(page.locator('.tl-say')).toContainText(/\d\d:\d\d:\d\d/);
  expect(await page.evaluate(() => [...document.querySelectorAll<any>('.tl-mark')].filter(m => !m.__drawn || m.__drawn !== m.__vnode).length)).toBe(0);
  await page.mouse.move(box.x + 100, box.y - 40);
  await expect(hair).toHaveCount(0);

  await mark.click();
  await expect(page.getByRole('dialog', { name: /Asked for your approval/ })).toContainText('Refund a buyer $14.50');
  await page.keyboard.press('Escape');
  await page.locator('.tl-mark[data-type="wake-failed"]').click({ button: 'right' });
  await item(page, 'Show details').click();
  await expect(page.getByRole('dialog')).toContainText('The shop page did not answer for two minutes');
});
