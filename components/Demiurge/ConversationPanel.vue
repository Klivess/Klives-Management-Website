<template>
  <div class="conversation-panel">
    <div class="cp-toolbar">
      <div class="dmx-seg" role="group" aria-label="Conversation detail">
        <button type="button" class="dmx-seg__opt" :aria-pressed="detail === 'messages'" @click="detail = 'messages'">Messages</button>
        <button type="button" class="dmx-seg__opt" :aria-pressed="detail === 'everything'" @click="detail = 'everything'">Everything it did</button>
      </div>
    </div>

    <div class="cp-events" ref="scrollEl" @scroll.passive="onScroll">
      <!-- Everything lives in one measurable wrapper so a ResizeObserver can see the list grow when
           a screenshot finishes loading, long after its event was appended. -->
      <div class="cp-inner" ref="innerEl">
        <template v-for="item in items" :key="item.key">
          <div v-if="item.kind === 'event'" class="cp-event" :class="['a-' + item.event.author, 't-' + item.event.type, { pending: item.event._optimistic }]" @click="$emit('select', item.event)" @contextmenu="messageMenu($event, item.event)">
            <DemiurgeFace v-if="item.event.author !== 'klives'" :name="whoLabel(item.event)" :size="30" />
            <div class="cp-body">
              <div class="cp-meta">
                <span class="cp-who">{{ whoLabel(item.event) }}</span>
                <span class="cp-time">{{ item.event._optimistic ? 'sending…' : time(item.event.timestamp) }}</span>
                <span v-if="typeLabel(item.event)" class="cp-type">{{ typeLabel(item.event) }}</span>
              </div>
              <div v-if="isProse(item.event)" class="cp-text dm-prose" v-html="renderMarkdown(item.event.text)"></div>
              <div v-else class="cp-text plain">{{ item.event.text }}</div>
              <div v-if="(item.event.artifactIDs || []).length" class="cp-shots">
                <DemiurgeArtifactImage v-for="id in item.event.artifactIDs" :key="id" :steward-id="stewardId" :artifact-id="id" thumb @contextmenu="openMenu($event, 'Picture', pictureItems(artifactPath(stewardId, id), 'Screen'))" />
              </div>
            </div>
          </div>

          <!-- Work between two messages, folded to one line and its last picture. -->
          <div v-else class="cp-burst" :class="{ open: isOpen(item) }" @contextmenu="burstMenu($event, item)">
            <button type="button" class="cp-burst-head" :aria-expanded="isOpen(item)" @click="toggle(item)">
              <DemiurgeIcon name="chevron-right" class="cp-burst-caret" />
              <span class="cp-burst-title">{{ item.title }}</span>
              <span class="cp-burst-tools">{{ item.tools.map(t => t.name).slice(0, 3).join(', ') }}<b v-if="item.tools.some(t => t.failed)"> · something failed</b></span>
              <span class="cp-time">{{ time(item.start) }}</span>
            </button>
            <div v-if="!isOpen(item) && item.lastShot" class="cp-shots">
              <DemiurgeArtifactImage :steward-id="stewardId" :artifact-id="item.lastShot" thumb @contextmenu="openMenu($event, 'Picture', pictureItems(artifactPath(stewardId, item.lastShot), 'Screen'))" />
            </div>
            <ol v-if="isOpen(item)" class="cp-burst-list">
              <li v-for="e in item.events" :key="e.eventID || e.sequence" :class="'t-' + e.type" @click="$emit('select', e)">
                <template v-if="e.type === 'tool-call' || e.type === 'tool-result'">
                  <b>{{ shortTool(e.toolName || 'tool') }}</b>
                  <span class="cp-tool-text">{{ e.text }}</span>
                </template>
                <span v-else>{{ e.text }}</span>
                <div v-if="(e.artifactIDs || []).length" class="cp-shots">
                  <DemiurgeArtifactImage v-for="id in e.artifactIDs" :key="id" :steward-id="stewardId" :artifact-id="id" thumb @contextmenu="openMenu($event, 'Picture', pictureItems(artifactPath(stewardId, id), 'Screen'))" />
                </div>
              </li>
            </ol>
          </div>
        </template>

        <div v-if="needs.length" class="cp-needs">
          <DemiurgeNeedCard v-for="n in needs" :key="n.key" :need="n" :now="now" :busy="resolving" :can-resolve="canResolve" @resolve="onResolve" />
        </div>

        <div v-if="loaded && !items.length && !pendingGates.length && !liveAgents.length" class="dmx-empty">
          <DemiurgeIcon name="message" />
          <b>Nothing said yet</b>
          <span>Write to the Commander below, or wait for it to report in.</span>
        </div>

        <!-- Who is mid-turn right now. An agent can spend minutes on one turn, and nothing is written
             to the event log until it finishes: this is the only window into that gap. -->
        <div v-for="a in liveAgents" :key="a.agentID" class="cp-live">
          <DemiurgeFace :name="agentLabel(a)" :size="30" state="work" live />
          <div class="cp-body">
            <div class="cp-meta">
              <span class="cp-who">{{ agentLabel(a) }}</span>
              <span :title="a.model ? `On ${shortModel(a.model)}` : undefined">{{ phaseLabel(a) }}<span class="cp-ellipsis">…</span></span>
              <span class="cp-time">{{ elapsed(a) }}</span>
            </div>
            <div v-if="a.phase === 'writing' && a.preview" class="cp-text">{{ a.preview }}</div>
            <div v-else-if="a.detail" class="cp-live-detail">{{ toolArgs(a) }}</div>
          </div>
        </div>

        <!-- When the Commander is not mid-turn, say why and when it runs next, so a quiet chat never
             reads as being ignored. -->
        <div v-if="commanderStatus" class="cp-status" role="status">
          <span class="dmx-chip" :data-tone="commanderStatus.tone"><span class="dmx-chip__dot"></span>{{ commanderStatus.label }}</span>
          <span>{{ commanderStatus.detail }}<template v-if="commanderStatus.next"> Back {{ commanderStatus.next }}.</template></span>
        </div>
      </div>
    </div>

    <button v-if="!stick" type="button" class="cp-jump" @click="pinToBottom(true)"><DemiurgeIcon name="arrow-down" />Latest</button>

    <div class="cp-foot">
      <div v-if="sendError" class="cp-notice" data-tone="fault" role="alert"><span>{{ sendError }}</span><button class="dmx-btn dmx-btn--ghost dmx-btn--xs" @click="sendError = ''">Dismiss</button></div>
      <div v-if="promotionNotice" class="cp-notice" role="status"><span>{{ promotionNotice }}</span><button class="dmx-btn dmx-btn--ghost dmx-btn--xs" @click="promotionNotice = ''">Dismiss</button></div>
      <DemiurgeComposer v-if="canMessage" ref="composer" v-model="draft" :sending="sending" @send="send" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { RequestGETFromKliveAPI } from '~/scripts/APIInterface';
