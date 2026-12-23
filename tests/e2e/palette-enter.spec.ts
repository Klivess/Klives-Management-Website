import { expect, test, type Page } from '@playwright/test';
import { openAdmin } from './fixtures/admin-api';
import { mockDeployApi } from './fixtures/deploy-api';
import { dashboardTestOrigin, openDashboard } from './fixtures/dashboard-api';
import { openKliveAgent } from './fixtures/kliveagent-api';
import { openCloud } from './fixtures/klivecloud-api';
import { openGames } from './fixtures/klivegames-api';
import { openLlm } from './fixtures/klivellm-api';
import { openMail } from './fixtures/klivemail-api';
import { openTech } from './fixtures/klivetech-api';
import { openDefence } from './fixtures/omnidefence-api';
import { openOmniscience } from './fixtures/omniscience-api';
import { loadPage, mockV3 } from './fixtures/omniscience-v3-api';
import { openTumblr } from './fixtures/omnitumblr-api';
import { installProfilesApiMock, signIn } from './fixtures/profiles-api';
import { openTripwires } from './fixtures/tripwires-api';

/**
 * Every command palette, opened before the names it searches have been read: a name typed then, and
 * Enter, opens the match once the names are in. The read is held in the page itself, so each system
 * keeps its own fake API. CS2, OmniBlox, Demiurge and MemeScraper have the same case in their own specs.
 */
test.describe.configure({ timeout: 90_000 });

/** Holds every call whose address or body names one of `parts` (a batch included) until the returned function runs. */
async function holdReads(page: Page, ...parts: string[]) {
  await page.addInitScript((held) => {
    const w = window as any;
    const released = new Promise<void>((resolve) => { w.__releaseReads = resolve; });
    const real = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const text = `${url} ${typeof init?.body === 'string' ? init.body : ''}`;
      if (held.some(part => text.includes(part))) await released;
      return real(input, init);
    };
  }, parts);
  return () => page.evaluate(() => (window as any).__releaseReads());
}

const signedIn = (page: Page) => page.context().addCookies([{ name: 'km_session', value: 'kms_e2e', url: dashboardTestOrigin }]);

interface Case {
  name: string;
  open: (page: Page) => Promise<unknown>;
  hold: string[];
  /** The palette's test id, or a selector. */
  palette: string;
  names: string;
  type: string;
  opens: (page: Page) => Promise<void>;
}

