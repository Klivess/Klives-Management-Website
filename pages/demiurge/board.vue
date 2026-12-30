<template>
  <DemiurgeShell :working="working > 0" :commands="paletteCommands" @contextmenu="data && fleetMenu($event)">
    <header class="dmap-head" :data-tone="verdict.tone">
      <div class="dmap-head__text" data-testid="fleet-verdict"><h1>{{ verdict.headline }}</h1><p>{{ verdict.sub }}</p></div>
      <div class="dmap-head__actions">
        <div class="dmap-range" role="group" aria-label="Time range">
          <button v-for="r in RANGES" :key="r" :aria-pressed="range === r" @click="range = r">{{ r }}</button>
        </div>
        <template v-if="cacheHalt?.engaged && can.fleet">
          <button class="dmx-btn dmx-btn--go" :disabled="busy" @click="clearCacheHalt(true)"><DemiurgeIcon name="play" />Clear halt &amp; resume</button>
          <button class="dmx-btn" :disabled="busy" title="Open the latch but leave every Steward halted, so nothing restarts while you check the cause" @click="clearCacheHalt(false)">Clear latch only</button>
        </template>
        <template v-else-if="can.fleet && live.length">
          <button v-if="haltedCount" class="dmx-btn dmx-btn--go" :disabled="busy" data-testid="fleet-unhalt" @click="confirm = 'unhalt'"><DemiurgeIcon name="play" />Unhalt all <span class="dmx-num">{{ haltedCount }}</span></button>
          <button v-if="haltable" class="dmx-btn dmx-btn--stop" :disabled="busy" data-testid="fleet-halt" @click="confirm = 'halt'"><DemiurgeIcon name="pause" />Halt all</button>
        </template>
        <button v-if="can.message && live.length" class="dmx-btn" :disabled="busy" @click="openBroadcast"><DemiurgeIcon name="broadcast" />Message all</button>
        <button v-if="can.fleet" class="dmx-iconbtn" title="Defaults every new Steward starts with" aria-label="Steward defaults" @click="defaultsOpen = true"><DemiurgeIcon name="settings" /></button>
      </div>
    </header>

    <div v-if="loading" class="dmx-banner" role="status"><DemiurgeIcon name="refresh" class="dmx-spin" /><div class="dmx-banner__body"><b>{{ loadingMessage }}</b>The list opens as soon as this step finishes.</div></div>
    <div v-else-if="error" class="dmx-banner" data-tone="need" role="status">
      <DemiurgeIcon name="alert" />
      <div class="dmx-banner__body"><b>{{ data ? 'Showing the last good list' : 'The list is unavailable' }}</b>{{ error }}<template v-if="data"> · from {{ new Date(data.liveAt).toLocaleTimeString() }}</template></div>
      <div class="dmx-banner__actions"><button class="dmx-btn dmx-btn--sm" @click="refresh">Retry</button></div>
    </div>
    <div v-if="data?.degraded && data.warnings?.length" class="dmx-banner" role="status"><DemiurgeIcon name="alert" /><div class="dmx-banner__body"><b>Some of this is incomplete</b>{{ data.warnings.join(' · ') }}</div></div>

    <template v-if="data">
      <section v-if="live.length" aria-label="Fleet summary"><DemiurgeFigures class="dfig--fleet" :items="fleetFigures(data)" label="Fleet figures" /></section>

      <section v-if="needs.length" id="dmx-needs" aria-label="Needs you">
        <h2 class="dmx-h2">{{ needs.length }} waiting on you</h2>
        <div class="dmx-needs">
          <DemiurgeNeedCard v-for="n in needs" :key="n.key" :need="n" :now="now" :busy="busy" :can-resolve="can.gates" :can-control="can.manage" @resolve="resolveGate" @resume="id => act('resume', id)" @contextmenu="stewardMenu($event, n.stewardID)" />
        </div>
      </section>

      <section aria-label="Every Steward">
        <div class="dmx-board__tools">
          <div class="dmx-seg" role="group" aria-label="Show">
            <button v-for="f in DM_FILTERS" :key="f.id" class="dmx-seg__opt" :aria-pressed="filter === f.id" @click="filter = f.id">{{ f.label }} <span class="dmx-seg__count">{{ counts[f.id] }}</span></button>
          </div>
          <span class="dmx-grow"></span>
          <label class="dmx-find"><DemiurgeIcon name="search" /><input ref="searchInput" v-model="search" type="search" placeholder="Find a Steward…" aria-label="Find a Steward" /></label>
          <select v-model="sort" class="dmx-select" aria-label="Sort Stewards">
            <option value="attention">What needs me first</option>
            <option value="activity">Most recent activity</option>
            <option value="spend">Highest spend</option>
            <option value="name">Name</option>
          </select>
        </div>

        <div v-if="shown.length" class="dmx-fleet__head">
          <span class="dmx-fleet__who"><label v-if="canPick" class="dmx-pick"><input type="checkbox" :checked="allPicked" :indeterminate.prop="!allPicked && shownPicked > 0" aria-label="Select every Steward shown" @change="pickShown(!allPicked)" /></label><span aria-hidden="true">Steward</span></span>
          <span aria-hidden="true">Doing now</span><span aria-hidden="true">Plan</span><span aria-hidden="true">Main result</span><span aria-hidden="true">Agent turns</span><span aria-hidden="true">Spent</span>
        </div>
        <ul v-if="shown.length" class="dmx-fleet" aria-label="Steward list" data-testid="steward-board">
          <DemiurgeFleetRow
            v-for="p in shown"
            :key="p.stewardID"
            :p="p"
            :now="now"
            :active="activeID === p.stewardID"
            :busy="busy"
            :can-manage="can.manage"
            :pickable="canPick"
            :picked="picked.has(p.stewardID)"
            @contextmenu="stewardMenu($event, p.stewardID)"
            @pick="pick"
            @peek="peek"
            @go="go"
            @pause="id => act('pause', id)"
            @resume="id => act('resume', id)"
            @unshelve="id => act('unarchive', id)"
          />
        </ul>
        <div v-if="pickedStewards.length" class="dmx-pickbar" role="region" aria-label="Selected Stewards">
          <b role="status">{{ pickedStewards.length }} selected<span v-if="pickedStewards.length > shownPicked" class="dmx-dim">, {{ pickedStewards.length - shownPicked }} not shown here</span></b>
          <button v-if="!allPicked" class="dmx-btn dmx-btn--ghost dmx-btn--sm" @click="pickShown(true)">Select all {{ shown.length }}</button>
          <span class="dmx-grow"></span>
          <button class="dmx-btn dmx-btn--ghost dmx-btn--sm" @click="picked = new Set()">Clear</button>
          <button class="dmx-btn dmx-btn--primary dmx-btn--sm" @click="openSettings"><DemiurgeIcon name="settings" />Change settings</button>
        </div>
        <div v-if="!shown.length" class="dmx-empty">
          <DemiurgeIcon :name="search ? 'search' : 'rocket'" />
          <b>{{ search ? 'No Steward matches' : filter === 'shelved' ? 'Nothing on the shelf' : filter === 'all' ? 'No Stewards yet' : 'Nothing here right now' }}</b>
          <span v-if="!search && filter === 'all'">A Steward is a team of agents that works on one goal for as long as it takes.</span>
          <NuxtLink v-if="!search && filter === 'all'" to="/demiurge/new" class="dmx-btn dmx-btn--primary dmx-btn--sm"><DemiurgeIcon name="plus" />New Steward</NuxtLink>
        </div>
      </section>
    </template>

    <DemiurgeStewardSheet
      :p="sheetSteward"
      :now="now"
      :range-key="data?.range.key ?? '24h'"
      :busy="busy"
      :can-manage="can.manage"
      :can-pin="can.plan"
      @close="sheetID = ''"
      @pause="id => act('pause', id)"
      @resume="id => act('resume', id)"
      @pin="savePin"
    />

    <DemiurgeBulkSettings :stewards="settingsOf" @close="settingsOf = []" />
    <DemiurgeFleetDialogs :fleet="ops" />
  </DemiurgeShell>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useDemiurgeOverview } from '~/composables/useDemiurgeOverview';