import { useEventStream } from '~/composables/useEventStream';
import { renderMarkdown } from '~/scripts/agentMarkdown';
import DemiurgeNeedCard from '~/components/Demiurge/NeedCard.vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgeFace from '~/components/Demiurge/Face.vue';
import DemiurgeComposer from '~/components/Demiurge/Composer.vue';
import { useAccess } from '~/composables/useAccess';
import { useDmxMenu } from '~/composables/useDemiurgeMenu';
import { dmxPost, useDmxPoll, useDmxReturn, useDmxToasts } from '~/composables/useDemiurgeConsole';
import { messageBody, type DmNeed, type DmTone } from '~/scripts/demiurgeConsole';
import { artifactPath } from '~/scripts/demiurgeMap';
import DemiurgeArtifactImage from '~/components/Demiurge/ArtifactImage.vue';
import { DM_SCHEDULE_STATE, dmNextRun, useDmReload, useStewardSchedule } from '~/composables/useDemiurgeUi';

const props = withDefaults(defineProps<{ stewardId: string; agentLabels?: Record<string, string> }>(), { agentLabels: () => ({}) });
const emit = defineEmits<{ (e: 'events', events: any[]): void; (e: 'select', ev: any): void }>();

const events = ref<any[]>([]);
const pendingGates = ref<any[]>([]);
const access = useAccess();
const canResolve = computed(() => access.can('demiurge.gates.resolve'));
const canMessage = computed(() => access.can('demiurge.agents.message'));
const { toast } = useDmxToasts();
const { openMenu, copyText, pictureItems } = useDmxMenu();
const resolving = ref(false);
// Pending approvals in the same card the fleet board and the overview use, oldest first.
const needs = computed<DmNeed[]>(() => [...pendingGates.value]
  .sort((a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0))
  .map(g => ({ key: g.gateID, kind: 'approval', stewardID: props.stewardId, stewardName: 'This Steward', label: g.title, since: g.createdAt ?? null, gate: g })));
