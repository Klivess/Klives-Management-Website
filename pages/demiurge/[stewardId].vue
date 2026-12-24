<template>
  <DemiurgeShell :working="liveCount > 0" :crumb="steward?.name" :commands="paletteCommands" @contextmenu="steward && pageMenu($event)">
    <div v-if="loadError" class="dmx-banner" data-tone="fault" role="alert">
      <DemiurgeIcon name="alert" />
      <div class="dmx-banner__body"><b>This Steward could not be loaded</b>{{ loadError }}</div>
      <div class="dmx-banner__actions"><button class="dmx-btn dmx-btn--sm" @click="refresh">Retry</button><NuxtLink class="dmx-btn dmx-btn--ghost dmx-btn--sm" to="/demiurge">All Stewards</NuxtLink></div>
    </div>

    <div v-else-if="steward" class="dmx-ws">
      <!-- ── who it is, how it is doing ── -->
      <header ref="headBox" class="dws-head">
        <DemiurgeFace class="dws-head__face" :name="steward.name" :size="84" :steward-id="stewardId" :artifact-id="cover?.artifactID" :file-path="cover?.filePath" />
        <div class="dws-head__text">
          <div class="dws-head__row">
            <template v-if="!renaming">
              <h1>{{ steward.name }}</h1>
              <button v-if="can.manage" class="dmx-iconbtn dmx-iconbtn--sm dws-head__edit" title="Rename Steward" aria-label="Rename Steward" @click="startRename"><DemiurgeIcon name="edit" /></button>
            </template>
            <template v-else>
              <input ref="renameInput" v-model="renameValue" class="dmx-input" style="max-width: 420px; height: 36px; font-size: 18px" aria-label="Steward name" @keyup.enter="commitRename" @keyup.esc="renaming = false" />
              <button class="dmx-btn dmx-btn--primary dmx-btn--sm" :disabled="renameSaving" @click="commitRename">{{ renameSaving ? 'Saving…' : 'Save' }}</button>
              <button class="dmx-btn dmx-btn--ghost dmx-btn--sm" @click="renaming = false">Cancel</button>
            </template>
            <span class="dmx-chip" :data-tone="state.tone" :data-live="state.live || undefined" data-testid="steward-status"><span class="dmx-chip__dot"></span>{{ statusLabel }}</span>
            <button v-if="pendingGates > 0" class="dws-head__asks" @click="setTab('overview')">{{ pendingGates }} {{ pendingGates === 1 ? 'decision' : 'decisions' }} waiting for you</button>
          </div>
          <p class="dws-head__goal" :data-open="goalOpen || undefined" :title="goalOpen ? '' : 'Show the full goal'" @click="goalOpen = !goalOpen">{{ steward.goal }}</p>
        </div>
        <div class="dws-head__actions">
          <template v-if="can.manage">
            <button v-if="steward.status === 'Active' || steward.status === 'Planning'" class="dmx-btn dmx-btn--stop" :disabled="actionBusy" title="Pause: stops what it is doing right now too" @click="runAction('pause')"><DemiurgeIcon name="pause" />Pause</button>
            <button v-else-if="steward.status === 'Paused' || steward.status === 'BudgetPaused'" class="dmx-btn dmx-btn--go" :disabled="actionBusy" @click="runAction('resume')"><DemiurgeIcon name="play" />Resume</button>
            <button v-else-if="steward.status === 'Blocked'" class="dmx-btn dmx-btn--go" :disabled="actionBusy" title="Clear the block and resume, once the cause is fixed" @click="runAction('resume')"><DemiurgeIcon name="play" />Unblock</button>
          </template>
          <NuxtLink class="dmx-btn" :to="{ path: '/demiurge', query: { steward: stewardId } }"><DemiurgeIcon name="target" />Story</NuxtLink>
          <DemiurgeHistoryExport :steward-id="stewardId" />
          <template v-if="can.manage">
            <button v-if="steward.status === 'Archived'" class="dmx-btn" :disabled="actionBusy" @click="runAction('unarchive')"><DemiurgeIcon name="unarchive" />Unshelve</button>
            <button v-else class="dmx-iconbtn" :disabled="actionBusy" title="Shelve this Steward" aria-label="Shelve this Steward" @click="runAction('archive')"><DemiurgeIcon name="archive" /></button>
          </template>
        </div>

        <!-- The figures that answer "is it healthy and what is it costing", one click from the detail. -->
        <section class="dfig dws-figs" aria-label="Steward at a glance">
          <button class="dfig__one budget-edit-btn" :title="can.manage ? 'Change its budgets' : 'What it has spent on models'" @click="openBudget">
            <span class="dfig__label">Model budget</span>
            <span class="dfig__value">{{ dmUsd(ledger.tokenSpendUsd) }}</span>
            <span class="dfig__trend"><span v-if="tokenPct != null" class="dfig__share"><i :data-low="tokenPct >= 85 || undefined" :style="{ width: `${tokenPct}%` }"></i></span></span>
            <span class="dfig__sub">{{ isUnlimited(steward.tokenBudgetUsd) ? 'no limit' : `of ${dmUsd(steward.tokenBudgetUsd)}` }}</span>
          </button>
          <button class="dfig__one" :title="`It may spend up to ${dmUsd(steward.moneyAutonomousThresholdUsd)} at a time by itself`" @click="openBudget">
            <span class="dfig__label">Money spent</span>
            <span class="dfig__value">{{ dmUsd(ledger.moneySpendUsd) }}</span>
            <span class="dfig__trend"><span v-if="moneyPct != null" class="dfig__share"><i :data-low="moneyPct >= 85 || undefined" :style="{ width: `${moneyPct}%` }"></i></span></span>
            <span class="dfig__sub">of {{ dmUsd(steward.moneyBudgetUsd) }}</span>
          </button>
          <button class="dfig__one" @click="setTab('agents')">
            <span class="dfig__label">Team</span>
            <span class="dfig__value">{{ liveCount }}<small>working</small></span>
            <span class="dfig__trend dws-seats" role="img" :aria-label="`${agents.length} of ${steward.subAgentCap} places filled`"><i v-for="(seat, n) in seats" :key="n" :data-seat="seat"></i></span>
            <span class="dfig__sub">{{ agents.length }} of {{ steward.subAgentCap }} places filled</span>
          </button>
          <button class="dfig__one" @click="setTab('plan')">
            <span class="dfig__label">Plan</span>
            <span class="dfig__value">{{ stones.length ? `${doneCount(stones)} of ${stones.length}` : steward.status === 'Planning' ? 'Being written' : 'None yet' }}</span>
            <span class="dfig__trend"><DemiurgeRoad v-if="stones.length" :stones="stones" /></span>
            <span class="dfig__sub">{{ stones.length ? 'milestones done' : 'milestones appear here' }}</span>
          </button>
          <button v-for="o in topObservables.slice(0, 2)" :key="o.observableID" class="dfig__one" @click="setTab('observables')">
            <span class="dfig__label" :title="o.name">{{ o.name }}</span>
            <span class="dfig__value">{{ o.displayValue }}</span>
            <span class="dfig__trend"><DemiurgeSpark v-if="observableSeries(o).length > 1" :values="observableSeries(o)" :label="`${o.name} over time`" :h="26" /></span>
            <span class="dfig__sub">{{ ageWords(o.updatedAt, now) }} ago</span>
          </button>
        </section>
      </header>

      <div v-if="actionError" class="dmx-banner" data-tone="fault" role="alert">
        <DemiurgeIcon name="alert" /><div class="dmx-banner__body">{{ actionError }}</div>
        <div class="dmx-banner__actions"><button class="dmx-btn dmx-btn--ghost dmx-btn--sm" @click="actionError = ''">Dismiss</button></div>
      </div>
      <div v-if="steward.status === 'Blocked'" class="dmx-banner" data-tone="need" role="alert">
        <DemiurgeIcon name="octagon-x" />
        <div class="dmx-banner__body"><b>It has stopped and needs you</b>{{ steward.blockedReason || 'The Commander is waiting for you.' }} Fix the cause, then Unblock.</div>
        <div v-if="can.manage" class="dmx-banner__actions"><button class="dmx-btn dmx-btn--go dmx-btn--sm" :disabled="actionBusy" @click="runAction('resume')">Unblock</button></div>
      </div>
      <div v-if="detailsLoading" class="dmx-banner" role="status"><DemiurgeIcon name="refresh" class="dmx-spin" /><div class="dmx-banner__body">{{ detailsLoading }}</div></div>

      <!-- ── sections ── -->
      <nav class="dmx-tabs" role="tablist" aria-label="Steward sections">
        <button v-for="(t, i) in tabs" :key="t.id" class="dmx-tab" type="button" role="tab" :aria-selected="tab === t.id" :title="`${t.label} (${(i + 1) % 10})`" @click="setTab(t.id)">
          {{ t.label }}<span v-if="t.id === 'overview' && pendingGates > 0" class="dmx-tab__count" data-tone="need">{{ pendingGates }}</span>
        </button>
      </nav>

      <section class="dmx-ws-main" :aria-label="currentTabLabel">
        <DemiurgeOverviewTab v-if="tab === 'overview'" :steward-id="stewardId" :steward="steward" :digest="digest" :story="story"
          :agents="agents" :observables="observables" :stones="stones" :events="events"
          @navigate="setTab" @changed="refresh" />
        <div v-show="tab === 'conversation'" ref="chatBox" class="pw-chat dws-chat" :style="{ height: `${chatHeight}px` }">
          <DemiurgeConversationPanel :steward-id="stewardId" :agent-labels="agentLabels" @events="onEvents" @select="selectEvent" />
          <aside v-if="wide && tab === 'conversation'" class="dws-beside" aria-label="Beside the chat">
            <section v-if="story?.now.text">
              <h2 class="dmx-h2">Right now</h2>
              <p class="dov__doing">{{ plainNote(story.now.text, 160) }}</p>
            </section>
            <section v-if="story?.now.next.length">
              <h2 class="dmx-h2">Up next</h2>
              <ol class="dov__path"><li v-for="(text, i) in story.now.next.slice(0, 4)" :key="i">{{ plainNote(text) }}</li></ol>
            </section>
            <section v-if="roster.length">
              <h2 class="dmx-h2">Team</h2>
              <ul class="dov__team">
                <li v-for="a in roster" :key="a.id"><DemiurgeFace :name="a.name" :size="34" :state="a.live ? 'work' : 'rest'" :live="a.live" /><div><b>{{ a.name }}</b><span>{{ a.live ? 'Working now' : 'Resting' }}</span></div></li>
              </ul>
            </section>
            <section v-if="story?.made.length">
              <h2 class="dmx-h2">Made so far</h2>
              <DemiurgeMadeGallery :steward-id="stewardId" :items="story.made" :now="now" :first="6" />
            </section>
          </aside>
        </div>
        <DemiurgeTimeline v-if="tab === 'timeline'" :events="events" :agent-labels="agentLabels" @select="selectEvent" />
        <div v-if="tab === 'plan'" class="dws-stack dws-plan">
          <DemiurgeCard title="The plan"><DemiurgeGrandPlanPanel :steward-id="stewardId" :grand-plan="grandPlan" /></DemiurgeCard>
          <DemiurgeCard title="Steps right now"><DemiurgeStepsPanel :steward-id="stewardId" /></DemiurgeCard>
          <DemiurgeCard v-if="digest.openThreads" title="Loose ends"><p class="dmx-prose" @contextmenu="openMenu($event, 'Loose ends', [{ label: 'Copy text', icon: 'copy', run: () => copyText(digest.openThreads) }])">{{ digest.openThreads }}</p></DemiurgeCard>
          <DemiurgeCard title="Second opinions" icon="users" :empty="!councils.length"
            empty-title="None yet" empty-text="Before a big or irreversible decision, the Commander asks a few models to argue against it.">
            <DemiurgeCouncilsPanel :steward-id="stewardId" :councils="councils" />
          </DemiurgeCard>
        </div>
        <DemiurgeAgentsPanel v-if="tab === 'agents'" :steward-id="stewardId" :cap="steward.subAgentCap" @watch="() => setTab('computers')" @roster-changed="loadAgents" />
        <DemiurgeComputersPanel v-if="tab === 'computers'" :steward-id="stewardId" />
        <DemiurgeFilesPanel v-if="tab === 'files'" :steward-id="stewardId" :status="steward.status" />
        <DemiurgeObservablesPanel v-if="tab === 'observables'" :steward-id="stewardId" :observables="observables" @changed="loadObservables" />
        <DemiurgeAnalyticsDashboard v-if="tab === 'analytics'" :steward-id="stewardId" compact-header />
        <div v-if="tab === 'settings'" class="dws-stack">
          <DemiurgeSettingsPanel :steward-id="stewardId" />
          <DemiurgeCard title="What wakes it"><DemiurgeHooksPanel :steward-id="stewardId" /></DemiurgeCard>
        </div>
      </section>

      <DemiurgeEventDetail :steward-id="stewardId" :event="selectedEvent" :agent-labels="agentLabels" @close="selectedEvent = null" />

      <DemiurgeDialog :open="editingBudget" title="Budgets" :subtitle="`What ${steward.name} may spend, and how large its team may grow.`" @close="editingBudget = false">
        <div class="dmx-budget-form">
          <div class="dmx-field"><label for="bf-token">Model budget ($)</label><input id="bf-token" v-model.number="budgetDraft.tokenBudgetUsd" type="number" min="0.01" step="1" class="dmx-input dmx-num" /></div>
          <div class="dmx-field"><label for="bf-money">Money it may spend ($)</label><input id="bf-money" v-model.number="budgetDraft.moneyBudgetUsd" type="number" min="0" step="1" class="dmx-input dmx-num" /></div>
          <div class="dmx-field"><label for="bf-auto">At a time, by itself ($)</label><input id="bf-auto" v-model.number="budgetDraft.moneyAutonomousThresholdUsd" type="number" min="0" step="0.5" class="dmx-input dmx-num" /></div>
          <div class="dmx-field"><label for="bf-cap">Agent cap</label><input id="bf-cap" v-model.number="budgetDraft.subAgentCap" type="number" min="1" step="1" class="dmx-input dmx-num" /></div>
        </div>
        <!-- Lowering the cap under the live roster retires agents the moment you save, so the cost is stated before the click. -->
        <p v-if="capReduction > 0" class="dmx-note bf-warn" data-tone="need">
          {{ capReduction }} {{ capReduction === 1 ? 'agent' : 'agents' }} will be retired immediately and {{ capReduction === 1 ? 'its desktop' : 'their desktops' }} destroyed. The Commander picks the least disruptive ones and is handed everything they were working on, so no work is lost.
        </p>
        <p v-if="budgetError" class="dmx-note" data-tone="fault">{{ budgetError }}</p>
        <p v-if="retiredSummary" class="dmx-note bf-retired" data-tone="work">{{ retiredSummary }}</p>
        <p v-if="steward.status === 'BudgetPaused'" class="dmx-note">Raising the model budget above what it has spent starts it again.</p>
        <template #foot>
          <button class="dmx-btn dmx-btn--ghost" @click="editingBudget = false">{{ retiredSummary ? 'Close' : 'Cancel' }}</button>
          <button class="dmx-btn" :class="capReduction > 0 ? 'dmx-btn--danger' : 'dmx-btn--primary'" :disabled="budgetSaving" @click="saveBudgets">{{ budgetSaving ? 'Saving…' : capReduction > 0 ? `Save and retire ${capReduction}` : 'Save budgets' }}</button>
        </template>
      </DemiurgeDialog>
    </div>

    <div v-else class="dmx-empty" role="status" style="padding: 80px 16px"><DemiurgeIcon name="refresh" class="dmx-spin" /><b>{{ loadingStage }}</b></div>
  </DemiurgeShell>
