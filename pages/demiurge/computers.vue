<template>
  <DemiurgeShell :working="counts.running > 0" @contextmenu="openPageMenu($event, 'All computers', pageMenu)">
    <section class="dmx-verdict" :data-tone="verdict.tone" aria-label="Computers status" data-testid="computers-verdict">
      <div class="dmx-verdict__text">
        <h1 class="dmx-verdict__headline">{{ verdict.headline }}</h1>
        <p class="dmx-verdict__sub">{{ verdict.sub }}</p>
      </div>
      <div class="dmx-verdict__actions">
        <button class="dmx-btn" :aria-pressed="livePreviews" :title="livePreviews ? 'Back to one picture a minute' : 'Watch every running screen live'" @click="livePreviews = !livePreviews">
          <DemiurgeIcon :name="livePreviews ? 'pause' : 'play'" />{{ livePreviews ? 'Stop live screens' : 'Live screens' }}
        </button>
        <button class="dmx-iconbtn" :disabled="refreshing" title="Refresh now (R)" aria-label="Refresh now" @click="load"><DemiurgeIcon name="refresh" :class="{ 'dmx-spin': refreshing }" /></button>
      </div>
    </section>

    <DemiurgeHostTrouble :health="health" :now="now" :titled="false" @tried="load" />

    <section class="dfig dmpcs__figures" aria-label="Computer host summary">
      <div class="dfig__one" :title="health?.capacity?.turnMinutes ? `When every place is taken, agents wait their turn. While somebody waits, a turn lasts ${health.capacity.turnMinutes} minutes.` : 'When every place is taken, the computer unused for longest sleeps to make room.'">
        <div class="dmpcs__label">Running</div>
        <div class="dfig__value">{{ loading ? '…' : counts.running }}<small>of {{ slots ?? '?' }}</small></div>
        <div class="dfig__trend dmpcs__slots" role="img" :aria-label="`${counts.running} of ${slots ?? 'an unknown number of'} places in use`"><i v-for="n in Math.min(24, Math.max(slots ?? 0, counts.running))" :key="n" :data-on="n <= counts.running || undefined"></i></div>
        <div class="dfig__sub">{{ inLine ? `${countText(inLine, 'agent')} waiting` : full ? 'every place taken' : `up to ${health?.capacity?.desktopMemoryLimitGB ?? '?'} GB each` }}</div>
      </div>
      <div class="dfig__one">
        <div class="dmpcs__label">Asleep</div>
        <div class="dfig__value">{{ loading ? '…' : counts.asleep }}</div>
        <div class="dfig__trend dmpcs__slots"><i v-for="n in Math.min(24, counts.asleep)" :key="n"></i></div>
        <div class="dfig__sub">after {{ health?.capacity?.idleSuspendMinutes ?? '?' }} idle minutes</div>
      </div>
      <button class="dfig__one dmpcs__need" :data-asks="counts.problems || undefined" :aria-label="`${counts.problems} computers need attention: show them`" @click="filter = 'problems'">
        <span class="dmpcs__label">Need a look</span>
        <span class="dfig__value">{{ loading ? '…' : counts.problems }}</span>
        <span class="dfig__trend dmpcs__slots"><i v-for="n in Math.min(24, counts.problems)" :key="n" data-need></i></span>
        <span class="dfig__sub">{{ counts.problems ? 'show them' : 'all is well' }}</span>
      </button>
      <div v-if="sharing" class="dfig__one" data-testid="computers-sharing" title="The last seven days. Stopped mid-task: a computer went to sleep while its agent was still working on it and had not been told. It should stay at nought.">
        <div class="dmpcs__label">Stopped mid-task</div>
        <div class="dfig__value">{{ sharing.stopped }}<small>this week</small></div>
        <div class="dfig__trend"></div>
        <div class="dfig__sub">{{ sharing.waits ? `${sharing.waits} ${sharing.waits === 1 ? 'wait' : 'waits'} for a place${sharing.average ? `, ${sharing.average} each` : ''}` : 'nobody had to wait' }}</div>
      </div>
      <div class="dfig__one">
        <div class="dmpcs__label">Memory in use</div>
        <div class="dfig__value">{{ loading ? '…' : megabytes(memory.used) }}</div>
        <div class="dfig__trend"><span v-if="memory.limit" class="dfig__share"><i :data-low="memory.used / memory.limit > 0.9 || undefined" :style="{ width: `${Math.min(100, 100 * memory.used / memory.limit)}%` }"></i></span></div>
        <div class="dfig__sub">{{ memory.limit ? `of ${megabytes(memory.limit)}` : 'nothing running' }}</div>
      </div>
      <div class="dfig__one" title="How often a program was closed because its computer ran out of memory.">
        <div class="dmpcs__label">Ran out of memory</div>
        <div class="dfig__value">{{ loading ? '…' : counts.oom }}<small>{{ counts.oom === 1 ? 'time' : 'times' }}</small></div>
        <div class="dfig__trend"></div>
        <div class="dfig__sub">since they woke</div>
      </div>
      <div class="dfig__one" title="Computers with the small helper inside. The others still work, more slowly; Refresh helpers installs it.">
        <div class="dmpcs__label">Fast control</div>
        <div class="dfig__value">{{ loading ? '…' : counts.daemon }}<small>of {{ counts.running }}</small></div>
        <div class="dfig__trend"><span v-if="counts.running" class="dfig__share"><i :style="{ width: `${Math.min(100, 100 * counts.daemon / counts.running)}%` }"></i></span></div>
        <div class="dfig__sub">{{ health?.lastSupervisionUtc ? `checked ${ageWords(health.lastSupervisionUtc, now)} ago` : 'not checked yet' }}</div>
      </div>
    </section>

    <section class="dmpcs" aria-label="Computers">
      <div class="dmx-board__tools">
        <div class="dmx-seg" role="group" aria-label="Filter computers">
          <button v-for="f in filters" :key="f.key" type="button" class="dmx-seg__opt" :aria-pressed="filter === f.key" @click="filter = f.key">{{ f.label }} <span class="dmx-seg__count">{{ f.count }}</span></button>
        </div>
        <span class="dmx-grow"></span>
        <select v-model="stewardFilter" class="dmx-select" aria-label="Steward">
          <option value="">Every Steward</option>
          <option v-for="p in stewardOptions" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
      </div>

      <div v-if="loading" class="dmx-computers"><div v-for="n in 4" :key="n" class="dmx-skel dmpcs__skel"></div></div>
      <div v-else-if="!computers.length" class="dmx-empty"><DemiurgeIcon name="monitor" /><b>No computers yet</b>An agent gets one the first time it needs a screen, a browser or a terminal.</div>
      <div v-else-if="!visible.length" class="dmx-empty"><DemiurgeIcon name="search" /><b>Nothing matches</b></div>
      <div v-else class="dmx-computers">
        <DemiurgeComputerCard
          v-for="c in visible" :key="c.containerID"
          :computer="c" :label="labelFor(c)" :steward-name="stewardName(c.stewardID)"
          :show-live="livePreviews && !control" compact :host-down="!!trouble && !isAwake(c)" :busy="busy === c.containerID"
          @control="control = c" @inspect="inspecting = c" @resume="resume(c)" @repair="action => repair(c, action)"
        />
      </div>
    </section>

    <DemiurgeStartTimes />

    <Teleport to="body">
      <template v-if="control">
        <div class="dmx-layer dmx-scrim" @click="control = null"></div>
        <section class="dmx-layer dmx-dialog dmx-control" role="dialog" aria-modal="true" :aria-label="`Control ${labelFor(control)}`" @keydown.esc="control = null">
          <header class="dmx-sheet__head">
            <div class="dmx-sheet__titles"><div class="dmx-sheet__title">{{ labelFor(control) }}</div><div class="dmx-sheet__sub">{{ named ? `${stewardName(control.stewardID)}. ` : '' }}What you type and click goes straight to this computer.</div></div>
            <button class="dmx-iconbtn" aria-label="Close" @click="control = null"><DemiurgeIcon name="x" /></button>
          </header>
          <div class="dmx-control__body ot-os dmx-embed">
            <DemiurgeContainerRemoteDesktop :container-id="control.containerID" :label="labelFor(control)" />
          </div>
        </section>
      </template>
    </Teleport>

    <DemiurgeComputerDrawer ref="drawer" :open="!!inspecting" :container-id="inspecting?.containerID ?? null" :computer="inspected"
      :label="inspecting ? `${labelFor(inspecting)} · ${stewardName(inspecting.stewardID)}` : ''" :busy="!!busy"
      @close="inspecting = null" @control="control = inspecting; inspecting = null" @repair="action => inspecting && repair(inspecting, action)" />
  </DemiurgeShell>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import DemiurgeShell from '~/components/Demiurge/Shell.vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgeComputerCard, { computerName, isAwake, isBroken, megabytes } from '~/components/Demiurge/ComputerCard.vue';
