<template>
  <div class="dov">
    <!-- Decisions first: the same cards as the map and the list. -->
    <section v-if="gates.length" aria-label="Approvals waiting for you">
      <h2 class="dmx-h2">Waiting for your decision</h2>
      <div class="dmx-needs">
        <DemiurgeNeedCard v-for="n in needs" :key="n.key" :need="n" :now="now" :busy="resolving" :can-resolve="canResolve" @resolve="resolveGate" />
      </div>
    </section>

    <div class="dov__top">
      <section aria-label="Right now" @contextmenu="textMenu($event, 'Right now', doing, 'plan')">
        <h2 class="dmx-h2">{{ doingAge ? `Last worked on, ${doingAge} ago` : 'Right now' }} <button class="dov__more" @click="$emit('navigate', 'plan')">Open the plan</button></h2>
        <p class="dov__doing">{{ doing }}</p>
        <p v-if="next" class="dov__next" :data-held="next.held || undefined">{{ next.held ? 'Held up:' : 'Next:' }} {{ next.text }}</p>
        <div v-if="computers.length" class="dov__screens" :data-one="computers.length === 1 || undefined">
          <DemiurgeComputerCard v-for="c in computers.slice(0, 2)" :key="c.containerID" :computer="c" :label="computerLabel(c)"
            show-live compact @control="$emit('navigate', 'computers')" @inspect="$emit('navigate', 'computers')"
            @resume="$emit('navigate', 'computers')" @repair="$emit('navigate', 'computers')" />
        </div>
        <button v-if="computers.length > 2" class="dov__more" @click="$emit('navigate', 'computers')">{{ computers.length - 2 }} more {{ computers.length === 3 ? 'screen' : 'screens' }}</button>
        <p v-if="!computers.length" class="dstory__note">No screens yet. One appears the first time an agent opens a browser or a program.</p>
      </section>

      <section aria-label="Recent conversation">
        <h2 class="dmx-h2">Messages <button class="dov__more" @click="$emit('navigate', 'conversation')">Open chat</button></h2>
        <ul v-if="messages.length" class="po-messages dov__messages">
          <li v-for="m in messages" :key="m.eventID || m.sequence" :data-from="m.author === 'klives' ? 'you' : 'agent'" @contextmenu="textMenu($event, whoSaid(m), m.text, 'conversation')">
            <span>{{ whoSaid(m) }} · {{ dmAgo(m.timestamp, now) }}</span>
            <div class="dm-prose" v-html="renderMarkdown(clip(m.text, 480))"></div>
          </li>
        </ul>
        <p v-else class="dstory__note">Nothing said yet.</p>
        <DemiurgeComposer v-if="canMessage" v-model="draft" :sending="sending" @send="sendMessage" />
      </section>
    </div>

    <section v-if="road.length" aria-label="The road">
      <DemiurgeMilestones :steward-id="stewardId" :stones="road" :selected="-1" :now="now" @select="$emit('navigate', 'plan')" />
    </section>

    <div class="dov__cols">
      <section aria-label="Next steps">
        <h2 class="dmx-h2">Up next</h2>
        <ol v-if="nextSteps.length" class="dov__path" aria-label="Up next">
          <li v-for="s in nextSteps" :key="s.key" @contextmenu="textMenu($event, 'Up next', s.text, 'plan')">{{ s.text }}</li>
        </ol>
        <p v-else class="dstory__note">{{ steward.status === 'Planning' ? 'It is writing its plan.' : 'The Commander sets the next steps as it goes.' }}</p>
        <button v-if="steps.length" class="dov__more" @click="$emit('navigate', 'plan')">{{ stepsDone }} of {{ steps.length }} steps done</button>
      </section>

      <section aria-label="Results">
        <h2 class="dmx-h2">Results</h2>
        <ul v-if="observables.length" class="po-obs dov__results">
          <li v-for="o in topObservables" :key="o.observableID" @contextmenu="resultMenu($event, o)">
            <span :title="o.description || o.name">{{ o.name }}</span>
            <b>{{ o.displayValue }}</b>
            <DemiurgeSpark v-if="observableSeries(o).length > 1" :values="observableSeries(o)" :label="`${o.name} history`" :h="24" />
          </li>
        </ul>
        <p v-else class="dstory__note">Numbers it keeps track of appear here: sales, followers, items finished.</p>
      </section>

      <section aria-label="Team">
        <h2 class="dmx-h2">Team</h2>
        <ul v-if="team.length" class="dov__team" aria-label="Agent schedule">
          <li v-for="a in team" :key="a.id" :title="a.detail" @contextmenu="agentMenu($event, a)">
            <DemiurgeFace :name="a.name" :size="34" :state="a.state === 'working' ? 'work' : a.state === 'approval' ? 'need' : 'rest'" :live="a.state === 'working'" />
            <div><b>{{ a.name }}</b><span>{{ a.words }}</span></div>
          </li>
        </ul>
        <p v-else class="dstory__note">The Commander takes on agents as the work needs them.</p>
        <p v-if="queue" class="dov__queue">{{ queue }}</p>
      </section>
    </div>

    <section v-if="story?.made.length" aria-label="Made so far">
      <h2 class="dmx-h2">Made so far</h2>
      <DemiurgeMadeGallery class="dov__made" :steward-id="stewardId" :items="story.made" :now="now" :first="6" />
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import DemiurgeComputerCard from '~/components/Demiurge/ComputerCard.vue';
import DemiurgeNeedCard from '~/components/Demiurge/NeedCard.vue';
import DemiurgeComposer from '~/components/Demiurge/Composer.vue';
import DemiurgeFace from '~/components/Demiurge/Face.vue';
import DemiurgeMilestones from '~/components/Demiurge/Milestones.vue';
import DemiurgeMadeGallery from '~/components/Demiurge/MadeGallery.vue';
import DemiurgeSpark from '~/components/Demiurge/Spark.vue';
import { renderMarkdown } from '~/scripts/agentMarkdown';
import { useEventStream } from '~/composables/useEventStream';
import { useAccess } from '~/composables/useAccess';
import { dmxPost, useDmxPoll, useDmxToasts } from '~/composables/useDemiurgeConsole';
import { useDmxMenu } from '~/composables/useDemiurgeMenu';
import { DM_SCHEDULE_STATE, dmAgo, dmGet, dmNextRun, useDmReload, useStewardSchedule, type DemiurgeComputer } from '~/composables/useDemiurgeUi';
import { ageWords, heldUpBy, isOldNote, messageBody, observableSeries, plainNote, type DmNeed } from '~/scripts/demiurgeConsole';
import type { StoryMilestone, StoryStone, StoryView } from '~/scripts/demiurgeMap';

