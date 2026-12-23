import { expect, test, type Page } from '@playwright/test';
import { dashboardTestOrigin, installDashboardApiMock } from './fixtures/dashboard-api';

/**
 * Removing an agent is instant, destroys a container, and cannot be undone — so the UI's job is to
 * state the cost BEFORE the click and account for what happened after it. These tests pin exactly
 * that: that the confirm names what is in flight, that the Commander is never offered up, that a cap
 * reduction warns before it retires anyone, and that preserved work is visible rather than implied.
 */

const stewardID = 'steward-roster';

function agent(over: Record<string, any> = {}) {
  return {
    agentID: 'w1', role: 'scraper', tier: 'Text', parentAgentID: 'commander',
    createdAt: '2026-09-12T09:00:00Z', mission: 'Task', workStatus: 'Running',
    objective: 'Scrape the supplier catalogue into a CSV',
    activeMilestoneIDs: [], lastReport: null, lastReportAt: null, lastWakeAt: '2026-09-12T11:55:00Z',
    isCommander: false, awake: false, reclaimable: false, helperAgentIDs: [],
    ...over,
  };
}

const commander = agent({
  agentID: 'commander', role: 'commander', parentAgentID: null, isCommander: true,
  objective: 'Coordinate the Steward to its approved goal.', awake: true,
});

async function setup(page: Page, options: {
  agents?: any[];
  handovers?: any[];
  cap?: number;
} = {}) {
  await installDashboardApiMock(page, 'Klives');
  await page.context().addCookies([{ name: 'password', value: 'e2e-klives', url: dashboardTestOrigin }]);

  const state = {
    agents: options.agents ?? [commander, agent()],
    handovers: options.handovers ?? [],
    cap: options.cap ?? 4,
    retireCalls: [] as any[],
    budgetCalls: [] as any[],
  };

  await page.routeWebSocket('wss://klive.dev/demiurge/events/stream**', () => { /* silent */ });
  await page.route('https://klive.dev/demiurge/**', async route => {
    const url = new URL(route.request().url());
    const json = (body: any) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON();
      if (url.pathname === '/demiurge/agents/retire') {
        state.retireCalls.push(body);
        const going = new Set<string>([body.agentID, ...(body.agentIDs ?? [])]);
        // Helpers leave with their parent, exactly as the backend expands the request.
        for (const a of state.agents) if (going.has(a.agentID)) for (const h of a.helperAgentIDs ?? []) going.add(h);
        state.agents = state.agents.filter(a => !going.has(a.agentID));
        return json({ ok: true, retired: [...going].map(id => ({ agentID: id, role: 'scraper' })), slotsFree: 2 });
      }
      if (url.pathname === '/demiurge/budget/update') {
        state.budgetCalls.push(body);
        const over = Math.max(0, state.agents.filter(a => !a.isCommander).length - (body.subAgentCap - 1));
        const doomed = state.agents.filter(a => !a.isCommander).slice(0, over);
        state.agents = state.agents.filter(a => !doomed.includes(a));
        state.cap = body.subAgentCap;
        return json({
          stewardID, name: 'Roster Steward', goal: 'g', status: 'Active',
          tokenBudgetUsd: body.tokenBudgetUsd, moneyBudgetUsd: body.moneyBudgetUsd,
          moneyAutonomousThresholdUsd: body.moneyAutonomousThresholdUsd, subAgentCap: body.subAgentCap,
          retiredAgents: doomed.map(a => ({
            handoverID: 'h-' + a.agentID, agentID: a.agentID, role: a.role,
            activeMilestoneIDs: a.activeMilestoneIDs ?? [], status: 'Open',
          })),
        });
      }
      return json({ ok: true });
    }

    if (url.pathname === '/demiurge/get') {
      return json({
        stewardID, name: 'Roster Steward', goal: 'Ship the thing', status: 'Active',
        createdAt: '2026-09-10T09:00:00Z', tokenBudgetUsd: 100, moneyBudgetUsd: 10,
        moneyAutonomousThresholdUsd: 2, subAgentCap: state.cap,
      });
    }
    if (url.pathname === '/demiurge/agents') return json(state.agents);
    if (url.pathname === '/demiurge/agents/handovers') return json(state.handovers);
    if (url.pathname === '/demiurge/containers') return json([]);
    if (url.pathname === '/demiurge/events') return json({ events: [], lastSequence: 0 });
    if (url.pathname === '/demiurge/ledger') return json({ tokenSpendUsd: 4, moneySpendUsd: 0 });
    if (url.pathname === '/demiurge/grandplan') return json({ current: null, versions: [] });
    if (url.pathname === '/demiurge/digest') return json({});
    return json([]);
  });

  await page.goto(`/demiurge/${stewardID}`);
  await expect(page.getByRole('heading', { name: 'Roster Steward' })).toBeVisible();
  return state;
}