</template>

<script setup lang="ts">
import { ref, computed, defineAsyncComponent, h, onMounted, onBeforeUnmount, nextTick, watch, type Component } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { RequestGETFromKliveAPI, RequestPOSTFromKliveAPI } from '~/scripts/APIInterface';
import { useEventStream } from '~/composables/useEventStream';
import { useAccess } from '~/composables/useAccess';
import { dmxPost, dmxZoom, useDmxReturn, useDmxToasts } from '~/composables/useDemiurgeConsole';
import { useDmxMenu, type DmxMenuItem } from '~/composables/useDemiurgeMenu';
import { useDemiurgeStory } from '~/composables/useDemiurgeStory';
import { ageWords, budgetPct, isUnlimited, observableSeries, plainNote, dmUsd, stewardState, type DmCommand } from '~/scripts/demiurgeConsole';
import { doneCount, galleryOrder, hasPicture, type StoryStone } from '~/scripts/demiurgeMap';
import DemiurgeShell from '~/components/Demiurge/Shell.vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgeFace from '~/components/Demiurge/Face.vue';
import DemiurgeMadeGallery from '~/components/Demiurge/MadeGallery.vue';
import DemiurgeRoad from '~/components/Demiurge/Road.vue';
import DemiurgeDialog from '~/components/Demiurge/Dialog.vue';
import DemiurgeSpark from '~/components/Demiurge/Spark.vue';
import DemiurgeCard from '~/components/Demiurge/Card.vue';
import DemiurgeOverviewTab from '~/components/Demiurge/OverviewTab.vue';
import DemiurgeTimeline from '~/components/Demiurge/Timeline.vue';
import DemiurgeConversationPanel from '~/components/Demiurge/ConversationPanel.vue';
import DemiurgeComputersPanel from '~/components/Demiurge/ComputersPanel.vue';
import DemiurgeAgentsPanel from '~/components/Demiurge/AgentsPanel.vue';
import DemiurgeCouncilsPanel from '~/components/Demiurge/CouncilsPanel.vue';
import DemiurgeGrandPlanPanel from '~/components/Demiurge/GrandPlanPanel.vue';
import DemiurgeStepsPanel from '~/components/Demiurge/StepsPanel.vue';
import DemiurgeHooksPanel from '~/components/Demiurge/HooksPanel.vue';
import DemiurgeSettingsPanel from '~/components/Demiurge/SettingsPanel.vue';
import DemiurgeEventDetail from '~/components/Demiurge/EventDetail.vue';
import DemiurgeFilesPanel from '~/components/Demiurge/FilesPanel.vue';
import DemiurgeHistoryExport from '~/components/Demiurge/HistoryExport.vue';

