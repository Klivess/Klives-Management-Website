import type { Page, Route } from '@playwright/test';
import { catalogPayload, mePayload } from './permissions';

export type DashboardRole = 'Guest' | 'Admin' | 'Klives';

export interface DashboardApiMock {
  requestedPaths: string[];
  mutations: Array<{ method: string; path: string; body: string | null }>;
  batchCalls: number;
}

const roleRank: Record<DashboardRole, number> = {
  Guest: 1,
  Admin: 4,
  Klives: 5,
};

export const dashboardTestOrigin = new URL(
  process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${process.env.PLAYWRIGHT_PORT ?? '4173'}`,
).origin;

const now = new Date('2026-08-11T10:00:00.000Z');
const today = now.toISOString().slice(0, 10);

const services = [
  // Stops by design once its job is done (RunsOnce): Home must never call it down.
  { Name: 'Omnipotent Startup Manager', IsActive: false, RunsOnce: true, Anteriority: 'Critical', UptimeHumanized: 'Inactive' },
  { Name: 'KliveAPI', IsActive: true, UptimeHumanized: '2d 4h', ErrorsLastHour: 0 },
  { Name: 'KliveAgent', IsActive: true, UptimeHumanized: '2d 4h', ErrorsLastHour: 3 },
  { Name: 'OmniTrader', IsActive: false, UptimeHumanized: 'offline', ErrorsLastHour: 1 },
  { Name: 'Demiurge', IsActive: true, UptimeHumanized: '2d 4h', ErrorsLastHour: 0 },
];

/** An hour of vitals in the server's columnar shape (running totals for the counters), ending now. */
function vitalsHistory() {
  const end = Math.floor(Date.now() / 1000);
  const count = 60;
  const T = Array.from({ length: count }, (_, i) => end - (count - 1 - i) * 60);
  return {
    StepSeconds: 60,
    Count: count,
    T,
    Cpu: T.map((_, i) => 20 + 15 * Math.sin(i / 6)),
    RamPct: T.map((_, i) => 60 + (i % 7)),
    ProcessMB: T.map(() => 734),
    HeapMB: T.map(() => 380),
    Threads: T.map(() => 58),
    Gen2: T.map((_, i) => 100 + i),
    NetSent: T.map((_, i) => i * 1000),
    NetReceived: T.map((_, i) => i * 2000),
    Errors: T.map((_, i) => 200 + Math.floor(i / 10)),
    Requests: T.map((_, i) => 40_000 + i * 42),
    ServerErrors: T.map(() => 80),
  };
}

const stewards = [
  {
    stewardID: 'steward-approval',
    name: 'Launch control centre with an intentionally very long name that must clamp',
    goal: 'Ship the new operations view',
    status: 'Active',
    createdAt: '2026-08-08T09:00:00Z',
    lastActivityUtc: '2026-08-11T09:58:00Z',
    tokenBudgetUsd: 20,
    moneyBudgetUsd: 10,
    subAgentCap: 4,
    activeAgents: 3,
    tokenSpendUsd: 12.5,
    moneySpendUsd: 1,
    pendingApprovals: 2,
    halted: false,
    blocker: '',
  },
  {
    stewardID: 'steward-blocked',
    name: 'Supplier research',
    goal: 'Compare component suppliers',
    status: 'Blocked',
    createdAt: '2026-08-07T09:00:00Z',
    lastActivityUtc: '2026-08-11T09:40:00Z',
    tokenBudgetUsd: 15,
    moneyBudgetUsd: 0,
    subAgentCap: 3,
    activeAgents: 1,
    tokenSpendUsd: 7.5,
    moneySpendUsd: 0,
    pendingApprovals: 0,
    halted: false,
    blocker: 'Waiting for owner input',
  },
  {
    stewardID: 'steward-active',
    name: 'Documentation refresh',
    goal: 'Refresh operating docs',
    status: 'Active',
    createdAt: '2026-08-06T09:00:00Z',
    lastActivityUtc: '2026-08-11T09:30:00Z',
    tokenBudgetUsd: 8,
    moneyBudgetUsd: 0,
    subAgentCap: 2,
    activeAgents: 1,
    tokenSpendUsd: 2,
    moneySpendUsd: 0,
    pendingApprovals: 0,
    halted: false,
    blocker: '',
  },
];

const logs = [
  {
    logID: 'production-log-1',
    TimeOfLog: '2026-08-11T09:56:00Z',
    type: 1,
    serviceName: 'OmniTrader',
    errorInfo: {
      FullFormattedMessage: 'Production DTO failure: market-data polling failed after every configured venue timed out; the dashboard must display this bounded diagnostic without expanding its panel.',
    },
  },
  {
    id: 'log-2',
    timestamp: '2026-08-11T09:52:00Z',
    type: 0,
    logType: 'Information',
    serviceName: 'Demiurge',
    message: 'Commander wake completed.',
  },
];

const firmOverview = {
  AsOfUtc: now.toISOString(),
  Portfolio: {
    ReportingCurrency: 'GBP',
    TotalValue: 12_450.25,
    Cash: 7_250,
    InventoryValue: 5_200.25,
    DerivativeEquity: 0,
    DerivativeNotional: 0,
    GrossExposure: 5_200.25,
    NetExposure: 5_200.25,
    UnrealizedPnL: 105.2,
    RealizedPnLToday: 42.1,
    CostsToday: 1.3,
    HasRealAccounts: true,
    Warnings: [],
  },
  Simulated: {
    TotalValue: 25_100,
    Cash: 20_000,
    InventoryValue: 5_100,
    UnrealizedPnL: 250,
    GrossExposure: 5_100,
    RealizedPnLToday: -12,
  },
  Health: { TradingPermitted: false, Summary: 'Attention required', Blockers: ['Unknown order'] },
  Controls: { SafeModeActive: false, SafeModeReason: '', SafeModeSinceUtc: null, KillSwitches: [] },
  Exceptions: {
    AwaitingApproval: 1,
    UnknownOrders: 1,
    MaterialBreaks: 1,
    CriticalAlerts: 1,
    UnacknowledgedCritical: 1,
  },
  Alerts: [
    {
      Id: 'alert-1',
      Severity: 'Critical',
      Title: 'Unknown live order',
      Message: 'A broker order needs reconciliation.',
      CreatedUtc: '2026-08-11T09:57:00Z',
      NeedsAcknowledgement: true,
    },
  ],
  Trend: Array.from({ length: 30 }, (_, index) => ({
    Timestamp: new Date(Date.UTC(2026, 6, 13 + index)).toISOString(),
    Value: 12_000 + index * 15,
  })),
};

/** Per-test responses, keyed by path with query (exact) or by path alone. */
export type ApiOverrides = Record<string, unknown>;

function responseForPath(pathWithQuery: string, role: DashboardRole, overrides: ApiOverrides = {}): unknown {
  const url = new URL(pathWithQuery, 'https://klive.dev');
  const path = url.pathname;
  if (pathWithQuery in overrides) return overrides[pathWithQuery];
  if (path in overrides) return overrides[path];

  switch (path) {
    // The site signs in with a session and reads its permissions from /KMProfiles/me: each role
    // holds exactly what its retired rank migrated to (Klives is the owner).
    case '/KMProfiles/Login':
      return {
        token: `kms_e2e-${role.toLowerCase()}`,
        sessionId: `session-${role.toLowerCase()}`,
        expiresUtc: '2026-09-10T10:00:00Z',
        me: mePayload({ rank: roleRank[role], userId: `e2e-${role.toLowerCase()}`, name: `${role} Fixture` }),
      };
    case '/KMProfiles/me':
      return mePayload({ rank: roleRank[role], userId: `e2e-${role.toLowerCase()}`, name: `${role} Fixture` });
    case '/KMProfiles/permissions/catalog':
      return catalogPayload(role === 'Klives');
    case '/KMProfiles/GetCurrentProfile':
      return {
        UserID: `e2e-${role.toLowerCase()}`,
        Name: `${role} Fixture`,
        Username: `${role} Fixture`,
        KlivesManagementRank: roleRank[role],
      };
    case '/GeneralBotStatistics/GetFrontpageStats':
      return {
        TimeStatisticsGenerated: new Date().toISOString(),
        MachineName: 'KLIVESHOMESERVE',
        BotUptime: '2.04:00:00',
        BotUptimeHumanized: '2d 4h',
        Build: { CommitShort: '5a77498', ProcessStartedUtc: new Date(Date.now() - 52 * 3600_000).toISOString() },
        CpuUsagePercentage: 37,
        RamUsagePercentage: 62,
        RamUsedGB: 19.8,
        RamTotalGB: 32,
        ProcessMemoryMB: 734,
        GCTotalMemoryMB: 380,
        ProcessThreadCount: 58,
        GCGen2Collections: 160,
        ErrorsLastHour: 4,
        ErrorsLoggedTotal: 206,
        ApiRequestsTotal: 40_000 + 60 * 42,
        ApiServerErrorsTotal: 80,
        TotalServicesActive: 3,
        TotalServicesRegistered: 5,
        TotalLogs: 42_500,
        TotalErrorLogs: 1,
        TotalScheduledTasks: 8,
        NextTaskScheduledSummary: 'RAG refresh in 6 minutes',
        lastOmnipotentUpdateHumanized: '4 minutes ago',
        DiskStatistics: [
          // 93% of a small system disk: real, slow-moving, said once on the quiet line.
          { Name: 'C:', DriveName: 'C:\\', TotalSizeGB: 232, UsedSpaceGB: 216.3, FreeSpaceGB: 15.7, UsagePercentage: 93.2 },
          { Name: 'D:', DriveName: 'D:\\', TotalSizeGB: 1863, UsedSpaceGB: 633, FreeSpaceGB: 1230, UsagePercentage: 34 },
        ],
        NetworkInterfaces: [],
        Services: services,
      };
    case '/GeneralBotStatistics/History':
      return vitalsHistory();
    case '/GeneralBotStatistics/GetHardwareStats':
      return {
        CpuUsagePercentage: 37,
        RamUsagePercentage: 62,
        RamUsedGB: 19.8,
        RamTotalGB: 32,
        DiskStatistics: [
          { Name: 'C:', DriveName: 'C:', TotalSizeGB: 1000, UsedSpaceGB: 712, UsagePercentage: 71.2 },
        ],
      };
    case '/GeneralBotStatistics/GetServicesStats':
      return { TotalServicesActive: 3, TotalServicesRegistered: 4, Services: services };
    case '/GeneralBotStatistics/GetProcessStats':
      return { ProcessMemoryMB: 734, ProcessThreadCount: 58, GCTotalMemoryMB: 380 };
    case '/KliveAPI/Statistics':
      return {
        lifetime: {
          totalRequests: 42_500,
          successfulRequests: 42_120,
          clientErrorRequests: 300,
          serverErrorRequests: 80,
          avgResponseMs: 18.4,
          maxResponseMs: 812,
          availabilityPct: 99.81,
          lastRequestAt: '2026-08-11T09:59:58Z',
        },
        dailyHistory: [],
        topRoutes: [],
        slowestRoutes: [],
      };
    case '/System/UptimeStatistics':
      return {
        TotalUptimeSeconds: 792_000,
        AverageUptimeHours: 44,
        CurrentUptimeSeconds: 187_200,
        TotalOutageSeconds: 1_200,
        TotalPeriods: 5,
        Periods: [],
      };
    case '/api/logs':
      return url.searchParams.get('type') === '1' ? logs.filter((entry) => entry.type === 1) : logs;
    case '/api/logs/summary':
      return { TotalLogs: 42_500, ErrorCount: 1, WarningCount: 3, Hours: 24 };
    case '/demiurge/list':
      return stewards;
    case '/demiurge/overview':
    case '/demiurge/analytics/all':
      return {
        range: '7d',
        summary: {
          activeStewards: 3,
          activeAgents: 5,
          rangeSpendUsd: 22,
          wakes: 48,
          successRate: 89.6,
          rangeTokens: 42_000,
        },
        series: Array.from({ length: 7 }, (_, index) => ({
          day: new Date(Date.UTC(2026, 7, 5 + index)).toISOString(),
          spendUsd: 2 + index * 0.35,
          events: 4 + index,
        })),
        stewards: [
          { stewardID: 'steward-approval', activeAgents: 3, budgetUsedPct: 62.5, lastActivityAt: '2026-08-11T09:58:00Z' },
          { stewardID: 'steward-blocked', activeAgents: 1, budgetUsedPct: 50, lastActivityAt: '2026-08-11T09:40:00Z' },
          { stewardID: 'steward-active', activeAgents: 1, budgetUsedPct: 25, lastActivityAt: '2026-08-11T09:30:00Z' },
        ],
      };
    case '/kliveagent/status':
      return { ready: true, state: 'Ready', progress: 1, message: 'Ready' };
    case '/kliveagent/jobs':
      return [
        {
          jobId: 'job-1',
          name: 'Audit dashboard data',
          goal: 'Validate the compact overview',
          status: 'Active',
          attentionRequired: true,
          attentionMessage: 'Confirmation needed before publishing.',
          lastUpdated: '2026-08-11T09:55:00Z',
        },
      ];
    case '/kliveagent/notifications':
      return [
        {
          notificationId: 'notification-1',
          kind: 'attention',
          title: 'Agent needs attention',
          body: 'One confirmation is waiting.',
          read: false,
          createdAt: '2026-08-11T09:54:00Z',
        },
      ];
    case '/kliveagent/stats/summary':
      return {
        LifetimeScriptsRun: 120,
        LifetimeScriptsSucceeded: 114,
        LifetimeScriptSuccessRatePct: 95,
        TodayScriptsRun: 12,
        TodayScriptsSucceeded: 11,
        TodayScriptSuccessRatePct: 91.7,
        TodayMessages: 18,
        TodayPromptTokens: 12_500,
        TodayCompletionTokens: 3_400,
        TodayTotalTokens: 15_900,
        TodayIterations: 24,
        TodayEstimatedCostUsd: 0.82,
      };
    case '/api/omnitrader/firm/overview':
      return firmOverview;
    case '/api/omnitrader/status':
      return { KrakenConfigured: true, DatabaseReady: true, StartedUtc: '2026-08-10T00:00:00Z' };
    case '/api/omnitrader/deployments':
      return [
        { Id: 'paper-1', Mode: 'Paper', Status: 'Running', EquityInitial: 10_000, EquityCurrent: 10_200, Armed: false },
      ];
    case '/api/omnitrader/backtests':
      return [{ Id: 'backtest-1', Status: 'Completed' }];
    case '/cs2arbitragebot/getscanalytics':
      return {
        PercentageChanceOfFindingPositiveGainListing: 8.4,
        TotalListingsScanned: 42_018,
        HighestPredictedGainFoundSoFar: 1.237,
      };
    case '/cs2arbitragebot/status':
      return {
        startupState: 'running',
        settings: { ScanningEnabled: true, PurchasingEnabled: false },
        balances: { csfloatGbp: 23.28, steamGbp: null },
        engine: { State: 'running', LastFeedPollUtc: new Date(Date.now() - 20_000).toISOString(), ListingsSeen: 13_276, Opportunities: 150, Purchases: 0 },
        trades: { lastPollUtc: new Date().toISOString(), lastError: null },
        steamSession: {
          problem: 'Steam rejected the saved login; it needs approving in the Steam app',
          problemSinceUtc: new Date(Date.now() - 13.6 * 3600_000).toISOString(),
          lastWorkedUtc: null,
        },
      };
    case '/klivelink/v2/agents':
      return [{ agentId: 'link-1', machineName: 'DESKTOP', online: true }];
    case '/klivemail/messages':
      return [
        { Id: 'mail-code', FromName: 'Steam', FromAddress: 'noreply@steampowered.com', Subject: 'Your Steam login code', ReceivedUtc: new Date(Date.now() - 2 * 60_000).toISOString(), IsRead: false, Code: '48K2Q' },
        { Id: 'mail-old', FromName: 'Status', FromAddress: 'status@example.com', Subject: 'Weekly status', ReceivedUtc: new Date(Date.now() - 3 * 3600_000).toISOString(), IsRead: true, Code: null },
      ];
    case '/omniblox/overview':
      return {
        Enabled: false,
        Status: 'off (switch OmniBlox on to start the studio)',
        StageCounts: { Research: 0, Build: 2, Test: 0, Launch: 1, Live: 0, Sunset: 0, Abandoned: 6 },
        Attention: [{ Level: 'info', Title: 'The studio is switched off' }],
        OwnerTasks: [
          { TaskId: 't1', Title: 'Play and sign off "Camp Game" (r54)', Status: 'Open', CreatedUtc: new Date(Date.now() - 11 * 86_400_000).toISOString(), ResolvedUtc: null },
          { TaskId: 't2', Title: "The Roblox key belongs to another account", Status: 'Open', CreatedUtc: new Date(Date.now() - 3 * 86_400_000).toISOString(), ResolvedUtc: null },
        ],
        Money: { Revenue7dRobux: 0 },
      };
    case '/KMProfiles/activity':
      return { items: [], next: null };
    case '/memescraper/summary':
      return {
        TotalInstagramSources: 8,
        ReelSources: 7,
        FailingSources: 0,
        TotalReelsDownloaded: 1_284,
        DownloadedToday: 17,
        Downloaded7d: 96,
        DownloadedPrev7d: 88,
        LastDownloadUtc: new Date().toISOString(),
        MemesDownloadedPerDay: { [today]: 17 },
        // The schedule: on time unless a test says otherwise.
        NextScrapeDueUtc: new Date(Date.now() + 4.5 * 3600_000).toISOString(),
        ScrapeIntervalHours: 24,
        Paused: false,
        SchedulerState: 'idle',
        LastSchedulerTickUtc: new Date(Date.now() - 60_000).toISOString(),
      };
    case '/omnigram/dashboard-stats':
      return { TotalAccounts: 3, ActiveAccounts: 2, ConnectedAccounts: 2, PausedAccounts: 0, ErrorAccounts: 0, AutopilotAccounts: 2, PendingCount: 5, FailedCount: 0, SuccessRate: 96, TotalFollowers: 18_400, FollowerGain7d: 220, PostsThisWeek: 3, PostsToday: 1, AvgViews30d: 5400, Reach7d: 21_000, NextPostUtc: null, NextPostAccount: null, AttentionCount: 0 };
    case '/omnitumblr/dashboard-stats':
      return {
        TotalAccounts: 2, ActiveAccounts: 2, AutopilotBlogs: 2, PendingCount: 3, FailedCount: 0, SuccessRate: 93, TotalFollowers: 1200, FollowerGain7d: 14,
        PostsThisWeek: 4, PostsToday: 1, AvgNotes30d: 18.5, NextPostUtc: new Date(Date.now() + 40 * 60_000).toISOString(), NextPostBlog: 'house',
        AwaitingApproval: 0, AttentionCount: 1, Attention: [{ Level: 'error', Title: "Tumblr is refusing this server's requests" }],
      };
    case '/KliveCloud/GetDriveInfo':
      return {
        TotalSpaceGB: 1000,
        UsedSpaceGB: 412,
        AvailableSpaceGB: 588,
        UsagePercentage: 41.2,
        totalBytes: 1_000_000_000_000,
        usedBytes: 412_000_000_000,
      };
    case '/klivemail/stats':
      return { unread: 7, mailboxCount: 4, messageCount: 320, unreadCount: 7, MailboxCount: 4, MessageCount: 320, UnreadCount: 7 };
    case '/omnidefence/overview':
      return {
        blockedIps: 3,
        tarpitIps: 1,
        blocked: 3,
        tarpitted: 1,
        watched: 6,
        totalRequests24h: 14_000,
        Blocked: 3,
        Tarpitted: 1,
        Watched: 6,
      };
    case '/omniscience/v3/status':
      return { phase: 'Ready', stage: 'Ready', failure: null, lanes: [{ lane: 'Llm', queued: 0, leased: 0, succeeded: 9, dead: 0, cancelled: 0 }], modules: [{ moduleId: 'signals' }, { moduleId: 'knowledge' }] };
    case '/omniscience/v3/signals/alerts':
      return { items: [], nextCursor: null, unseen: 2 };
    case '/klivetech/GetAllGadgets':
      return [
        { gadgetID: 'gadget-1', name: 'Desk display', connected: true, IsConnected: true, isOnline: true },
        { gadgetID: 'gadget-2', name: 'Sensor', connected: false, IsConnected: false, isOnline: false },
      ];
    case '/klivegames/servers':
      return { servers: [
          { Id: 'game-1', Name: 'Build server', Status: 'Running', Game: 'Minecraft' },
          { Id: 'game-2', Name: 'Terraria', Status: 'Stopped', Game: 'Terraria' },
        ] };
    case '/klivelink/agents':
      return [{ agentId: 'link-1', machineName: 'DESKTOP', connected: true }];
    default:
      return { success: true };
  }
}

async function fulfilJson(route: Route, payload: unknown, status = 200) {
  await route.fulfill({
    status,
    headers: {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
      'access-control-allow-headers': 'Authorization, Content-Type, X-Klive-Client, X-Klive-Page',
      'content-type': 'application/json; charset=utf-8',
    },
    body: status === 204 ? '' : JSON.stringify(payload),
  });
}

/**
 * Installs a complete in-browser KliveAPI fake. The fake deliberately understands
 * `/batch`, because role tests need to inspect the paths inside the batch request,
 * not merely the single outer POST.
 */
export async function installDashboardApiMock(
  page: Page, role: DashboardRole, overrides: ApiOverrides = {}, beforeBatch?: (paths: string[]) => Promise<void>,
): Promise<DashboardApiMock> {
  const state: DashboardApiMock = { requestedPaths: [], mutations: [], batchCalls: 0 };

  // Keep the authentication/session and Demiurge event sockets connected without
  // allowing a test to reach the real KliveAPI host.
  await page.routeWebSocket('wss://klive.dev/**', () => {});

  await page.route('https://klive.dev/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathWithQuery = `${url.pathname}${url.search}`;

    if (request.method() === 'OPTIONS') {
      await fulfilJson(route, null, 204);
      return;
    }

    if (url.pathname === '/batch' && request.method() === 'POST') {
      state.batchCalls += 1;
      let entries: Array<{ path?: string }> = [];
      try {
        entries = JSON.parse(request.postData() ?? '[]');
      } catch {
        await fulfilJson(route, { error: 'invalid batch fixture payload' }, 400);
        return;
      }

      const items = entries
        .filter((entry): entry is { path: string } => typeof entry?.path === 'string')
        .map(({ path }) => {
          state.requestedPaths.push(path);
          return {
            path,
            status: 200,
            ok: true,
            contentType: 'application/json; charset=utf-8',
            body: responseForPath(path, role, overrides),
          };
        });

      await beforeBatch?.(items.map(item => item.path));
      await fulfilJson(route, items);
      return;
    }

    state.requestedPaths.push(pathWithQuery);
    if (request.method() !== 'GET') {
      state.mutations.push({ method: request.method(), path: pathWithQuery, body: request.postData() });
    }

    if (url.pathname === '/KMProfiles/LoginStatus') {
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*', 'content-type': 'text/plain; charset=utf-8' },
        body: 'SessionActive',
      });
      return;
    }

    if (url.pathname.includes('Upload') || url.pathname.includes('/upload')) {
      await fulfilJson(route, { success: true, uploaded: 1, itemID: 'uploaded-fixture' });
      return;
    }

    if (url.pathname === '/GeneralBotStatistics/RestartService') {
      await fulfilJson(route, { success: true, state: 'queued', service: url.searchParams.get('serviceName') ?? 'OmniTrader' });
      return;
    }

    if (url.pathname === '/demiurge/halt-all') {
      await fulfilJson(route, { success: true, ok: true, halted: 3 });
      return;
    }

    if (url.pathname === '/demiurge/unhalt-all') {
      await fulfilJson(route, { ok: true, pending: false, restored: 3, stewardIDs: [] });
      return;
    }

    if (url.pathname.includes('/safe-mode')) {
      await fulfilJson(route, { success: true, safeModeActive: true, reason: 'dashboard protective action' });
      return;
    }

    await fulfilJson(route, responseForPath(pathWithQuery, role, overrides));
  });

  return state;
}

export async function openDashboard(
  page: Page,
  role: DashboardRole,
  options: { collapsed?: boolean; overrides?: ApiOverrides; /** Awaited before a batch is answered: a slow route. */ beforeBatch?: (paths: string[]) => Promise<void>; visits?: Array<{ path: string; score: number; at?: number; count?: number }> } = {},
): Promise<DashboardApiMock> {
  const api = await installDashboardApiMock(page, role, options.overrides ?? {}, options.beforeBatch);
  await page.context().addCookies([
    { name: 'password', value: `e2e-${role.toLowerCase()}`, url: dashboardTestOrigin },
  ]);
  await page.addInitScript(({ collapsed, visits }) => {
    window.localStorage.setItem('vnavCollapsed', collapsed ? '1' : '0');
    // Home's "Jump back in" history, as plugins/home-visits.client.ts writes it.
    if (visits && !window.sessionStorage.getItem('e2e-visits-seeded')) {
      window.sessionStorage.setItem('e2e-visits-seeded', '1');
      window.localStorage.setItem('km:home:visits:v1', JSON.stringify(visits.map(v => ({ at: Date.now(), count: 1, ...v }))));
    }
  }, { collapsed: Boolean(options.collapsed), visits: options.visits ?? null });
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
  const shell = page.getByTestId('home-root');
  try {
    await shell.waitFor({ state: 'visible', timeout: 15_000 });
  } catch {
    // Nuxt dev occasionally aborts a module stream and leaves an otherwise empty
    // SPA document. One reload distinguishes that transport hiccup from a repeatable
    // dashboard boot failure, which still fails below.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await shell.waitFor({ state: 'visible', timeout: 20_000 });
  }
  return api;
}
