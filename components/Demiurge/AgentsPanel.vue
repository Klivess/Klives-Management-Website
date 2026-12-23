<template>
  <div class="dteam">
    <div v-if="loading" class="dmx-empty"><DemiurgeIcon name="refresh" class="dmx-spin" /><span>Loading the team…</span></div>
    <template v-else>
      <!-- Work left behind by retired agents. It sits above the team because nobody owns it. -->
      <section v-if="handovers.length" class="ap-handovers dteam__left" aria-label="Unclaimed work">
        <h3>Work without an owner</h3>
        <p class="dmx-dim">Kept from agents that have left. The Commander picks each piece up, hands it on, or drops it.</p>
        <ul>
          <li v-for="h in handoversShown" :key="h.handoverID" @contextmenu="leftMenu($event, h)">
            <DemiurgeFace :name="nice(h.role)" :size="34" />
            <div>
              <p><b>{{ nice(h.role) }}</b><span>{{ reasonLabel(h.reason) }}{{ shortTime(h.retiredAt) ? `, ${shortTime(h.retiredAt)}` : '' }}</span></p>
              <p v-if="h.objective">{{ h.objective }}</p>
              <small v-if="leftBehind(h)">{{ leftBehind(h) }}</small>
            </div>
          </li>
        </ul>
        <button v-if="handovers.length > LEFT_SHOWN" class="dmx-btn dmx-btn--ghost dmx-btn--xs" @click="allLeft = !allLeft">{{ allLeft ? 'Show fewer' : `Show all ${handovers.length}` }}</button>
      </section>

      <p class="ap-slots dteam__slots">
        <span><b class="dmx-num">{{ roster.length }} of {{ cap }} slots</b> filled</span>
        <span v-if="workingCount">{{ workingCount }} working now</span>
        <span>{{ free > 0 ? `${free} free` : 'no room for more' }}</span>
      </p>

      <div class="dteam__body">
        <!-- The team as a picture: the Commander on top, a line down to everyone it leads. -->
        <div ref="stage" class="dteam__stage">
          <svg class="dteam__lines" aria-hidden="true"><path v-for="l in lines" :key="l.id" :d="l.d" :data-live="l.live || undefined" :data-on="l.on || undefined" /></svg>
          <ul class="ap-list dteam__list" aria-label="The team">
            <li v-for="a in roster" :key="a.agentID" class="ap-item" :class="{ 'is-commander': isCommander(a), 'is-retiring': retiringID === a.agentID }" :data-agent="a.agentID">
              <button class="dteam__agent" type="button" :aria-pressed="picked?.agentID === a.agentID" @click="pickAgent(a)" @contextmenu="agentMenu($event, a)">
                <DemiurgeFace :name="nameOf(a)" :size="isCommander(a) ? 78 : 58" :state="stateOf(a).dot" :live="a.awake" />
                <b>{{ nameOf(a) }}</b>
                <span class="dteam__when" :data-tone="stateOf(a).tone">{{ stateOf(a).words }}</span>
                <span v-if="a.objective" class="dteam__doing" :title="a.objective">{{ a.objective }}</span>
              </button>
            </li>
            <li v-for="n in freeShown" :key="`free-${n}`" class="dteam__free" aria-hidden="true"><i></i><span>{{ n === freeShown && free > freeShown ? `+${free - freeShown + 1} free places` : 'Free place' }}</span></li>
          </ul>
        </div>

        <aside v-if="picked" ref="detail" class="ap-detail dteam__detail" :aria-label="`About ${nameOf(picked)}`">
          <header>
            <span :data-tone="stateOf(picked).tone">{{ stateOf(picked).words }}</span>
            <h3>{{ nameOf(picked) }}</h3>
          </header>
          <p v-if="picked.objective">{{ picked.objective }}</p>
          <p v-if="whyWords" class="dteam__why">{{ whyWords }}</p>
          <div v-if="hasDesktop(picked) || !isCommander(picked)" class="dteam__acts">
            <button v-if="hasDesktop(picked)" class="dmx-btn dmx-btn--sm" title="Watch its screen" @click="pick(picked)"><DemiurgeIcon name="monitor" />Watch</button>
            <button v-if="!isCommander(picked)" class="ap-retire dmx-btn dmx-btn--ghost dmx-btn--sm" :disabled="!!retiringID"
              title="Retire this agent now: its work is kept and handed to the Commander" @click.stop="askRetire(picked)">Retire</button>
          </div>
          <div v-if="picked.lastReport" class="dteam__report">
            <span>Last report{{ picked.lastReportAt ? `, ${dmAgo(picked.lastReportAt, now)}` : '' }}</span>
            <p :data-full="reportFull || undefined">{{ picked.lastReport }}</p>
            <button v-if="picked.lastReport.length > 260" class="dmx-btn dmx-btn--ghost dmx-btn--xs" @click="reportFull = !reportFull">{{ reportFull ? 'Show less' : 'Read it all' }}</button>
          </div>
          <dl><div v-for="f in facts" :key="f.label"><dt>{{ f.label }}</dt><dd>{{ f.value }}</dd></div></dl>
        </aside>
      </div>
      <div v-if="retireError" class="dmx-banner" data-tone="fault" role="alert"><DemiurgeIcon name="alert" /><div class="dmx-banner__body">{{ retireError }}</div></div>
    </template>

    <!-- Removing an agent is instant and destroys its container, so the cost is stated before it happens. -->
    <DemiurgeDialog :open="!!confirming" :title="confirming ? `Retire ${nameOf(confirming)}?` : ''" @close="confirming = null">
      <div v-if="confirming" class="ap-modal dteam__confirm">
        <p>It stops at once and its computer is removed. Everything it was working on is preserved and handed to the Commander,
          so the work goes on: it only needs a new owner.</p>
        <ul>
          <li v-if="confirming.awake" data-tone="need"><DemiurgeIcon name="zap" />It is working right now: this cuts it off in the middle.</li>
          <li v-if="confirming.activeMilestoneIDs?.length"><DemiurgeIcon name="target" />
            It owns {{ count(confirming.activeMilestoneIDs.length, 'milestone') }}: {{ confirming.activeMilestoneIDs.length === 1 ? 'it is' : 'they are' }} left without an owner.</li>
          <li v-if="confirming.mission === 'Standing'" data-tone="need"><DemiurgeIcon name="clock" />It has an ongoing duty. Nobody carries that on until someone else picks it up.</li>
          <li v-if="confirming.helperAgentIDs?.length" data-tone="need"><DemiurgeIcon name="users" />
            {{ helperWords(confirming) }} {{ confirming.helperAgentIDs.length === 1 ? 'is' : 'are' }} retired with it: a helper cannot stay without the agent it helps.</li>
          <li v-if="isCleanRemoval" data-tone="work"><DemiurgeIcon name="check" />Nothing in flight: this frees a slot cleanly.</li>
        </ul>
        <label class="ap-modal-note dmx-field">
          <span class="dmx-field__label">Why (optional, the Commander sees this)</span>
          <input v-model="retireNote" class="dmx-input" placeholder="e.g. too expensive for what it was producing" @keyup.enter="doRetire" />
        </label>
      </div>
      <template #foot>
        <button class="dmx-btn" @click="confirming = null">Cancel</button>
        <button class="dmx-btn dmx-btn--danger" :disabled="!!retiringID" @click="doRetire">{{ retiringID ? 'Retiring…' : 'Retire now' }}</button>
      </template>
    </DemiurgeDialog>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import DemiurgeDialog from '~/components/Demiurge/Dialog.vue';