definePageMeta({ layout: 'navbar' });

// Analytics and Results bring Chart.js with them, which no other tab needs: they are fetched when the page has
// loaded and the browser is idle, so the first click on them does not wait either.
const chartTabs: Record<string, () => Promise<{ default: Component }>> = {
  analytics: () => import('~/components/Demiurge/AnalyticsDashboard.vue'),
  observables: () => import('~/components/Demiurge/ObservablesPanel.vue'),
};
const chartTab = (loader: () => Promise<{ default: Component }>) => defineAsyncComponent({
  loader, suspensible: false,
  loadingComponent: () => h('p', { class: 'dmx-note', role: 'status' }, 'Loading…'),
  // Chromium remembers a failed import until the page is reloaded; ?tab= brings him back to this tab.
  errorComponent: () => h('p', { class: 'dmx-note', 'data-tone': 'fault', role: 'alert' }, ['This tab could not be loaded. ',
    h('button', { type: 'button', class: 'dmx-btn dmx-btn--ghost dmx-btn--xs', onClick: () => window.location.reload() }, 'Reload the page')]),
});
const DemiurgeAnalyticsDashboard = chartTab(chartTabs.analytics), DemiurgeObservablesPanel = chartTab(chartTabs.observables);
function fetchChartTabs() {
  const fetchThem = () => { if (!left) for (const load of Object.values(chartTabs)) load().catch(() => { /* the tab says so when it opens */ }); };
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(fetchThem, { timeout: 4000 });
  else setTimeout(fetchThem, 1500);
}
let left = false;