const CASES: Case[] = [
  {
    name: 'Admin', open: page => openAdmin(page), hold: ['/GeneralBotStatistics/GetFrontpageStats'], palette: 'adm-palette', names: 'services', type: 'restart klivea',
    // A restart still asks for its second Enter.
    opens: async page => { await expect(page.locator('.adm-cmd').first()).toContainText('Press Enter again to confirm'); },
  },
  {
    name: 'Home', open: page => openDashboard(page, 'Klives'), hold: ['/demiurge/list'], palette: 'home-palette', names: 'Stewards and services', type: 'supplier',
    opens: async page => { await expect(page).toHaveURL(/\/demiurge\/[^/]+$/, { timeout: 30_000 }); },
  },
  {
    name: 'Profiles', open: async page => { await installProfilesApiMock(page); await signIn(page.context()); await page.goto('/administration/profiles'); },
    hold: ['/KMProfiles/profiles', '/KMProfiles/list'], palette: 'pfx-palette', names: 'profiles', type: 'suspend alex',
    opens: async page => { await expect(page.getByRole('dialog', { name: 'Suspend Alex Moreno' })).toBeVisible(); },
  },
  {
    name: 'KliveAgent', open: page => openKliveAgent(page), hold: ['/kliveagent/conversations'], palette: 'kax-palette', names: 'conversations', type: 'tumblr keys',
    opens: async page => { await expect(page).toHaveURL(/conversation=conv_mine_older/); },
  },
  {
    name: 'KliveCloud', open: page => openCloud(page), hold: ['/KliveCloud/GetFolderTree'], palette: 'kcl-palette', names: 'files', type: 'invoices',
    opens: async page => { await expect(page).toHaveURL(/\/klivecloud\?f=\d+/); },
  },
  {
    name: 'KliveGames', open: page => openGames(page), hold: ['/klivegames/overview'], palette: '.kgx-palette', names: 'servers', type: 'wasteland',
    opens: async page => { await expect(page.getByTestId('hero-name')).toHaveText('Wasteland'); },
  },
  {
    name: 'KliveLLM', open: page => openLlm(page), hold: ['/klivellm/routing', '/klivellm/routers'], palette: 'llx-palette', names: 'services and routers', type: 'huggingface',
    opens: async page => { await expect(page.getByRole('dialog')).toContainText('HuggingFace'); },
  },
  {
    name: 'KliveMail', open: page => openMail(page), hold: ['/klivemail/mailboxes'], palette: 'kml-palette', names: 'addresses', type: 'writer',
    opens: async page => { await expect(page.getByTestId('kml-list-title')).toHaveText('Avery Reed'); },
  },
  {
    name: 'KliveTech', open: page => openTech(page), hold: ['/klivetech/GetAllGadgets'], palette: 'ktx-palette', names: 'gadgets', type: 'desk lamp',
    opens: async page => { await expect(page.getByTestId('ktx-palette')).toHaveCount(0); },
  },
  {
    name: 'OmniDefence', open: page => openDefence(page), hold: ['/omnidefence/ip-map'], palette: 'odx-palette', names: 'addresses', type: '100.52',
    opens: async page => { await expect(page.getByTestId('odx-sheet-ip')).toHaveText('198.51.100.52'); },
  },
  {
    name: 'Omniscience', open: page => openOmniscience(page), hold: ['/omniscience/workspace/search'], palette: 'omx-palette', names: 'people and facts', type: 'bo',
    opens: async page => { await expect(page.getByTestId('omx-dossier-name')).toHaveText('Bo Example'); },
  },
  {
    name: 'Omniscience v3', open: async page => { await signedIn(page); await mockV3(page); await loadPage(page, '/omniscience-v3'); },
    hold: ['/omniscience/v3/tactics', '/omniscience/v3/people'], palette: '.omni-palette', names: 'people and tactics', type: 'set alg',
    opens: async page => { await expect(page).toHaveURL(/\/omniscience-v3\/tactics\?tactic=x27\.setalgebra/); },
  },
  {
    name: 'OmniTrader Deploy',
    open: async page => { await signedIn(page); await mockDeployApi(page); await page.goto('/omnitrader/strategies'); },
    hold: ['/deploy/catalog'], palette: 'dpl-palette', names: 'deployments and strategies', type: 'gold',
    opens: async page => { await expect(page.getByTestId('dpl-plan')).toContainText('Gold MACD exits'); },
  },
  {
    name: 'OmniTumblr', open: page => openTumblr(page), hold: ['/omnitumblr/overview'], palette: 'tmb-palette', names: 'blogs and posts', type: 'goose',
    opens: async page => { await expect(page.getByTestId('tmb-post-sheet')).toContainText('on @sideblog'); },
  },
  {
    name: 'Tripwires', open: page => openTripwires(page), hold: ['/tripwires'], palette: 'twx-palette', names: 'tripwires', type: 'forum post',
    opens: async page => { await expect(page).toHaveURL(/tw2capped/); },
  },
];

/** Opens a palette from the keyboard. The key only works once the page listens; pressed again it would close it, so look first. */
async function openPalette(page: Page, selector: string) {
  const palette = selector.startsWith('.') ? page.locator(selector) : page.getByTestId(selector);
  const input = palette.locator('input').first();
  await expect(async () => {
    if (!await input.isVisible()) await page.keyboard.press('Control+k');
    await expect(input).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 40_000 });
  return { palette, input, status: palette.getByTestId('palette-status') };
}

