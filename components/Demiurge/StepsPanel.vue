<template>
  <div class="dsteps">
    <div class="dsteps__bar">
      <span class="dmx-dim" role="status">{{ summary }}</span>
      <span v-if="steps.length" class="dmx-meter" aria-hidden="true"><span class="dmx-meter__fill" :style="{ width: `${(doneCount / steps.length) * 100}%` }"></span></span>
      <button class="dmx-iconbtn dmx-iconbtn--sm" :disabled="loading" title="Refresh the steps" aria-label="Refresh the steps" @click="load">
        <DemiurgeIcon name="refresh" :class="{ 'dmx-spin': loading }" />
      </button>
    </div>

    <div v-if="error" class="dmx-banner" data-tone="fault" role="alert"><DemiurgeIcon name="alert" /><div class="dmx-banner__body">{{ error }}</div></div>

    <!-- One path, read from the top: what is behind it, what it is on now, what comes next. -->
    <div v-if="loaded" class="dsteps__path">
      <section v-if="closed.length" class="dstep" data-kind="past" aria-label="Closed steps">
        <span class="dstep__node"><DemiurgeIcon name="check" /></span>
        <div class="dstep__body">
          <button class="dsteps__fold" type="button" :aria-expanded="pastOpen" @click="pastOpen = !pastOpen">{{ pastWords }}<DemiurgeIcon name="chevron-down" /></button>
          <template v-if="pastOpen">
            <button v-if="closed.length > CLOSED_SHOWN" class="dmx-btn dmx-btn--ghost dmx-btn--xs" @click="showAllClosed = !showAllClosed">{{ showAllClosed ? 'Show fewer' : `Show all ${closed.length}` }}</button>
            <ul class="dsteps__past">
              <li v-for="s in closedShown" :key="s.stepID" :data-dropped="s.status !== 'Done' || undefined" @contextmenu="stepMenu($event, s)">
                <DemiurgeIcon :name="s.status === 'Done' ? 'check' : 'x'" />
                <div>
                  <span>{{ s.title }}</span>
                  <small>{{ pastNote(s) }}</small>
                </div>
              </li>
            </ul>
          </template>
        </div>
      </section>

      <!-- Tries are counted from real tool calls, not from what the agent reports. -->
      <article v-if="active" class="dstep" data-kind="now" aria-label="Active step" @contextmenu="stepMenu($event, active)">
        <span class="dstep__node"></span>
        <div class="dstep__body">
          <h3>{{ active.title }}</h3>
          <p class="dstep__meta">
            <span v-if="active.startedAt">On it for {{ ageWords(active.startedAt, now) }}</span>
            <span v-if="active.attempts" :data-many="active.attempts >= 6 || undefined" title="Counted from real tool calls, not from what the agent reports">{{ plural(active.attempts, 'try', 'tries') }}</span>
          </p>
          <dl>
            <div><dt>Next move</dt><dd :data-missing="!active.nextConcreteAction || undefined">{{ active.nextConcreteAction || 'Not written down yet, so a fresh start would have nothing to pick up from.' }}</dd></div>
            <div v-if="active.lastAttemptOutcome"><dt>Last try</dt><dd>{{ active.lastAttemptOutcome }}</dd></div>
          </dl>
          <div class="dstep__acts">
            <button class="dmx-btn dmx-btn--go dmx-btn--sm" :disabled="busy" @click="close(active!, 'done')"><DemiurgeIcon name="check" />Mark done</button>
            <button class="dmx-btn dmx-btn--ghost dmx-btn--sm" :disabled="busy" @click="close(active!, 'abandoned')">Abandon</button>
          </div>
        </div>
      </article>
      <div v-else-if="queued.length" class="dstep" data-kind="idle">
        <span class="dstep__node"></span>
        <div class="dstep__body"><p>Nothing is being worked on. The Commander starts the first step when it next wakes, or start one now with <DemiurgeIcon name="play" />.</p></div>
      </div>

      <ol v-if="queued.length" class="dsteps__queue" aria-label="Queued steps">
        <li v-for="(s, i) in queuedShown" :key="s.stepID" class="dstep" data-kind="next" :data-blocked="s.status === 'Blocked' || undefined" @contextmenu="stepMenu($event, s, i)">
          <span class="dstep__node"></span>
          <div class="dstep__body">
            <span class="dstep__title">{{ s.title }}<small v-if="s.status === 'Blocked'">Blocked{{ s.closureReason ? `: ${s.closureReason}` : '' }}</small></span>
            <span class="dstep__tools">
              <button class="dmx-iconbtn dmx-iconbtn--sm" :disabled="busy || i === 0" title="Move up" aria-label="Move up" @click="move(i, -1)"><DemiurgeIcon name="arrow-up" /></button>
              <button class="dmx-iconbtn dmx-iconbtn--sm" :disabled="busy || i === queued.length - 1" title="Move down" aria-label="Move down" @click="move(i, 1)"><DemiurgeIcon name="arrow-down" /></button>
              <button class="dmx-iconbtn dmx-iconbtn--sm" :disabled="busy" title="Make this the active step" aria-label="Make this the active step" @click="activate(s)"><DemiurgeIcon name="play" /></button>
              <button class="dmx-iconbtn dmx-iconbtn--sm" data-tone="fault" :disabled="busy" title="Drop this step" aria-label="Drop this step" @click="close(s, 'abandoned')"><DemiurgeIcon name="x" /></button>
            </span>
          </div>
        </li>
      </ol>
      <div v-if="queued.length > QUEUE_SHOWN" class="dstep" data-kind="more">
        <div class="dstep__body"><button class="dmx-btn dmx-btn--ghost dmx-btn--xs" @click="showAllQueued = !showAllQueued">{{ showAllQueued ? 'Show fewer' : `Show ${queued.length - QUEUE_SHOWN} more` }}</button></div>
      </div>

      <!-- The path can be steered, not only watched. -->
      <form class="dstep" data-kind="add" @submit.prevent="add">
        <span class="dstep__node"><DemiurgeIcon name="plus" /></span>
        <div class="dstep__body">
          <input v-model="draft" class="dmx-input" :disabled="busy" :placeholder="steps.length ? 'Add a step to the end…' : 'Add the first step, or let the Commander plan them…'" aria-label="New step" />
          <button class="dmx-btn dmx-btn--sm" type="submit" :disabled="busy || !draft.trim()">Add</button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import { dmxGet, dmxPost } from '~/composables/useDemiurgeConsole';