const route = useRoute();
const router = useRouter();
const stewardId = String(route.params.stewardId);
const access = useAccess();
const { toast } = useDmxToasts();
const can = computed(() => ({ manage: access.can('demiurge.lifecycle.manage'), message: access.can('demiurge.agents.message') }));

const tabs = [
  { id: 'overview', label: 'Overview', icon: 'layers' },
  { id: 'conversation', label: 'Chat', icon: 'message' },
  { id: 'timeline', label: 'Timeline', icon: 'timeline' },
  { id: 'plan', label: 'Plan', icon: 'plan' },
  { id: 'agents', label: 'Agents', icon: 'users' },
  { id: 'computers', label: 'Computers', icon: 'monitor' },
  { id: 'files', label: 'Files', icon: 'folder' },
  { id: 'observables', label: 'Results', icon: 'gauge' },
  { id: 'analytics', label: 'Analytics', icon: 'chart' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];
// Older links name tabs that were folded into others.
const TAB_ALIASES: Record<string, string> = { desktops: 'computers', results: 'observables', councils: 'plan', hooks: 'settings', chat: 'conversation' };
function normalTab(value: unknown) {
  const raw = String(value ?? '');
  const id = TAB_ALIASES[raw] ?? raw;
  return tabs.some(t => t.id === id) ? id : 'overview';
}
const tab = ref(normalTab(route.query.tab));
function setTab(id: string) {
  tab.value = normalTab(id);
  router.replace({ query: { ...route.query, tab: tab.value === 'overview' ? undefined : tab.value } });
}
watch(() => route.query.tab, value => { tab.value = normalTab(value); });
const currentTabLabel = computed(() => tabs.find(t => t.id === tab.value)?.label ?? '');

const steward = ref<any>(null);
const digest = ref<any>({});
const ledger = ref<any>({ tokenSpendUsd: 0, moneySpendUsd: 0 });
const events = ref<any[]>([]);
const agents = ref<any[]>([]);
const observables = ref<any[]>([]);
const councils = ref<any[]>([]);
const grandPlan = ref<any>({ current: null, versions: [] });
const activity = ref<Record<string, any>>({});
const loadError = ref('');
const loadingStage = ref('Connecting to Omnipotent…');
const detailsLoading = ref('');
const selectedEvent = ref<any>(null);
const goalOpen = ref(false);
const now = ref(Date.now());
let poll: ReturnType<typeof setInterval> | null = null;
let clock: ReturnType<typeof setInterval> | null = null;
let stewardRetry: ReturnType<typeof setTimeout> | null = null;

const pendingGates = computed(() =>
  Math.max(0, events.value.filter(e => e.type === 'approval-requested').length -
  events.value.filter(e => e.type === 'approval-resolved').length));
/** Awake by the roster or seen working in the live feed: either one alone lags the other. */
const awake = computed(() => new Set<string>([...agents.value.filter(a => a.awake).map(a => a.agentID), ...Object.keys(activity.value)]));
const liveCount = computed(() => awake.value.size);
const roster = computed(() => agents.value.map(a => ({ id: a.agentID as string, name: agentLabels.value[a.agentID] || 'Agent', live: awake.value.has(a.agentID) })).sort((a, b) => Number(b.live) - Number(a.live)).slice(0, 6));
const state = computed(() => stewardState({ status: steward.value?.status ?? 'Paused', halted: !!steward.value?.haltedFromStatus, workingAgents: liveCount.value, executionDisposition: '' }));
const statusLabel = computed(() => {
  const s = steward.value?.status;
  if (s === 'Paused' && steward.value?.haltedFromStatus) return 'Halted';
  return ({ BudgetPaused: 'Out of budget', Archived: 'Shelved' } as Record<string, string>)[s] ?? s ?? '';
});
const tokenPct = computed(() => steward.value ? budgetPct(ledger.value.tokenSpendUsd || 0, steward.value.tokenBudgetUsd) : null);
const moneyPct = computed(() => steward.value?.moneyBudgetUsd > 0 ? Math.min(100, 100 * (ledger.value.moneySpendUsd || 0) / steward.value.moneyBudgetUsd) : null);
useHead({ title: computed(() => steward.value?.name ? `${steward.value.name} · Demiurge` : 'Steward · Demiurge') });

// ── its story: the cover picture and the dated milestones, when the server has one ──
const { story } = useDemiurgeStory(ref(stewardId), events);
const cover = computed(() => galleryOrder(story.value?.made ?? []).find(hasPicture) ?? null);
const stones = computed<StoryStone[]>(() => story.value?.milestones.length ? story.value.milestones
  : (grandPlan.value?.current?.content?.milestones ?? []).map((m: any) => ({ title: m.title, status: m.status || 'Pending' })));
/** One mark per place on the team: working, resting or free. */
const seats = computed(() => {
  const cap = Math.max(agents.value.length, Math.min(40, Number(steward.value?.subAgentCap) || 0));
  return Array.from({ length: cap }, (_, i) => i < liveCount.value ? 'working' : i < agents.value.length ? 'resting' : 'free');
});

const agentLabels = computed(() => {
  const m: Record<string, string> = {};
  for (const a of agents.value) m[a.agentID] = a.role;
  return m;
});

function onEvents(all: any[]) { events.value = all; }
function selectEvent(ev: any) { selectedEvent.value = ev; }

// The rail and header need to know who is mid-turn, cheaply: one socket for the whole page.
// What is on the page was just loaded, so only new events matter to it.
const activityStream = useEventStream({
  stewardId,
  latest: true,
  onEvent: (e: any) => scheduleRefresh(readsFor(e)),
  onActivity: (a: any) => { activity.value = { ...activity.value, [a.agentID]: a }; },
  onActivityEnded: (id: string) => { const next = { ...activity.value }; delete next[id]; activity.value = next; },
  onResync: first => { if (first) loadActivity(); else scheduleRefresh(); },
});

function retryStewardSoon(delay = 1000) {
  if (stewardRetry) clearTimeout(stewardRetry);
  stewardRetry = setTimeout(() => { stewardRetry = null; refresh(); }, delay);
}
async function loadSteward(): Promise<boolean> {
  try {
    if (!steward.value) loadingStage.value = 'Loading the Steward record…';
    const res = await RequestGETFromKliveAPI(`/demiurge/get?stewardID=${stewardId}`, false, false);
    const routeMissing = res.status === 404 && (await res.clone().text()).includes('Route not found');
    let startingStage = '';
    if (res.status >= 500) {
      try {
        const body = await res.clone().json();
        if (body?.ready === false && body?.failed === true) {
          loadError.value = `${body?.stage || 'Demiurge startup failed'}${body?.error ? `: ${body.error}` : ''}`;
          return false;
        }
        if (body?.ready === false) startingStage = body?.stage ? `${body.stage}…` : 'Waiting for the Demiurge API to finish starting…';
      } catch { /* an unrelated 503 is handled as an ordinary load failure below */ }
    } else if (routeMissing) startingStage = 'Waiting for the Demiurge API to finish starting…';
    if (startingStage) {
      loadError.value = '';
      loadingStage.value = startingStage;
      retryStewardSoon(Number(res.headers.get('Retry-After') || 1) * 1000);
      return false;
    }
    if (!res.ok) {
      loadError.value = res.status === 404 ? 'This Steward does not exist or has been removed.' : `The Steward could not be loaded (HTTP ${res.status}).`;
      return false;
    }
    steward.value = await res.json();
    loadError.value = '';
    loadingStage.value = '';
    return true;
  } catch {
    loadingStage.value = 'Reconnecting to Omnipotent…';
    loadError.value = '';
    retryStewardSoon(1000);
    return false;
  }
}
/** False when asking again could bring what this did not. */
async function loadJson(path: string, target: { value: any }): Promise<boolean> {
  try {
    const r = await RequestGETFromKliveAPI(path, false, false);
    if (r.ok) target.value = await r.json();
    return r.ok || r.status === 403;
  } catch { return false; /* transient */ }
}
const loadDigest = () => loadJson(`/demiurge/digest?stewardID=${stewardId}`, digest);
const loadLedger = () => loadJson(`/demiurge/ledger?stewardID=${stewardId}`, ledger);
const loadAgents = () => loadJson(`/demiurge/agents?stewardID=${stewardId}`, agents);
const loadObservables = () => loadJson(`/demiurge/observables?stewardID=${stewardId}&history=120`, observables);
const loadCouncils = () => loadJson(`/demiurge/councils?stewardID=${stewardId}`, councils);
const loadGrandPlan = () => loadJson(`/demiurge/grandplan?stewardID=${stewardId}`, grandPlan);
async function loadActivity(): Promise<boolean> {
  const list = ref<any>(null), done = await loadJson(`/demiurge/activity?stewardID=${stewardId}`, list);
  if (Array.isArray(list.value)) activity.value = Object.fromEntries(list.value.map((a: any) => [a.agentID, a]));
  return done;
}

const topObservables = computed(() =>
  [...observables.value].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()).slice(0, 6));

