import type { Page } from '@playwright/test';
import { dashboardTestOrigin, installDashboardApiMock } from './dashboard-api';

/** A Steward in the middle of its work: a team of seven, a plan of eight milestones, a queue, second opinions and a busy day. */
const now = Date.now(), M = 60_000, H = 60 * M, D = 24 * H;
const iso = (ago: number) => new Date(now - ago).toISOString();

export const teamAgent = (over: Record<string, any> = {}) => ({
  agentID: 'a-1f9c2e', role: 'copywriter', tier: 'Text', parentAgentID: 'commander', createdAt: iso(3 * D), mission: 'Task', workStatus: 'Running',
  objective: 'Write the product descriptions for the autumn mugs', activeMilestoneIDs: [], lastReport: null, lastReportAt: null, lastWakeAt: iso(40 * M),
  isCommander: false, awake: false, reclaimable: false, helperAgentIDs: [], ...over,
});
export const teamAgents = [
  teamAgent({ agentID: 'commander', role: 'commander', parentAgentID: null, isCommander: true, awake: true, tier: 'TextImage', createdAt: iso(21 * D), mission: 'Standing',
    objective: 'Get the autumn range live and the first ten orders out of the door', activeMilestoneIDs: ['m5'], lastReport: 'Thirty-one of fifty listings are live. The photographer is redoing four pictures that came out too dark, and prices are checked against six other shops every morning.', lastReportAt: iso(12 * M), helperAgentIDs: ['a-1f9c2e', 'a-77b0aa', 'a-90cc12', 'a-c3d4e5', 'a-e6f7a8'] }),
  teamAgent({ awake: true, activeMilestoneIDs: ['m5'], lastReport: 'Finished the descriptions for the fox and heron mugs. Starting on the owl set next.', lastReportAt: iso(9 * M) }),
  teamAgent({ agentID: 'a-77b0aa', role: 'product photographer', tier: 'TextImage', createdAt: iso(5 * D), awake: true, objective: 'Retake the four pictures that came out too dark', activeMilestoneIDs: ['m5', 'm4'], helperAgentIDs: ['a-b1b2b3'] }),
  teamAgent({ agentID: 'a-90cc12', role: 'price watcher', createdAt: iso(9 * D), mission: 'Standing', objective: 'Compare our prices with six other shops every morning', lastReport: 'Two shops lowered their mug prices overnight. Ours are still in the middle of the range.', lastReportAt: iso(5 * H), lastWakeAt: iso(5 * H) }),
  teamAgent({ agentID: 'a-c3d4e5', role: 'customer support', tier: 'TextImage', createdAt: iso(2 * D), mission: 'Standing', objective: 'Answer buyers within the hour', lastWakeAt: iso(20 * M) }),
  teamAgent({ agentID: 'a-e6f7a8', role: 'market researcher', createdAt: iso(7 * D), workStatus: 'Done', reclaimable: true, objective: 'Find the ten best selling mug themes', lastReport: 'Report written: woodland animals lead, then star signs.', lastReportAt: iso(2 * D), lastWakeAt: iso(2 * D) }),
  teamAgent({ agentID: 'a-b1b2b3', role: 'image editor', tier: 'TextImage', parentAgentID: 'a-77b0aa', createdAt: iso(1 * D), objective: 'Cut out the backgrounds of the new pictures' }),
];
const ROLES = ['translator', 'video maker', 'newsletter writer', 'returns clerk', 'trend spotter', 'supplier contact', 'ad tester', 'review reader', 'stock keeper', 'bookkeeper', 'seo editor', 'packaging designer', 'photo retoucher'];
/** The same team, grown to `count`. */
export const bigTeam = (count: number) => [...teamAgents, ...ROLES.slice(0, Math.max(0, count - teamAgents.length)).map((role, i) => teamAgent({ agentID: `a-more${i}`, role, awake: i % 4 === 0, createdAt: iso(D - i * M), objective: `Look after everything a ${role} does` }))];