const draft = ref('');
const detail = ref<'messages' | 'everything'>('messages');
const promotionNotice = ref('');
const sending = ref(false);
const sendError = ref('');
const loaded = ref(false);
const scrollEl = ref<HTMLElement | null>(null);
const innerEl = ref<HTMLElement | null>(null);
const composer = ref<InstanceType<typeof DemiurgeComposer> | null>(null);
const since = ref(0);
const seenSeqs = new Set<number>();
const openBursts = ref<Set<string>>(new Set());

const activity = ref<Record<string, any>>({});
const now = ref(Date.now());
let clock: ReturnType<typeof setInterval> | null = null;
let ro: ResizeObserver | null = null;

const SCHEDULE_EVENTS = new Set(['commander-wake', 'wake-completed', 'wake-waiting', 'wake-deferred', 'wake-failed', 'wake-cancelled']);
const { schedule, reload: reloadSchedule } = useStewardSchedule(() => props.stewardId, 15000);

const gatesChanged = useDmReload(() => loadGates());
const stream = useEventStream({
  stewardId: props.stewardId,
  sinceRef: since,
  onEvent: (e: any) => {
    appendEvents([e]);
    if (SCHEDULE_EVENTS.has(e.type) && (!e.agentID || e.agentID === 'commander')) reloadSchedule();
  },
  onActivity: (a: any) => { activity.value = { ...activity.value, [a.agentID]: a }; },
  onActivityEnded: (agentID: string) => {
    const next = { ...activity.value };
    delete next[agentID];
    activity.value = next;
  },
});

const liveAgents = computed(() => Object.values(activity.value)
  .filter((a: any) => now.value - new Date(a.updatedAt).getTime() < 10 * 60 * 1000)
  .sort((a: any, b: any) => {
    if (a.agentID === 'commander') return -1;
    if (b.agentID === 'commander') return 1;
    return new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime();
  }));

const commanderStatus = computed(() => {
  const live = liveAgents.value.find((a: any) => a.agentID === 'commander');
  const entry = schedule.value?.agents.find(a => a.agentID === 'commander');
  // "Thinking" also covers standing in the LLM queue, and a tool can be an approval card: say which.
  if (live && !(entry?.state === 'approval' || (entry?.state === 'waiting' && live.phase === 'thinking'))) return null;
  if (!entry || entry.state === 'working') return null;
  const state = DM_SCHEDULE_STATE[entry.state] ?? { label: entry.state, tone: '' };
  const tone: DmTone = entry.state === 'approval' ? 'need' : 'rest';
  return {
    label: state.label, tone, detail: entry.detail,
    next: entry.state === 'done' ? '' : dmNextRun(entry.nextWakeAt, now.value),
  };
});