// ── lifecycle actions ──
const actionBusy = ref(false);
const actionError = ref('');
async function runAction(kind: 'pause' | 'resume' | 'archive' | 'unarchive') {
  if (actionBusy.value) return;
  actionBusy.value = true;
  actionError.value = '';
  const r = await dmxPost(`/demiurge/${kind}`, { stewardID: stewardId });
  actionBusy.value = false;
  if (!r.ok) { actionError.value = r.error; return; }
  const done = { pause: 'Paused', resume: 'Resumed', archive: 'Shelved', unarchive: 'Unshelved' }[kind];
  toast(r.pending ? `${done.replace(/ed$/, 'ing')}: still settling, this page updates when it lands.` : `${done}.`, r.pending ? 'need' : 'work');
  await loadSteward();
}

// ── budget editing ──
const editingBudget = ref(false);
const budgetSaving = ref(false);
const budgetError = ref('');
const budgetDraft = ref({ tokenBudgetUsd: 0, moneyBudgetUsd: 0, moneyAutonomousThresholdUsd: 0, subAgentCap: 1 });
const retiredSummary = ref('');
// How many agents a save at the drafted cap would retire. The backend chooses WHICH; this only states the count.
const capReduction = computed(() => {
  if (!editingBudget.value) return 0;
  const drafted = Number(budgetDraft.value.subAgentCap);
  if (!(drafted >= 1)) return 0;
  return Math.max(0, agents.value.length - drafted);
});
function toggleBudgetEdit() {
  budgetError.value = '';
  retiredSummary.value = '';
  if (!editingBudget.value && steward.value) {
    budgetDraft.value = {
      tokenBudgetUsd: Number(steward.value.tokenBudgetUsd) || 0,
      moneyBudgetUsd: Number(steward.value.moneyBudgetUsd) || 0,
      moneyAutonomousThresholdUsd: Number(steward.value.moneyAutonomousThresholdUsd) || 0,
      subAgentCap: Number(steward.value.subAgentCap) || 1,
    };
  }
  editingBudget.value = !editingBudget.value;
}
function openBudget() {
  if (!can.value.manage) setTab('analytics');
  else if (!editingBudget.value) toggleBudgetEdit();
}
async function saveBudgets() {
  const d = budgetDraft.value;
  if (!(d.tokenBudgetUsd > 0)) { budgetError.value = 'Model budget must be greater than 0.'; return; }
  if (d.moneyBudgetUsd < 0 || d.moneyAutonomousThresholdUsd < 0) { budgetError.value = 'Money values cannot be negative.'; return; }
  if (!(d.subAgentCap >= 1)) { budgetError.value = 'Agent cap must be at least 1.'; return; }
  budgetSaving.value = true;
  budgetError.value = '';
  try {
    const res = await RequestPOSTFromKliveAPI('/demiurge/budget/update', JSON.stringify({ stewardID: stewardId, ...d }), false, true);
    if (!res.ok) { budgetError.value = `Save failed (HTTP ${res.status}).`; return; }
    const saved = await res.json();
    steward.value = saved;
    const retired: any[] = Array.isArray(saved.retiredAgents) ? saved.retiredAgents : [];
    if (retired.length) {
      const unowned = retired.reduce((n, h) => n + (h.activeMilestoneIDs?.length || 0), 0);
      retiredSummary.value = `Retired ${retired.map(h => h.role).join(', ')}. `
        + (unowned ? `${unowned} milestone${unowned === 1 ? '' : 's'} now unowned; ` : '')
        + 'their work is preserved and the Commander has been told.';
      await loadAgents();
    } else {
      retiredSummary.value = '';
      editingBudget.value = false;
      toast('Budgets saved.', 'work');
    }
  } catch (e: any) {
    budgetError.value = e?.message ? `Save failed: ${e.message}` : 'Save failed.';
  } finally {
    budgetSaving.value = false;
  }
}

