import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch, type Ref, type ShallowRef } from 'vue';
import { useRoute } from 'vue-router';
import { useCurrentProfile } from '~/composables/useCurrentProfile';
import { useLinkQuery } from '~/composables/useLinkQuery';
import { GetAuthToken } from '~/scripts/APIInterface';
import { accessState } from '~/scripts/accessState';
import { OMNI_BASE, OmniApiError, isOmniAbort, omniFlights, omniGet, omniStreamUrl, onOmniFlights, toOmniError } from '~/scripts/omniscience/api';
import type { PersonNamesDto, Selection, StreamEventDto, V3StatusDto } from '~/scripts/omniscience/contracts';
import { omniAge, omniInstant, omniUtcIso, type OmniLens } from '~/scripts/omniscience/format';

/**
 * Shared state and data plumbing for the Omniscience pages. Everything exported here is
 * prefixed `useOmni…` because Nuxt auto-imports composables site-wide.
 */

// ── one panel, one request ───────────────────────────────────────────────────

export interface OmniResource<T> {
    data: ShallowRef<T | null>;
    error: Ref<OmniApiError | null>;
    /** True until the first answer (data or error). */
    loading: Ref<boolean>;
    /** True while any request is in flight, including a background refresh. */
    refreshing: Ref<boolean>;
    loadedAt: Ref<number | null>;
    /** The last request failed but an earlier answer is still on screen. */
    stale: Ref<boolean>;
    refresh: () => Promise<void>;
    /** False while a resource made with `when` has never been asked for. */
    asked: () => boolean;
}

/** A timed read leaves an open request alone until it is this old: these reads have no time limit of their own, and one that hangs must not end the polling. */
const POLL_GIVE_UP_MS = 60_000;

/**
 * Loads one panel's data. A new request aborts the one before it, and leaving the page aborts
 * whatever is in flight, so a slow answer can never overwrite a newer one. A failed refresh
 * keeps the last good data on screen and marks it stale instead of blanking the panel.
 * The timer and a return to the tab ask the same question again, so they wait for an open request
 * instead of aborting it: a panel slower than its own timer would never fill.
 * `when` holds the first read back until it is true (the tab that shows it is open); until then
 * `loading` stays true, so the panel never says there is nothing before anyone asked.
 */
export function useOmniResource<T>(
    load: (signal: AbortSignal) => Promise<T>,
    options: { immediate?: boolean; pollMs?: number; when?: () => boolean } = {},
): OmniResource<T> {
    const data = shallowRef<T | null>(null);
    const error = ref<OmniApiError | null>(null);
    const loading = ref(options.immediate !== false);
    const refreshing = ref(false);
    const loadedAt = ref<number | null>(null);
    const stale = computed(() => error.value !== null && data.value !== null);
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let askedAt = 0;

    async function refresh() {
        controller?.abort();
        const mine = new AbortController();
        controller = mine;
        askedAt = Date.now();
        refreshing.value = true;
        try {
            const value = await load(mine.signal);
            if (mine.signal.aborted) return;
            data.value = value;
            error.value = null;
            loadedAt.value = Date.now();
        } catch (caught) {
            if (mine.signal.aborted || isOmniAbort(caught)) return;
            error.value = toOmniError(caught);
        } finally {
            if (controller === mine) {
                controller = null;
                refreshing.value = false;
                loading.value = false;
            }
        }
    }

    const asked = () => askedAt > 0;
    function poll() {
        if (document.hidden || (options.when && !asked())) return;
        if (controller && Date.now() - askedAt < POLL_GIVE_UP_MS) return;
        void refresh();
    }
    const onVisible = () => { if (options.pollMs) poll(); };

    onMounted(() => {
        if (options.when) watch(options.when, open => { if (open && !asked()) void refresh(); }, { immediate: true });
        else if (options.immediate !== false) void refresh();
        if (options.pollMs) {
            timer = setInterval(poll, options.pollMs);
            document.addEventListener('visibilitychange', onVisible);
        }
    });
    onBeforeUnmount(() => {
        controller?.abort();
        if (timer) clearInterval(timer);
        document.removeEventListener('visibilitychange', onVisible);
    });

    return { data, error, loading, refreshing, loadedAt, stale, refresh, asked };
}