import DemiurgeComputerDrawer from '~/components/Demiurge/ComputerDrawer.vue';
import DemiurgeStartTimes from '~/components/Demiurge/StartTimes.vue';
import DemiurgeContainerRemoteDesktop from '~/components/Demiurge/ContainerRemoteDesktop.vue';
import DemiurgeHostTrouble from '~/components/Demiurge/HostTrouble.vue';
import { dmGet, dmHostTrouble, dmPost, type DemiurgeComputer, type DemiurgeHostHealth } from '~/composables/useDemiurgeUi';
import { useDmxPoll, useDmxToasts } from '~/composables/useDemiurgeConsole';
import { useDmxMenu, type DmxMenuItem } from '~/composables/useDemiurgeMenu';
import { ageWords, countText, type DmTone } from '~/scripts/demiurgeConsole';

definePageMeta({ layout: 'navbar' });
useHead({ title: 'Computers · Demiurge' });

const { toast } = useDmxToasts();
const { openPageMenu } = useDmxMenu();
const computers = ref<DemiurgeComputer[]>([]);
const stewards = ref<{ stewardID: string; name: string }[]>([]);
/** The Stewards' names were asked for and answered. */
const named = ref(false);
const health = ref<DemiurgeHostHealth | null>(null);
const loading = ref(true);
const refreshing = ref(false);
const busy = ref('');
const control = ref<DemiurgeComputer | null>(null);
const inspecting = ref<DemiurgeComputer | null>(null);
const drawer = ref<{ reload: () => void } | null>(null);
// Off at first: a live screen makes the server read, compress and send it several times a second for as long
// as this page is open. Until then each card shows its last picture at once and a new one a minute.
const livePreviews = ref(false);
const filter = ref<'all' | 'running' | 'asleep' | 'problems'>('all');
const stewardFilter = ref('');
const now = ref(Date.now());