// ── rename ──
const renaming = ref(false);
const renameValue = ref('');
const renameSaving = ref(false);
const renameInput = ref<HTMLInputElement | null>(null);
function startRename() {
  renameValue.value = steward.value?.name ?? '';
  renaming.value = true;
  nextTick(() => renameInput.value?.focus());
}
async function commitRename() {
  const name = renameValue.value.trim();
  if (!name || name === steward.value?.name) { renaming.value = false; return; }
  renameSaving.value = true;
  const r = await dmxPost('/demiurge/rename', { stewardID: stewardId, name });
  renameSaving.value = false;
  if (!r.ok) { actionError.value = r.error; return; }
  if (r.body) steward.value = r.body;
  renaming.value = false;
}

// ── right-click: everything he can do to this Steward from anywhere on its page ──
const { openMenu, openPageMenu, copyText } = useDmxMenu();
function pageMenu(e: MouseEvent) {
  const p = steward.value, busy = actionBusy.value, items: DmxMenuItem[] = [
    { label: 'Open its story', icon: 'target', to: `/demiurge?steward=${stewardId}` },
    { label: 'Open in a new tab', icon: 'external', run: () => window.open(route.fullPath, '_blank', 'noopener') },
  ];
  if (can.value.message && p.status !== 'Archived') items.push({ label: 'Message', icon: 'message', run: () => setTab('conversation') });
  if (can.value.manage) {
    items.push({ label: 'Change its budgets', icon: 'coins', gap: true, run: openBudget }, { label: 'Rename', icon: 'edit', run: startRename });
    if (p.status === 'Active' || p.status === 'Planning') items.push({ label: 'Pause', icon: 'pause', gap: true, disabled: busy, run: () => runAction('pause') });
    else if (['Paused', 'BudgetPaused', 'Blocked'].includes(p.status)) items.push({ label: p.status === 'Blocked' ? 'Unblock' : 'Resume', icon: 'play', tone: 'go', gap: true, disabled: busy, run: () => runAction('resume') });
    items.push(p.status === 'Archived' ? { label: 'Take off the shelf', icon: 'unarchive', gap: true, disabled: busy, run: () => runAction('unarchive') } : { label: 'Shelve', icon: 'archive', disabled: busy, run: () => runAction('archive') });
  }
  items.push({ label: 'Refresh now', icon: 'refresh', gap: true, run: refresh });
  openPageMenu(e, p.name || 'Untitled', items);
}