import { useDemiurgeFleet } from '~/composables/useDemiurgeFleet';
import { dmxPost, useDmxToasts } from '~/composables/useDemiurgeConsole';
import {
  DM_FILTERS, filterCounts, matchesFilter, matchesSearch, sortStewards,
  type DmCommand, type DmFilter, type DmSort,
} from '~/scripts/demiurgeConsole';
import { fleetFigures } from '~/scripts/demiurgeMap';
import DemiurgeShell from '~/components/Demiurge/Shell.vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgeFigures from '~/components/Demiurge/Figures.vue';
import DemiurgeNeedCard from '~/components/Demiurge/NeedCard.vue';
import DemiurgeFleetRow from '~/components/Demiurge/FleetRow.vue';
import DemiurgeStewardSheet from '~/components/Demiurge/StewardSheet.vue';
import DemiurgeBulkSettings from '~/components/Demiurge/BulkSettings.vue';
import DemiurgeFleetDialogs from '~/components/Demiurge/FleetDialogs.vue';

definePageMeta({ layout: 'navbar' });
useHead({ title: 'Demiurge · List' });

const RANGES = ['1h', '24h', '7d'] as const;
const router = useRouter();
const { toast } = useDmxToasts();

const { range, data, loading, loadingMessage, error, now, refresh } = useDemiurgeOverview();
const ops = useDemiurgeFleet(data, now, refresh);
const { can, live, working, haltedCount, haltable, cacheHalt, needs, verdict, busy, confirm, defaultsOpen, act, clearCacheHalt, openBroadcast, resolveGate, stewardMenu, fleetMenu } = ops;

