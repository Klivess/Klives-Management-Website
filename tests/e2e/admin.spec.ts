import { expect, test, type Page } from '@playwright/test';
import { computeIssues, driveTone, masterGap, memoryTone, type AdminDisk, type AdminMaster, type AdminStats, type AdminUptimePeriod, type IssueInput } from '../../scripts/adminConsole';
import type { Incident } from '../../scripts/serverHealth';
import { openAdmin, type AdminApiMock } from './fixtures/admin-api';

const STATUS = '/GeneralBotStatistics/GetFrontpageStats';

const statusReads = (api: AdminApiMock) => api.directGets.filter(path => path.startsWith(STATUS)).length;
const postsTo = (api: AdminApiMock, path: string) => api.posts.filter(post => post.path === path);

/** Polled: straight after a resize the nav rail is still animating to its new width. */
async function expectNoSidewaysScroll(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: 'the page must not scroll sideways', timeout: 3_000 })
    .toBeLessThanOrEqual(1);
}

const MINUTE = 60_000;
let incidents = 0;

/** Something Server Health found, in the words of HealthRules.cs. */
function incident(kind: string, severity: 'warn' | 'crit', title: string, detail: string, advice: string | null, more: Partial<Incident> = {}): Incident {
  return { id: ++incidents, kind, subject: '', severity, title, detail, advice, startedMs: Date.now() - 47 * MINUTE, endedMs: null, peak: null, unit: null, causes: [], notified: false, ...more };
}
/** One that is over, `minutesAgo`. */
const past = (kind: string, severity: 'warn' | 'crit', title: string, detail: string, advice: string | null, minutesAgo: number) =>
  incident(kind, severity, title, detail, advice, { startedMs: Date.now() - minutesAgo * MINUTE, endedMs: Date.now() - minutesAgo * MINUTE });

const failingDisk = () => incident('disk-health', 'crit', 'The disk with F: (SAMSUNG MZVLW128HEGR-000H1) is failing',
  'The disk says it can no longer be relied on. It has used 115% of the writing it was made for.', 'Copy everything that matters from F: now and replace the disk.', { subject: 'F:' });
const fullProcessor = () => incident('cpu', 'crit', 'The processor has been full for 47 minutes, mostly OmniscienceV3 and Omnipotent\'s garbage collection',
  'On average 100% of it was in use. OmniscienceV3 used 41% (mostly enrich job: embeddings) and Omnipotent\'s garbage collection 22%.', 'If other things need the server, pause or slow down enrich job: embeddings in OmniscienceV3.');
const busyCollector = () => incident('gc', 'warn', 'Omnipotent has been running 43 full garbage collections a minute for 41 minutes, mostly because of OmniscienceV3',
  'Its threads were all stopped 18% of the time, with 43 full collections a minute.', 'Make OmniscienceV3 create less short-lived data, or have it do its work in smaller pieces.');
const fullMemory = () => incident('memory', 'warn', 'Memory has been almost full for 2 hours, mostly Omnipotent',
  'Only 1.1 GB of 16 GB was left. Omnipotent held 8.4 GB.', 'Restarting Omnipotent gives its memory back.');
const fullPageFile = () => incident('commit', 'crit', 'Memory and page file together have been 97% taken for 2 hours, mostly by Omnipotent',
  'Programs had claimed 97% of the 27 GB Windows can hand out. At 100% they are refused memory and crash.', 'Restart what holds the most, or give Windows a larger page file.');
const fullDrive = () => incident('disk-space', 'warn', 'C: is almost full: 15 GB of 223 GB left',
  'That is 6.8% of the drive. How fast it fills is not known yet.', 'Clear what is not needed. The storage list shows which folders are largest and which have grown.', { subject: 'C:' });