const props = defineProps<{
  stewardId: string;
  steward: any;
  digest: any;
  story: StoryView | null;
  stones: StoryStone[];
  agents: any[];
  observables: any[];
  events: any[];
}>();
const emit = defineEmits<{ navigate: [tab: string]; changed: [] }>();

const access = useAccess();
const canResolve = computed(() => access.can('demiurge.gates.resolve'));
const canMessage = computed(() => access.can('demiurge.agents.message'));
const { toast } = useDmxToasts();
const { openMenu, copyText } = useDmxMenu();

const steps = ref<any[]>([]);
const SCHEDULE_EVENTS = new Set(['commander-wake', 'agent-wake', 'wake-completed', 'wake-waiting', 'wake-deferred', 'wake-failed', 'wake-cancelled']);
const { schedule, reload: loadSchedule } = useStewardSchedule(() => props.stewardId, 15000);
const gates = ref<any[]>([]);
const computers = ref<DemiurgeComputer[]>([]);
const activity = ref<Record<string, any>>({});
const recent = ref<any[]>([]);
const now = ref(Date.now());
let clock: ReturnType<typeof setInterval> | null = null;

const gatesChanged = useDmReload(() => loadGates());
// The messages before now come with `events` (the chat panel loads the newest 500), so the socket brings only new ones.
const stream = useEventStream({
  stewardId: props.stewardId,
  latest: true,
  onActivity: (a: any) => { activity.value = { ...activity.value, [a.agentID]: a }; },
  onActivityEnded: (id: string) => { const next = { ...activity.value }; delete next[id]; activity.value = next; },
  onEvent: (e: any) => {
    if (e.type === 'commander-message' || e.type === 'klives-message') recent.value = [...recent.value, e].slice(-12);
    if (e.type === 'approval-requested' || e.type === 'approval-resolved') gatesChanged();
    if (SCHEDULE_EVENTS.has(e.type)) loadSchedule();
  },
  // An approval is what must not be missed while the page opens; after a drop, everything here is read once.
  onResync: first => { gatesChanged(); if (!first) { loadSteps(); loadComputers(); loadActivity(); loadSchedule(); } },
});

// Approvals in the map's card shape: oldest first, each with its age.
const needs = computed<DmNeed[]>(() => [...gates.value]
  .sort((a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0))
  .map(g => ({ key: g.gateID, kind: 'approval', stewardID: props.stewardId, stewardName: props.steward?.name ?? 'This Steward', label: g.title, since: g.createdAt ?? null, gate: g })));