// ── keyset-paged lists ───────────────────────────────────────────────────────

/**
 * A list read page by page with the server's cursor (never an offset, so rows that arrive
 * while you read cannot shift or repeat). `reload` starts again from the newest page;
 * `loadMore` appends the next one. While only the first page is loaded the list can be
 * refreshed in the background without moving anything the reader has scrolled to. `when` holds
 * the first page back until it is true, as for a single panel.
 */
export function useOmniPaged<T, C>(
    fetchPage: (cursor: C | null, signal: AbortSignal) => Promise<{ items: T[]; nextCursor?: C | null }>,
    options: { pollMs?: number; when?: () => boolean } = {},
) {
    const items = shallowRef<T[]>([]);
    const error = ref<OmniApiError | null>(null);
    const loading = ref(true);
    const loadingMore = ref(false);
    const next = shallowRef<C | null>(null);
    const pages = ref(0);
    const loadedAt = ref<number | null>(null);
    const hasMore = computed(() => next.value !== null && next.value !== undefined);
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let wasAsked = false;
    const asked = () => wasAsked;

    async function reload(quiet = false) {
        wasAsked = true;
        controller?.abort();
        const mine = new AbortController();
        controller = mine;
        if (!quiet) loading.value = true;
        try {
            const page = await fetchPage(null, mine.signal);
            if (mine.signal.aborted) return;
            items.value = page.items;
            next.value = page.nextCursor ?? null;
            pages.value = 1;
            error.value = null;
            loadedAt.value = Date.now();
        } catch (caught) {
            if (mine.signal.aborted || isOmniAbort(caught)) return;
            error.value = toOmniError(caught);
        } finally {
            if (controller === mine) { controller = null; loading.value = false; }
        }
    }

    async function loadMore() {
        if (!hasMore.value || loadingMore.value || controller) return;
        const mine = new AbortController();
        controller = mine;
        loadingMore.value = true;
        try {
            const page = await fetchPage(next.value, mine.signal);
            if (mine.signal.aborted) return;
            items.value = [...items.value, ...page.items];
            next.value = page.nextCursor ?? null;
            pages.value++;
            error.value = null;
        } catch (caught) {
            if (mine.signal.aborted || isOmniAbort(caught)) return;
            error.value = toOmniError(caught);
        } finally {
            if (controller === mine) controller = null;
            loadingMore.value = false;
        }
    }

    onMounted(() => {
        if (options.when) watch(options.when, open => { if (open && !wasAsked) void reload(); }, { immediate: true });
        else void reload();
        if (options.pollMs) {
            timer = setInterval(() => {
                if (!document.hidden && pages.value <= 1 && !controller && (wasAsked || !options.when)) void reload(true);
            }, options.pollMs);
        }
    });
    onBeforeUnmount(() => {
        controller?.abort();
        if (timer) clearInterval(timer);
    });

    return { items, error, loading, loadingMore, hasMore, pages, loadedAt, reload, loadMore, asked };
}

// ── engine status (shared by the shell and every page) ───────────────────────

/** The longest one status request may take. The server answers within seconds, with "pending" if it must. */
const STATUS_ASK_MS = 30_000;
const STATUS_POLL_MS = 10_000;
/** Between two Omniscience pages no frame is up for a moment (the old page goes before the new one comes): not a leave. */
const STATUS_LEAVE_MS = 1_000;