const schedule = {
  now: iso(0), router: { inFlight: 3, slots: 6, waiting: 1, reservedSlots: 0, mode: 'Enforce' }, liveConversations: 3, conversationBudget: 6, budgetSource: 'measured', deferredWakes: 0,
  agents: [
    { agentID: 'commander', label: 'Commander', state: 'working', detail: '', nextWakeAt: null },
    { agentID: 'a-90cc12', label: 'price watcher', state: 'sleeping', detail: 'Between wakes.', nextWakeAt: iso(-3 * H) },
    { agentID: 'a-c3d4e5', label: 'customer support', state: 'approval', detail: 'It wants to refund a buyer $14.50 and needs your answer.', nextWakeAt: null },
    { agentID: 'a-b1b2b3', label: 'image editor', state: 'waiting', detail: 'Waiting for LLM capacity.', nextWakeAt: null },
  ],
};
const handovers = [{ handoverID: 'h-1', agentID: 'a-old1', role: 'logo designer', reason: 'KlivesRemoved', objective: 'Three ideas for a simpler shop logo', activeMilestoneIDs: ['m7'], deliverablePaths: ['outputs/logo-a.png', 'outputs/logo-b.png'], openDirectives: 1, interruptedMidWake: true, retiredAt: iso(26 * H) }];

const milestones = [
  { id: 'm1', title: 'Shop registered', status: 'Done', updatedAt: iso(20 * D), detail: 'The shop, its name and its payout account exist.' },
  { id: 'm2', title: 'Look and name chosen', status: 'Done', updatedAt: iso(17 * D), detail: 'Colours, typeface and a one-line promise.', dependsOn: ['m1'] },
  { id: 'm3', title: 'First ten mugs designed', status: 'Done', updatedAt: iso(11 * D), detail: 'Ten woodland animals, drawn in one hand.', dependsOn: ['m2'] },
  { id: 'm4', title: 'Supplier tested with real samples', status: 'Done', updatedAt: iso(6 * D), detail: 'Two samples ordered, held and photographed.', dependsOn: ['m3'], evidence: [{ summary: 'Both samples arrived, and the print is sharp', artifactIDs: ['pic-1'] }] },
  { id: 'm5', title: 'Fifty listings live', status: 'InProgress', target: '30 Dec', detail: 'Every listing has three pictures, a price that leaves at least a third as profit, and a description a person would enjoy reading.', dependsOn: ['m3', 'm4'], evidence: [{ summary: '31 of 50 are live', artifactIDs: ['pic-2'] }] },
  { id: 'm6', title: 'First sale', status: 'Pending', target: 'Within a week of the last listing', detail: 'An order from someone we do not know.', dependsOn: ['m5'] },
  { id: 'm7', title: 'A logo people remember', status: 'Blocked', blockReason: 'The designer was retired half way; the Commander has not picked a new one yet.', detail: 'A mark that works at the size of a stamp.' },
  { id: 'm8', title: '$500 in a month', status: 'Pending', detail: 'Four weeks in a row above $125.', dependsOn: ['m6'] },
];
const content = {
  mission: 'Build a mug shop that earns $500 a month without Klives touching it, starting with woodland animals because they already sell.',
  milestones,
  successCriteria: [
    { id: 'c1', text: 'Fifty listings with three pictures each', met: false }, { id: 'c2', text: 'Every sample passed the dishwasher', met: true },
    { id: 'c3', text: 'Buyers get an answer within an hour', met: true }, { id: 'c4', text: 'At least a third of every sale is profit', met: true }, { id: 'c5', text: '$500 earned in one month', met: false },
  ],
  risks: [
    { id: 'r1', description: 'The supplier runs out before Christmas', severity: 'High', mitigation: 'A second supplier has the files ready', status: 'Open' },
    { id: 'r2', description: 'The marketplace closes the account over a picture', severity: 'Medium', mitigation: 'Only our own photographs', status: 'Open' },
    { id: 'r3', description: 'Postage costs more than planned', severity: 'Low', mitigation: 'Prices include it', status: 'Mitigated' },
  ],
  workstreams: [
    { id: 'w1', name: 'Products', description: 'Drawings, samples and pictures' }, { id: 'w2', name: 'Shop', description: 'Listings, prices and words' }, { id: 'w3', name: 'Buyers', description: 'Questions, returns and reviews' },
  ],
  budgetPlan: '- **$20** on samples, already spent\n- **$0.40** a day on pictures\n- The rest waits for the first sale',
};
export const teamPlan = {
  current: { version: 2, content },
  versions: [
    { version: 2, status: 'Approved', submittedAt: iso(12 * D), resolvedAt: iso(12 * D), changeNote: 'Starts with ten designs instead of forty, so the supplier is tested first.', klivesComment: 'Good. Keep the prices honest.', content, markdown: '' },
    { version: 1, status: 'Superseded', submittedAt: iso(20 * D), resolvedAt: iso(20 * D), content: { ...content, mission: 'Open a mug shop with forty designs at once.', milestones: milestones.slice(0, 3) }, markdown: '' },
  ],
};