test.describe('What needs attention', () => {
  /** A server on which everything the page has its own limits for is past them: processor, collections, memory and a drive. */
  function overloaded(more: Partial<IssueInput> = {}): IssueInput {
    const now = Date.now();
    const stats = {
      Services: [], RamTotalGB: 15.96, RamUsedGB: 14.2, RamUsagePercentage: 89, ProcessMemoryMB: 6195,
      DiskStatistics: [{ DriveName: 'C:\\', TotalSizeGB: 954, FreeSpaceGB: 61.7, UsedSpaceGB: 892.3, UsagePercentage: 93.5 }],
    } as unknown as AdminStats;
    const samples = Array.from({ length: 73 }, (_, index) => ({
      t: now - (72 - index) * 5_000, cpu: 100, ram: 89, procMB: 6195, heapMB: 4000, threads: 200, gen2: Math.round(index * 3.6), netSent: 0, netRecv: 0, errors: null, requests: null, serverErrors: null,
    }));
    return {
      stats, samples, now, unreachableForSeconds: null, uptime: null, apiWindow: null, tasks: null, canControlServices: true, canDeploy: true, failedSections: [], ...more,
    };
  }
  const titles = (input: IssueInput) => computeIssues(input).map(issue => issue.title);

  test('memory and drives go by what Server Health says, and by the page itself only when it says nothing', () => {
    const own = [expect.stringMatching(/^C:\\ is 9\d% full$/), 'Memory is 89% used', 'CPU has averaged 100% for five minutes', 'Garbage collector under pressure: 43 full collections a minute'];
    expect(titles(overloaded())).toEqual(own);
    expect(titles(overloaded({ health: null }))).toEqual(own);
    // Full enough for this page's limits, and nothing to worry about by the server's.
    expect(titles(overloaded({ health: { open: [] } }))).toEqual(own.slice(2));

    // The tile and the bars on the page say the same as the list.
    const drive = { DriveName: 'C:\\', TotalSizeGB: 954, FreeSpaceGB: 61.7, UsedSpaceGB: 892.3, UsagePercentage: 93.5 } as AdminDisk;
    expect([memoryTone(89, null), driveTone(drive, null)]).toEqual(['warn', 'warn']);
    expect([memoryTone(89, []), driveTone(drive, [{ ...fullDrive(), subject: 'D:' }])]).toEqual(['ok', 'ok']);
    expect([memoryTone(89, [fullMemory(), fullPageFile()]), driveTone(drive, [fullDrive()])]).toEqual(['crit', 'warn']);
    expect(memoryTone(undefined, [])).toBe('neutral');
  });

  test('one thing is one issue: what Server Health has open replaces the page\'s own warning about it', () => {
    const issues = computeIssues(overloaded({ health: { open: [fullMemory(), fullProcessor(), fullPageFile(), fullDrive(), busyCollector()] } }));
    expect(issues.map(issue => [issue.severity, issue.title, issue.action])).toEqual([
      ['crit', expect.stringMatching(/^The processor has been full for 47 minutes, mostly OmniscienceV3/), { kind: 'open', to: '/administration/server-health', label: 'See what is using it' }],
      // Memory and the page file fill up together. The one that makes programs crash speaks for both.
      ['crit', expect.stringMatching(/^Memory and page file together have been 97% taken/), { kind: 'open', to: '/administration/server-health?show=memory', label: 'See what is using it' }],
      ['warn', 'C: is almost full: 15 GB of 223 GB left', { kind: 'open', to: '/administration/server-health', label: 'Server health' }],
      ['warn', expect.stringMatching(/^Omnipotent has been running 43 full garbage collections a minute/), { kind: 'open', to: '/administration/server-health?show=churn', label: 'See what is using it' }],
    ]);
    // A drive or full memory that was muted stays muted, whoever reports it.
    const ids = (input: IssueInput) => computeIssues(input).map(issue => issue.id);
    expect(ids(overloaded({ health: { open: [fullDrive(), fullMemory(), busyCollector(), { ...fullProcessor(), severity: 'warn' }] } })).sort()).toEqual(ids(overloaded()).sort());
  });

  test('whatever else Server Health has open is an issue too, in its words and as serious as it says', () => {
    const others = [
      failingDisk(),
      incident('disk-busy', 'crit', 'The disk with C: has been overloaded for 5 minutes', 'It was busy 98% of the time and each request took 140 ms on average, where under 25 ms is normal.', 'Move heavy work to a quiet hour.', { subject: 'C:' }),
      incident('speed-limit', 'warn', 'The processor has been held to 61% of its speed for 5 minutes', 'Windows would not let it run faster although there was work to do.', 'Check the fans first.'),
      incident('heat', 'warn', 'The server has been running at 93 °C for 5 minutes', 'Around 100 °C a processor slows itself down, and past that it switches off.', 'Clean the fans.'),
      incident('leak', 'warn', "Omnipotent's memory has been growing by 350 MB an hour for 8 hours", 'It went from 8.4 GB to 11 GB without levelling off.', 'Restart Omnipotent at a quiet moment.'),
      incident('leak', 'warn', 'Omnipotent has been opening 4,000 more handles an hour than it closes for 8 hours', 'It went from 9,000 to 41,000.', 'A restart clears them.', { subject: 'handles' }),
      incident('pool', 'warn', "Omnipotent's workers are all stuck waiting, with 420 jobs behind them", 'The processor was only 31% busy, so speed was not the problem.', 'Look at what was slow at the time.'),
      incident('something-new', 'warn', 'A kind this page has never heard of', 'It is told all the same.', null),
    ];
    const issues = computeIssues(overloaded({ samples: [], health: { open: others } }));
    expect(issues).toEqual(others.map(found => expect.objectContaining({
      severity: found.severity, title: found.title, detail: found.detail, advice: found.advice ?? undefined, action: { kind: 'open', to: '/administration/server-health', label: 'Server health' },
    })));
    expect(new Set(issues.map(issue => issue.id)).size).toBe(others.length);
  });

  test('what is over but recent says when, and is told once however often it happened', () => {
    const froze = (seconds: number, minutesAgo: number) => past('stall', 'warn', `Everything on the server froze for ${seconds} seconds`, 'Even the monitor got no turn.', null, minutesAgo);
    const stopped = past('shutdown', 'crit', 'The server stopped without shutting down (power cut, freeze or reset)', 'It was back after 20 minutes.', 'If the power did not go off, check the power supply and the temperature.', 312);
    const crash = () => past('omnipotent-crash', 'warn', 'Omnipotent crashed', '', 'The log says what it was doing.', 20);
    const lately = [froze(14, 3), froze(21, 22), crash(), froze(12, 50), stopped];
    const issues = computeIssues(overloaded({ samples: [], health: { open: [], lately } }));
    expect(issues.map(issue => [issue.severity, issue.title, issue.detail])).toEqual([
      ['crit', 'The server stopped without shutting down (power cut, freeze or reset)', 'That was 5h 12m ago. It was back after 20 minutes.'],
      ['warn', 'Everything on the server froze for 14 seconds', 'That was 3m ago, and 2 more times before that. Even the monitor got no turn.'],
      ['warn', 'Omnipotent crashed', 'That was 20m ago.'],
    ]);
    // Muting one does not silence the next.
    const again = computeIssues(overloaded({ samples: [], health: { open: [], lately: [froze(9, 1), ...lately] } }));
    expect(again.find(issue => issue.title.includes('froze'))!.id).not.toBe(issues.find(issue => issue.title.includes('froze'))!.id);

    // What came again, joined into one, is told by its last time. A shutdown is told by when the server went down.
    const since = (kind: string, title: string, startedMinutesAgo: number, endedMinutesAgo: number) =>
      incident(kind, 'crit', title, '', null, { startedMs: Date.now() - startedMinutesAgo * MINUTE, endedMs: Date.now() - endedMinutesAgo * MINUTE });
    const repeated = [since('stall', 'Everything on the server froze for 14 seconds', 12, 1), since('hardware-error', 'A disk has a part that can no longer be read', 5 * 24 * 60, 20), since('shutdown', 'Windows crashed with a blue screen', 312, 292)];
    expect(computeIssues(overloaded({ samples: [], health: { open: [], lately: repeated } })).map(issue => issue.detail)).toEqual(['That was 1m ago.', 'That was 20m ago.', 'That was 5h 12m ago.']);

    // "It keeps restarting" and "it crashed" are the same news.
    const now = Date.now();
    const uptime: AdminUptimePeriod[] = [50, 40, 30, 20, 10].map(minutes => ({
      StartTime: new Date(now - minutes * MINUTE).toISOString(), LastKnownUpTime: new Date(now - (minutes - 9) * MINUTE).toISOString(), Commit: '59f29c2',
    }));
    const looping = titles(overloaded({ samples: [], uptime, health: { open: [], lately: [crash()] } }));
    expect(looping).toEqual([expect.stringMatching(/^Omnipotent has restarted \d times in the last hour on the same build$/)]);
  });
});