// The one status question of this browser tab, whichever page asks. Browser only: nothing here is touched while a
// page is rendered on the server, where it would be shared between visitors.
let statusOpen: { answer: Promise<void>; controller: AbortController; credential: string } | null = null;
let statusNext: Promise<void> | null = null;
let statusRound = 0;
let statusWatchers = 0;
let statusLeaving: ReturnType<typeof setTimeout> | null = null;
/** The last question got no answer (dropped, or failed). The server keeps an answer nobody collected for two minutes and
 *  gives it to the next question, which may so be told how things were before a save: that one is followed by another. */
let statusUnanswered = false;

/** Drops the open question and the one waiting behind it; neither changes what is shown. */
function dropStatusQuestion() {
    statusRound++;
    statusNext = null;
    statusOpen?.controller.abort();
    statusOpen = null;
}

export function useOmniEngine() {
    const status = useState<V3StatusDto | null>('omni-v3:status', () => null);
    const statusError = useState<{ kind: string; message: string } | null>('omni-v3:status-error', () => null);
    const statusAt = useState<number | null>('omni-v3:status-at', () => null);

    async function askStatus(signal: AbortSignal, mayBeOld: boolean) {
        try {
            const answer = await omniGet<V3StatusDto>('status', {}, signal, STATUS_ASK_MS);
            if (signal.aborted) return;
            status.value = answer;
            statusError.value = null;
            statusUnanswered = false;
            if (!mayBeOld) statusAt.value = Date.now();
        } catch (caught) {
            if (signal.aborted || isOmniAbort(caught)) return;
            const e = toOmniError(caught);
            statusError.value = { kind: e.kind, message: e.message };
        }
    }

    /**
     * Reads the status, one question at a time: whoever asks while one is open gets its answer. (Every page used to
     * start another round of asking each 10 s while the earlier ones still ran, a hundred requests at once.)
     * `afterChange`, for a page that has just changed something, waits for the open question, whose answer may be
     * from before the change, and asks once more.
     */
    function refreshStatus(options: { afterChange?: boolean } = {}): Promise<void> {
        if (!import.meta.client) return Promise.resolve();
        const credential = GetAuthToken();
        if (statusOpen && statusOpen.credential !== credential) dropStatusQuestion();
        if (statusOpen) {
            if (!options.afterChange) return statusOpen.answer;
            const round = statusRound;
            statusNext ??= statusOpen.answer.then(() => {
                if (round !== statusRound) return;
                statusNext = null;
                return refreshStatus();
            });
            return statusNext;
        }
        const controller = new AbortController();
        const mayBeOld = statusUnanswered;
        statusUnanswered = true;
        const mine = { controller, credential, answer: askStatus(controller.signal, mayBeOld) };
        statusOpen = mine;
        void mine.answer.then(() => {
            if (statusOpen !== mine) return;
            statusOpen = null;
            if (mayBeOld && !statusUnanswered) void refreshStatus();
        });
        return mine.answer;
    }

    const phase = computed(() => status.value?.phase ?? null);
    const ready = computed(() => status.value?.phase === 'Ready');
    /** Klives's IANA zone as the engine is configured; Europe/London until the engine says otherwise. */
    const klivesZone = computed(() => status.value?.klivesZone || 'Europe/London');

    return { status, statusError, statusAt, phase, ready, klivesZone, refreshStatus };
}

/** Keeps the status fresh for as long as a page's frame is up. Leaving Omniscience, a sign-out and another profile end the question that is open. */
export function useOmniStatusPoll() {
    const { refreshStatus } = useOmniEngine();
    const { profile } = useCurrentProfile();
    let poll: ReturnType<typeof setInterval> | null = null;

    onMounted(() => {
        statusWatchers++;
        if (statusLeaving) { clearTimeout(statusLeaving); statusLeaving = null; }
        void refreshStatus();
        poll = setInterval(() => { if (!document.hidden && !statusOpen) void refreshStatus(); }, STATUS_POLL_MS);
        // At once (sync): signing out can begin and end within one tick.
        watch(() => accessState.signingOut, leaving => { if (leaving) dropStatusQuestion(); }, { flush: 'sync' });
        watch(() => profile.value?.userId, (next, previous) => {
            if (!previous || next === previous) return;
            dropStatusQuestion();
            if (next) void refreshStatus();
        });
    });
    onBeforeUnmount(() => {
        if (!poll) return;
        clearInterval(poll);
        poll = null;
        if (--statusWatchers === 0) statusLeaving = setTimeout(() => { statusLeaving = null; dropStatusQuestion(); }, STATUS_LEAVE_MS);
    });
}