type Read = () => Promise<boolean>;
/** What nearly any event can change. The Steward's own record is read with every refresh. */
const EVERY_EVENT: Read[] = [loadDigest, loadLedger, loadAgents];
const EVERYTHING: Read[] = [...EVERY_EVENT, loadObservables, loadCouncils, loadGrandPlan, loadActivity];
let asked = false;
async function read(reads: Read[]) {
  const firstLoad = !steward.value;
  // None of the others needs the record, so the page's first attempt asks for all of it at once. While the server is
  // still starting that attempt gets nothing, and the ones after it ask for the record alone until it is there.
  const early = !asked;
  asked = true;
  const record = loadSteward(), others = early ? Promise.all(EVERYTHING.map(load => load())) : null;
  const loaded = await record;
  if (!loaded && !steward.value) return;
  if (firstLoad) detailsLoading.value = 'Loading budget, plan, agents and live measurements…';
  const got = await others;
  await Promise.all((firstLoad ? EVERYTHING : reads).filter((_, i) => !got?.[i]).map(load => load()));
  detailsLoading.value = '';
  if (firstLoad) fetchChartTabs();
}
function refresh() { return read(EVERYTHING); }

// Live push refreshes the page on any Steward event (debounced) instead of a tight poll.
const TURN_ENDS = new Set(['wake-completed', 'wake-failed', 'wake-cancelled', 'wake-deferred']);
/** What an event can have changed. Who is working comes over the socket itself (and is read when a turn ends, should
 *  that have been lost), and the 30 s poll reads everything. */