const trouble = computed(() => dmHostTrouble(health.value, now.value));
const broken = (c: DemiurgeComputer) => isBroken(c, !!trouble.value);

const counts = computed(() => ({
  running: computers.value.filter(isAwake).length,
  asleep: computers.value.filter(c => c.state === 'asleep').length,
  problems: computers.value.filter(broken).length,
  daemon: computers.value.filter(c => c.daemon && c.daemon.protocol >= 2).length,
  oom: computers.value.reduce((n, c) => n + (c.daemon?.memory?.oomKills ?? 0), 0),
}));
const memory = computed(() => computers.value.reduce((sum, c) => {
  const m = isAwake(c) ? c.daemon?.memory : null;
  return m?.usedMB != null && m.limitMB ? { used: sum.used + m.usedMB, limit: sum.limit + m.limitMB } : sum;
}, { used: 0, limit: 0 }));
const slots = computed(() => health.value?.capacity?.maxRunningDesktops ?? null);
const inLine = computed(() => health.value?.capacity?.line?.length ?? 0);
const sharing = computed(() => {
  const days = health.value?.capacity?.sharing;
  if (!days) return null;
  const sum = (pick: (d: typeof days[number]) => number) => days.reduce((n, d) => n + pick(d), 0);
  const waited = sum(d => d.waited), seconds = waited ? sum(d => d.waitedSeconds) / waited : 0;
  return { stopped: sum(d => d.stoppedMidWork), waits: waited + sum(d => d.waitedInVain), average: !seconds ? '' : seconds < 90 ? `${Math.round(seconds)} s` : `${Math.round(seconds / 60)} min` };
});
const full = computed(() => slots.value != null && counts.value.running >= slots.value);
const filters = computed(() => [
  { key: 'all' as const, label: 'All', count: computers.value.length },
  { key: 'running' as const, label: 'Running', count: counts.value.running },
  { key: 'asleep' as const, label: 'Asleep', count: counts.value.asleep },
  { key: 'problems' as const, label: 'Need a look', count: counts.value.problems },
]);
const stewardOptions = computed(() => [...new Set(computers.value.map(c => c.stewardID))]
  .map(id => ({ id, name: stewardName(id) })).sort((a, b) => a.name.localeCompare(b.name)));
// The ones that need a look come first, then those awake, then the sleepers.
const place = (c: DemiurgeComputer) => broken(c) ? 0 : c.state === 'asleep' ? 2 : 1;
const visible = computed(() => computers.value
  .filter(c => !stewardFilter.value || c.stewardID === stewardFilter.value)
  .filter(c => filter.value === 'all' ? true : filter.value === 'running' ? isAwake(c) : filter.value === 'asleep' ? c.state === 'asleep' : broken(c))
  .sort((a, b) => place(a) - place(b) || stewardName(a.stewardID).localeCompare(stewardName(b.stewardID)) || labelFor(a).localeCompare(labelFor(b))));
const inspected = computed(() => computers.value.find(c => c.containerID === inspecting.value?.containerID) ?? inspecting.value);