import { useDmxMenu, type DmxMenuItem } from '~/composables/useDemiurgeMenu';
import { ageWords } from '~/scripts/demiurgeConsole';
import { shortDate } from '~/scripts/demiurgeMap';

const props = defineProps<{ stewardId: string }>();

const CLOSED_SHOWN = 6, QUEUE_SHOWN = 8;
const steps = ref<any[]>([]);
const loading = ref(false);
const loaded = ref(false);
const busy = ref(false);
const error = ref('');
const draft = ref('');
const pastOpen = ref(false);
const showAllClosed = ref(false);
const showAllQueued = ref(false);
const now = ref(Date.now());
let clock: ReturnType<typeof setInterval> | null = null;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const active = computed(() => steps.value.find(s => s.status === 'Active') ?? null);
// Blocked steps stay in the queue: they are still work, just not workable yet.
const queued = computed(() => steps.value
  .filter(s => s.status === 'Queued' || s.status === 'Blocked')
  .sort((a, b) => a.order - b.order));
const queuedShown = computed(() => showAllQueued.value ? queued.value : queued.value.slice(0, QUEUE_SHOWN));
// Oldest first, so the path runs down into the step it is on now.
const closed = computed(() => steps.value
  .filter(s => s.status === 'Done' || s.status === 'Abandoned')
  .sort((a, b) => (Date.parse(a.closedAt || a.updatedAt) || 0) - (Date.parse(b.closedAt || b.updatedAt) || 0)));