const step = (stepID: string, title: string, status: string, order: number, over: Record<string, any> = {}) => ({ stepID, title, status, order, attempts: 1, milestoneID: 'm5', updatedAt: iso(order * H), ...over });
export const teamSteps = [
  step('s1', 'Register the shop', 'Done', 1, { closedAt: iso(20 * D) }), step('s2', 'Draw ten woodland animals', 'Done', 2, { closedAt: iso(12 * D), attempts: 4 }),
  step('s3', 'Order two samples', 'Done', 3, { closedAt: iso(9 * D) }), step('s4', 'Ask three printers for a price', 'Abandoned', 4, { closedAt: iso(8 * D), closureReason: 'The first printer was good enough' }),
  step('s5', 'Photograph the samples', 'Done', 5, { closedAt: iso(6 * D), attempts: 2 }), step('s6', 'Write the first ten listings', 'Done', 6, { closedAt: iso(4 * D) }), step('s7', 'Set the prices', 'Done', 7, { closedAt: iso(2 * D) }),
  step('s8', 'Put listings 31 to 40 live', 'Active', 8, { startedAt: iso(2.2 * H), attempts: 3, nextConcreteAction: 'Upload the three owl mug pictures and publish the listing', lastAttemptOutcome: 'The upload stopped at the second picture, because the file was too large' }),
  step('s9', 'Retake the four dark pictures', 'Queued', 9), step('s10', 'Put listings 41 to 50 live', 'Queued', 10),
  step('s11', 'Choose a logo', 'Blocked', 11, { closureReason: 'nobody is drawing it' }), step('s12', 'Tell the newsletter the shop is open', 'Queued', 12),
];

const councils = [
  { councilID: 'k1', topic: 'Should we start with ten designs or forty?', status: 'Completed', urgency: 'routine', purpose: 'plan', roles: ['optimist', 'sceptic', 'accountant'], totalCostUsd: 0.184, createdAt: iso(12 * D), verdictExcerpt: '**Start with ten.** Forty designs before a single sample is money spent on a guess.' },
  { councilID: 'k2', topic: 'Is it worth paying for a second supplier now?', status: 'Completed', urgency: 'urgent', purpose: 'spend', roles: ['optimist', 'sceptic', 'accountant', 'supply expert'], totalCostUsd: 0.241, createdAt: iso(3 * D), verdictExcerpt: 'Have the files ready with them, but pay nothing until the first supplier misses a date.' },
  { councilID: 'k3', topic: 'Should the shop also sell on its own website?', status: 'Running', urgency: 'routine', purpose: 'pivot', roles: ['optimist', 'sceptic'], totalCostUsd: 0.05, createdAt: iso(20 * M), verdictExcerpt: '' },
];
const councilDetail = {
  verdictText: 'Start with ten.\n\nForty designs before a single sample is money spent on a guess. Ten is enough to learn whether the print is sharp, whether the box survives the post and which animals people click on.',
  statements: [
    { role: 'optimist', round: 1, text: 'Forty designs give the shop a full window on its first day, and a full window sells. The drawings cost almost nothing, so the only real cost is a few days, and those days are quiet ones anyway. If ten of the forty do well, we have learned four times as much as with ten. '.repeat(2) },
    { role: 'sceptic', round: 1, text: 'Nobody has held one of these mugs yet. If the print is dull, all forty listings are wrong at once.' },
    { role: 'accountant', round: 1, text: 'Ten designs need $20 of samples. Forty need $80, before the first sale.' },
    { role: 'optimist', round: 2, text: 'Agreed on the samples. Draw forty, but print ten.' }, { role: 'sceptic', round: 2, text: 'Then the other thirty can wait too.' }, { role: 'accountant', round: 2, text: 'Ten keeps us inside the budget with room for one mistake.' },
  ],
};