async function openAgentsTab(page: Page) {
  await page.getByRole('tab', { name: 'Agents' }).click();
  await expect(page.locator('.ap-list')).toBeVisible();
}

/** An agent's own actions are beside the picture of the team, once it is chosen. */
async function chooseAgent(page: Page, name: string) {
  await page.locator('.ap-item').filter({ hasText: name }).getByRole('button').click();
  await expect(page.locator('.ap-detail').getByRole('heading', { name })).toBeVisible();
}

/** Budgets live in the workspace rail, which the Agents tab shows (cap changes are roster changes). */
async function openBudgetEditor(page: Page) {
  await openAgentsTab(page);
  await page.locator('.budget-edit-btn').click();
  return page.getByLabel('Agent cap', { exact: true });
}

test('the roster shows slot arithmetic and offers Retire on workers but never the Commander', async ({ page }) => {
  await setup(page, { agents: [commander, agent()], cap: 4 });
  await openAgentsTab(page);

  await expect(page.locator('.ap-slots')).toContainText('2 of 4 slots');
  await expect(page.locator('.ap-slots')).toContainText('2 free');

  // The Commander is the agent work is handed BACK to, so retiring it is not offered at all.
  await chooseAgent(page, 'Commander');
  await expect(page.locator('.ap-retire')).toHaveCount(0);
  await chooseAgent(page, 'Scraper');
  await expect(page.locator('.ap-detail .ap-retire')).toHaveCount(1);
});