const closedShown = computed(() => showAllClosed.value ? closed.value : closed.value.slice(-CLOSED_SHOWN));
const doneCount = computed(() => closed.value.filter(s => s.status === 'Done').length);
const pastWords = computed(() => {
  const dropped = closed.value.length - doneCount.value;
  return [doneCount.value ? plural(doneCount.value, 'step done', 'steps done') : '', dropped ? `${dropped} dropped` : ''].filter(Boolean).join(', ');
});
const summary = computed(() => {
  if (!loaded.value) return 'Loading the steps…';
  if (!steps.value.length) return 'No steps yet';
  const blocked = queued.value.filter(s => s.status === 'Blocked').length;
  return `${doneCount.value} of ${plural(steps.value.length, 'step', 'steps')} done${blocked ? `, ${blocked} blocked` : ''}`;
});
function pastNote(s: any) {
  const at = shortDate(s.closedAt || s.updatedAt, now.value);
  return [at, s.attempts ? plural(s.attempts, 'try', 'tries') : '', s.closureReason].filter(Boolean).join(' · ');
}

async function load() {
  if (loading.value) return;
  loading.value = true;
  const r = await dmxGet<any>(`/demiurge/steps?stewardID=${encodeURIComponent(props.stewardId)}`);
  loading.value = false;
  loaded.value = true;
  if (!r.ok) { error.value = `The steps did not load (${r.status ? `HTTP ${r.status}` : 'network error'}).`; return; }
  steps.value = r.body?.steps ?? [];
  error.value = '';
}

async function post(route: string, body: Record<string, unknown>) {
  if (busy.value) return false;
  busy.value = true;
  error.value = '';
  const r = await dmxPost(route, { stewardID: props.stewardId, ...body });
  busy.value = false;
  if (!r.ok) { error.value = r.error; return false; }
  await load();
  return true;
}

async function add() {
  const title = draft.value.trim();
  if (!title) return;
  if (await post('/demiurge/steps/add', { title })) draft.value = '';
}

const activate = (s: any) => post('/demiurge/steps/activate', { stepID: s.stepID });

function close(s: any, result: 'done' | 'abandoned') {
  const reason = result === 'done' ? 'Confirmed complete by Klives.' : 'Dropped by Klives.';
  return post('/demiurge/steps/close', { stepID: s.stepID, result, reason });
}

// Reorder locally, then send the whole queue order so the server stays the single authority.
function move(index: number, delta: number) {
  const order = queued.value.map(s => s.stepID);
  const target = index + delta;
  if (target < 0 || target >= order.length) return;
  [order[index], order[target]] = [order[target], order[index]];
  return post('/demiurge/steps/reorder', { stepIDs: order });
}

const { openMenu, copyText } = useDmxMenu();
/** The same actions as the buttons beside a step. `index` is its place in the queue. */
function stepMenu(e: MouseEvent, s: any, index = -1) {
  const items: DmxMenuItem[] = s.status === 'Active' ? [
    { label: 'Mark done', icon: 'check', tone: 'go', disabled: busy.value, run: () => close(s, 'done') },
    { label: 'Abandon', icon: 'x', tone: 'stop', disabled: busy.value, run: () => close(s, 'abandoned') },
  ] : index >= 0 ? [
    { label: 'Start this one now', icon: 'play', disabled: busy.value, run: () => activate(s) },
    { label: 'Move up', icon: 'arrow-up', disabled: busy.value || index === 0, run: () => move(index, -1) },
    { label: 'Move down', icon: 'arrow-down', disabled: busy.value || index === queued.value.length - 1, run: () => move(index, 1) },
    { label: 'Drop this step', icon: 'x', tone: 'stop', disabled: busy.value, run: () => close(s, 'abandoned') },
  ] : [];
  openMenu(e, s.title, [...items, { label: 'Copy text', icon: 'copy', gap: items.length > 0, run: () => copyText([s.title, s.nextConcreteAction, s.closureReason].filter(Boolean).join('\n')) }]);
}

onMounted(() => { load(); clock = setInterval(() => { now.value = Date.now(); }, 30000); });
onBeforeUnmount(() => { if (clock) clearInterval(clock); });
watch(() => props.stewardId, load);
</script>