const lane = (i: number) => ['commander', 'a-1f9c2e', 'a-77b0aa', 'a-90cc12', 'a-gone99'][i % 5];
let sequence = 100;
const event = (type: string, agentID: string | null, ago: number, text: string, over: Record<string, any> = {}) => ({
  sequence: ++sequence, eventID: `e${sequence}`, type, agentID, author: agentID === 'commander' ? 'commander' : agentID ? 'agent' : 'system', text, timestamp: iso(ago), payloadJson: null, toolName: null, wakeID: 'wake-9b1c', artifactIDs: [], ...over,
});
export const teamEvents = [
  event('klives-message', 'commander', 56 * M, 'How many listings are live now?', { author: 'klives' }),
  event('commander-message', 'commander', 55 * M, 'Thirty-one of fifty. The next ten go live this evening.'),
  ...Array.from({ length: 46 }, (_, i) => event(i % 3 === 2 ? 'tool-result' : 'tool-call', lane(i), 54 * M - i * 1.1 * M, i % 2 ? 'Opened the listing page and filled in the price' : 'Saved the picture', { toolName: i % 2 ? 'browser_click' : 'file_write', payloadJson: '{"path":"outputs/owl.png","ok":true}' })),
  ...Array.from({ length: 9 }, (_, i) => event(i % 2 ? 'agent-thought' : 'commander-thought', lane(i), 52 * M - i * 5.3 * M, 'The third picture is darker than the others, so it needs another go.')),
  ...Array.from({ length: 6 }, (_, i) => event(i % 2 ? 'wake-completed' : 'agent-wake', lane(i + 1), 50 * M - i * 8 * M, i % 2 ? 'Turn finished' : 'Woke to carry on')),
  event('agent-spawned', 'a-77b0aa', 47 * M, 'Product photographer joined the team'),
  event('artifact-added', 'a-77b0aa', 31 * M, 'A new picture of the owl mug', { artifactIDs: ['pic-2'] }),
  event('grand-plan-progress', 'commander', 28 * M, '31 of 50 listings are live'),
  event('approval-requested', 'commander', 17.5 * M, 'Refund a buyer $14.50 for a mug that arrived broken'),
  event('wake-failed', 'a-90cc12', 12.5 * M, 'The shop page did not answer for two minutes'),
  event('commander-message', 'commander', 6.5 * M, 'The owl set is live. Four pictures are being taken again because they came out too dark.'),
];

const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400"><rect width="640" height="400" fill="#e8e2d6"/><rect x="230" y="110" width="170" height="190" rx="14" fill="#fff"/><path d="M400 150h34a40 40 0 0 1 0 100h-34" fill="none" stroke="#fff" stroke-width="18"/><circle cx="292" cy="190" r="20" fill="#5b6b52"/><circle cx="340" cy="190" r="20" fill="#5b6b52"/><path d="M316 210l-9 18h18z" fill="#c98a3c"/></svg>';

export interface TeamOptions { agents?: any[]; cap?: number }
/** Mocks the server for one Steward called Storefront and returns every request that would change something. */
export async function teamWorkspace(page: Page, options: TeamOptions = {}) {
  const posts: { path: string; body: any }[] = [];
  await installDashboardApiMock(page, 'Klives');
  await page.context().addCookies([{ name: 'password', value: 'e2e-klives', url: dashboardTestOrigin }]);
  await page.routeWebSocket('wss://klive.dev/demiurge/**', () => {});
  await page.route('https://klive.dev/demiurge/**', async route => {
    const url = new URL(route.request().url()), json = (value: any) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(value) });
    if (route.request().method() === 'POST') { posts.push({ path: url.pathname, body: route.request().postDataJSON() }); return json({ ok: true }); }
    switch (url.pathname) {
      case '/demiurge/get': return json({ stewardID: 'storefront', name: 'Mug shop', goal: 'Earn $500 a month with a mug shop.', status: 'Active', createdAt: iso(21 * D), tokenBudgetUsd: 50, moneyBudgetUsd: 40, moneyAutonomousThresholdUsd: 5, subAgentCap: options.cap ?? 10 });
      case '/demiurge/agents': return json(options.agents ?? teamAgents);
      case '/demiurge/containers': return json([{ containerID: 'c-1', agentID: 'commander' }, { containerID: 'c-2', agentID: 'a-77b0aa' }]);
      case '/demiurge/agents/handovers': return json(handovers);
      case '/demiurge/schedule': return json(schedule);
      case '/demiurge/steps': return json({ steps: teamSteps });
      case '/demiurge/grandplan': return json(teamPlan);
      case '/demiurge/councils': return json(councils);
      case '/demiurge/councils/get': return json(councilDetail);
      case '/demiurge/events': return json({ events: teamEvents, lastSequence: sequence });
      case '/demiurge/ledger': return json({ tokenSpendUsd: 18.2, moneySpendUsd: 20 });
      case '/demiurge/digest': return json({ currentFocus: 'Get the last nineteen listings live.' });
      case '/demiurge/artifacts/get': return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: PICTURE });
      default: return json([]);
    }
  });
  return posts;
}