function agentLabel(a: any) {
  if (a.agentID === 'commander') return 'Commander';
  return (a.role || props.agentLabels[a.agentID] || 'Agent').replace(/-/g, ' ');
}
function phaseLabel(a: any) {
  if (a.phase === 'writing') return 'is writing';
  if (a.phase === 'tool') return a.toolName ? `is using ${shortTool(a.toolName)}` : 'is working';
  return 'is thinking';
}
function shortModel(model: string) { return model.includes('/') ? model.split('/').pop() : model; }
function toolArgs(a: any) {
  const d = a.detail || '';
  const prefix = (a.toolName || '') + '(';
  return d.startsWith(prefix) && d.endsWith(')') ? d.slice(prefix.length, -1) : d;
}
function elapsed(a: any) {
  const secs = Math.max(0, Math.round((now.value - new Date(a.startedAt).getTime()) / 1000));
  return secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m ${secs % 60}s`;
}

// Following the bottom is a STATE: screenshot thumbnails load after their event is laid out, so a
// one-shot scroll lands short. `stick` stays true until the reader scrolls up; every growth re-pins.
const stick = ref(true);
const STICK_SLACK = 120;
function onScroll() {
  const el = scrollEl.value;
  if (el) stick.value = el.scrollHeight - el.scrollTop - el.clientHeight <= STICK_SLACK;
}
function pinToBottom(force = false) {
  if (force) stick.value = true;
  if (!stick.value) return;
  nextTick(() => { const el = scrollEl.value; if (el) el.scrollTop = el.scrollHeight; });
}
watch(() => liveAgents.value.length, () => pinToBottom());

async function loadActivity() {
  try {
    const res = await RequestGETFromKliveAPI(`/demiurge/activity?stewardID=${props.stewardId}`, false, false);
    if (!res.ok) return;
    const list = await res.json();
    const next: Record<string, any> = {};
    for (const a of Array.isArray(list) ? list : []) next[a.agentID] = a;
    activity.value = next;
  } catch { /* transient */ }
}

function appendEvents(batch: any[]) {
  let added = false;
  for (const e of batch) {
    if (typeof e.sequence === 'number') {
      if (seenSeqs.has(e.sequence)) continue;
      seenSeqs.add(e.sequence);
    }
    if (e.type === 'klives-message' && e.author === 'klives') {
      const idx = events.value.findIndex(x => x._optimistic && x.type === 'klives-message' && x.text === e.text);
      if (idx >= 0) events.value.splice(idx, 1);
    }
    events.value.push(e);
    added = true;
    if (e.type === 'approval-requested' || e.type === 'approval-resolved') gatesChanged();
  }
  if (added) {
    emit('events', events.value);
    pinToBottom();
  }
}

// Chatty internal events stay off the conversation view; the Timeline shows everything. Tool traffic
// and thoughts are folded into work bursts so the messages between them stay readable.
const CHAT_TYPES = new Set(['klives-message', 'commander-message', 'commander-thought', 'tool-call', 'tool-result', 'stimulus', 'approval-requested', 'approval-resolved', 'agent-handover']);
const WORK_TYPES = new Set(['tool-call', 'tool-result', 'commander-thought']);

type Item =
  | { kind: 'event'; key: string; event: any }
  | { kind: 'burst'; key: string; author: string; whoLabel: string; title: string; events: any[]; start: string; end: string;
      tools: { name: string; count: number; failed: boolean }[]; lastShot: string | null };

const items = computed<Item[]>(() => {
  const out: Item[] = [];
  let burst: Extract<Item, { kind: 'burst' }> | null = null;
  const close = () => { if (burst) { finishBurst(burst); out.push(burst); burst = null; } };
  for (const e of events.value) {
    if (!CHAT_TYPES.has(e.type)) continue;
    if (WORK_TYPES.has(e.type)) {
      const author = e.agentID || e.author || 'commander';
      if (!burst || burst.author !== author) {
        close();
        burst = { kind: 'burst', key: 'b-' + (e.sequence ?? e.eventID ?? e.timestamp), author, whoLabel: whoLabel(e),
          title: '', events: [], start: e.timestamp, end: e.timestamp, tools: [], lastShot: null };
      }
      burst.events.push(e);
      burst.end = e.timestamp;
      continue;
    }
    close();
    out.push({ kind: 'event', key: 'e-' + (e.sequence ?? e.eventID ?? e.timestamp + e.type), event: e });
  }
  close();
  return out;
});

function finishBurst(b: Extract<Item, { kind: 'burst' }>) {
  const counts = new Map<string, { name: string; count: number; failed: boolean }>();
  for (const e of b.events) {
    if (e.type === 'tool-call') {
      const name = shortTool(e.toolName || 'tool');
      const entry = counts.get(name) ?? { name, count: 0, failed: false };
      entry.count++;
      counts.set(name, entry);
    } else if (e.type === 'tool-result' && /fail|error|denied|refused/i.test(e.text || '')) {
      const name = shortTool(e.toolName || 'tool');
      const entry = counts.get(name) ?? { name, count: 0, failed: false };
      entry.failed = true;
      counts.set(name, entry);
    }
    for (const id of e.artifactIDs || []) b.lastShot = id;
  }
  b.tools = [...counts.values()].sort((x, y) => y.count - x.count).slice(0, 5);
  const thought = [...b.events].reverse().find(e => e.type === 'commander-thought' && (e.text || '').trim());
  const calls = b.events.filter(e => e.type === 'tool-call').length;
  b.title = thought ? clipLine(thought.text, 140) : `${b.whoLabel} did ${calls} ${calls === 1 ? 'thing' : 'things'}`;
}

function shortTool(name: string) {
  return name.replace(/^computer_/, '').replace(/^klivemail_/, 'mail ').replace(/_/g, ' ');
}
function clipLine(text: string, max: number) {
  const line = (text || '').replace(/\s+/g, ' ').trim();
  return line.length > max ? line.slice(0, max - 1) + '…' : line;
}
function isOpen(item: Extract<Item, { kind: 'burst' }>) { return detail.value === 'everything' || openBursts.value.has(item.key); }
function toggle(item: Extract<Item, { kind: 'burst' }>) {
  const next = new Set(openBursts.value);
  if (next.has(item.key)) next.delete(item.key); else next.add(item.key);
  openBursts.value = next;
}

function isProse(e: any) { return e.type === 'commander-message' || e.type === 'klives-message' || e.type === 'agent-handover'; }
function whoLabel(e: any) {
  if (e.author === 'klives') return 'You';
  if (e.author === 'commander') return 'Commander';
  if (e.author === 'stimulus') return 'Something happened';
  if (e.author === 'agent') return (props.agentLabels[e.agentID] || 'Agent').replace(/-/g, ' ');
  return 'Demiurge';
}
function typeLabel(e: any) {
  if (e.type === 'commander-message' && typeof e.payloadJson === 'string' && e.payloadJson.includes('"instant":true'))
    return 'instant reply';
  return ({ 'approval-requested': 'asks for a decision', 'approval-resolved': 'decided', 'agent-handover': 'handed its work over' } as Record<string, string>)[e.type] ?? '';
}
function time(iso: string) { const d = new Date(iso); return isNaN(d.getTime()) ? '' : d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); }

// ── right-click menus ──
function messageMenu(e: MouseEvent, ev: any) {
  openMenu(e, whoLabel(ev), [
    { label: 'Copy text', icon: 'copy', run: () => copyText(ev.text || '') },
    { label: 'Show details', icon: 'eye', run: () => emit('select', ev) },
    ...(canMessage.value && ev.author !== 'klives' ? [{ label: 'Answer it', icon: 'message', gap: true, run: () => composer.value?.focus() }] : []),
  ]);
}
function burstMenu(e: MouseEvent, item: Extract<Item, { kind: 'burst' }>) {
  openMenu(e, item.whoLabel, [
    { label: isOpen(item) ? 'Fold it away' : 'Show what it did', icon: 'eye', disabled: detail.value === 'everything', run: () => toggle(item) },
    { label: 'Copy text', icon: 'copy', run: () => copyText(item.events.map(x => [x.toolName, x.text].filter(Boolean).join(': ')).join('\n')) },
  ]);
}

async function loadEvents(initial = false) {
  try {
    const query = initial ? `tail=true&max=500` : `since=${since.value}&max=500`;
    const res = await RequestGETFromKliveAPI(`/demiurge/events?stewardID=${props.stewardId}&${query}`, false, false);
    if (!res.ok) return;
    const json = await res.json();
    const batch = Array.isArray(json.events) ? json.events : [];
    if (json.lastSequence && json.lastSequence > since.value) since.value = json.lastSequence;
    appendEvents(batch);
  } catch { /* transient */ }
}

async function loadGates() {
  try {
    const res = await RequestGETFromKliveAPI(`/demiurge/gates?stewardID=${props.stewardId}`, false, false);
    if (res.ok) pendingGates.value = await res.json();
  } catch { /* transient */ }
}

async function send(text: string) {
  sending.value = true;
  events.value.push({ type: 'klives-message', author: 'klives', text, timestamp: new Date().toISOString(), _optimistic: true });
  emit('events', events.value);
  pinToBottom(true);
  draft.value = '';
  const r = await dmxPost<any>('/demiurge/message', messageBody(props.stewardId, text));
  sending.value = false;
  if (!r.ok) {
    // The optimistic bubble came off and the words go back in the box: before, a failed message stayed in
    // the thread looking sent while the text was gone.
    const idx = events.value.findIndex(x => x._optimistic && x.text === text);
    if (idx >= 0) events.value.splice(idx, 1);
    emit('events', events.value);
    if (!draft.value.trim()) draft.value = text;
    sendError.value = `Your message didn't send: ${r.error} It is back in the box.`;
    return;
  }
  sendError.value = '';
  if (r.body?.receipt?.promotedToRule) {
    promotionNotice.value = 'Kept as a standing rule: every agent follows it until you take it back.';
    setTimeout(() => { promotionNotice.value = ''; }, 9000);
  }
}