const activeStep = computed(() => steps.value.find(s => s.status === 'Active') ?? null);
const stepsDone = computed(() => steps.value.filter(s => s.status === 'Done').length);
const live = computed(() => Object.values(activity.value).some((a: any) => now.value - Date.parse(a.updatedAt) < 10 * 60_000));
/** Set when nobody is working and the step was last touched over a day ago: then it is not "right now". */
const doingAge = computed(() => {
  const at = activeStep.value ? activeStep.value.updatedAt : props.story?.now.text ? null : props.digest.updatedAt;
  return !live.value && at && isOldNote(null, at, now.value) ? ageWords(at, now.value) : '';
});
/** The next move, unless the note is old: "held up" from last month says nothing about today. */
const next = computed(() => {
  const s = activeStep.value, held = heldUpBy(s?.nextConcreteAction), text = held || plainNote(s?.nextConcreteAction, 160);
  return text && !isOldNote(s.nextConcreteAction, s.updatedAt, now.value) ? { held: !!held, text } : null;
});
const doing = computed(() => plainNote(activeStep.value?.title, 160) || plainNote(props.story?.now.text, 160) || plainNote(props.digest.currentFocus, 160) || (props.steward.status === 'Active' ? 'Resting between pieces of work.' : 'Not working at the moment.'));
const nextSteps = computed(() => {
  const queued = steps.value.filter(s => s.status === 'Queued').sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).slice(0, 5).map(s => ({ key: s.stepID, text: plainNote(s.title) }));
  return queued.length ? queued : (props.digest.nextSteps ?? []).slice(0, 5).map((text: string, i: number) => ({ key: `d${i}`, text: plainNote(text) }));
});
/** The dated milestones, or the plan's own list when the server has no story for this Steward. */
const road = computed<StoryMilestone[]>(() => props.story?.milestones.length ? props.story.milestones : props.stones.map((s, i) => ({
  milestoneID: `m${i}`, title: s.title, detail: '', status: s.status, owner: null, after: [], obstacle: null,
  reachedAt: null, expectedAt: null, expectedBasis: null, target: null, overdue: false, artifactID: null,
})));

// ── the team: what each one is doing, and when a resting one is back ──
interface TeamRow { id: string; name: string; state: string; words: string; detail: string }
const team = computed<TeamRow[]>(() => {
  const rows = schedule.value?.agents ?? props.agents.map(a => ({ agentID: a.agentID, label: a.isCommander ? 'Commander' : a.role, state: a.awake ? 'working' : 'sleeping', detail: a.objective ?? '', nextWakeAt: null }));
  return rows.slice(0, 8).map(row => {
    const live = activity.value[row.agentID], busy = live && now.value - new Date(live.updatedAt).getTime() < 10 * 60_000 && row.state !== 'approval';
    const next = row.nextWakeAt ? `, back ${dmNextRun(row.nextWakeAt, now.value)}` : '';
    return {
      id: row.agentID, name: row.label, state: busy ? 'working' : row.state,
      words: busy ? `${live.phase === 'writing' ? 'Writing' : live.phase === 'tool' ? 'Using its tools' : 'Thinking'}, ${elapsed(live.startedAt)}` : `${DM_SCHEDULE_STATE[row.state]?.label ?? row.state}${next}`,
      detail: row.detail || props.agents.find(a => a.agentID === row.agentID)?.objective || '',
    };
  });
});
/** Only worth a line when agents are standing in it. */
const queue = computed(() => {
  const r = schedule.value?.router;
  return r && r.waiting > 0 ? `The models are busy: ${r.inFlight} of ${r.slots} in use, ${r.waiting} waiting.` : '';
});

const keyOf = (e: any) => String(e.sequence ?? e.eventID ?? e.timestamp);
const received = computed(() => {
  const merged = [...props.events.filter(e => e.type === 'commander-message' || e.type === 'klives-message'), ...recent.value];
  const seen = new Set<string>();
  return merged.filter(e => { const k = keyOf(e); if (seen.has(k)) return false; seen.add(k); return true; });
});
// What Klives has just sent stands in the list until the server's own copy of it arrives, in whichever order they come.
const sent = ref<{ eventID: string; type: string; author: string; text: string; timestamp: string; had: Set<string> }[]>([]);
const copiesOf = (text: string) => received.value.filter(e => e.type === 'klives-message' && String(e.text ?? '').trim() === text.trim()).map(keyOf);
watch(received, () => {
  if (!sent.value.length) return;
  const used = new Set<string>();
  sent.value = sent.value.filter(m => {
    const copy = copiesOf(m.text).find(k => !m.had.has(k) && !used.has(k));
    if (copy) used.add(copy);
    return !copy;
  });
});
const messages = computed(() => {
  return [...received.value, ...sent.value]
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
    .slice(-4);
});
function whoSaid(m: any) { return m.author === 'klives' ? 'You' : m.author === 'commander' ? 'Commander' : props.agents.find(a => a.agentID === m.agentID)?.role ?? 'Agent'; }