test.describe('The running build against master', () => {
  const now = Date.now();
  const said = (more: Partial<AdminMaster>) => masterGap({ Branch: 'master', Behind: 0, Ahead: 0, CommitOnGitHub: true, Url: 'https://github.com/x', CheckedUtc: new Date(now - 120_000).toISOString(), Error: null, ...more }, now);

  test('is told in words, with a link only where there are commits to see', () => {
    const rows = ([{ Behind: 3 }, { Behind: 1 }, { Behind: 1200, Ahead: 2 }, { Ahead: 1 }, {}, { Behind: null, Ahead: null, CommitOnGitHub: false, Url: null }] as Partial<AdminMaster>[]).map(said);
    expect(rows.map(gap => [gap?.text, gap?.behind, gap?.upToDate, gap?.url])).toEqual([
      ['3 commits behind master', 3, false, 'https://github.com/x'],
      ['1 commit behind master', 1, false, 'https://github.com/x'],
      ['1,200 commits behind master, 2 ahead', 1200, false, 'https://github.com/x'],
      ['1 commit ahead of master', 0, false, 'https://github.com/x'],
      ['up to date with master', 0, true, null],
      ['built from a commit that is not on GitHub', 0, false, null],
    ]);
  });

  test('says how old the count is, and never takes "could not ask" for "up to date"', () => {
    expect(said({ Behind: 3 })?.title).toBe('Checked on GitHub 2m ago. Opens the commits on GitHub.');
    expect(said({ Error: 'GitHub answered 502 Bad Gateway' })?.title).toBe('Checked on GitHub 2m ago. The last check failed: GitHub answered 502 Bad Gateway');
    const never = said({ Behind: null, Ahead: null, Url: null, CheckedUtc: null, Error: 'No such host is known.' });
    expect([never?.text, never?.upToDate, never?.title]).toEqual(['not compared with master yet', false, 'The last check failed: No such host is known.']);
    expect([masterGap(null, now), masterGap(undefined, now)]).toEqual([null, null]);
  });
});