async function onResolve(_stewardID: string, gateID: string, decision: string, comment: string) {
  if (resolving.value) return;
  resolving.value = true;
  const r = await dmxPost('/demiurge/gates/resolve', { stewardID: props.stewardId, gateID, decision, comment });
  resolving.value = false;
  if (!r.ok) { toast(r.error, 'fault', 6000); return; }
  toast(decision === 'Discuss' ? 'Opened a discussion with the Commander.' : decision === 'Approve' ? 'Approved.' : 'Denied.', decision === 'Deny' ? 'need' : 'work');
  await loadGates();
}

// Safety net only, and never while the tab is hidden. Back in the tab the approvals are asked for first.
// The events go on from the newest one here, so not before the first ones are in.
const catchUp = () => { if (loaded.value) { loadEvents(); loadActivity(); } };
useDmxPoll(loadGates, 30000, { immediate: false });
useDmxReturn(catchUp);
let left = false;
let poll: ReturnType<typeof setInterval> | null = null;
onMounted(async () => {
  if (innerEl.value && typeof ResizeObserver !== 'undefined') {
    let height = 0;
    ro = new ResizeObserver(() => {
      // A row above that shrinks (a picture no longer kept) is no reason to take a reader back who has just begun to scroll up.
      const last = height;
      height = innerEl.value?.offsetHeight ?? 0;
      if (!stick.value || height <= last + 1) return;
      const el = scrollEl.value;
      if (el) el.scrollTop = el.scrollHeight;
    });
    ro.observe(innerEl.value);
  }
  poll = setInterval(() => { if (!document.hidden) catchUp(); }, 30000);
  await loadEvents(true);
  if (left) return;
  loaded.value = true;
  loadGates();
  loadActivity();
  stream.connect();
  clock = setInterval(() => { now.value = Date.now(); }, 1000);
});
onBeforeUnmount(() => {
  left = true;
  if (poll) clearInterval(poll);
  if (clock) clearInterval(clock);
  if (ro) ro.disconnect();
  stream.disconnect();
});
</script>
