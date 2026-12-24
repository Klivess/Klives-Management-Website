import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { RequestBatchFromKliveAPI, RequestGETFromKliveAPI } from '~/scripts/APIInterface';
import { useCurrentProfile } from '~/composables/useCurrentProfile';
import {
  HISTORY_RANGES, claimSlots, mergeIncidents,
  type HardwareReport, type HealthNow, type HistoryRange, type HistoryReport, type Incident, type IncidentReport, type SlotBook, type StorageReport,
} from '~/scripts/serverHealth';

/**
 * State for the Server health page. The server rebuilds its reading every five seconds, so that is
 * how often it is read, on its own. History, incidents, disks and hardware change slowly: each has
 * its own beat, and whatever is due together goes in one /batch request. Nothing is asked for while
 * the tab is hidden.
 */

const FAST_MS = 5_000;
const SLOW_CHECK_MS = 10_000;
const REQUEST_TIMEOUT_MS = 12_000;
/** The server renews its reading every five seconds. The same one for this long means that it has stopped doing so. */
const STUCK_MS = 30_000;
const INCIDENTS_MS = 60_000;
const STORAGE_MS = 10 * 60_000;
const HARDWARE_MS = 15 * 60_000;
/** The long ranges are drawn in steps of hours: reading them again every minute would show the same picture. */
const HISTORY_MS: Record<HistoryRange, number> = { '1h': 30_000, '6h': 60_000, '24h': 60_000, '7d': 5 * 60_000, '30d': 15 * 60_000, '1y': 30 * 60_000 };
const PREFS_KEY = 'shx:prefs';

type Section = 'history' | 'incidents' | 'storage' | 'hardware';

/**
 * How the page and the server get on. No answer is first `late`, then `offline`. An answer without a
 * reading in it is `faulty`; `stuck` is a reading that stays the same, since the server has stopped looking.
 */
export type HealthLink = 'connecting' | 'warming' | 'live' | 'paused' | 'late' | 'offline' | 'faulty' | 'stuck' | 'missing' | 'refused';

function parseBody<T>(value: unknown): T | null {
  if (value == null) return null;
  if (typeof value !== 'string') return value as T;
  try { return JSON.parse(value) as T; } catch { return null; }
}

