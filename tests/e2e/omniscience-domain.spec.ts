import { expect, test, type Page } from '@playwright/test';
import { BOOT, NOW, V3, closePick, loadPage, mockV3, pickOption } from './fixtures/omniscience-api';

/**
 * The Omniscience pages built on the WS-C contract (people, signals, digests, communities,
 * links, data controls, health) against the typed mock, synthetic people only. Screenshots land
 * in test-results/omniscience/.
 */

const SHOTS = 'test-results/omniscience';
const BASE = '/omniscience';
const DAY = 86_400_000;

test.describe.configure({ timeout: 150_000 });

test.beforeEach(async ({ context }) => {
    const origin = new URL(process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${process.env.PLAYWRIGHT_PORT ?? '4173'}`).origin;
    await context.addCookies([{ name: 'km_session', value: 'kms_e2e', url: origin }]);
});

async function shot(page: Page, name: string) {
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

/** Later visits in one test go through the app's router (see the engine spec for why). */
async function go(page: Page, path: string) {
    const mounted = await page.evaluate(() => !!(document.querySelector('#__nuxt') as any)?.__vue_app__).catch(() => false);
    if (!mounted) { await loadPage(page, path); return; }
    await page.evaluate(to => (document.querySelector('#__nuxt') as any).__vue_app__.config.globalProperties.$router.push(to), path);
}

const card = (page: Page, title: string) => page.locator('.omni-card').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
const posts = (state: Awaited<ReturnType<typeof mockV3>>, sub: string) => state.posts.filter(r => r.path === `${V3}/${sub}`);

test('people: the directory filters, a person page shows the dossier, and a brief can be requested', async ({ page }) => {
    const state = await mockV3(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await loadPage(page, `${BASE}/people`);
    const rows = card(page, 'People').locator('tbody tr');
    await expect(rows).toHaveCount(6, BOOT);

    await page.getByTestId('people-search').fill('ada');
    await expect(rows).toHaveCount(1);
    expect(state.requests.some(r => r.startsWith(`GET ${V3}/people?`) && r.includes('q=ada'))).toBe(true);
    await expect(page).toHaveURL(/q=ada/);
    // A row opens a quick look that keeps the list where it was; the full page is one click further.
    await rows.first().click();
    const peek = page.getByTestId('person-peek');
    await expect(peek).toContainText('tracked', BOOT);
    await expect(peek).toContainText('4,210');
    await expect(page.getByTestId('peek-facts')).toContainText('rock climbing');
    await expect(page).toHaveURL(/\/people\?q=ada/);
    await shot(page, 'people-peek');
    await page.getByTestId('peek-open').click();

    await expect(page.getByTestId('person-name')).toHaveText('Synthetic Ada', BOOT);
    await expect(page.getByTestId('person-chips')).toContainText('tracked');
    await expect(page.getByTestId('person-kpis')).toContainText('4,210');
    await expect(card(page, 'Talks most with')).toContainText('Synthetic Bo');
    await expect(card(page, 'Facts')).toContainText('rock climbing');
    await expect(card(page, 'Relationships')).toContainText('closer');
    await expect(card(page, 'Similar people')).toContainText('talks about games');
    await expect(card(page, 'What they share (90 days)')).toContainText('Synthetic video vid001');

    // No brief yet is an empty panel with the way to write one, not an error.
    await expect(card(page, 'Brief')).toContainText('No brief yet');
    await page.getByTestId('brief-request').click();
    await expect(card(page, 'Brief')).toContainText('planning a climbing trip');
    expect(posts(state, 'briefs/person').at(-1)?.body).toEqual({ personId: 'person-a' });
    await shot(page, 'person');

    // The person can be handed to a tactic.
    await page.getByRole('button', { name: 'Run a tactic on this person' }).click();
    await expect(page).toHaveURL(/\/omniscience\/tactics/);
    expect(state.unknown).toEqual([]);
    expect(state.errors).toEqual([]);
});

test('people: analysis-off is said plainly', async ({ page }) => {
    const state = await mockV3(page);
    await loadPage(page, `${BASE}/people/person-e`);
    await expect(page.getByTestId('analysis-off')).toBeVisible(BOOT);
    await expect(page.getByText('Analysis is switched off for this person.')).toBeVisible();
    expect(state.unknown).toEqual([]);
    expect(state.errors).toEqual([]);
});

test('people: counts still being made from a backlog say how far back they are complete', async ({ page }) => {
    const state = await mockV3(page);
    await loadPage(page, `${BASE}/people/person-b`);
    await expect(page.getByTestId('person-counting')).toContainText('These counts are still being made.', BOOT);
    await expect(page.getByTestId('person-counting')).toContainText('older days may still be short');
    await expect(page.getByText('The newest evidence is old.')).toHaveCount(0);

    // Without a backlog there is no such line.
    await go(page, `${BASE}/people/person-a`);
    await expect(page.getByTestId('person-kpis')).toBeVisible(BOOT);
    await expect(page.getByTestId('person-counting')).toHaveCount(0);
    expect(state.unknown).toEqual([]);
    expect(state.errors).toEqual([]);
});

test('signals: verdicts and bulk state on alerts, a snoozed reply, notices in words, a new watch rule, a check-in', async ({ page }) => {
    const state = await mockV3(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await loadPage(page, `${BASE}/signals`);
    const alerts = page.getByTestId('alerts-table').locator('tbody tr');
    await expect(alerts).toHaveCount(2, BOOT);
    await expect(page.getByTestId('signals-tab-alerts')).toContainText('2');

    await alerts.first().locator('td').first().click(); // the row's middle is the person link
    await expect(page.locator('.omni-drawer')).toContainText('has anyone asked you about the trip?');
    await page.locator('.omni-drawer').getByRole('button', { name: 'Close panel' }).click();
    await expect(page.locator('.omni-drawer')).toHaveCount(0);
    await alerts.first().getByTitle('This was right').click();
    await expect.poll(() => posts(state, 'signals/alerts/feedback').at(-1)?.body).toEqual({ alertId: 'a1', verdict: 'Correct', messageId: 'm-a1' });
    await expect(alerts).toHaveCount(1);
    await page.getByTestId('alerts-all-seen').click();
    await expect.poll(() => posts(state, 'signals/alerts/state').at(-1)?.body).toEqual({ state: 'Seen', all: true, kind: null });
    await expect(card(page, 'Alerts')).toContainText('Nothing new');
    await shot(page, 'signals-alerts');

    await page.getByTestId('signals-tab-inbox').click();
    await expect(page.getByTestId('inbox-table')).toContainText('are you coming on Saturday?');
    await page.getByRole('button', { name: 'Snooze a day' }).click();
    await expect.poll(() => posts(state, 'signals/inbox/resolve').at(-1)?.body).toEqual({ itemIds: ['i1'], action: 'Snooze', untilMs: NOW + DAY });
    await expect(card(page, 'Replies you owe')).toContainText('Nobody is waiting on you');

    await page.getByTestId('signals-tab-notices').click();
    const notices = page.getByTestId('notices-list');
    await expect(notices).toContainText('Synthetic Cy wrote again after 41 days of silence (watch “Old friends”).');
    await expect(notices).toContainText('Synthetic WhatsApp has been silent for 14.2 hours; it usually brings 120 messages a day.');
    await expect(notices).not.toContainText('tournament'); // already seen
    await notices.locator('li', { hasText: 'Synthetic Cy' }).getByRole('button', { name: 'Seen' }).click();
    await expect.poll(() => posts(state, 'signals/notices/state').at(-1)?.body).toEqual({ state: 'Seen', noticeIds: ['n1'], all: false });

    await page.getByTestId('signals-tab-watches').click();
    await expect(page.getByTestId('watch-table')).toContainText('Trip plans');
    const form = page.getByTestId('watch-form');
    await form.getByLabel('Name').fill('Birthday');
    await form.getByLabel('What to watch for').fill('someone planning a surprise for me');
    // Servers are chosen by name from a dropdown; nobody types an id.
    await pickOption(form, 'watch-guilds', /Synthetic Server/);
    await pickOption(form, 'watch-guilds', /Second synthetic server/);
    await closePick(form, 'watch-guilds');
    await expect(form.getByTestId('watch-guilds')).toContainText('Synthetic Server, Second synthetic server');
    await form.getByRole('button', { name: 'Create rule' }).click();
    await expect.poll(() => posts(state, 'signals/watchlists/save').at(-1)?.body).toEqual({
        watchId: null, name: 'Birthday', text: 'someone planning a surprise for me', enabled: true, guilds: ['guild-1', 'guild-2'], conversations: null, persons: null,
    });
    await expect(page.getByTestId('watch-table')).toContainText('Birthday');

    await page.getByTestId('signals-tab-checkins').click();
    await expect(page.getByTestId('checkins-list')).toContainText('A short, low-pressure message is usually welcome.');
    await page.getByRole('button', { name: 'I reached out' }).click();
    await expect.poll(() => posts(state, 'insights/wellbeing/state').at(-1)?.body).toEqual({ suggestionId: 'wb1', state: 'done' });
    expect(state.unknown).toEqual([]);
    expect(state.errors).toEqual([]);
});

test('digests: read one, write one now and see it finish, and subscribe weekly', async ({ page }) => {
    const state = await mockV3(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await loadPage(page, `${BASE}/digests`);
    const list = page.getByTestId('digest-list').locator('li');
    await expect(list).toHaveCount(2, BOOT);
    await list.first().getByRole('button').click();
    await expect(page.getByTestId('digest-section')).toContainText('a tournament was organised');
    await expect(page).toHaveURL(/digest=dg-1/);
    await page.getByTestId('digest-seen').click();
    await expect.poll(() => posts(state, 'digests/seen').at(-1)?.body).toEqual({ scopeKind: 'all', scopeId: null, atMs: NOW - 3_600_000 });

    const runForm = page.getByTestId('digest-run');
    await runForm.getByLabel('Of').selectOption('guild');
    await pickOption(runForm, 'digest-scope', /Synthetic Server/, 'synth');
    await runForm.getByLabel('Covering').selectOption('24');
    await runForm.getByRole('button', { name: 'Write it' }).click();
    await expect.poll(() => posts(state, 'digests/run').at(-1)?.body).toEqual({ scopeKind: 'guild', scopeId: 'guild-1', fromMs: NOW - DAY, toMs: NOW });
    await expect(page.getByText('Being written', { exact: true })).toBeVisible();
    await expect(page.getByTestId('digest-section')).toContainText('a tournament was organised', { timeout: 20_000 });
    await expect(page.getByText('Being written', { exact: true })).toHaveCount(0);

    const sub = page.getByTestId('sub-form');
    await sub.getByLabel('Subscription name').fill('Ada weekly');
    await sub.getByLabel('Of', { exact: true }).selectOption('person');
    await pickOption(sub, 'sub-scope', /Synthetic Ada/, 'ada');
    await sub.getByLabel('Cadence').selectOption('weekly');
    await sub.getByLabel('Weekday').selectOption('5');
    await sub.getByLabel('Time of day').fill('18:30');
    await sub.getByRole('button', { name: 'Subscribe' }).click();
    await expect.poll(() => posts(state, 'digests/subscriptions/save').at(-1)?.body).toEqual({
        subscriptionId: null, name: 'Ada weekly', scopeKind: 'person', scopeId: 'person-a', cadence: 'weekly', at: '18:30', weekday: 5, enabled: true,
    });
    await expect(page.getByTestId('subs-table')).toContainText('Friday 18:30');
    await shot(page, 'digests');
    expect(state.unknown).toEqual([]);
    expect(state.errors).toEqual([]);
});

test('communities: a place page, a place without one yet, circles and the people map', async ({ page }) => {
    const state = await mockV3(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await loadPage(page, `${BASE}/communities`);
    const places = page.getByTestId('spaces-list').locator('li');
    await expect(places).toHaveCount(2, BOOT);
    await places.first().getByRole('button').click();
    await expect(page.getByTestId('space-core')).toContainText('Synthetic Ada');
    await expect(page).toHaveURL(/scopeId=guild-1/);
    await expect(card(page, 'What changed')).toContainText('Twice the usual messages');
    await expect(card(page, 'Rising')).toContainText('Synthetic Eli');
    await page.getByTestId('space-refresh').click();
    await expect.poll(() => posts(state, 'insights/space/refresh').at(-1)?.body).toEqual({ scopeKind: 'guild', scopeId: 'guild-1' });
    await shot(page, 'communities-place');

    // A place whose page is not built says so under its own name, never its id, and offers to build it.
    await places.nth(1).getByRole('button').click();
    const opened = page.getByTestId('space-page');
    await expect(opened).toContainText('Synthetic group chat');
    await expect(opened).toContainText('No page for this place yet');
    await expect(opened).not.toContainText('conv-group');
    await expect(page.getByTestId('space-refresh')).toHaveText('Build this page now');

    await page.getByTestId('communities-tab-circles').click();
    await expect(page.getByTestId('circles')).toContainText('Synthetic Cy');
    // A circle is named by its best-connected members and the server most of them share; the second, sent without a name, says its size.
    await expect(page.getByTestId('circles')).toContainText('Synthetic Ada, Synthetic Bo and 12 others');
    await expect(page.getByTestId('circles')).toContainText('mostly in Synthetic Server');
    await expect(page.getByTestId('circles')).toContainText('6 people');
    await expect(page.getByText('34% of their ties reach another circle')).toBeVisible();
    await page.getByTestId('communities-tab-map').click();
    await expect(page.getByTestId('people-map').locator('circle')).toHaveCount(4);

    // A circle's "On the map" opens the map with that circle on its own.
    await page.getByTestId('communities-tab-circles').click();
    await page.getByTestId('circle-on-map-c1').click();
    await expect(page).toHaveURL(/only=c1/);
    await expect(page.getByTestId('people-map').locator('circle.dim')).toHaveCount(2);
    expect(state.unknown).toEqual([]);
    expect(state.errors).toEqual([]);
});

test('people map: names, a legend that filters, a hover card, find, pick, likeness, ties, movement, compare and a list', async ({ page }) => {
    const state = await mockV3(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await loadPage(page, `${BASE}/communities?tab=map`);
    const map = page.getByTestId('people-map');
    await expect(map.locator('circle')).toHaveCount(4, BOOT);

    // People are named on the map; circles and neighbourhoods by what they are, and nothing shows an id.
    await expect(page.getByTestId('map-labels')).toContainText('Synthetic Ada');
    const legend = page.getByTestId('map-legend');
    await expect(legend).toContainText('Synthetic Ada, Synthetic Bo and 12 others');
    await expect(legend).toContainText('Position is likeness');
    await expect(page.getByTestId('map-captions')).toContainText('long messages · up at night');
    const panel = page.getByTestId('map-panel');
    await expect(panel).toContainText('3 not placed');
    await expect(page.getByTestId('map-panel-moved')).toContainText('Synthetic Bo');
    const explorer = page.getByTestId('people-map-explorer');
    await expect(explorer).not.toContainText('person-');
    await expect(explorer).not.toContainText('guild-');
    await shot(page, 'people-map');

    // The legend shows one circle on its own (kept in the link), and everyone again.
    await page.getByTestId('legend-c1').click();
    await expect(page).toHaveURL(/only=c1/);
    await expect(map.locator('circle.dim')).toHaveCount(2);
    await page.getByTestId('legend-all').click();
    await expect(map.locator('circle.dim')).toHaveCount(0);

    // Pointing at someone says who they are and what sets them apart.
    const centre = async (n: number) => {
        const b = (await map.locator('circle').nth(n).boundingBox())!;
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };
    const ada = await centre(0);
    await page.mouse.move(ada.x, ada.y);
    const hover = page.getByTestId('map-hovercard');
    await expect(hover).toContainText('Synthetic Ada');
    await expect(hover).toContainText('long messages');
    await expect(hover).toContainText('Closeness to you 12%');

    // Find picks someone; the panel says who they are like, and who they talk to.
    await page.getByTestId('map-find').fill('ada');
    await page.getByTestId('map-find').press('Enter');
    await expect(page).toHaveURL(/person=person-a/);
    await expect(page.getByTestId('map-panel-name')).toHaveText('Synthetic Ada');
    await expect(page.getByTestId('map-panel-similar')).toContainText('Synthetic Bo');
    await expect(page.getByTestId('map-panel-ties')).toContainText('Synthetic Bo');

    // Everyone coloured by likeness to them.
    await page.getByTestId('map-like').click();
    await expect(page).toHaveURL(/colour=like/);
    await expect(legend).toContainText('alike');
    await expect.poll(() => state.requests.some(r => r.startsWith(`GET ${V3}/insights/map/resemblance?`) && r.includes('personId=person-a'))).toBe(true);

    // Ties and movement, drawn when asked for.
    await page.getByTestId('map-layers').click();
    await page.getByTestId('map-layer-ties').check();
    await page.getByTestId('map-layer-trails').check();
    await expect(page.locator('.ties line')).toHaveCount(2);
    await expect(page.getByTestId('map-replay')).toBeVisible();
    await page.keyboard.press('Escape');

    // Shift-click a second person: two are picked, and compared side by side. (Finding Ada zoomed in on her: fit everyone first.)
    await page.getByTestId('map-fit').click();
    await page.waitForTimeout(500);
    const bo = await centre(1);
    await page.keyboard.down('Shift');
    await page.mouse.click(bo.x, bo.y);
    await page.keyboard.up('Shift');
    await expect(page.getByTestId('map-panel-group')).toHaveText('2 people picked');
    await page.getByTestId('map-compare').click();
    const compare = page.getByTestId('pair-compare');
    await expect(compare).toContainText('Interactions', BOOT);
    expect(state.requests.some(r => r.startsWith(`GET ${V3}/people/cards?`) && r.includes('person-a') && r.includes('person-b'))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(compare).toHaveCount(0);

    // The same people as a list, and the whole view survives a reload from its link.
    await page.getByTestId('map-as-list').click();
    await expect(page.getByTestId('map-list').locator('tbody tr')).toHaveCount(4);
    // The list is drawn a moment before the router has put it in the link.
    await expect(page).toHaveURL(/as=list/);
    const url = new URL(page.url());
    await loadPage(page, url.pathname + url.search);
    await expect(page.getByTestId('map-list').locator('tbody tr')).toHaveCount(4, BOOT);
    await expect(page.getByTestId('map-panel-group')).toHaveText('2 people picked');
    expect(state.unknown).toEqual([]);
    expect(state.errors).toEqual([]);
});

test('people map: a map from an older server (positions only) still draws, named and coloured by circle', async ({ page }) => {
    const state = await mockV3(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.route(/\/omniscience\/v3\/insights\/map\?/, route => route.fulfill({
        json: {
            points: [['person-a', 'Synthetic Ada', 'c1'], ['person-b', 'Synthetic Bo', 'c1'], ['person-c', 'Synthetic Cy', 'c2'], ['person-e', 'Synthetic Eli', null]]
                .map(([personId, name, communityId], i) => ({ personId, name, x: Math.cos(i), y: Math.sin(i), communityId, messages: 100 * (i + 1) })),
            asOfMs: NOW - DAY, people: 4,
        },
    }));
    await loadPage(page, `${BASE}/communities?tab=map`);
    const map = page.getByTestId('people-map');
    await expect(map.locator('circle')).toHaveCount(4, BOOT);
    await expect(page.getByTestId('map-labels')).toContainText('Synthetic Eli');
    // The circles' names come from the communities read; someone in no circle is a ring.
    await expect(page.getByTestId('map-legend')).toContainText('Synthetic Ada, Synthetic Bo and 12 others');
    await expect(page.getByTestId('map-legend')).toContainText('In no circle');
    await expect(map.locator('circle.hollow')).toHaveCount(1);
    // Only what the data supports is offered.
    await expect(page.getByTestId('map-colour').locator('option')).toHaveText(['Circle']);
    expect(state.unknown).toEqual([]);
    expect(state.errors).toEqual([]);
});

test('a person page links to them on the map, which opens with them picked', async ({ page }) => {
    const state = await mockV3(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await loadPage(page, `${BASE}/people/person-b`);
    await page.getByTestId('person-on-map').click();
    await expect(page).toHaveURL(/tab=map/);
    await expect(page).toHaveURL(/person=person-b/);
    await expect(page.getByTestId('map-panel-name')).toHaveText('Synthetic Bo', BOOT);
    await expect(page.getByTestId('map-panel')).toContainText('bridges to Synthetic Cy and 5 others');
    expect(state.unknown).toEqual([]);
    expect(state.errors).toEqual([]);
});

test('links: search by words, private links are marked, and a link can be followed', async ({ page }) => {
    const state = await mockV3(page);
    await loadPage(page, `${BASE}/links`);
    const rows = page.getByTestId('links-table').locator('tbody tr');
    await expect(rows).toHaveCount(4, BOOT);
    await expect(page.getByTestId('links-table')).toContainText('private link (never looked up)');
    await page.getByTestId('links-q').fill('repo');
    await expect(rows).toHaveCount(1);
    await page.getByTestId('links-q').fill('');
    await expect(rows).toHaveCount(4);

    await rows.first().getByRole('button', { name: 'Follow' }).click();
    await expect(page.getByTestId('track-table').locator('tr')).toHaveCount(2);
    expect(state.requests.some(r => r.startsWith(`GET ${V3}/links/track?`) && r.includes('url=https'))).toBe(true);
    await expect(card(page, 'Synthetic video vid001')).toContainText('Synthetic Bo');
    expect(state.unknown).toEqual([]);
    expect(state.errors).toEqual([]);
});

test('data controls: analysis off with a typed confirmation, erase asks for ERASE, analysis back on, backups', async ({ page }) => {
    const state = await mockV3(page);
    await page.setViewportSize({ width: 1600, height: 1100 });
    await loadPage(page, `${BASE}/data?person=person-a`);
    const form = page.getByTestId('forget-form');
    // The person arrives by id in the link and is shown by name.
    await expect(form.getByTestId('forget-person')).toContainText('Synthetic Ada', BOOT);
    await form.getByRole('button', { name: 'Preview' }).click();
    const preview = page.getByTestId('forget-preview');
    await expect(preview).toContainText('This will forget what was worked out about Synthetic Ada');
    await expect(preview).toContainText('(kept)');
    expect(posts(state, 'data/forget/preview').at(-1)?.body).toEqual({ personId: 'person-a', includeDirectChats: false, level: 'derived' });

    const confirm = page.getByTestId('forget-confirm');
    await expect(confirm).toBeDisabled();
    await page.getByTestId('forget-typed').fill('forget');
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect.poll(() => posts(state, 'data/forget/confirm').at(-1)?.body).toEqual({ personId: 'person-a', confirmToken: 'tok-derived-person-a' });
    await expect(page.getByTestId('forget-run')).toContainText('Done', { timeout: 15_000 });
    await expect(page.getByTestId('analysis-off-table')).toContainText('Synthetic Ada');

    await form.getByLabel(/Erase everything/).check();
    await form.getByLabel(/Also erase your own messages/).check();
    await form.getByRole('button', { name: 'Preview' }).click();
    await expect(preview).toContainText('This will erase Synthetic Ada');
    expect(posts(state, 'data/forget/preview').at(-1)?.body).toEqual({ personId: 'person-a', includeDirectChats: true, level: 'erase' });
    await page.getByTestId('forget-typed').fill('FORGET');
    await expect(page.getByTestId('forget-confirm')).toBeDisabled();
    await page.getByTestId('forget-typed').fill('ERASE');
    await expect(page.getByTestId('forget-confirm')).toBeEnabled();
    await shot(page, 'data-erase-preview');
    expect(posts(state, 'data/forget/confirm')).toHaveLength(1); // nothing erased without the click

    await page.getByTestId('analysis-off-table').locator('tr', { hasText: 'Synthetic Eli' }).getByRole('button', { name: 'Switch back on' }).click();
    await expect.poll(() => posts(state, 'data/analysis/on').at(-1)?.body).toEqual({ personId: 'person-e' });
    await expect(page.getByTestId('analysis-off-table')).not.toContainText('Synthetic Eli');

    await expect(page.getByTestId('backups-table')).toContainText('corpus, intel');
    await page.getByTestId('backup-run').click();
    await expect.poll(() => posts(state, 'data/backups/run').length).toBe(1);
    expect(state.unknown).toEqual([]);
    expect(state.errors).toEqual([]);
});

test('data controls: a restore that runs as a job is followed to its end', async ({ page }) => {
    const state = await mockV3(page);
    page.on('dialog', dialog => void dialog.accept());
    await loadPage(page, `${BASE}/data`);
    const row = page.getByTestId('backups-table').locator('tbody tr').first();
    await expect(row).toBeVisible(BOOT);

    // A server that restores before it answers.
    await row.getByRole('button', { name: 'Restore to a folder' }).click();
    await expect(page.getByTestId('restored')).toContainText('Restored 2 files to D:/omniscience/v3/restores/bk-1');

    const job = state.jobs[0]!;
    state.domain.restoreJobId = job.jobId;
    await row.getByRole('button', { name: 'Restore to a folder' }).click();
    await expect(page.getByTestId('restoring')).toContainText('Restoring to D:/omniscience/v3/restores/bk-1');
    await expect(page.getByTestId('restored')).toHaveCount(0);
    Object.assign(job, { state: 'succeeded', resultJson: JSON.stringify({ backupId: 'bk-1', files: ['corpus.db', 'intel.db', 'ops.db'], note: 'Verified copies.' }) });
    await expect(page.getByTestId('restored')).toContainText('Restored 3 files to D:/omniscience/v3/restores/bk-1. Verified copies.', { timeout: 10_000 });
    await expect(page.getByTestId('restoring')).toHaveCount(0);

    Object.assign(job, { state: 'dead', errorMessage: 'The restored intel database does not match the hash recorded when the backup was taken.' });
    await row.getByRole('button', { name: 'Restore to a folder' }).click();
    await expect(page.getByTestId('restore-error')).toContainText('The restore failed: The restored intel database does not match');
    await expect(page.getByTestId('restored')).toHaveCount(0);
    expect(state.unknown).toEqual([]);
    expect(state.errors).toEqual([]);
});

test('health: problems in plain words, monitors with a topic status, findings and translation', async ({ page }) => {
    const state = await mockV3(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await loadPage(page, `${BASE}/health`);
    const open = page.getByTestId('health-open');
    await expect(open).toContainText('Synthetic WhatsApp has been silent for 14.2 hours', BOOT);
    await expect(open).toContainText('2 knowledge.deduction jobs failed for good in the last day: provider answered 503 three times.');
    const rules = page.getByTestId('monitor-rules');
    await expect(rules).toContainText('Topic surge: “tournament” in 1 place');
    await expect(rules).toContainText('Person activity: 1 person, back after 30 days');

    await rules.locator('tr', { hasText: 'tournament' }).click();
    await expect(page.getByTestId('topic-status')).toContainText('surging');
    await expect(page.getByTestId('monitor-events')).toContainText('A burst of positive messages about you: 9 from 4 people in 6 hours');
    await expect(page.getByTestId('translate-status')).toContainText('40 of 600');

    await rules.locator('tr', { hasText: 'Old friends' }).getByRole('button', { name: 'Turn off' }).click();
    await expect.poll(() => posts(state, 'monitors/rules/enabled').at(-1)?.body).toEqual({ watchId: 'mw1', enabled: false });
    await shot(page, 'health');
    expect(state.unknown).toEqual([]);
    expect(state.errors).toEqual([]);
});

test('a profile that may only read sees no controls on these pages, and data controls refuse it in place', async ({ page }) => {
    const state = await mockV3(page, { permissions: ['omniscience.overview.view', 'omniscience.persons.read', 'omniscience.messages.read'] });
    await loadPage(page, `${BASE}/signals`);
    await expect(page.getByTestId('alerts-table')).toBeVisible(BOOT);
    await expect(page.getByTestId('alerts-all-seen')).toHaveCount(0);
    await expect(page.getByTitle('This was right')).toHaveCount(0);

    await go(page, `${BASE}/people/person-a`);
    await expect(page.getByTestId('person-name')).toHaveText('Synthetic Ada', BOOT);
    await expect(page.getByTestId('brief-request')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Data controls…' })).toHaveCount(0);

    await go(page, `${BASE}/data`);
    await expect(page.getByRole('heading', { name: "You can't open Omniscience data controls" })).toBeVisible(BOOT);
    expect(state.requests.filter(r => r.includes(`${V3}/data/`))).toEqual([]);
    expect(state.unknown).toEqual([]);
});

test('brief: what needs you, who is waiting and what is coming up, each line leading to where it is dealt with', async ({ page }) => {
    const state = await mockV3(page);
    await page.setViewportSize({ width: 1600, height: 1100 });
    await loadPage(page, BASE);
    const needs = page.getByTestId('brief-needs');
    // The engine's own trouble first, then what waits on a person's decision.
    await expect(needs.locator('.omni-need').first()).toContainText('failed every attempt', BOOT);
    await expect(needs).toContainText('waiting on your reply');
    await expect(needs).toContainText('3 items to review');
    await expect(needs).toContainText('1 possible same-person link');
    await expect(needs).toContainText('1 plan overdue');
    await expect(page.getByTestId('brief-kpis')).toContainText('Waiting on you');
    await expect(page.getByTestId('brief-agenda').locator('> li')).toHaveCount(3);
    await expect(page.getByTestId('brief-tracked')).toContainText('Synthetic Ada');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('for you');
    await shot(page, 'brief');

    await needs.locator('[data-need="dead-jobs"]').click();
    await expect(page).toHaveURL(/\/omniscience\/jobs\?state=dead/);
    expect(state.unknown).toEqual([]);
    expect(state.errors).toEqual([]);
});

test('navigation: areas, then the pages of the one you point at; the palette finds a person by name and remembers them', async ({ page }) => {
    const state = await mockV3(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await loadPage(page, `${BASE}/people`);
    const pages = page.getByTestId('omni-nav-pages');
    await expect(pages.getByRole('link', { name: 'People', exact: true })).toHaveAttribute('aria-current', 'page', BOOT);
    await expect(page.locator('.omni-area[data-area="people"]')).toHaveClass(/here/);

    // Pointing at another area shows its pages without leaving this one.
    await page.locator('.omni-area[data-area="engine"]').hover();
    await expect(pages.getByRole('link', { name: 'Jobs' })).toBeVisible();
    await expect(page).toHaveURL(/\/omniscience\/people$/);
    await pages.getByRole('link', { name: 'Jobs' }).click();
    await expect(page).toHaveURL(/\/omniscience\/jobs/);
    await expect(page.locator('.omni-area[data-area="engine"]')).toHaveClass(/here/);

    await page.keyboard.press('Control+k');
    await page.getByLabel('Search pages, people and tactics').fill('ada');
    await expect(page.locator('.omni-palette li[role="option"]').first()).toContainText('Synthetic Ada');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('person-name')).toHaveText('Synthetic Ada', BOOT);
    // Someone opened is offered again before anything is typed.
    await page.keyboard.press('Control+k');
    await expect(page.locator('.omni-palette')).toContainText('Opened recently');
    await expect(page.locator('.omni-palette li[role="option"]').first()).toContainText('Synthetic Ada');
    await shot(page, 'palette');
    expect(state.unknown).toEqual([]);
    expect(state.errors).toEqual([]);
});

test('people: two picked people are compared side by side, and an untracked pair says so', async ({ page }) => {
    const state = await mockV3(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await loadPage(page, `${BASE}/people`);
    const rows = card(page, 'People').locator('tbody tr');
    await expect(rows).toHaveCount(6, BOOT);
    await rows.filter({ hasText: 'Synthetic Ada' }).getByRole('button', { name: 'Compare Synthetic Ada' }).click();
    await expect(page.getByTestId('people-picked')).toContainText('Pick one more person');
    await expect(page.getByTestId('people-compare')).toBeDisabled();
    await rows.filter({ hasText: 'Synthetic Bo' }).getByRole('button', { name: 'Compare Synthetic Bo' }).click();
    await page.getByTestId('people-compare').click();
    const compare = page.getByTestId('pair-compare');
    await expect(compare).toContainText('Interactions', BOOT);
    await expect(compare).toContainText('300');
    await expect(compare).toContainText('62%');
    await expect(compare).toContainText('Grew closer');
    expect(state.requests.some(r => r.startsWith(`GET ${V3}/insights/pair?`) && r.includes('a=person-a') && r.includes('b=person-b'))).toBe(true);
    await shot(page, 'people-compare');
    await page.keyboard.press('Escape');
    await expect(compare).toHaveCount(0);

    // A third pick replaces the first. A pair the engine does not track is a fact, not a failure.
    await rows.filter({ hasText: 'Synthetic Cy' }).getByRole('button', { name: 'Compare Synthetic Cy' }).click();
    await expect(page.getByTestId('people-picked')).toContainText('Synthetic Bo and Synthetic Cy');
    await page.getByTestId('people-compare').click();
    await expect(page.getByTestId('pair-compare')).toContainText('Not tracked as a pair', BOOT);
    await expect(page.getByTestId('pair-compare')).toContainText('too few interactions');
    expect(state.unknown).toEqual([]);
    expect(state.errors).toEqual([]);
});

test('a slow answer is shown as waiting: skeleton, a bar, then the length of the wait', async ({ page }) => {
    await mockV3(page);
    // The link search takes six seconds, as searches did on the server before they were indexed.
    let release: () => void = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route(/\/omniscience\/v3\/links\/search/, async route => { await held; await route.fallback(); });
    await page.setViewportSize({ width: 1400, height: 900 });
    await loadPage(page, `${BASE}/links`);

    const links = page.locator('.omni-card').filter({ has: page.getByRole('heading', { name: 'Shared links' }) });
    // Before the fix the card was an empty box here: loading, but not yet "empty", so neither state was drawn.
    await expect(links.getByTestId('omni-skeleton')).toBeVisible(BOOT);
    await expect(page.getByTestId('omni-progress')).toBeVisible();
    await expect(page.getByTestId('omni-waiting')).toContainText('Still loading', { timeout: 15_000 });
    await expect(page.getByTestId('omni-waiting')).toContainText('links/search');
    await shot(page, 'waiting');

    release();
    await expect(page.getByTestId('links-table')).toBeVisible(BOOT);
    await expect(page.getByTestId('omni-progress')).toHaveCount(0);
    await expect(page.getByTestId('omni-waiting')).toHaveCount(0);
});

test('health names a stalled message copy and a module that finishes nothing', async ({ page }) => {
    await mockV3(page);
    await loadPage(page, `${BASE}/health`);
    const open = page.getByTestId('health-open');
    await expect(open).toContainText('New messages have stopped arriving from the Discord reader', BOOT);
    await expect(open).toContainText('570 minutes');
    await expect(open).toContainText('insights has 19 jobs waiting and has finished none for 9.5 hours');
});

test('health says what a part of the engine reports as standing in its way', async ({ page }) => {
    await mockV3(page);
    await loadPage(page, `${BASE}/health`);
    const open = page.getByTestId('health-open');
    // A backup that has no room is not a dead job every night: it says what it needs and where to change it.
    await expect(open).toContainText('No backup is being taken: one needs about 30.2 GB free in C:\\data\\backups and 21.7 GB are free (there is no backup yet).', BOOT);
    await expect(open).toContainText('set datacontrols.backup.folder');
    await expect(open.locator('li', { hasText: 'No backup is being taken' }).locator('.omni-chip')).toHaveText('Backup');
    await expect(open.locator('li', { hasText: 'No backup is being taken' }).getByRole('link', { name: 'settings →' })).toBeVisible();
    // Work that was told to stop and did not is named, not just counted in a log.
    await expect(open).toContainText('2 jobs told to stop did not, and are still running on their own (media.text/extract, datacontrols/backup).');
    await expect(open.locator('li', { hasText: 'told to stop did not' }).locator('.omni-chip')).toHaveText('Handlers left behind');
});

test('a read the server is still working on is asked again until its answer is there', async ({ page }) => {
    await mockV3(page);
    // The server's promise: every read is answered within seconds, with the data or with "pending" while it works on.
    let asks = 0;
    await page.route(/\/omniscience\/v3\/links\/search/, async route => {
        if (++asks <= 2) {
            await route.fulfill({ status: 202, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
                body: JSON.stringify({ code: 'pending', message: 'This is taking longer than usual.', retryAfterMs: 300 }) });
            return;
        }
        await route.fallback();
    });
    await loadPage(page, `${BASE}/links`);
    // Never an error, never a blank: the skeleton while it is pending, then the table.
    await expect(page.getByTestId('links-table')).toBeVisible(BOOT);
    expect(asks).toBe(3);
    await expect(page.getByText('could not load')).toHaveCount(0);
});

const reads = (state: Awaited<ReturnType<typeof mockV3>>, sub: string) => state.requests.filter(r => new URL(r.replace(/^[A-Z]+ /, ''), 'https://klive.dev').pathname === `${V3}/${sub}`).length;

test('a tab that is not open is not read, and waits instead of saying there is nothing once it is', async ({ page }) => {
    const state = await mockV3(page);
    await loadPage(page, `${BASE}/communities`);
    await expect(page.getByTestId('spaces-list').locator('li')).toHaveCount(2, BOOT);
    expect(reads(state, 'insights/map') + reads(state, 'insights/communities')).toBe(0);

    let release = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route(/\/omniscience\/v3\/insights\/communities/, async route => { await held; await route.fallback(); });
    await page.getByTestId('communities-tab-circles').click();
    await expect(page.getByTestId('omni-skeleton')).toBeVisible();
    await expect(page.getByText('No circles yet')).toHaveCount(0);
    release();
    await expect(page.getByTestId('circles')).toBeVisible();
    expect(reads(state, 'insights/map')).toBe(0);
    await page.getByTestId('communities-tab-map').click();
    await expect.poll(() => reads(state, 'insights/map')).toBe(1);
    // Back and forth: what was read stays.
    await page.getByTestId('communities-tab-circles').click();
    await page.getByTestId('communities-tab-map').click();
    await page.waitForTimeout(300);
    expect([reads(state, 'insights/map'), reads(state, 'insights/communities')]).toEqual([1, 1]);

    const own = ['briefs/person', 'insights/person', 'insights/similar', 'links/person'];
    await go(page, `${BASE}/people/person-a?tab=knowledge`);
    await expect(page.getByTestId('person-name')).toContainText('Synthetic Ada', BOOT);
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await page.waitForTimeout(500);
    expect(own.map(sub => reads(state, sub))).toEqual([0, 0, 0, 0]);
    await page.getByTestId('person-tab-overview').click();
    await expect.poll(() => own.map(sub => reads(state, sub))).toEqual([1, 1, 1, 1]);
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect.poll(() => own.map(sub => reads(state, sub))).toEqual([2, 2, 2, 2]);

    await go(page, `${BASE}/review`);
    await expect(page.getByTestId('review-list')).toBeVisible(BOOT);
    expect(reads(state, 'knowledge/identity-links')).toBe(0);
    await page.getByTestId('review-tab-links').click();
    await expect.poll(() => reads(state, 'knowledge/identity-links')).toBe(1);

    await go(page, `${BASE}/replicas/person-a`);
    await expect(page.getByTestId('replica-tab-versions')).toBeVisible(BOOT);
    await page.waitForTimeout(500);
    expect([reads(state, 'replica/versions'), reads(state, 'replica/blind/results')]).toEqual([0, 0]);
    await page.getByTestId('replica-tab-versions').click();
    await expect(page.getByTestId('replica-versions')).toBeVisible();
    await page.getByTestId('replica-tab-blind').click();
    await expect.poll(() => reads(state, 'replica/blind/results')).toBe(1);
    expect(reads(state, 'replica/versions')).toBe(1);
});