import DemiurgeFace from '~/components/Demiurge/Face.vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import { dmxGet, dmxPost, dmxZoom } from '~/composables/useDemiurgeConsole';
import { useDmxMenu } from '~/composables/useDemiurgeMenu';
import { dmAgo, dmNextRun, useStewardSchedule } from '~/composables/useDemiurgeUi';
import { joinWords, shortDate } from '~/scripts/demiurgeMap';

const props = defineProps<{ stewardId: string; cap?: number }>();
const emit = defineEmits<{
  (e: 'watch', containerId: string): void;
  (e: 'roster-changed'): void;
}>();

const LEFT_SHOWN = 3, FREE_SHOWN = 6;
const agents = ref<any[]>([]);
const containers = ref<any[]>([]);
const handovers = ref<any[]>([]);
const loading = ref(true);
const allLeft = ref(false);
const confirming = ref<any>(null);
const retiringID = ref<string | null>(null);
const retireNote = ref('');
const retireError = ref('');
const now = ref(Date.now());
let poll: ReturnType<typeof setInterval> | null = null;

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const nice = (s: string) => { const t = (s || '').replace(/[-_]+/g, ' ').trim(); return t ? t[0].toUpperCase() + t.slice(1) : 'Agent'; };
const isCommander = (a: any) => !!a.isCommander || a.role === 'commander';
const nameOf = (a: any) => isCommander(a) ? 'Commander' : nice(a.role);
// Commander pinned first, then by creation time.
const roster = computed(() => [...agents.value].sort((a, b) => {
  if (isCommander(a)) return -1;
  if (isCommander(b)) return 1;
  return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
}));
const cap = computed(() => props.cap ?? roster.value.length);
const free = computed(() => Math.max(0, cap.value - roster.value.length));
const freeShown = computed(() => Math.min(free.value, FREE_SHOWN));
const workingCount = computed(() => roster.value.filter(a => a.awake).length);
const handoversShown = computed(() => allLeft.value ? handovers.value : handovers.value.slice(0, LEFT_SHOWN));