export function useServerHealth() {
  const profile = useCurrentProfile();

  const now = shallowRef<HealthNow | null>(null);
  const history = shallowRef<HistoryReport | null>(null);
  const hardware = shallowRef<HardwareReport | null>(null);
  const hardwarePending = ref(false);
  const storage = shallowRef<StorageReport | null>(null);
  const month = shallowRef<Incident[] | null>(null);
  /** When the server began watching itself. */
  const since = ref<number | null>(null);
  /** Colours given out so far. Kept for the visit, so nobody changes colour while you watch. */
  const slots = shallowRef<SlotBook>({});

  const range = ref<HistoryRange>('24h');
  const live = ref(true);
  const clock = ref(Date.now());
  const ready = ref(false);
  const lastOkAt = ref<number | null>(null);
  const failures = ref(0);
  /** The server answers but has no such route: it runs a version from before this page. */
  const missing = ref(false);
  /** It answers, but not to this profile. */
  const refused = ref(false);
  /** It answers, but has no reading to give. */
  const faulty = ref(false);
  /** It answers, but always with the same reading. */
  const stuck = ref(false);
  /** It has just started, and has not measured anything yet. */
  const warming = ref(false);
  const fastBusy = ref(false);
  const historyBusy = ref(false);
  const failed = ref<Section[]>([]);
  /** Paused, with a reading to stand still on. A page that has nothing to show yet goes on asking. */
  const held = computed(() => !live.value && now.value != null);

  async function withTimeout<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try { return await run(controller.signal); } finally { window.clearTimeout(timer); }
  }

  // ───────────────────────────── the reading ─────────────────────────────

  /** When the reading on the page first arrived, by this browser's own clock: the server's may be off. */
  let readingSince = 0;

  async function refreshFast(): Promise<void> {
    if (fastBusy.value) return;
    fastBusy.value = true;
    const before = now.value;
    const wasRefused = refused.value;
    // What a request without any answer comes back as.
    let status = 504;
    try {
      const { response, text } = await withTimeout(async signal => {
        const answer = await RequestGETFromKliveAPI('/serverhealth/now', false, false, {}, signal);
        return { response: answer, text: await answer.text() };
      });
      status = response.status;
      const body = response.ok ? parseBody<HealthNow>(text) : null;
      if (!body?.cpu || !Array.isArray(body.consumers)) throw new Error(`status ${status}`);
      // Right after a start the server answers before it has measured anything. Its zeros mean "not yet".
      warming.value = !body.consumers.length && !body.memory?.totalMB;
      if (!warming.value) {
        slots.value = claimSlots(slots.value, body.consumers);
        if (body.atMs !== now.value?.atMs) readingSince = Date.now();
        now.value = body;
      }
      // Judged only here: while the page is paused or hidden nothing arrives, and that is not the server's doing.
      // Nor is it stuck when it has only just started: the reading on the page is then from before that.
      stuck.value = !warming.value && now.value != null && Date.now() - readingSince > STUCK_MS;
      lastOkAt.value = Date.now();
      failures.value = 0;
    } catch {
      failures.value += 1;
    } finally {
      missing.value = status === 404;
      refused.value = status === 403;
      // From 502 on it is whatever stands in front of the server that answers.
      faulty.value = failures.value > 0 && status < 502 && !missing.value && !refused.value;
      const firstAndHeld = !before && held.value;
      if (refused.value) { now.value = null; stopTimers(); } else if (wasRefused || firstAndHeld) startTimers();
      fastBusy.value = false;
      ready.value = true;
      // What has ended is still going on in the month's list, until that is read again.
      const ended = now.value && before?.open?.some(was => !now.value?.open?.some(incident => incident.id === was.id));
      if (ended) readAt.incidents = 0;
      // A paused page asks for the rest this once, and then stands still.
      if (ended || firstAndHeld) void refreshSlow();
    }
  }

  // ───────────────────────────── everything slower ─────────────────────────────

  const readAt: Record<Section, number> = { history: 0, incidents: 0, storage: 0, hardware: 0 };
  const historyPath = () => `/serverhealth/history?range=${range.value}`;
  let slowBusy = false;
  let loadedRange: HistoryRange | null = null;

  async function refreshSlow(force = false): Promise<void> {
    if (slowBusy || missing.value || refused.value) return;
    const at = Date.now();
    const due = (section: Section, every: number) => force || at - readAt[section] >= every - 500;
    const wanted: { section: Section; path: string }[] = [];
    if (due('history', HISTORY_MS[range.value])) wanted.push({ section: 'history', path: historyPath() });
    if (due('incidents', INCIDENTS_MS)) wanted.push({ section: 'incidents', path: '/serverhealth/incidents?days=30' });
    if (due('storage', STORAGE_MS)) wanted.push({ section: 'storage', path: '/serverhealth/storage' });
    if (due('hardware', HARDWARE_MS) || hardwarePending.value) wanted.push({ section: 'hardware', path: '/serverhealth/hardware' });
    if (!wanted.length) return;

    slowBusy = true;
    // Set when it is asked for: what turns out to be old while the answer is on its way is then due again.
    for (const item of wanted) readAt[item.section] = at;
    if (wanted[0].section === 'history') historyBusy.value = true;
    try {
      const results = await withTimeout(signal => RequestBatchFromKliveAPI(wanted.map(item => item.path), signal));
      const bad = new Set(failed.value);
      for (const item of wanted) {
        const answer = results.get(item.path);
        const body = answer?.ok ? parseBody<any>(answer.body) : null;
        const good = body != null && accept(item.section, item.path, body);
        if (good) bad.delete(item.section); else { bad.add(item.section); readAt[item.section] = 0; }
      }
      failed.value = [...bad];
    } catch {
      // Nothing came back at all: the five-second reading is what reports a server that is not answering.
      for (const item of wanted) readAt[item.section] = 0;
    } finally {
      slowBusy = false;
      historyBusy.value = false;
      // The range was changed while its predecessor was on its way.
      if (loadedRange !== range.value && readAt.history !== 0) void readHistory();
    }
  }

  function accept(section: Section, path: string, body: any): boolean {
    if (section === 'history') {
      if (!Array.isArray(body.t) || !body.usage) return false;
      // An answer for a range nobody is looking at any more.
      if (path !== historyPath()) return true;
      slots.value = claimSlots(slots.value, [...(body.usage.series ?? [])]);
      history.value = body as HistoryReport;
      loadedRange = range.value;
      return true;
    }
    if (section === 'incidents') {
      const report = body as IncidentReport;
      if (!Array.isArray(report.incidents)) return false;
      month.value = report.incidents;
      since.value = report.sinceMs ?? null;
      return true;
    }
    if (section === 'storage') { if (!Array.isArray(body.volumes)) return false; storage.value = body as StorageReport; return true; }
    hardwarePending.value = body.pending === true;
    if (hardwarePending.value) return true;
    if (!Array.isArray(body.disks)) return false;
    hardware.value = body as HardwareReport;
    return true;
  }

  async function readHistory(): Promise<void> {
    if (slowBusy || missing.value) return;
    readAt.history = 0;
    await refreshSlow();
  }

  async function refreshAll(): Promise<void> {
    await Promise.all([refreshFast(), refreshSlow(true)]);
  }

  // ───────────────────────────── timers ─────────────────────────────

  let fastTimer: number | null = null;
  let slowTimer: number | null = null;
  let clockTimer: number | null = null;
  /** The page was left. Answers it was still waiting for arrive all the same. */
  let gone = false;

  function stopTimers() {
    if (fastTimer != null) window.clearInterval(fastTimer);
    if (slowTimer != null) window.clearInterval(slowTimer);
    fastTimer = slowTimer = null;
  }
  function startTimers() {
    stopTimers();
    if (gone || refused.value || document.visibilityState === 'hidden' || held.value) return;
    fastTimer = window.setInterval(() => void refreshFast(), FAST_MS);
    slowTimer = window.setInterval(() => void refreshSlow(), SLOW_CHECK_MS);
  }
  function onVisibility() {
    if (document.visibilityState === 'hidden') { stopTimers(); return; }
    clock.value = Date.now();
    if (!held.value) { void refreshFast(); void refreshSlow(); }
    startTimers();
  }

  function setLive(on: boolean) {
    live.value = on;
    if (on) { void refreshFast(); void refreshSlow(); }
    startTimers();
  }
  /** The button pauses what is live and goes on with what is paused. Whoever presses "Offline" wants an answer, not a pause: it is asked for at once. */
  function pressLink() {
    if (link.value === 'live') setLive(false);
    else if (link.value === 'paused') setLive(true);
    else void refreshAll();
  }

  watch(range, () => { void readHistory(); });
  watch([range, live], () => {
    try { window.localStorage.setItem(PREFS_KEY, JSON.stringify({ range: range.value, live: live.value })); } catch { /* storage blocked */ }
  });

  onMounted(async () => {
    try {
      const stored = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? '{}');
      if (HISTORY_RANGES.some(option => option.value === stored.range)) range.value = stored.range;
      if (stored.live === false) live.value = false;
    } catch { /* storage blocked, or not ours */ }
    document.addEventListener('visibilitychange', onVisibility);
    clockTimer = window.setInterval(() => { clock.value = Date.now(); }, 1_000);
    await profile.ensureLoaded();
    if (gone) return;
    await refreshAll();
    startTimers();
  });

  onBeforeUnmount(() => {
    gone = true;
    stopTimers();
    if (clockTimer != null) window.clearInterval(clockTimer);
    document.removeEventListener('visibilitychange', onVisibility);
  });

  // ───────────────────────────── freshness ─────────────────────────────

  /** Seconds since the last good answer, once answers have stopped coming. */
  const silentFor = computed(() => {
    if (failures.value === 0 || missing.value) return null;
    return lastOkAt.value == null ? failures.value * (FAST_MS / 1000) : Math.max(0, (clock.value - lastOkAt.value) / 1000);
  });
  const link = computed<HealthLink>(() => {
    if (!ready.value) return 'connecting';
    if (missing.value) return 'missing';
    if (refused.value) return 'refused';
    if (held.value) return 'paused';
    if (failures.value > 0) return now.value != null && (silentFor.value ?? 0) < 20 ? (stuck.value ? 'stuck' : 'late') : faulty.value ? 'faulty' : 'offline';
    if (warming.value) return 'warming';
    return stuck.value ? 'stuck' : 'live';
  });

  const incidents = computed(() => mergeIncidents(month.value, [...(now.value?.open ?? []), ...(now.value?.lately ?? [])]));

  return {
    can: profile.can,
    now, history, hardware, hardwarePending, storage, month, since, incidents, slots,
    range, pressLink, clock, ready, lastOkAt, silentFor, link, fastBusy, historyBusy, failed,
    refreshAll,
  };
}