test.describe('Admin console', () => {
  test('answers "is everything all right" on one screen, asks the server for little, and opens no shell unasked', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await openAdmin(page);

    // One service is stopped here, as on the live server: the startup manager, which finishes by
    // design. It is listed as finished and does not count against the status.
    await expect(page.getByTestId('adm-verdict')).toHaveText('All systems nominal');
    await expect(page.getByTestId('adm-hero')).toContainText('35 of 35 services running');
    await expect(page.getByTestId('services-count')).toHaveText('35 of 35 running, 1 finished');
    await expect(page.getByTestId('service-Omnipotent Startup Manager')).toContainText('finished');
    await expect(page.getByTestId('vital-cpu')).toContainText('%');
    await expect(page.getByTestId('vital-ram')).toContainText('GB');
    await expect(page.getByTestId('vital-api')).toContainText('req / min');
    await expect(page.getByTestId('vital-uptime')).toHaveText(/2d 3h/);
    await expect(page.getByTestId('uptime-availability')).toHaveText(/99\.\d\d%/);
    // Restarts that brought a new commit are told apart from restarts of the same build.
    await expect(page.locator('#adm-uptime')).toContainText(/Restarts, \d+ deploys/);
    // The day's API figures come from telemetry, against the day before.
    await expect(page.getByTestId('api-day')).toContainText('4,281');
    await expect(page.getByTestId('api-day')).toContainText('was 478');
    await expect(page.getByTestId('api-day')).toContainText('253 ms');
    for (const tool of ['logs', 'settings', 'telemetry', 'health', 'desktop', 'profiles', 'defence', 'schedule', 'klivelink']) {
      await expect(page.getByTestId(`launch-${tool}`)).toBeVisible();
    }

    // Everything an operator checks first is above the fold: verdict, vitals, every service, uptime.
    const fold = await page.evaluate(() => {
      const bottom = (id: string) => document.getElementById(id)?.getBoundingClientRect().bottom ?? Infinity;
      return { services: bottom('adm-services'), uptimeTop: document.getElementById('adm-uptime')?.getBoundingClientRect().top ?? Infinity, height: window.innerHeight };
    });
    expect(fold.services).toBeLessThan(fold.height);
    expect(fold.uptimeTop).toBeLessThan(fold.height);
    await expectNoSidewaysScroll(page);

    // One status read and one batch carrying everything slower: not five requests every ten seconds.
    await expect.poll(() => api.batchCalls.length).toBe(1);
    const batch = api.batchCalls[0];
    expect(batch).toEqual(expect.arrayContaining([
      '/System/UptimeStatistics?days=30',
      '/KliveAPI/Statistics?days=30',
      '/api/logs/summary?hours=24',
      '/timemanager/getalltasks',
      '/admin/portforwarding/list',
      '/seleniumManager/getAllSeleniumInstances',
      '/GeneralBotStatistics/History?minutes=60',
    ]));
    expect(api.refused).toEqual([]);
    expect(api.directGets.filter(path => path.startsWith('/KliveAPI/telemetry/overview'))).toEqual(['/KliveAPI/telemetry/overview?range=24h']);
    // No shell is opened on the server for someone who has not asked for one.
    expect(api.posts.filter(post => post.path.startsWith('/admin/terminal'))).toEqual([]);

    // The vitals keep coming every five seconds; the slow tier does not repeat.
    const before = statusReads(api);
    await expect.poll(() => statusReads(api), { timeout: 9_000 }).toBeGreaterThan(before);
    expect(api.batchCalls.length).toBe(1);

    // A tab nobody is looking at asks for nothing.
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(400);
    const whileHidden = statusReads(api);
    await page.waitForTimeout(6_500);
    expect(statusReads(api)).toBe(whileHidden);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect.poll(() => statusReads(api)).toBeGreaterThan(whileHidden);

    // The terminal: a session exists only once the dock is opened, and opening it leaves the page where it was.
    // Starting a new session is slow (a PowerShell runspace in the server process: up to two minutes
    // on the live server), so the screen says what it is waiting for and counts the seconds.
    api.terminalOpenDelayMs = 4_500;
    await expect(page.getByTestId('adm-dock')).toHaveAttribute('data-open', 'false');
    await page.keyboard.press('Control+`');
    await expect(page.getByTestId('adm-dock')).toHaveAttribute('data-open', 'true');
    await expect.poll(() => postsTo(api, '/admin/terminal/session/open').length).toBe(1);
    const terminal = page.locator('.adm-dock .terminal');
    await expect(terminal).toContainText('Connecting...');
    await expect(terminal).toContainText(/Starting PowerShell on the server\.\.\. \ds\. A new session can take a minute or two\./, { timeout: 8_000 });
    const prompt = page.locator('.adm-dock textarea');
    await expect(prompt).toBeFocused({ timeout: 8_000 });
    await expect(terminal).not.toContainText('Starting PowerShell');
    await expect(terminal).toContainText('PowerShell session ready.');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    await prompt.fill('Get-Date');
    await prompt.press('Enter');
    await expect.poll(() => postsTo(api, '/admin/terminal/session/execute').map(post => post.body?.command)).toEqual(['Get-Date']);

    // Closing keeps the session; reopening does not start another.
    await page.keyboard.press('Control+`');
    await expect(page.getByTestId('adm-dock')).toHaveAttribute('data-open', 'false');
    await page.getByTestId('adm-dock-toggle').click();
    await expect(page.getByTestId('adm-dock')).toHaveAttribute('data-open', 'true');
    expect(postsTo(api, '/admin/terminal/session/open').length).toBe(1);
  });

  test('names what is wrong, fixes it from the headline, and lets a known condition be muted', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await openAdmin(page, { scenario: 'troubled' });

    await expect(page.getByTestId('adm-verdict')).toHaveText('OmniTube is not running');
    await expect(page.getByTestId('adm-hero')).toHaveAttribute('data-tone', 'warn');
    await expect(page.getByTestId('adm-hero')).toContainText('CS2ArbitrageBot logged 41 errors in the last hour');
    await expect(page.getByTestId('adm-hero')).toContainText('C:\\ is 93% full');
    await expect(page.getByTestId('adm-hero')).toContainText('Scheduled task “CS2TradePoll” is overdue');
    await expect(page.getByTestId('adm-hero')).toContainText('12% of API requests failed in the last 24 hours');
    await expect(page.getByTestId('services-count')).toHaveText('34 of 35 running, 1 finished');

    await page.getByTestId('issue-restart-OmniTube').click();
    await expect.poll(() => postsTo(api, '/GeneralBotStatistics/RestartService').map(post => post.body)).toEqual([{ serviceName: 'OmniTube' }]);
    await expect(page.getByTestId('adm-verdict')).toHaveText('CS2ArbitrageBot logged 41 errors in the last hour', { timeout: 8_000 });
    await expect(page.getByTestId('services-count')).toHaveText('35 of 35 running, 1 finished');

    // The disk has been this full for weeks: muting it takes it out of the status, not off the page.
    const disk = 'disk:C:\\:warn';
    await page.getByTestId(`issue-mute-${disk}`).click();
    await expect(page.getByTestId(`issue-${disk}`)).toHaveCount(0);
    await page.getByTestId('muted-toggle').click();
    await expect(page.getByTestId(`issue-${disk}`)).toBeVisible();

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('adm-verdict')).toBeVisible();
    await expect(page.getByTestId('muted-toggle')).toHaveText(/1 muted/);
    await expect(page.getByTestId(`issue-${disk}`)).toHaveCount(0);

    // The same page on a phone: one column, nothing off the side.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('service-KliveAPI')).toBeVisible();
    await expectNoSidewaysScroll(page);
  });

  test('a full processor and a busy garbage collector name who is behind them, and lead to the page that shows it', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    // Server Health has no incident of its own yet, as in the first ten minutes after a start.
    const api = await openAdmin(page, { scenario: 'overloaded', health: 'busy', healthSays: { open: [], lately: [] } });

    const cpu = page.getByTestId('issue-cpu:sustained');
    await expect(cpu).toContainText('CPU has averaged 100% for five minutes');
    await expect(cpu).toContainText(/Mostly OmniscienceV3 \(41%\) and .*garbage collection \(22%\)\./);
    const churn = page.getByTestId('issue-gc:pressure');
    await expect(churn).toContainText('43 full collections a minute');
    await expect(churn).toContainText(/allocated by OmniscienceV3 \(\d+%\)/);
    await expect(churn.getByRole('link', { name: 'See what is using it' })).toHaveAttribute('href', '/administration/server-health?show=churn');
    // It travels with the slow requests instead of adding one of its own.
    expect(api.batchCalls[0]).toContain('/serverhealth/now');
    expect(api.directGets.filter(path => path.startsWith('/serverhealth'))).toEqual([]);

    // The vitals lead there too.
    await expect(page.locator('a.adm-tile', { has: page.getByTestId('vital-cpu') })).toHaveAttribute('href', '/administration/server-health');
    await expect(page.locator('a.adm-tile', { has: page.getByTestId('vital-ram') })).toHaveAttribute('href', '/administration/server-health?show=memory');
    await expect(page.locator('a.adm-tile', { has: page.getByTestId('vital-process') })).toHaveAttribute('href', '/administration/server-health?show=memory');

    await cpu.getByRole('link', { name: 'See what is using it' }).click();
    await expect(page).toHaveURL(/\/administration\/server-health$/, { timeout: 30_000 });
    await expect(page.getByTestId('shx-verdict')).toContainText('OmniscienceV3');
  });

  test('a server that cannot say who is using it keeps the plain wording, until it can', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await openAdmin(page, { scenario: 'overloaded' });
    const cpu = page.getByTestId('issue-cpu:sustained');
    await expect(cpu).toContainText('Requests queue behind this: expect slow pages.');
    await expect(cpu.getByRole('link', { name: 'See what is using it' })).toHaveCount(0);
    await expect(page.getByTestId('adm-hero')).not.toContainText('Server health did not load');

    // An update can bring a server that does know, so it is asked with every round.
    api.health = 'busy';
    api.healthSays = { open: [], lately: [] };
    await page.getByTestId('adm-refresh').click();
    await expect(cpu).toContainText('Mostly OmniscienceV3 (41%)');
    await expect(cpu.getByRole('link', { name: 'See what is using it' })).toBeVisible();
  });

  test('what Server Health said goes away two minutes after its answers stop, or stop changing', async ({ page }) => {
    await page.clock.install({ time: Date.now() });
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await openAdmin(page, { scenario: 'overloaded', health: 'busy', healthSays: { open: [failingDisk()], lately: [] } });
    const hero = page.getByTestId('adm-hero');
    const refresh = async () => {
      const before = api.batchCalls.length;
      await page.getByTestId('adm-refresh').click();
      await expect.poll(() => api.batchCalls.length).toBeGreaterThan(before);
    };
    await expect(page.getByTestId('adm-verdict')).toHaveText('The disk with F: (SAMSUNG MZVLW128HEGR-000H1) is failing');
    await expect(hero).toContainText('Mostly OmniscienceV3 (41%)');

    // One missed answer is nothing.
    api.health = null;
    await refresh();
    await expect(page.getByTestId('adm-refresh').locator('.adm-spin')).toHaveCount(0);
    await expect(hero).toContainText('is failing');

    await page.clock.fastForward(130_000);
    await expect(page.getByTestId('adm-verdict')).toHaveText('CPU has averaged 100% for five minutes');
    await expect(hero).toContainText('Requests queue behind this: expect slow pages.');
    await expect(hero).not.toContainText('OmniscienceV3');

    // A monitor that stands still keeps giving its last reading.
    api.health = 'busy';
    api.healthSays = { ...api.healthSays, atMs: Date.now() };
    await refresh();
    await expect(hero).toContainText('is failing');
    await page.clock.fastForward(130_000);
    await expect(hero).not.toContainText('is failing');
  });

  test('is not "nominal" while Server Health has something open, nor before it has answered', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const seen: string[] = [];
    await page.exposeFunction('noteVerdict', (text: string) => { seen.push(text); });
    await page.addInitScript(() => {
      new MutationObserver(() => {
        const text = document.querySelector('[data-testid="adm-verdict"]')?.textContent;
        if (text) (window as unknown as { noteVerdict: (text: string) => void }).noteVerdict(text);
      }).observe(document, { childList: true, subtree: true, characterData: true });
    });
    const api = await openAdmin(page, { health: 'busy', healthSays: { open: [failingDisk()], lately: [] }, batchDelayMs: 1_500 });

    const verdict = page.getByTestId('adm-verdict');
    await expect(verdict).toHaveText('Checking…');
    await expect(page.getByTestId('adm-hero')).toContainText('35 of 35 services running.');
    await expect(verdict).toHaveText('The disk with F: (SAMSUNG MZVLW128HEGR-000H1) is failing');
    expect(seen).not.toContain('All systems nominal');

    const hero = page.getByTestId('adm-hero');
    await expect(hero).toHaveAttribute('data-tone', 'crit');
    await expect(hero).toContainText('It has used 115% of the writing it was made for.');
    await expect(hero).toContainText('Copy everything that matters from F: now and replace the disk.');
    // There is room for each sentence once.
    expect((await hero.innerText()).split('It has used 115%').length - 1).toBe(1);
    await expect(hero.getByRole('link', { name: 'Server health' })).toHaveAttribute('href', '/administration/server-health');
    await expectNoSidewaysScroll(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await expectNoSidewaysScroll(page);
    await page.setViewportSize({ width: 1600, height: 1000 });

    // Over, but only just: a crash of the machine still counts.
    api.healthSays = { open: [], lately: [past('shutdown', 'crit', 'Windows crashed with a blue screen', 'It was back after 4 minutes.', 'One is bad luck. If it comes back, update the drivers and test the memory.', 190)] };
    await page.getByTestId('adm-refresh').click();
    await expect(verdict).toHaveText('Windows crashed with a blue screen');
    await expect(hero).toContainText('That was 3h 10m ago. It was back after 4 minutes.');

    api.healthSays = { open: [], lately: [] };
    await page.getByTestId('adm-refresh').click();
    await expect(verdict).toHaveText('All systems nominal');
  });

  test('a full drive and full memory are told in Server Health\'s words, and only when it says so', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    // C: is past the limit this page has of its own.
    const api = await openAdmin(page, { scenario: 'troubled', health: 'calm', healthSays: { open: [], lately: [] }, batchDelayMs: 1_500 });
    const hero = page.getByTestId('adm-hero');
    await expect(hero).toContainText('OmniTube is not running');
    // Its first answer is on the way: no warning that would be taken back a second later.
    expect(await hero.innerText()).not.toContain('93% full');
    await expect(hero).toContainText('Scheduled task “CS2TradePoll” is overdue');
    await expect(hero).not.toContainText('93% full');
    const meter = page.getByTestId('disk-C:\\');
    await expect(meter).toContainText('93%');
    await expect(meter).not.toContainText('Filling up');

    api.healthSays = { open: [fullDrive(), fullMemory()], lately: [] };
    await page.getByTestId('adm-refresh').click();
    const drive = page.getByTestId('issue-disk:C:\\:warn');
    await expect(drive).toContainText('C: is almost full: 15 GB of 223 GB left');
    await expect(drive).toContainText('Clear what is not needed.');
    await expect(hero).not.toContainText('93% full');
    await expect(meter).toContainText('Filling up');
    await expect(page.getByTestId('issue-ram:warn')).toContainText('Memory has been almost full for 2 hours, mostly Omnipotent');
    await expect(page.locator('.adm-tile', { has: page.getByTestId('vital-ram') })).toContainText('High');
    await drive.getByRole('link', { name: 'Server health' }).click();
    await expect(page).toHaveURL(/\/administration\/server-health$/, { timeout: 30_000 });
  });

  test('services: "/" filters, restart confirms in the row, and the issues view narrows to trouble', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await openAdmin(page, { scenario: 'troubled' });
    await expect(page.getByTestId('service-KliveAPI')).toBeVisible();

    await page.keyboard.press('/');
    await expect(page.getByTestId('services-filter')).toBeFocused();
    await page.keyboard.type('klivea');
    await expect(page.locator('.adm-svc')).toHaveCount(2);
    await expect(page.getByTestId('service-KliveAPI')).toBeVisible();
    await expect(page.getByTestId('service-KliveAgent')).toBeVisible();

    // One click asks, a second confirms: nothing restarts on the first.
    await page.getByTestId('service-KliveAPI').hover();
    await page.getByTestId('service-restart-KliveAPI').click();
    expect(postsTo(api, '/GeneralBotStatistics/RestartService')).toEqual([]);
    await page.getByTestId('service-confirm-KliveAPI').click();
    await expect.poll(() => postsTo(api, '/GeneralBotStatistics/RestartService').map(post => post.body)).toEqual([{ serviceName: 'KliveAPI' }]);

    await page.getByTestId('services-filter').press('Escape');
    await expect(page.locator('.adm-svc')).toHaveCount(36);
    await page.getByTestId('services-mode-issues').click();
    await expect(page.locator('.adm-svc')).toHaveCount(3);
    await expect(page.getByTestId('service-OmniTube')).toContainText('stopped');
    await expect(page.getByTestId('service-CS2ArbitrageBot')).toContainText('41');
  });

  test('command palette: a restart takes Enter twice, a destination takes it once', async ({ page }) => {
    const api = await openAdmin(page);
    await expect(page.getByTestId('service-KliveAPI')).toBeVisible();

    await page.keyboard.press('Control+k');
    const input = page.getByTestId('adm-palette-input');
    await expect(input).toBeFocused();
    await input.fill('rest klivea');
    await expect(page.locator('.adm-cmd').first()).toHaveText(/Restart KliveAPI/);

    await page.keyboard.press('Enter');
    await expect(page.locator('.adm-cmd').first()).toContainText('Press Enter again to confirm');
    expect(postsTo(api, '/GeneralBotStatistics/RestartService')).toEqual([]);
    await page.keyboard.press('Enter');
    await expect.poll(() => postsTo(api, '/GeneralBotStatistics/RestartService').map(post => post.body)).toEqual([{ serviceName: 'KliveAPI' }]);
    await expect(page.getByTestId('adm-palette')).toHaveCount(0);

    await page.keyboard.press('Control+k');
    await page.getByTestId('adm-palette-input').fill('logs');
    await expect(page.locator('.adm-cmd .adm-cmd__title').first()).toHaveText('Logs');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/administration\/botlogs$/, { timeout: 30_000 });
  });

  test('port forwards: validated before the router is asked, and descriptions are only ever text', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    // Any device on the network can create a UPnP mapping and choose its description.
    const hostile = '"><img src=x onerror="window.__pwned = 1">';
    const api = await openAdmin(page, {
      mappings: [{ Protocol: 'TCP', PublicPort: 8081, PrivatePort: 8081, PrivateIp: '192.168.1.90', Description: hostile, LifetimeSeconds: 0, ExpirationDate: 'Permanent' }],
    });

    const hostileRow = page.getByTestId('port-TCP-8081');
    await hostileRow.scrollIntoViewIfNeeded();
    await expect(hostileRow).toContainText(hostile);
    await hostileRow.hover();
    await hostileRow.getByRole('button', { name: /Edit forward/ }).click();
    await expect(page.getByTestId('port-dialog')).toBeVisible();
    await expect(page.getByTestId('port-dialog').locator('input').first()).toHaveValue(hostile);
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('port-dialog')).toHaveCount(0);

    await page.getByTestId('port-add').click();
    await page.getByTestId('port-public').fill('443');
    await page.getByTestId('port-save').click();
    await expect(page.getByTestId('port-error')).toHaveText('TCP port 443 is already forwarded (KliveAPI HTTPS).');
    expect(postsTo(api, '/admin/portforwarding/add')).toEqual([]);

    await page.getByTestId('port-public').fill('27015');
    await page.getByTestId('port-private').fill('27015');
    await page.getByTestId('port-ip').fill('not-an-address');
    await page.getByTestId('port-save').click();
    await expect(page.getByTestId('port-error')).toHaveText('Target must be an IPv4 address on your network.');

    await page.getByTestId('port-ip').fill('192.168.1.60');
    await page.getByTestId('port-dialog').locator('input').first().fill('Game server');
    await page.getByTestId('port-save').click();
    await expect.poll(() => postsTo(api, '/admin/portforwarding/add').map(post => post.body)).toEqual([
      { Description: 'Game server', PublicPort: 27015, PrivatePort: 27015, Protocol: 'TCP', PrivateIp: '192.168.1.60', LifetimeSeconds: 0, ExpirationDate: '' },
    ]);
    await expect(page.getByTestId('port-dialog')).toHaveCount(0);
    await expect(page.getByTestId('port-TCP-27015')).toContainText('Game server');

    const added = page.getByTestId('port-TCP-27015');
    await added.hover();
    await page.getByTestId('port-remove-27015').click();
    expect(postsTo(api, '/admin/portforwarding/delete')).toEqual([]);
    await page.getByTestId('port-remove-confirm-27015').click();
    await expect.poll(() => postsTo(api, '/admin/portforwarding/delete').length).toBe(1);
    await expect(page.getByTestId('port-TCP-27015')).toHaveCount(0);
  });

  test('update: says what it will do, waits through the outage, and reports the build that came back', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await openAdmin(page);
    await expect(page.getByTestId('adm-deploy')).toContainText('59f29c2');

    await page.getByTestId('adm-deploy').click();
    const dialog = page.getByTestId('deploy-dialog');
    await expect(dialog).toContainText('Running 59f29c2');
    await expect(dialog).toContainText('GitHub has nothing newer');
    await expect(dialog).toContainText('recent restarts took about');
    expect(postsTo(api, '/GeneralBotStatistics/UpdateBot')).toEqual([]);

    await page.getByTestId('deploy-confirm').click();
    await expect.poll(() => postsTo(api, '/GeneralBotStatistics/UpdateBot').length).toBe(1);
    const banner = page.getByTestId('adm-deploy-banner');
    await expect(banner).toContainText('Updating Omnipotent');
    await expect(page.getByTestId('adm-deploy')).toBeDisabled();

    // Only a different process counts as back: the old one answering again would not.
    await expect(banner).toContainText('Omnipotent is back', { timeout: 25_000 });
    await expect(banner).toContainText('Back online on a1b2c3d');
    await expect(page.getByTestId('adm-deploy')).toContainText('a1b2c3d');
    await expect(page.getByTestId('adm-deploy')).toBeEnabled();
  });

  test('says how many commits the live build is behind master, until an update brings them in', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await openAdmin(page);
    const gap = page.getByTestId('adm-master-gap');
    await expect(gap).toHaveText('up to date with master');
    await expect(page.getByTestId('adm-deploy')).toContainText('59f29c2');

    // Somebody pushes while the page is open.
    api.master = { Behind: 3 };
    await expect(gap).toHaveText('3 commits behind master');
    await expect(gap).toHaveAttribute('href', 'https://github.com/Klivess/Omnipotent/compare/59f29c2dac3dfb52620b39f4d18d99ee376abbf7...master');
    await expect(page.getByTestId('adm-deploy')).toContainText('3 behind');
    // Commits waiting to be deployed are not a fault.
    await expect(page.getByTestId('adm-verdict')).toHaveText('All systems nominal');

    // It fits a phone, where the count is on the button as well.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(gap).toBeVisible();
    await expectNoSidewaysScroll(page);
    await page.setViewportSize({ width: 1600, height: 1000 });

    await page.getByTestId('adm-deploy').click();
    await expect(page.getByTestId('deploy-dialog')).toContainText('GitHub has 3 newer commits on master: this will bring them in.');
    await page.getByTestId('deploy-confirm').click();
    await expect(page.getByTestId('adm-deploy-banner')).toContainText('Back online on a1b2c3d', { timeout: 25_000 });
    await expect(gap).toHaveText('up to date with master');
    await expect(page.getByTestId('adm-deploy')).toContainText('a1b2c3d');

    // Nothing is claimed before the server has asked.
    api.master = null;
    await expect(gap).toHaveCount(0);
  });

  test('update: a refused or failed one ends, says why, and frees the controls', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await openAdmin(page);
    // How the update before this one ended is not this one's answer.
    api.lastDeploy = { Result: 'failed', Step: 'git fetch', Detail: 'an old failure', Commit: '', RecordedUtc: '2026-01-01T00:00:00Z', BuildErrors: [], LocalChanges: [] };
    const reads = statusReads(api);
    await expect.poll(() => statusReads(api), { timeout: 15_000 }).toBeGreaterThan(reads + 1);

    api.updateEnds = 'refused';
    await page.getByTestId('adm-deploy').click();
    await page.getByTestId('deploy-confirm').click();
    const banner = page.getByTestId('adm-deploy-banner');
    await expect(banner).toContainText('The update did not start', { timeout: 25_000 });
    await expect(banner).toContainText('check the working tree');
    // The server names a changed tracked file twice.
    await expect(banner.locator('li')).toHaveText(['M Omnipotent/Program.cs']);
    await expect(banner).toContainText('Running 59f29c2.');
    await expect(banner).not.toContainText('an old failure');
    await expect(page.getByTestId('adm-deploy')).toBeEnabled();

    api.updateEnds = 'build-failed';
    await page.getByTestId('adm-deploy').click();
    await page.getByTestId('deploy-confirm').click();
    await expect(banner).toContainText('The update failed', { timeout: 25_000 });
    await expect(banner).toContainText('error CS1002');
    await expect(banner).not.toContainText('nothing new to build');
    await expect(page.getByTestId('adm-deploy')).toBeEnabled();
    await banner.getByRole('button', { name: 'Dismiss' }).click();
    await expect(banner).toHaveCount(0);
  });

  test('a limited profile gets the panels it may read and none of the controls', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await openAdmin(page, { role: 'Guest', scenario: 'troubled', health: 'calm' });

    await expect(page.getByTestId('adm-verdict')).toHaveText('OmniTube is not running');
    // Without a word from Server Health the page goes by its own limits.
    await expect(page.getByTestId('issue-disk:C:\\:warn')).toContainText('C:\\ is 93% full');
    await expect(page.getByTestId('issue-restart-OmniTube')).toHaveCount(0);
    await expect(page.getByTestId('launch-health')).toHaveCount(0);
    await expect(page.locator('a.adm-tile', { has: page.getByTestId('vital-cpu') })).toHaveCount(0);
    await expect(page.getByTestId('adm-deploy')).toHaveCount(0);
    await expect(page.getByTestId('adm-dock')).toHaveCount(0);
    await expect(page.locator('#adm-uptime')).toHaveCount(0);
    await expect(page.locator('#adm-logs')).toHaveCount(0);
    await expect(page.getByTestId('port-add')).toHaveCount(0);
    await page.getByTestId('service-KliveAPI').hover();
    await expect(page.getByTestId('service-restart-KliveAPI')).toHaveCount(0);

    // Nothing was requested just to be refused.
    await expect.poll(() => api.batchCalls.length).toBeGreaterThanOrEqual(1);
    expect(api.refused).toEqual([]);
    const asked = api.requestedPaths.join('\n');
    for (const forbidden of ['/System/UptimeStatistics', '/api/logs', '/admin/portforwarding', '/admin/terminal', '/KliveAPI/telemetry', '/serverhealth']) {
      expect(asked).not.toContain(forbidden);
    }
    await expectNoSidewaysScroll(page);
  });

  test('works against a server from before its new routes and fields', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const api = await openAdmin(page, { legacyServer: true, scenario: 'troubled' });

    await expect(page.getByTestId('adm-verdict')).toHaveText('OmniTube is not running');
    // An older server does not say which services finish by design; the startup manager is known by name.
    await expect(page.getByTestId('services-count')).toHaveText('34 of 35 running, 1 finished');
    await expect(page.getByTestId('adm-hero')).not.toContainText('Startup Manager');
    // It also lists every filter driver as a network interface: one adapter is shown, not three.
    await expect(page.locator('#adm-network .adm-nic')).toHaveCount(1);
    await expect(page.locator('#adm-network')).not.toContainText('LightWeight Filter');
    // Uptime read from the TimeSpan text when there is no UptimeSeconds.
    await expect(page.getByTestId('service-KliveAPI')).toContainText(/2d \dh/);
    await expect(page.getByTestId('vital-uptime')).toHaveText(/\d/);
    await expect(page.getByTestId('adm-deploy')).not.toContainText('59f29c2');
    await expect(page.getByTestId('adm-master-gap')).toHaveCount(0);
    await expect(page.getByTestId('vital-api')).toContainText('requests today');

    // The history route answered 404 once and is not asked for again.
    await page.getByTestId('adm-refresh').click();
    await expect.poll(() => api.batchCalls.length).toBeGreaterThanOrEqual(2);
    expect(api.batchCalls[0]).toContain('/GeneralBotStatistics/History?minutes=60');
    expect(api.batchCalls[1]).not.toContain('/GeneralBotStatistics/History?minutes=60');
  });
});

test.describe('Service logs', () => {
  test('a link from Admin opens the log narrowed by the server, in readable characters', async ({ page }) => {
    const api = await openAdmin(page, { path: '/administration/botlogs?service=KliveAPI&type=error', ready: '.back-link' });

    await expect(page.locator('.back-link')).toHaveText('← Admin');
    await expect.poll(() => api.directGets.filter(path => path.startsWith('/api/logs?'))).toContain('/api/logs?limit=250&sort=desc&service=KliveAPI&type=1');
    await expect(page.locator('.select-field select')).toHaveValue('KliveAPI');
    await expect(page.locator('tbody .service-tag')).toHaveText(['KliveAPI']);
    // The page used to render mis-decoded UTF-8: "â† Admin", "Connectingâ€¦".
    await expect(page.locator('.botlogs-page')).not.toContainText('â');
  });
});