for (const item of CASES) {
  test(`${item.name}: Enter before the names are in opens the match once they are`, async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 1000 });
    const release = await holdReads(page, ...item.hold);
    await item.open(page);

    const { palette, input, status } = await openPalette(page, item.palette);
    await input.fill(item.type);
    await expect(status).toHaveText(`Reading ${item.names}…`);
    await page.keyboard.press('Enter');
    await expect(status).toHaveText(`Reading ${item.names}… the first match opens when they are in.`);
    await expect(palette).toBeVisible();
    await release();
    await item.opens(page);
    await expect(status).toHaveCount(0);
  });
}

test.describe('pointing at a row before the names are in', () => {
  test('KliveMail: Enter runs the highlighted row the mouse is on', async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 1000 });
    const release = await holdReads(page, '/klivemail/mailboxes');
    await openMail(page);
    const { palette, input, status } = await openPalette(page, 'kml-palette');
    await input.fill('st');
    await expect(status).toHaveText('Reading addresses…');
    await palette.getByTestId('cmd-search').hover();
    await page.keyboard.press('Enter');
    await expect(palette).toHaveCount(0);
    await release();
    await expect(page.getByTestId('kml-list-title')).toHaveText('Search');
  });

  test('Omniscience: Enter runs another row the mouse is on', async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 1000 });
    await holdReads(page, '/omniscience/workspace/search');
    await openOmniscience(page);
    const { palette, input, status } = await openPalette(page, 'omx-palette');
    await input.fill('bo');
    await expect(status).toHaveText('Reading people and facts…');
    await palette.getByRole('button', { name: 'Ask: bo' }).hover();
    await page.keyboard.press('Enter');
    await expect(palette).toHaveCount(0);
    await expect(page).toHaveURL(/view=ask/);
    await expect(page).toHaveURL(/q=bo/);
  });

  test('KliveGames: Enter runs another row the mouse is on', async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 1000 });
    await holdReads(page, '/klivegames/overview');
    await openGames(page);
    const { palette, input, status } = await openPalette(page, '.kgx-palette');
    // Both rows have these letters only in order.
    await input.fill('srv');
    await expect(status).toHaveText('Reading servers…');
    const second = palette.getByRole('option').nth(1);
    await expect(second).toContainText('Deploy a server');
    await second.hover();
    await page.keyboard.press('Enter');
    await expect(palette).toHaveCount(0);
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('KliveMail: a list redrawn under a still pointer is no choice, so Enter still waits', async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 1000 });
    const release = await holdReads(page, '/klivemail/mailboxes');
    await openMail(page);
    const { palette, input, status } = await openPalette(page, 'kml-palette');
    await input.fill('stray');
    await palette.getByTestId('cmd-search').hover();
    await input.fill('');
    await expect(palette.getByRole('option').nth(3)).toBeVisible();
    await input.fill('stray');
    await expect(palette.getByRole('option')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(status).toContainText('the first match opens when they are in');
    // Moving on the row that is highlighted already does not take the Enter back.
    const row = (await palette.getByTestId('cmd-search').boundingBox())!;
    await page.mouse.move(row.x + 40, row.y + row.height / 2);
    await expect(status).toContainText('the first match opens when they are in');
    await release();
    await expect(palette).toHaveCount(0);
    await expect(page.getByTestId('kml-list-title')).toHaveText('stray');
  });

  test('Omniscience: moving to another row takes back an Enter that waits', async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 1000 });
    const release = await holdReads(page, '/omniscience/workspace/search');
    await openOmniscience(page);
    const { palette, input, status } = await openPalette(page, 'omx-palette');
    await input.fill('bo');
    await expect(status).toHaveText('Reading people and facts…');
    await page.keyboard.press('Enter');
    await expect(status).toContainText('the first match opens when they are in');
    await palette.getByRole('button', { name: 'Ask: bo' }).hover();
    await expect(status).toHaveText('Reading people and facts…');
    await release();
    await expect(status).toHaveCount(0);
    await expect(palette.getByRole('button', { name: /Bo Example/ }).first()).toBeVisible();
    await expect(page.getByTestId('omx-dossier-name')).toHaveCount(0);
  });
});