const verdict = computed<{ tone: DmTone; headline: string; sub: string }>(() => {
  if (loading.value) return { tone: 'rest', headline: 'Looking at the computers…', sub: '' };
  if (trouble.value) return {
    tone: trouble.value.tone, headline: trouble.value.headline,
    sub: counts.value.running ? 'Computers that still answer go on working. Nothing else stops.' : 'Agents that need a computer wait for it. Nothing else stops.',
  };
  const total = computers.value.length, { running, asleep, problems } = counts.value;
  if (!total) return { tone: 'rest', headline: 'No computers yet', sub: '' };
  const base = [running ? `${running} running` : '', asleep ? `${asleep} asleep` : ''].filter(Boolean).join(', ');
  if (problems) return { tone: 'need', headline: `${countText(problems, 'computer')} ${problems === 1 ? 'needs' : 'need'} attention`, sub: base };
  if (running) return { tone: 'work', headline: `${countText(running, 'computer')} running`, sub: asleep ? `${asleep} asleep` : '' };
  return { tone: 'rest', headline: total === 1 ? 'The one computer is asleep' : `All ${total} computers are asleep`, sub: 'Each wakes when its agent needs it.' };
});

const pageMenu = computed<DmxMenuItem[]>(() => [
  { label: livePreviews.value ? 'Stop live screens' : 'Live screens', icon: livePreviews.value ? 'pause' : 'play', run: () => { livePreviews.value = !livePreviews.value; } },
  { label: 'Refresh', icon: 'refresh', run: load },
  ...filters.value.map((f, i) => ({ label: f.key === 'all' ? 'Show all' : `Show only ${f.label.toLowerCase()}`, icon: f.key === filter.value ? 'check' : 'dot', gap: !i, run: () => { filter.value = f.key; } })),
]);

function stewardName(id: string) { return stewards.value.find(p => p.stewardID === id)?.name || (named.value ? 'Unnamed Steward' : '…'); }
function labelFor(c: DemiurgeComputer) { return computerName(c, rosters.value[c.stewardID]); }

// A worker is named by its role, which each Steward's roster knows. A roster is read again only when
// a computer turns up whose worker it does not list.
const rosters = ref<Record<string, { agentID: string; role?: string }[]>>({});
const asked = new Set<string>();
async function loadRosters() {
  const wanted = new Map<string, string[]>();
  for (const c of computers.value) {
    if (!c.agentID || c.agentID === 'shared' || c.agentID === 'commander') continue;
    if (asked.has(`${c.stewardID}/${c.agentID}`) || rosters.value[c.stewardID]?.some(a => a.agentID === c.agentID)) continue;
    wanted.set(c.stewardID, [...(wanted.get(c.stewardID) ?? []), c.agentID]);
  }
  await Promise.all([...wanted].map(async ([id, agents]) => {
    const roster = await dmGet<{ agentID: string; role?: string }[]>(`/demiurge/agents?stewardID=${encodeURIComponent(id)}`);
    if (!Array.isArray(roster)) return;
    agents.forEach(a => asked.add(`${id}/${a}`));
    rosters.value = { ...rosters.value, [id]: roster };
  }));
}

async function load() {
  refreshing.value = true;
  // Each part shows when it is there: the computers do not wait for the host's health or the Stewards' names.
  await Promise.all([
    dmGet<DemiurgeComputer[]>('/demiurge/computers/list').then(list => {
      if (Array.isArray(list)) { computers.value = list; loadRosters(); }
      loading.value = false;
    }),
    dmGet<DemiurgeHostHealth>('/demiurge/computers/health').then(host => { if (host) health.value = host; }),
    stewards.value.length ? null : dmGet<any[]>('/demiurge/list').then(list => {
      if (Array.isArray(list)) stewards.value = list.map((p: any) => ({ stewardID: p.stewardID, name: p.name }));
      named.value = true;
    }),
  ]);
  refreshing.value = false;
  now.value = Date.now();
}
useDmxPoll(load, 10_000);

async function resume(c: DemiurgeComputer) {
  busy.value = c.containerID;
  try {
    await dmPost(`/demiurge/computers/resume?stewardID=${encodeURIComponent(c.stewardID)}`, { stewardID: c.stewardID, containerID: c.containerID });
    toast(`${labelFor(c)} (${stewardName(c.stewardID)}) is awake again.`, 'work');
    await load();
  } catch (e: any) { toast(e?.message || 'The computer could not wake.', 'fault', 6000); }
  finally { busy.value = ''; }
}

async function repair(c: DemiurgeComputer, action: string) {
  busy.value = c.containerID;
  try {
    const result = await dmPost<{ outcome: string }>('/demiurge/computers/repair', { containerID: c.containerID, action });
    toast(`${labelFor(c)} (${stewardName(c.stewardID)}): ${result.outcome || 'done.'}`, 'work', 6000);
    await load();
    drawer.value?.reload();
  } catch (e: any) { toast(e?.message || 'The repair failed.', 'fault', 6000); }
  finally { busy.value = ''; }
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && !e.defaultPrevented) { control.value = null; return; }
  const target = e.target as HTMLElement | null;
  if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
  if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !control.value && !inspecting.value) load();
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>