// ── requests in flight ───────────────────────────────────────────────────────

/** How long a request may take before the frame says it is waiting (quick answers never flash the bar). */
export const OMNI_BUSY_AFTER_MS = 350;
/** From here on the wait is also said in words, with its length. */
export const OMNI_SLOW_AFTER_MS = 4000;

/**
 * Whether any Omniscience request has been waiting long enough to say so, for how long, and for what.
 * The engine's own status poll is left out: it repeats every ten seconds and says nothing about the page.
 */
export function useOmniBusy() {
    const waitingMs = ref(0);
    const routes = ref<string[]>([]);
    let timer: ReturnType<typeof setInterval> | null = null;
    let stop: (() => void) | null = null;

    function measure() {
        const now = performance.now();
        const open = omniFlights().filter(f => !/\/status(\?|$)/.test(f.route));
        waitingMs.value = open.length ? now - Math.min(...open.map(f => f.startedAt)) : 0;
        routes.value = open.map(f => f.route.replace(/^\/omniscience\/v3\//, '').replace(/\?.*$/, ''));
        if (open.length && !timer) timer = setInterval(measure, 250);
        if (!open.length && timer) { clearInterval(timer); timer = null; }
    }

    onMounted(() => { stop = onOmniFlights(measure); measure(); });
    onBeforeUnmount(() => { stop?.(); if (timer) clearInterval(timer); });

    const busy = computed(() => waitingMs.value >= OMNI_BUSY_AFTER_MS);
    const slow = computed(() => waitingMs.value >= OMNI_SLOW_AFTER_MS);
    return { busy, slow, waitingMs, routes };
}

// ── time lens ────────────────────────────────────────────────────────────────

const LENS_KEY = 'omni.v3.lens';
const tickNow = ref(Date.now());
let tickUsers = 0;
let tickTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Times on screen: absolute in the chosen lens (Klives's zone or UTC), with a relative age that
 * keeps counting. The lens is one site-wide choice, remembered per browser.
 */
export function useOmniTime() {
    const { klivesZone } = useOmniEngine();
    const lens = useState<OmniLens>('omni-v3:lens', () => 'Klives');

    onMounted(() => {
        try {
            const saved = window.localStorage.getItem(LENS_KEY);
            if (saved === 'Klives' || saved === 'Utc') lens.value = saved;
        } catch { /* private mode: keep the default */ }
        tickNow.value = Date.now();
        if (tickUsers++ === 0) tickTimer = setInterval(() => { tickNow.value = Date.now(); }, 10_000);
    });
    onBeforeUnmount(() => {
        if (--tickUsers <= 0 && tickTimer) { clearInterval(tickTimer); tickTimer = null; tickUsers = 0; }
    });

    function setLens(next: OmniLens) {
        lens.value = next;
        try { window.localStorage.setItem(LENS_KEY, next); } catch { /* not persisted */ }
    }

    const zone = computed(() => (lens.value === 'Utc' ? 'UTC' : klivesZone.value));
    const at = (ms: number | null | undefined, seconds = false) => omniInstant(ms, zone.value, seconds);
    const age = (ms: number | null | undefined) => omniAge(ms, tickNow.value);
    const utc = (ms: number | null | undefined) => omniUtcIso(ms);

    return { lens, setLens, zone, now: tickNow, at, age, utc };
}

// ── live stream ──────────────────────────────────────────────────────────────

/**
 * The v3 live stream. Resumes from the last event id it saw, so a reconnect replays what was
 * missed with no gap and no duplicate; a `stream.reset` frame means events were lost and the
 * page should reload what it shows.
 */
export function useOmniStream(options: {
    topics?: readonly string[];
    onEvent: (event: StreamEventDto) => void;
    onReset?: (reason: string) => void;
}) {
    const connected = ref(false);
    const cursor = ref(0);
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    let stopped = true;

    function schedule() {
        if (stopped || retry) return;
        // 1 s, 2 s, 4 s … capped at 30 s, with jitter so tabs do not reconnect in step.
        const delay = Math.min(30_000, 1000 * 2 ** Math.min(attempts, 5)) * (0.75 + Math.random() * 0.5);
        attempts++;
        retry = setTimeout(() => { retry = null; open(); }, delay);
    }

    function open() {
        if (stopped || typeof window === 'undefined') return;
        let ws: WebSocket;
        try {
            ws = new WebSocket(omniStreamUrl(cursor.value, options.topics ?? []));
        } catch {
            schedule();
            return;
        }
        socket = ws;
        ws.onopen = () => { connected.value = true; };
        ws.onmessage = message => {
            let frame: StreamEventDto;
            try { frame = JSON.parse(typeof message.data === 'string' ? message.data : ''); } catch { return; }
            if (!frame || typeof frame.id !== 'number' || typeof frame.topic !== 'string') return;
            attempts = 0;
            if (frame.topic === 'stream.reset') {
                cursor.value = frame.id;
                options.onReset?.(String((frame.payload as any)?.reason ?? 'reset'));
                return;
            }
            if (frame.id > cursor.value) cursor.value = frame.id;
            if (frame.topic === 'stream.ping') return;
            options.onEvent(frame);
        };
        ws.onclose = () => {
            if (socket === ws) socket = null;
            connected.value = false;
            schedule();
        };
        ws.onerror = () => { try { ws.close(); } catch { /* already closed */ } };
    }

    function connect() {
        if (!stopped) return;
        stopped = false;
        open();
    }

    function disconnect() {
        stopped = true;
        if (retry) { clearTimeout(retry); retry = null; }
        const ws = socket;
        socket = null;
        try { ws?.close(); } catch { /* already closed */ }
        connected.value = false;
    }

    onMounted(connect);
    onBeforeUnmount(disconnect);
    return { connected, cursor, connect, disconnect };
}

// ── people's names ───────────────────────────────────────────────────────────

/** What a person is called on screen when nobody knows a name for them. An id is never shown in its place: nobody can recognise one. */
export const OMNI_UNNAMED = 'Unnamed person';
/** What stands in for a name that is still being asked for. */
export const OMNI_NAMING = '…';

const wantedNames = new Set<string>();
let namesTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Names for person ids, for pages whose rows carry only an id (plans, review items, links, past
 * answers). Ids are asked for in one batch a moment after they are wanted, and remembered for the
 * visit. Until a name arrives "…" is shown, and "Unnamed person" for someone with no name (or no
 * longer known): never the id.
 */
export function useOmniNames() {
    const names = useState<Record<string, string>>('omni-v3:names', () => ({}));
    const asked = useState<Record<string, true>>('omni-v3:names-asked', () => ({}));
    /** Asked for and answered without a name. */
    const nameless = useState<Record<string, true>>('omni-v3:names-none', () => ({}));

    async function flush() {
        namesTimer = null;
        const ids = [...wantedNames].slice(0, 200);
        for (const id of ids) wantedNames.delete(id);
        if (!ids.length) return;
        try {
            const found = await omniGet<PersonNamesDto>('people/names', { ids });
            names.value = { ...names.value, ...found.names };
            const none = ids.filter(id => !found.names[id]);
            if (none.length) nameless.value = { ...nameless.value, ...Object.fromEntries(none.map(id => [id, true as const])) };
        } catch {
            // Without names "…" stays on screen; they can be asked for again on the next visit.
            const next = { ...asked.value };
            for (const id of ids) delete next[id];
            asked.value = next;
        }
        if (wantedNames.size) namesTimer = setTimeout(() => { void flush(); }, 30);
    }

    /** Names a page already has (rows that carry them): nothing needs to be asked for these. */
    function remember(known: Record<string, string> | null | undefined) {
        if (!known) return;
        const fresh = Object.entries(known).filter(([id, value]) => id && value && names.value[id] !== value);
        if (!fresh.length) return;
        names.value = { ...names.value, ...Object.fromEntries(fresh) };
        asked.value = { ...asked.value, ...Object.fromEntries(fresh.map(([id]) => [id, true as const])) };
    }

    /** Asks for the names of these ids (those not asked for yet). Safe to call on every render. */
    function want(ids: readonly (string | null | undefined)[]) {
        let added = false;
        const next = { ...asked.value };
        for (const id of ids) {
            if (!id || next[id]) continue;
            next[id] = true;
            wantedNames.add(id);
            added = true;
        }
        if (!added) return;
        asked.value = next;
        if (!namesTimer && typeof window !== 'undefined') namesTimer = setTimeout(() => { void flush(); }, 30);
    }

    const name = (id: string | null | undefined): string => (id ? names.value[id] ?? (nameless.value[id] ? OMNI_UNNAMED : OMNI_NAMING) : '—');

    return { names, want, name, remember };
}

/** A person's name as a row carries it, or "Unnamed person": the id is never shown in its place. */
export function omniPersonLabel(name: string | null | undefined): string {
    return name && name.trim() ? name : OMNI_UNNAMED;
}

/** The link to a person's page (optionally a tab of it). */
export function omniPersonLink(id: string, tab?: string): string {
    return `${OMNI_BASE}/people/${encodeURIComponent(id)}${tab ? `?tab=${encodeURIComponent(tab)}` : ''}`;
}

/** The link to a server's or chat's community page; a direct chat has none. */
export function omniPlaceLink(scopeKind: 'guild' | 'conversation', id: string | null | undefined, place?: string | null): string | null {
    if (!id || place === 'dm') return null;
    return `${OMNI_BASE}/communities?scopeKind=${scopeKind}&scopeId=${encodeURIComponent(id)}`;
}

/** A platform's name as people write it ("discord" → "Discord"). */
export function omniPlatformLabel(platform: string | null | undefined): string {
    if (!platform) return 'An account';
    switch (platform.toLowerCase()) {
        case 'whatsapp': return 'WhatsApp';
        case 'tiktok': return 'TikTok';
        case 'youtube': return 'YouTube';
        default: return platform[0]!.toUpperCase() + platform.slice(1);
    }
}

// ── handing a set to a tactic ────────────────────────────────────────────────

/**
 * A set picked up on one page (a cohort, the records behind a chart point, a run's output)
 * waiting for the tactic it will feed. Any page can set it; the Tactics page consumes it.
 */
export function useOmniCarry() {
    return useState<Selection | null>('omni-v3:carry', () => null);
}

// ── toasts ───────────────────────────────────────────────────────────────────

export interface OmniToast { id: number; tone: 'ok' | 'warn' | 'bad' | 'info'; text: string }

let toastSeq = 0;

export function useOmniToasts() {
    const toasts = useState<OmniToast[]>('omni-v3:toasts', () => []);

    function dismiss(id: number) {
        toasts.value = toasts.value.filter(t => t.id !== id);
    }

    function push(tone: OmniToast['tone'], text: string) {
        const id = ++toastSeq;
        toasts.value = [...toasts.value.slice(-4), { id, tone, text }];
        if (typeof window !== 'undefined') setTimeout(() => dismiss(id), tone === 'bad' ? 9000 : 5000);
    }

    return { toasts, push, dismiss };
}

/**
 * Runs a command (a POST) once: `busy` names what is running so its button can disable itself,
 * the outcome is announced, and a failure is explained rather than swallowed.
 */
export function useOmniAction() {
    const busy = ref<string | null>(null);
    const { push } = useOmniToasts();

    async function run<T>(name: string, action: () => Promise<T>, done?: (result: T) => string | null): Promise<T | null> {
        if (busy.value) return null;
        busy.value = name;
        try {
            const result = await action();
            const text = done ? done(result) : null;
            if (text) push('ok', text);
            return result;
        } catch (caught) {
            const e = toOmniError(caught);
            if (e.kind !== 'aborted') push('bad', e.message);
            return null;
        } finally {
            busy.value = null;
        }
    }

    return { busy, run };
}

/** Re-runs `fn` shortly after `source` stops changing (search boxes, filter edits). */
export function useOmniDebounced<T>(source: () => T, fn: () => void, delayMs = 300) {
    let timer: ReturnType<typeof setTimeout> | null = null;
    watch(source, () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { timer = null; fn(); }, delayMs);
    }, { deep: true });
    onBeforeUnmount(() => { if (timer) clearTimeout(timer); });
}

// ── state kept in the link ───────────────────────────────────────────────────

/**
 * Filter and tab state mirrored into the query string. What you are looking at is part of the
 * address, so a view can be linked, bookmarked and come back to, and a drill-down that returns
 * lands on the same filtered set it left. Several of these can live on one page: each owns only
 * the keys it was given.
 */
export function useOmniUrlState<T extends Record<string, string>>(defaults: T) {
    const route = useRoute();
    const link = useLinkQuery();
    const state = reactive({ ...defaults }) as T;

    for (const key of Object.keys(defaults)) {
        const value = route.query[key];
        if (typeof value === 'string') (state as Record<string, string>)[key] = value;
    }

    // A navigation to the same page with a new query (the palette, a link) updates the view.
    watch(() => route.query, query => {
        for (const key of Object.keys(defaults)) {
            const value = query[key];
            const next = typeof value === 'string' ? value : defaults[key]!;
            if ((state as Record<string, string>)[key] !== next) (state as Record<string, string>)[key] = next;
        }
    });

    watch(state, () => {
        link.patch(Object.fromEntries(Object.entries(state).map(([key, value]) => [key, value === defaults[key] ? null : value as string])));
    }, { deep: true });

    function reset() { Object.assign(state, defaults); }
    const activeCount = computed(() => Object.entries(state).filter(([key, value]) => value !== defaults[key] && value !== '').length);

    return { state, reset, activeCount };
}

// ── people opened recently ───────────────────────────────────────────────────

export interface OmniRecentPerson { id: string; name: string; at: number }
const RECENT_KEY = 'omni-v3:recent-people';

/** The last few people opened in this browser: the quickest way back to someone. Never sent anywhere. */
export function useOmniRecent() {
    const recent = useState<OmniRecentPerson[]>('omni-v3:recent', () => []);
    const loaded = useState('omni-v3:recent-loaded', () => false);

    onMounted(() => {
        if (loaded.value) return;
        loaded.value = true;
        try {
            const saved = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? '[]');
            if (Array.isArray(saved)) recent.value = saved.filter(r => r && typeof r.id === 'string' && typeof r.name === 'string').slice(0, 8);
        } catch { recent.value = []; }
    });

    function note(id: string, name: string | null | undefined) {
        if (!id || !name) return;
        recent.value = [{ id, name, at: Date.now() }, ...recent.value.filter(r => r.id !== id)].slice(0, 8);
        try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(recent.value)); } catch { /* private mode: not remembered */ }
    }
    function forget(id: string) {
        recent.value = recent.value.filter(r => r.id !== id);
        try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(recent.value)); } catch { /* not remembered either way */ }
    }

    return { recent, note, forget };
}
