import { ref, onMounted, onBeforeUnmount } from 'vue';
import { RequestGETFromKliveAPI, RequestPOSTFromKliveAPI } from '~/scripts/APIInterface';
import { useDmxReturn } from '~/composables/useDemiurgeConsole';
import { ageWords } from '~/scripts/demiurgeConsole';

/*
 * Shared helpers for the Demiurge pages (ot-os). Names carry a `pj` prefix because Nuxt auto-imports
 * every export from composables/, and a bare `fmtAgo` or `money` collides with other sections'.
 */

export function dmMoney(value: number | null | undefined, digits = 2): string {
  const n = Number(value) || 0;
  return '$' + n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function dmNumber(value: number | null | undefined, digits = 2): string {
  if (value == null || Number.isNaN(Number(value))) return '—';
  return Number(value).toLocaleString(undefined, { maximumFractionDigits: digits });
}

/** "just now", "4m ago", "3h ago", "2d ago" — or "in 5m" for future instants. */
export function dmAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return 'unknown';
  const minutes = Math.round((now - t) / 60000);
  if (minutes < 0) return -minutes < 60 ? `in ${-minutes}m` : `in ${Math.round(-minutes / 60)}h`;
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / 1440)}d ago`;
}

export function dmTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function dmClock(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function dmDuration(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
}

export function dmShortId(id: string | null | undefined, n = 12): string {
  return (id || '').slice(0, n);
}

export interface DemiurgeScheduleEntry {
  agentID: string; label: string;
  /** working · waiting (for LLM capacity) · approval (needs your answer) · held (provider backoff) · sleeping · done */
  state: 'working' | 'waiting' | 'approval' | 'held' | 'sleeping' | 'done';
  detail: string; nextWakeAt: string | null;
}
export interface DemiurgeSchedule {
  now: string; agents: DemiurgeScheduleEntry[];
  router: { inFlight: number; slots: number; waiting: number; reservedSlots: number; mode: string };
  liveConversations: number; conversationBudget: number; budgetSource: string; deferredWakes: number;
}

export const DM_SCHEDULE_STATE: Record<string, { label: string; tone: string }> = {
  working: { label: 'Working', tone: 'ok' },
  waiting: { label: 'Waiting its turn', tone: '' },
  approval: { label: 'Waiting for you', tone: 'warn' },
  held: { label: 'Held back', tone: '' },
  sleeping: { label: 'Resting', tone: '' },
  done: { label: 'Finished', tone: '' },
};

/** "in 9m", or "any moment" when the next run is due within half a minute. */
export function dmNextRun(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  return t - now <= 30_000 ? 'any moment' : dmAgo(iso, now);
}

/** Why each agent of a Steward is or is not working, and when it next runs. Polled while the tab is visible, and once on return to it. */
export function useStewardSchedule(stewardId: () => string, intervalMs = 15000) {
  const schedule = ref<DemiurgeSchedule | null>(null);
  let timer: ReturnType<typeof setInterval> | null = null;
  let soon: ReturnType<typeof setTimeout> | null = null;
  let loading = false, again = false, closed = false;
  async function load() {
    // One request at a time: what is asked for meanwhile is answered by one more afterwards.
    if (loading) { again = true; return; }
    const id = stewardId();
    if (!id) return;
    loading = true;
    try {
      const body = await dmGet<DemiurgeSchedule>(`/demiurge/schedule?stewardID=${encodeURIComponent(id)}`);
      // An older server answers an unknown route with something else entirely; keep the last good copy.
      if (body && Array.isArray(body.agents) && body.router && id === stewardId()) schedule.value = body;
    } finally {
      loading = false;
      if (again) { again = false; reload(); }
    }
  }
  /** After an event. The stream replays a Steward's past events when it opens, and one request for each of them filled
   *  the browser's queue for the whole site: a burst is one request, a quarter of a second after its first event. */
  function reload() {
    if (closed || soon || document.hidden) return; // the return to the tab reads it
    soon = setTimeout(() => { soon = null; load(); }, 250);
  }
  onMounted(() => { load(); timer = setInterval(() => { if (!document.hidden) load(); }, intervalMs); });
  useDmxReturn(load);
  onBeforeUnmount(() => { closed = true; if (timer) clearInterval(timer); if (soon) clearTimeout(soon); });
  return { schedule, reload };
}

/** `load`, asked for by events: a burst of them (a reconnect replays what was missed) is one request, a quarter of a
 *  second after its first event, and never two at a time. */
export function useDmReload(load: () => Promise<unknown>) {
  let soon: ReturnType<typeof setTimeout> | null = null;
  let loading = false, again = false, closed = false;
  async function run() {
    soon = null;
    if (loading) { again = true; return; }
    loading = true;
    try { await load(); } finally {
      loading = false;
      if (again) { again = false; reload(); }
    }
  }
  function reload() {
    if (closed || soon) return;
    soon = setTimeout(run, 250);
  }
  onBeforeUnmount(() => { closed = true; if (soon) clearTimeout(soon); });
  return reload;
}

/** An ot-os design token's value, for canvas painters (Chart.js cannot read var()). */
export function dmToken(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/** Status → chip tone used across Demiurge pages. */
export function dmStatusTone(status: string | null | undefined): string {
  switch ((status || '').toLowerCase()) {
    case 'active': return 'ok';
    case 'planning': return 'violet';
    case 'paused': case 'budgetpaused': return 'warn';
    case 'blocked': return 'bad';
    case 'completed': return 'info';
    default: return '';
  }
}

export function dmStatusLabel(status: string | null | undefined): string {
  if (!status) return 'Unknown';
  if (status === 'BudgetPaused') return 'Budget paused';
  return status;
}

/** POST helper that throws a readable error on failure. */
export async function dmPost<T = any>(path: string, body: unknown = {}): Promise<T> {
  const res = await RequestPOSTFromKliveAPI(path, JSON.stringify(body), false, true);
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.text()).trim(); } catch { /* ignore */ }
    // The server wraps an unexpected failure as {"error": "...", "route": "..."}; only the words are for reading.
    try { const { error } = JSON.parse(detail); if (typeof error === 'string') detail = error; } catch { /* plain text */ }
    throw new Error(detail && !/^<!doctype/i.test(detail) ? detail : `Request failed (HTTP ${res.status}).`);
  }
  try { return await res.json() as T; } catch { return {} as T; }
}

export async function dmGet<T = any>(path: string): Promise<T | null> {
  try {
    const res = await RequestGETFromKliveAPI(path, false, false);
    if (!res.ok) return null;
    return await res.json() as T;
  } catch { return null; }
}

/** What the server is doing about a computer host (Docker) that does not answer. */
export interface DemiurgeHostRecovery {
  state: 'up' | 'watching' | 'repairing' | 'waiting' | 'needs-restart' | 'elsewhere';
  downSinceUtc: string | null; doing: string; doingSinceUtc: string | null; nextAttemptUtc: string | null; cause: string | null;
  attempts: { atUtc: string; what: string; seconds: number; worked: boolean; outcome: string | null }[];
}

/** Host-level computer health (Docker daemon, capacity), polled for the shell and computer pages. */
export interface DemiurgeHostHealth {
  recovery?: DemiurgeHostRecovery | null; diagnostics?: string;
  available?: boolean; reason?: string;
  endpoint?: string; daemonProblem?: string | null; recoveryInProgress?: boolean; recoveryStatus?: string;
  restartRequired?: boolean; lastAttemptUtc?: string | null; lastSupervisionUtc?: string | null;
  capacity?: { daemonMemoryGB: number; desktopMemoryLimitGB: number; maxRunningDesktops: number; running: number; stopped: number; idleSuspendMinutes: number;
    /** From here on absent on a server from before computers were taken in turns. */
    turnMinutes?: number; line?: { stewardID: string; agentID: string; since: string }[];
    sharing?: { date: string; waited: number; waitedSeconds: number; waitedInVain: number; handedOver: number; stoppedMidWork: number }[] | null };
}

export interface DemiurgeHostTrouble {
  tone: 'work' | 'need' | 'fault'; busy: boolean; headline: string; detail: string; facts: string[];
  /** Whether "Try now" does anything. */
  canTry: boolean;
}

/** The computer host's trouble in words, or null while it works. */
export function dmHostTrouble(health: DemiurgeHostHealth | null, now: number): DemiurgeHostTrouble | null {
  if (!health) return null;
  if (health.available === false) return { tone: 'fault', busy: false, headline: 'Agent computers are switched off', detail: health.reason ?? '', facts: [], canTry: false };
  const r = health.recovery;
  if (!r || r.state === 'up') { // also a server from before it said what it was doing
    if (!health.daemonProblem && !health.restartRequired) return null;
    return {
      tone: 'fault', busy: !!health.recoveryInProgress, headline: 'The computer host is down', canTry: false, facts: [],
      detail: [health.daemonProblem, health.recoveryStatus].filter(Boolean).join(' ')
        || 'Windows needs one restart to bring the computer host back. Omnipotent never restarts Windows itself.',
    };
  }
  const down = r.downSinceUtc ? Date.parse(r.downSinceUtc) : NaN;
  const tries = r.attempts.filter(a => Date.parse(a.atUtc) >= down).length;
  const wait = r.nextAttemptUtc ? Math.ceil((Date.parse(r.nextAttemptUtc) - now) / 60_000) : null;
  const next = r.state === 'repairing' || r.state === 'watching' || wait == null ? ''
    : wait <= 1 ? 'next try within a minute' : `next try in ${wait} minutes`;
  const facts = [down ? `down for ${ageWords(r.downSinceUtc, now)}` : '', tries ? `${tries} ${tries === 1 ? 'repair' : 'repairs'} tried` : '', next].filter(Boolean);
  const last = tries ? r.attempts[0]!.what : '';
  switch (r.state) {
    case 'watching': return { tone: 'work', busy: true, headline: 'The computer host is not answering', detail: r.doing, facts, canTry: true };
    case 'repairing': return { tone: 'work', busy: true, headline: 'Bringing the computer host back', detail: r.doing, facts, canTry: false };
    case 'needs-restart': return {
      tone: 'need', busy: false, headline: 'Windows needs one restart', facts, canTry: true,
      detail: `${r.cause ? `${r.cause} ` : ''}Omnipotent never restarts Windows itself; it keeps trying meanwhile.`,
    };
    case 'elsewhere': return { tone: 'fault', busy: false, headline: 'The computer host is down', detail: r.doing, facts, canTry: false };
    default: return { tone: 'fault', busy: false, headline: 'The computer host is down', detail: r.cause || (last ? `The last repair (${last.charAt(0).toLowerCase()}${last.slice(1)}) did not work.` : 'Docker does not answer.'), facts, canTry: true };
  }
}

export interface DemiurgeComputer {
  containerID: string; stewardID: string; agentID: string; width: number; height: number;
  createdAt: string; lastUsedAt: string; state: 'running' | 'asleep' | 'missing' | 'unreachable' | 'degraded';
  vncConnected: boolean; actionInFlight: boolean; controlledBy: string | null;
  daemon: null | {
    protocol: number; uptimeSeconds: number; authConfigured: boolean; imageVersion: string | null;
    components: Record<string, boolean>;
    browser: { up: boolean; process: boolean; tabs: number | null; processes: number };
    memory: null | { usedMB: number | null; limitMB: number | null; availableMB: number | null; oomKills: number | null };
    load: number | null; cpus: number | null; diskFreeMB: number | null;
    events: { seq: number; at: string; kind: string; message: string }[];
  };
}

export function useDemiurgeHostHealth(intervalMs = 20000) {
  const health = ref<DemiurgeHostHealth | null>(null);
  let timer: ReturnType<typeof setInterval> | null = null;
  async function load() { health.value = await dmGet<DemiurgeHostHealth>('/demiurge/computers/health') ?? health.value; }
  onMounted(() => { load(); timer = setInterval(load, intervalMs); });
  onBeforeUnmount(() => { if (timer) clearInterval(timer); });
  return { health, reload: load };
}

/** A computer's state in one word and a chip tone. */
export function dmComputerState(c: DemiurgeComputer): { label: string; tone: string } {
  if (c.state === 'missing') return { label: 'Missing', tone: 'bad' };
  if (c.state === 'asleep') return { label: 'Asleep', tone: '' };
  if (c.state === 'unreachable') return { label: 'Unreachable', tone: 'bad' };
  if (c.state === 'degraded') return { label: 'Degraded', tone: 'warn' };
  if (c.daemon && c.daemon.memory?.oomKills) return { label: 'Running', tone: 'warn' };
  return { label: 'Running', tone: 'ok' };
}

export const DM_REPAIRS: { action: string; label: string; detail: string; tone?: string }[] = [
  { action: 'restart-browser', label: 'Restart browser', detail: 'Closes open pages; sign-ins are kept.' },
  { action: 'restart-components', label: 'Restart desktop', detail: 'Window manager, panel and desktop only; apps keep running.' },
  { action: 'restart-computer', label: 'Restart computer', detail: 'Ends every running app; files, installs and sign-ins are kept.', tone: 'warn' },
  { action: 'refresh-helpers', label: 'Refresh helpers', detail: 'Installs this build’s in-computer tooling and its access token.' },
];