const topObservables = computed(() => [...props.observables]
  .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()).slice(0, 5));
function computerLabel(c: DemiurgeComputer) {
  if (!c.agentID || c.agentID === 'shared') return 'Shared desktop';
  if (c.agentID === 'commander') return 'Commander';
  return props.agents.find(a => a.agentID === c.agentID)?.role ?? 'Agent';
}
function elapsed(startedAt: string) {
  const secs = Math.max(0, Math.round((now.value - new Date(startedAt).getTime()) / 1000));
  return secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m`;
}
function clip(text: string, max: number) { return (text || '').length > max ? text.slice(0, max) + '…' : text || ''; }

// ── right-click menus ──
function textMenu(e: MouseEvent, title: string, text: string, tab: 'plan' | 'conversation') {
  openMenu(e, title, [
    { label: tab === 'plan' ? 'Open the plan' : 'Open the chat', icon: tab === 'plan' ? 'plan' : 'message', run: () => emit('navigate', tab) },
    { label: 'Copy text', icon: 'copy', run: () => copyText(text) },
  ]);
}
function resultMenu(e: MouseEvent, o: any) {
  openMenu(e, o.name, [
    { label: 'Open its results', icon: 'gauge', run: () => emit('navigate', 'observables') },
    { label: 'Copy the number', icon: 'copy', run: () => copyText(String(o.displayValue ?? '')) },
  ]);
}
function agentMenu(e: MouseEvent, a: TeamRow) {
  openMenu(e, a.name, [
    { label: 'Open the team', icon: 'users', run: () => emit('navigate', 'agents') },
    { label: 'Watch its screen', icon: 'monitor', run: () => emit('navigate', 'computers') },
    ...(a.detail ? [{ label: 'Copy what it is doing', icon: 'copy', gap: true, run: () => copyText(a.detail) }] : []),
  ]);
}

async function loadSteps() { const r = await dmGet<any>(`/demiurge/steps?stewardID=${props.stewardId}`); if (r?.steps) steps.value = r.steps; }
async function loadGates() { const r = await dmGet<any[]>(`/demiurge/gates?stewardID=${props.stewardId}`); if (Array.isArray(r)) gates.value = r; }
async function loadComputers() { const r = await dmGet<DemiurgeComputer[]>(`/demiurge/computers/list?stewardID=${props.stewardId}`); if (Array.isArray(r)) computers.value = r; }
async function loadActivity() {
  const r = await dmGet<any[]>(`/demiurge/activity?stewardID=${props.stewardId}`);
  if (Array.isArray(r)) activity.value = Object.fromEntries(r.map(a => [a.agentID, a]));
}

const resolving = ref(false);
async function resolveGate(_stewardID: string, gateID: string, decision: string, comment: string) {
  if (resolving.value) return;
  resolving.value = true;
  const r = await dmxPost('/demiurge/gates/resolve', { stewardID: props.stewardId, gateID, decision, comment });
  resolving.value = false;
  if (!r.ok) { toast(r.error, 'fault', 6000); return; }
  toast(decision === 'Discuss' ? 'Opened a discussion with the Commander.' : decision === 'Approve' ? 'Approved.' : 'Denied.', decision === 'Deny' ? 'need' : 'work');
  await loadGates();
  emit('changed');
}

const draft = ref('');
const sending = ref(false);
async function sendMessage(text: string) {
  sending.value = true;
  const had = new Set([...copiesOf(text), ...sent.value.flatMap(m => [...m.had])]);
  const r = await dmxPost<any>('/demiurge/message', messageBody(props.stewardId, text));
  sending.value = false;
  if (!r.ok) { toast(r.error, 'fault', 6000); return; }
  draft.value = '';
  if (!copiesOf(text).some(k => !had.has(k))) sent.value = [...sent.value, { eventID: `local-${Date.now()}`, type: 'klives-message', author: 'klives', text, timestamp: new Date().toISOString(), had }];
  toast(r.pending ? 'The Commander reads it when it wakes.' : r.body?.receipt?.promotedToRule ? 'Sent, and kept as a standing rule.' : 'Sent to the Commander.', 'work');
}

useDmxPoll(() => { loadSteps(); loadGates(); loadComputers(); }, 15000, { immediate: false });
onMounted(() => {
  loadSteps(); loadGates(); loadComputers(); loadActivity();
  stream.connect();
  clock = setInterval(() => { now.value = Date.now(); }, 1000);
});
onBeforeUnmount(() => { if (clock) clearInterval(clock); stream.disconnect(); });
</script>