// ── what each one is doing, and when it is next back ──
const { schedule } = useStewardSchedule(() => props.stewardId);
const planOf = (a: any) => schedule.value?.agents.find(x => x.agentID === a.agentID) ?? null;
function stateOf(a: any): { words: string; dot: 'work' | 'need' | 'rest'; tone?: string } {
  if (a.awake) return { words: 'Working now', dot: 'work', tone: 'work' };
  const plan = planOf(a);
  if (plan?.state === 'approval') return { words: 'Waiting for you', dot: 'need', tone: 'need' };
  if (plan?.state === 'waiting') return { words: 'Waiting its turn', dot: 'rest' };
  if (plan?.state === 'held') return { words: 'Held up, tries again soon', dot: 'rest' };
  if (a.reclaimable) return { words: 'Finished', dot: 'rest' };
  const next = dmNextRun(plan?.nextWakeAt, now.value);
  return { words: next ? `Resting, back ${next}` : 'Resting', dot: 'rest' };
}

// ── the one shown beside the picture: the Commander until another is chosen ──
const pickedID = ref('');
const reportFull = ref(false);
const picked = computed(() => roster.value.find(a => a.agentID === pickedID.value) ?? roster.value[0] ?? null);
const whyWords = computed(() => {
  const plan = picked.value && !picked.value.awake ? planOf(picked.value) : null;
  return plan?.state === 'waiting' ? 'It starts by itself as soon as there is room.' : plan?.state === 'approval' || plan?.state === 'held' ? plan.detail : '';
});
const detail = ref<HTMLElement | null>(null);
async function pickAgent(a: any) {
  pickedID.value = a.agentID;
  reportFull.value = false;
  await nextTick();
  detail.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
const SENSES: Record<string, string> = { Text: 'Text', TextImage: 'Text and pictures', TextImageVideo: 'Text, pictures and video', TextImageVideoAudio: 'Text, pictures, video and sound' };
/** Names of agents still on the team; those that are not are only counted. */
const namesOf = (ids: string[]) => ids.map(id => roster.value.find(a => a.agentID === id)).filter(Boolean).map(nameOf);
function helperWords(a: any) {
  const ids: string[] = a.helperAgentIDs ?? [], names = namesOf(ids);
  if (names.length === ids.length) return ids.length === 1 ? `Its helper ${names[0]}` : `Its helpers ${joinWords(names)}`;
  return ids.length === 1 ? 'Its helper' : `Its ${ids.length} helpers`;
}
const facts = computed(() => {
  const a = picked.value;
  if (!a) return [];
  const parent = roster.value.find(x => x.agentID === a.parentAgentID);
  return [
    { label: 'Kind of work', value: isCommander(a) ? 'Leads the team' : a.mission === 'Standing' ? 'An ongoing duty' : 'One piece of work' },
    { label: 'Works on', value: a.activeMilestoneIDs?.length ? count(a.activeMilestoneIDs.length, 'milestone') : '' },
    { label: 'Helps', value: parent && !isCommander(parent) ? nameOf(parent) : '' },
    { label: 'Helped by', value: !isCommander(a) && a.helperAgentIDs?.length ? joinWords(namesOf(a.helperAgentIDs)) || count(a.helperAgentIDs.length, 'helper') : '' },
    { label: 'Understands', value: SENSES[a.tier] ?? '' },
    { label: 'Last worked', value: !a.awake && a.lastWakeAt ? dmAgo(a.lastWakeAt, now.value) : '' },
    { label: 'On the team since', value: shortDate(a.createdAt, now.value) },
  ].filter(f => f.value);
});

// ── the lines ──
// Drawn from where the faces really are, so they hold for one agent or twenty, wide or on a phone. Each row has a
// rail above it; later rows are reached down the left edge, so no line ever crosses a name.
const stage = ref<HTMLElement | null>(null);
const lines = shallowRef<{ id: string; d: string; live: boolean; on: boolean }[]>([]);
function rounded(points: [number, number][], radius = 9): string {
  const p = points.filter((q, i) => !i || Math.abs(q[0] - points[i - 1][0]) + Math.abs(q[1] - points[i - 1][1]) > 0.5);
  let d = `M${p[0][0]} ${p[0][1]}`;
  for (let i = 1; i < p.length - 1; i++) {
    const [x, y] = p[i], before = p[i - 1], after = p[i + 1];
    const r1 = Math.min(radius, Math.hypot(x - before[0], y - before[1]) / 2), r2 = Math.min(radius, Math.hypot(after[0] - x, after[1] - y) / 2);
    d += ` L${x + Math.sign(before[0] - x) * r1} ${y + Math.sign(before[1] - y) * r1} Q${x} ${y} ${x + Math.sign(after[0] - x) * r2} ${y + Math.sign(after[1] - y) * r2}`;
  }
  const end = p[p.length - 1];
  return `${d} L${end[0]} ${end[1]}`;
}
function draw() {
  const el = stage.value;
  if (!el || !el.clientWidth) return;
  const box = el.getBoundingClientRect(), zoom = dmxZoom(), round = (n: number) => Math.round((n / zoom) * 2) / 2;
  const spots = [...el.querySelectorAll<HTMLElement>('.ap-item')].map(li => {
    const face = li.querySelector('.dface')!.getBoundingClientRect(), own = li.getBoundingClientRect();
    return { id: li.dataset.agent ?? '', top: round(own.top - box.top), bottom: round(own.bottom - box.top), x: round(face.left + face.width / 2 - box.left), y: round(face.top - box.top) };
  });
  const [lead, ...team] = spots;
  if (!lead || !roster.value.some(isCommander)) { lines.value = []; return; }
  const rows = [...new Set(team.map(t => t.top))].sort((a, b) => a - b);
  const rail = (top: number) => top - 16;
  lines.value = team.map(t => {
    const first = rail(rows[0]), own = rail(t.top);
    const way: [number, number][] = t.top === rows[0]
      ? [[lead.x, lead.bottom + 2], [lead.x, first], [t.x, first], [t.x, t.y - 7]]
      : [[lead.x, lead.bottom + 2], [lead.x, first], [6, first], [6, own], [t.x, own], [t.x, t.y - 7]];
    const a = roster.value.find(x => x.agentID === t.id);
    return { id: t.id, d: rounded(way), live: !!a?.awake, on: picked.value?.agentID === t.id };
  }).sort((a, b) => (Number(a.on) * 2 + Number(a.live)) - (Number(b.on) * 2 + Number(b.live)));   // the brightest lies on top
}
let sizes: ResizeObserver | null = null;
watch(stage, el => {
  sizes?.disconnect();
  if (!el || typeof ResizeObserver === 'undefined') return;
  sizes = new ResizeObserver(draw);
  sizes.observe(el);
}, { flush: 'post' });
watch([roster, pickedID, freeShown, schedule], () => draw(), { flush: 'post' });

// "Nothing in flight" must be the absence of every other line in the confirm, not just of the first three:
// an agent with helpers is not a clean removal however idle it is itself.
const isCleanRemoval = computed(() => {
  const a = confirming.value;
  return !!a && !a.awake && !a.activeMilestoneIDs?.length && a.mission !== 'Standing' && !a.helperAgentIDs?.length;
});

function containerFor(a: any) {
  return containers.value.find(c => c.agentID === a.agentID)
    || (isCommander(a) ? containers.value.find(c => !c.agentID) : null);
}
function hasDesktop(a: any) { return !!containerFor(a); }
function pick(a: any) { const c = containerFor(a); if (c) emit('watch', c.containerID); }

function reasonLabel(r: string) {
  return ({
    CapLowered: 'Its place was removed when the team was made smaller',
    KlivesRemoved: 'Retired by you',
    ParentRetired: 'Retired with the agent it helped',
    CommanderRetired: 'Retired by the Commander',
  } as Record<string, string>)[r] || 'Retired';
}
const leftBehind = (h: any) => [
  h.interruptedMidWake ? 'cut off in the middle of its work' : '',
  h.activeMilestoneIDs?.length ? `${count(h.activeMilestoneIDs.length, 'milestone')} without an owner` : '',
  h.openDirectives ? `${count(h.openDirectives, 'instruction')} handed on` : '',
  h.deliverablePaths?.length ? `${count(h.deliverablePaths.length, 'file')} still expected` : '',
].filter(Boolean).join(', ').replace(/^./, c => c.toUpperCase());
function shortTime(iso: string) {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// ── right-click menus ──
const { openMenu, copyText } = useDmxMenu();
function agentMenu(e: MouseEvent, a: any) {
  openMenu(e, nameOf(a), [
    { label: 'Show details', icon: 'eye', run: () => pickAgent(a) },
    ...(hasDesktop(a) ? [{ label: 'Watch its screen', icon: 'monitor', run: () => pick(a) }] : []),
    { label: 'Copy what it is doing', icon: 'copy', gap: true, run: () => copyText([nameOf(a), a.objective, a.lastReport].filter(Boolean).join('\n')) },
    ...(isCommander(a) ? [] : [{ label: 'Retire…', icon: 'x', tone: 'stop' as const, gap: true, disabled: !!retiringID.value, run: () => askRetire(a) }]),
  ]);
}
const leftMenu = (e: MouseEvent, h: any) => openMenu(e, `Left by ${nice(h.role)}`, [
  { label: 'Copy text', icon: 'copy', run: () => copyText([nice(h.role), h.objective, ...(h.deliverablePaths ?? [])].filter(Boolean).join('\n')) },
]);

function askRetire(a: any) {
  retireError.value = '';
  retireNote.value = '';
  confirming.value = a;
}

async function doRetire() {
  const target = confirming.value;
  if (!target || retiringID.value) return;
  retiringID.value = target.agentID;
  retireError.value = '';
  const r = await dmxPost('/demiurge/agents/retire', { stewardID: props.stewardId, agentID: target.agentID, note: retireNote.value.trim() || undefined });
  retiringID.value = null;
  if (!r.ok) {
    retireError.value = r.status === 409 ? 'The Commander cannot be retired: pause or shelve the Steward instead.' : r.error;
    confirming.value = null;
    return;
  }
  confirming.value = null;
  await load();
  // The cap, slot arithmetic and timeline all move with the roster, so the page reloads too.
  emit('roster-changed');
}

async function load() {
  const id = encodeURIComponent(props.stewardId);
  const [ar, cr, hr] = await Promise.all([
    dmxGet<any[]>(`/demiurge/agents?stewardID=${id}`),
    dmxGet<any[]>(`/demiurge/containers?stewardID=${id}`),
    dmxGet<any[]>(`/demiurge/agents/handovers?stewardID=${id}&open=true`),
  ]);
  if (ar.ok && Array.isArray(ar.body)) agents.value = ar.body;
  if (cr.ok && Array.isArray(cr.body)) containers.value = cr.body;
  if (hr.ok && Array.isArray(hr.body)) handovers.value = hr.body;
  now.value = Date.now();
  loading.value = false;
}

defineExpose({ reload: load });

onMounted(() => { load(); poll = setInterval(() => { if (!document.hidden) load(); }, 5000); });
onBeforeUnmount(() => { if (poll) clearInterval(poll); sizes?.disconnect(); });
</script>