test('the right-click menu of an agent offers Retire with the same confirm, and never on the Commander', async ({ page }) => {
  const state = await setup(page, { agents: [commander, agent()] });
  await openAgentsTab(page);
  const menu = page.getByTestId('menu');

  await page.locator('.ap-item').filter({ hasText: 'Commander' }).getByRole('button').click({ button: 'right' });
  await expect(menu.getByRole('menuitem', { name: 'Show details' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: /Retire/ })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.locator('.ap-item').filter({ hasText: 'Scraper' }).getByRole('button').click({ button: 'right' });
  await menu.getByRole('menuitem', { name: /Retire/ }).click();
  await expect(page.locator('.ap-modal')).toBeVisible();
  expect(state.retireCalls).toHaveLength(0);
});

test('the confirm names what retiring an agent would interrupt', async ({ page }) => {
  await setup(page, {
    agents: [commander, agent({
      awake: true, mission: 'Standing', activeMilestoneIDs: ['m2', 'm3'], helperAgentIDs: ['h9'],
    }), agent({ agentID: 'h9', role: 'price checker', parentAgentID: 'w1', createdAt: '2026-09-12T10:00:00Z' })],
  });
  await openAgentsTab(page);
  await chooseAgent(page, 'Scraper');
  await page.locator('.ap-retire').click();

  const modal = page.locator('.ap-modal');
  await expect(modal).toBeVisible();
  await expect(modal).toContainText('working right now');
  await expect(modal).toContainText('owns 2 milestones');
  await expect(modal).toContainText('ongoing duty');
  // The helper goes with it, by name: ids mean nothing to a person.
  await expect(modal).toContainText('Price checker');
  await expect(modal).not.toContainText(/m2|h9/);
  // And it says the work survives, because otherwise this reads as destroying the work itself.
  await expect(modal).toContainText('preserved');
});

test('a clean worker is described as a clean removal', async ({ page }) => {
  await setup(page, { agents: [commander, agent({ awake: false, reclaimable: true })] });
  await openAgentsTab(page);
  await chooseAgent(page, 'Scraper');
  await page.locator('.ap-retire').click();

  await expect(page.locator('.ap-modal')).toContainText('Nothing in flight');
});

test('confirming retires the agent and it leaves the roster', async ({ page }) => {
  const state = await setup(page, { agents: [commander, agent()] });
  await openAgentsTab(page);
  await chooseAgent(page, 'Scraper');
  await page.locator('.ap-retire').click();
  await page.locator('.ap-modal-note input').fill('too expensive for what it produced');
  await page.getByRole('button', { name: 'Retire now' }).click();

  await expect(page.locator('.ap-modal')).toHaveCount(0);
  await expect(page.locator('.ap-item')).toHaveCount(1);
  expect(state.retireCalls).toHaveLength(1);
  expect(state.retireCalls[0].agentID).toBe('w1');
  // The note reaches the Commander, so it must actually be sent.
  expect(state.retireCalls[0].note).toBe('too expensive for what it produced');
});

test('unclaimed work from retired agents is shown above the roster', async ({ page }) => {
  await setup(page, {
    handovers: [{
      handoverID: 'h1', agentID: 'w9', role: 'researcher', reason: 'CapLowered', status: 'Open',
      mission: 'Task', objective: 'Compare the three supplier APIs',
      activeMilestoneIDs: ['m4'], deliverablePaths: ['outputs/compare.md'],
      openDirectives: 1, interruptedMidWake: true, retiredAt: '2026-09-12T11:00:00Z',
    }],
  });
  await openAgentsTab(page);

  const panel = page.locator('.ap-handovers');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('Researcher');
  await expect(panel).toContainText('Its place was removed when the team was made smaller');
  await expect(panel).toContainText('Compare the three supplier APIs');
  await expect(panel).toContainText('1 milestone without an owner');
  await expect(panel).toContainText('Cut off in the middle of its work');
});

test('lowering the cap below the roster warns first, then reports who was retired', async ({ page }) => {
  const state = await setup(page, {
    agents: [commander, agent({ agentID: 'w1' }), agent({ agentID: 'w2', role: 'price checker', activeMilestoneIDs: ['m7'] })],
    cap: 4,
  });

  const capInput = await openBudgetEditor(page);
  await capInput.fill('1');

  // The warning has to appear BEFORE saving — this is the whole point of the affordance.
  const warn = page.locator('.bf-warn');
  await expect(warn).toBeVisible();
  await expect(warn).toContainText('2 agents will be retired immediately');
  await expect(warn).toContainText('no work is lost');
  await expect(page.getByRole('button', { name: 'Save and retire 2' })).toBeVisible();

  await page.getByRole('button', { name: 'Save and retire 2' }).click();

  const summary = page.locator('.bf-retired');
  await expect(summary).toBeVisible();
  await expect(summary).toContainText('scraper');
  await expect(summary).toContainText('price checker');
  await expect(summary).not.toContainText(/\bw[12]\b/);
  await expect(summary).toContainText('1 milestone now unowned');
  expect(state.budgetCalls[0].subAgentCap).toBe(1);
});

test('raising the cap retires nobody and shows no warning', async ({ page }) => {
  await setup(page, { agents: [commander, agent()], cap: 4 });

  await (await openBudgetEditor(page)).fill('8');

  await expect(page.locator('.bf-warn')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save budgets' })).toBeVisible();
});