function readsFor(e: any): Read[] {
  const type = String(e?.type ?? ''), reads = [...EVERY_EVENT];
  // A council that failed or was cut short has no event of its own: its turn or its tool call ends.
  const turnEnds = TURN_ENDS.has(type);
  if (turnEnds || type === 'observable-changed') reads.push(loadObservables);
  if (turnEnds) reads.push(loadActivity);
  if (turnEnds || type.startsWith('council-') || (type === 'tool-result' && e.toolName === 'convene_council')) reads.push(loadCouncils);
  // An agent that leaves gives back its milestones.
  if (turnEnds || type === 'status' || /^(grand-plan-|approval-|agent-retired|agent-handover)/.test(type)) reads.push(loadGrandPlan);
  return reads;
}
let refreshTimer: ReturnType<typeof setTimeout> | null = null;
const due = new Set<Read>();
/** Something was not read because nobody was looking. */
let missed = false;
function scheduleRefresh(reads = EVERYTHING) {
  if (document.hidden) { missed = true; return; }
  for (const load of reads) due.add(load);
  if (refreshTimer) return;
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    const now = [...due];
    due.clear();
    if (document.hidden) missed = true; else read(now);
  }, 1000);
}
useDmxReturn(() => { if (missed) { missed = false; refresh(); } });

const paletteCommands = computed<DmCommand[]>(() => {
  const list: DmCommand[] = tabs.map((t, i) => ({ id: `tab:${t.id}`, title: `${t.label}`, group: 'Go to' as const, icon: t.icon, hint: `tab ${(i + 1) % 10}`, keywords: `${steward.value?.name ?? ''} section`, run: () => setTab(t.id) }));
  const p = steward.value;
  if (p && can.value.manage) {
    if (p.status === 'Active' || p.status === 'Planning') list.unshift({ id: 'pause', title: `Pause ${p.name}`, group: 'Actions', icon: 'pause', keywords: 'stop halt', run: () => runAction('pause') });
    else if (['Paused', 'BudgetPaused', 'Blocked'].includes(p.status)) list.unshift({ id: 'resume', title: `${p.status === 'Blocked' ? 'Unblock' : 'Resume'} ${p.name}`, group: 'Actions', icon: 'play', keywords: 'start continue', run: () => runAction('resume') });
    list.push({ id: 'budget', title: 'Edit budgets', group: 'Actions', icon: 'coins', keywords: 'money cap agents', run: openBudget });
    list.push({ id: 'rename', title: 'Rename Steward', group: 'Actions', icon: 'edit', run: startRename });
  }
  return list;
});

function onKey(e: KeyboardEvent) {
  const target = e.target as HTMLElement | null;
  if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (document.querySelector('.dmx-layer.dmx-dialog, .dmx-layer.dmx-palette, .dmx-layer.dmx-sheet, .ot-drawer')) return;
  if (/^[0-9]$/.test(e.key)) {
    const index = e.key === '0' ? 9 : Number(e.key) - 1;
    if (tabs[index]) { e.preventDefault(); setTab(tabs[index].id); }
  }
}

// The chat ends at the bottom of the window, so its message box is always on screen.
// A wide window has room for more than the messages.
const wide = ref(false);
const wideWatch = import.meta.client ? window.matchMedia('(min-width: 1800px)') : null;
const setWide = () => { wide.value = !!wideWatch?.matches; };
onMounted(() => { setWide(); wideWatch?.addEventListener('change', setWide); });
onBeforeUnmount(() => wideWatch?.removeEventListener('change', setWide));

const headBox = ref<HTMLElement>(), chatBox = ref<HTMLElement>(), chatHeight = ref(600);
let headWatch: ResizeObserver | null = null;
function fitChat() {
  if (tab.value !== 'conversation' || !chatBox.value) return;
  chatHeight.value = Math.max(440, (window.innerHeight - (chatBox.value.getBoundingClientRect().top + window.scrollY)) / dmxZoom() - 24);
}
watch(tab, () => nextTick(fitChat));
watch(headBox, el => {
  headWatch?.disconnect();
  if (!el) return;
  headWatch = new ResizeObserver(fitChat);
  headWatch.observe(el);
  nextTick(fitChat);
});

onMounted(() => {
  window.addEventListener('resize', fitChat);
  chartTabs[tab.value]?.().catch(() => { /* the tab says so */ }); // the tab he opened the page on does not wait for the record
  refresh();
  activityStream.connect();
  // Safety net only; never while the tab is hidden.
  poll = setInterval(() => { if (document.hidden) missed = true; else refresh(); }, 30000);
  clock = setInterval(() => { now.value = Date.now(); }, 30000);
  window.addEventListener('keydown', onKey);
});
onBeforeUnmount(() => {
  left = true;
  if (poll) clearInterval(poll);
  if (clock) clearInterval(clock);
  if (refreshTimer) clearTimeout(refreshTimer);
  if (stewardRetry) clearTimeout(stewardRetry);
  activityStream.disconnect();
  window.removeEventListener('keydown', onKey);
  window.removeEventListener('resize', fitChat);
  headWatch?.disconnect();
});
</script>

<style scoped>
.pw-chat { overflow: hidden; }
</style>
