import { computed, onBeforeUnmount, ref } from 'vue';
import { bloxGet, bloxPost, type BloxPlaytestJob, type BloxPlaytestResult, type BloxPlaytestStarted } from '~/composables/useOmniBlox';

/**
 * A playtest on its way into Roblox. The server does the work as a job (compile, upload, publish) and says how
 * far it is when asked, so the page can tell slow from stuck. Used by the tab that opens on Play and by the
 * game page's Play panel, which watches the same job.
 */
export type BloxPlaytestPhase =
    /** Nothing asked for. */
    | 'idle'
    /** The server has not answered the click yet. */
    | 'starting'
    | 'running'
    | 'done'
    | 'failed'
    | 'cancelled';

/** Between two looks at the job. */
const POLL_MS = 800;
/** While the server does not answer, looks come further apart. */
const POLL_MAX_MS = 5000;

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export function useBloxPlaytest(gameId: () => string) {
    const phase = ref<BloxPlaytestPhase>('idle');
    const job = ref<BloxPlaytestJob | null>(null);
    const result = ref<BloxPlaytestResult | null>(null);
    const error = ref<string | null>(null);
    /** Something worth saying that is not a failure (this click joined a playtest already on its way). */
    const note = ref<string | null>(null);
    /** False while the server cannot be reached: the job may well be going on. */
    const reachable = ref(true);

    // performance.now(), so a clock change (or a wrong clock) does not move the elapsed time.
    const heardAt = ref(0);
    const tick = ref(0);
    /** The jobs seen so far, so that {@link watch} can tell a new one from them. */
    const known = new Set<string>();
    let run = 0;
    let ticker: ReturnType<typeof setInterval> | null = null;

    const active = computed(() => phase.value === 'starting' || phase.value === 'running');
    const sinceHeard = computed(() => (active.value ? Math.max(0, tick.value - heardAt.value) : 0));
    /** Milliseconds since the click, still counting between two answers. */
    const elapsedMs = computed(() => (job.value?.elapsedMs ?? 0) + sinceHeard.value);
    const stageMs = computed(() => (job.value?.stageMs ?? 0) + sinceHeard.value);
    /** Milliseconds since anything last moved. */
    const idleMs = computed(() => (job.value?.idleMs ?? 0) + sinceHeard.value);

    function setPhase(next: BloxPlaytestPhase) {
        phase.value = next;
        const running = next === 'starting' || next === 'running';
        if (running && !ticker) ticker = setInterval(() => { tick.value = performance.now(); }, 250);
        if (!running && ticker) { clearInterval(ticker); ticker = null; }
    }

    function heard() {
        heardAt.value = tick.value = performance.now();
        reachable.value = true;
    }

    function take(next: BloxPlaytestJob) {
        heard();
        job.value = next;
        known.add(next.id);
        if (next.state === 'done') result.value = next.result;
        if (next.state === 'failed') error.value = next.error ?? 'The playtest could not start.';
        setPhase(next.state);
    }

    function fail(message: string | null) {
        error.value = message ?? 'The playtest could not start.';
        setPhase('failed');
    }

    /** Looks at the job until it ends (or until another start, or the page goes). */
    async function follow(mine: number) {
        let wait = POLL_MS;
        while (mine === run && phase.value === 'running') {
            await sleep(wait);
            if (mine !== run || phase.value !== 'running') return;
            const answer = await bloxGet<{ job: BloxPlaytestJob | null }>(progressPath(gameId()));
            if (mine !== run || phase.value !== 'running') return;
            if (answer.ok && answer.data?.job) { wait = POLL_MS; take(answer.data.job); }
            else if (answer.ok) return fail('The server restarted while it was sending this playtest. Start it again.');
            else if (answer.status === 401 || answer.status === 403) return fail(answer.error);
            else { reachable.value = false; wait = Math.min(POLL_MAX_MS, wait * 1.6); }
        }
    }

    function begin() {
        job.value = null; result.value = null; error.value = null; note.value = null;
        heard();
        setPhase('starting');
    }

    /** Asks for the playtest, or joins the one already on its way for this game. */
    async function start(build: string, fresh: boolean) {
        const mine = ++run;
        begin();
        const answer = await bloxPost<BloxPlaytestStarted | BloxPlaytestResult>('/omniblox/games/playtest', { gameId: gameId(), build, fresh, track: true });
        if (mine !== run) return;
        if (!answer.ok || !answer.data) return fail(answer.error);
        if ('job' in answer.data) {
            const started = answer.data.job;
            if (answer.data.joined && (started.asked !== build || fresh !== started.fresh)) {
                note.value = `A playtest of ${bloxBuildWord(started.asked)} was already on its way, so this follows it. Play again afterwards for ${bloxBuildWord(build)}${fresh ? ' with fresh saves' : ''}.`;
            }
            take(started);
            await follow(mine);
            return;
        }
        // A server from before jobs answers once, when the build is in Roblox.
        result.value = answer.data;
        setPhase('done');
    }

    /**
     * Watches a playtest started elsewhere. Without `forMs` it looks once, for one running now. With it, one is about
     * to start (the tab that Play opened starts it), so this is starting from now on: any job not seen before is that
     * one, even when it has ended by the first look. Gives up quietly when none turns up.
     */
    async function watch(forMs = 0) {
        const mine = ++run;
        const until = performance.now() + forMs;
        if (forMs > 0) begin();
        do {
            const answer = await bloxGet<{ job: BloxPlaytestJob | null }>(progressPath(gameId()));
            const found = answer.ok ? answer.data?.job : null;
            if (mine !== run) {
                // Play was clicked during this first look: what it found was there before the click.
                if (found && forMs === 0) known.add(found.id);
                return;
            }
            if (found && (found.state === 'running' || (forMs > 0 && !known.has(found.id)))) {
                result.value = null; error.value = null; note.value = null;
                take(found);
                await follow(mine);
                return;
            }
            if (found) known.add(found.id);
            if (!answer.ok && answer.status === 404) break; // a server from before jobs
            if (forMs > 0) await sleep(POLL_MS);
        } while (mine === run && performance.now() < until);
        if (mine === run && phase.value === 'starting') setPhase('idle');
    }

    async function cancel() {
        const answer = await bloxPost<{ cancelled: boolean; job: BloxPlaytestJob | null }>('/omniblox/games/playtest/cancel', { gameId: gameId() });
        if (!answer.ok) { note.value = answer.error ?? 'Could not cancel it.'; return; }
        if (answer.data?.job && answer.data.job.id === job.value?.id && phase.value === 'running') take(answer.data.job);
    }

    /** Stops looking; the job itself goes on. */
    function stop() {
        run++;
        if (active.value) setPhase('idle');
    }

    onBeforeUnmount(() => { run++; if (ticker) clearInterval(ticker); });

    return { phase, job, result, error, note, reachable, active, elapsedMs, stageMs, idleMs, start, watch, cancel, stop };
}

const progressPath = (gameId: string) => `/omniblox/games/playtest/progress?id=${encodeURIComponent(gameId)}`;

/** "the newest build" or "r12". */
export const bloxBuildWord = (build: string) => (build === 'latest' ? 'the newest build' : build);

/** "8 s", "1:24". */
export function bloxClock(ms: number): string {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    if (seconds < 60) return `${seconds} s`;
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** What a cancelled playtest left behind. Once the whole file is with Roblox, cancelling only stops waiting for it. */
export const bloxCancelled = (job: BloxPlaytestJob | null) => (job?.stage === 'process' || job?.stage === 'restart'
    ? 'Cancelled after the file had reached Roblox: this build may still turn up there.'
    : 'Cancelled before the build reached Roblox: what was there stays as it was.');