// ── board ──
// A link may open one filter (the map's shelf link does).
const wanted = useRoute().query.show;
const filter = ref<DmFilter>(DM_FILTERS.find(f => f.id === wanted)?.id ?? 'all');
const search = ref('');
const sort = ref<DmSort>('attention');
const searchInput = ref<HTMLInputElement | null>(null);
const counts = computed(() => filterCounts(data.value?.stewards ?? []));
// The order is fixed when the sort or filter changes, not on every live refresh, so rows never jump under the cursor.
const order = ref<string[]>([]);
function resetOrder() { order.value = sortStewards(data.value?.stewards ?? [], sort.value).map(p => p.stewardID); }
watch([sort, filter], resetOrder);
watch(data, value => {
  if (!value) return;
  if (!order.value.length) { resetOrder(); return; }
  const ids = new Set(value.stewards.map(p => p.stewardID));
  const kept = order.value.filter(id => ids.has(id));
  for (const p of sortStewards(value.stewards, sort.value)) if (!kept.includes(p.stewardID)) kept.push(p.stewardID);
  order.value = kept;
});
const shown = computed(() => {
  const pos = new Map(order.value.map((id, i) => [id, i]));
  return (data.value?.stewards ?? [])
    .filter(p => matchesFilter(p, filter.value) && matchesSearch(p, search.value))
    .sort((a, b) => (pos.get(a.stewardID) ?? 1e9) - (pos.get(b.stewardID) ?? 1e9));
});

// ── picking several, to change their settings together ──
const canPick = computed(() => can.value.manage && can.value.details);
const picked = ref(new Set<string>());
const lastPicked = ref('');
const pickedStewards = computed(() => (data.value?.stewards ?? []).filter(p => picked.value.has(p.stewardID)));
const shownPicked = computed(() => shown.value.filter(p => picked.value.has(p.stewardID)).length);
const allPicked = computed(() => shown.value.length > 0 && shownPicked.value === shown.value.length);
function pick(id: string, range: boolean) {
  const next = new Set(picked.value), on = !next.has(id);
  const ids = shown.value.map(p => p.stewardID), from = ids.indexOf(lastPicked.value), to = ids.indexOf(id);
  for (const one of range && from >= 0 ? ids.slice(Math.min(from, to), Math.max(from, to) + 1) : [id]) on ? next.add(one) : next.delete(one);
  picked.value = next;
  lastPicked.value = id;
}
function pickShown(on: boolean) {
  const next = new Set(picked.value);
  for (const p of shown.value) on ? next.add(p.stewardID) : next.delete(p.stewardID);
  picked.value = next;
}
/** Those whose settings are open, as they were when he opened them: the live list renews itself under the sheet. */
const settingsOf = ref<{ stewardID: string; name: string }[]>([]);
function openSettings() { settingsOf.value = pickedStewards.value.map(p => ({ stewardID: p.stewardID, name: p.name || 'Untitled' })); }

const activeID = ref('');
const sheetID = ref('');
const sheetSteward = computed(() => data.value?.stewards.find(p => p.stewardID === sheetID.value) ?? null);
function peek(id: string) { activeID.value = id; sheetID.value = id; }
function go(id: string) { router.push(`/demiurge/${id}`); }
function scrollToNeeds() { document.getElementById('dmx-needs')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

async function savePin(stewardID: string, observableID: string | null, direction: string) {
  if (busy.value) return;
  busy.value = true;
  const r = await dmxPost('/demiurge/result-pin', { stewardID, observableID, direction });
  busy.value = false;
  if (!r.ok) { toast(r.error, 'fault', 6000); return; }
  toast(observableID ? 'Main result pinned.' : 'The Commander picks the main result again.', 'work');
  await refresh();
}

// ── palette + keyboard ──
const paletteCommands = computed<DmCommand[]>(() => [
  ...ops.commands.value,
  ...(needs.value.length ? [{ id: 'needs', title: `Review what needs you (${needs.value.length})`, group: 'Actions' as const, icon: 'inbox', keywords: 'approvals blocked attention', run: scrollToNeeds }] : []),
]);

function onKey(e: KeyboardEvent) {
  const target = e.target as HTMLElement | null;
  const typing = !!target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
  if (e.key === 'Escape' && sheetID.value) { sheetID.value = ''; return; }
  if (e.key === 'Escape' && picked.value.size && !document.querySelector('.dmx-layer:not(.dmx-toasts)') && (!typing || (target as HTMLInputElement).type === 'checkbox')) { picked.value = new Set(); return; }
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (document.querySelector('.dmx-layer.dmx-dialog, .dmx-layer.dmx-palette, .dmx-layer.dmx-sheet')) return;
  if (e.key === '/') { e.preventDefault(); searchInput.value?.focus(); return; }
  if (e.key === 'r' || e.key === 'R') { refresh(); return; }
  const ids = shown.value.map(p => p.stewardID);
  if (!ids.length) return;
  if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'ArrowUp' || e.key === 'k') {
    e.preventDefault();
    const at = ids.indexOf(activeID.value);
    const next = e.key === 'ArrowDown' || e.key === 'j' ? Math.min(ids.length - 1, at + 1) : Math.max(0, at < 0 ? 0 : at - 1);
    activeID.value = ids[next];
    document.querySelector<HTMLElement>(`.dmx-row[data-steward-id="${ids[next]}"]`)?.focus();
  }
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>
