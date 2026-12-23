<template>
  <div class="cost-simulator dch" :aria-busy="loading" @contextmenu="pageMenu">
    <div class="dch-bar-top">
      <div class="dmap-range" role="group" aria-label="Simulated timeframe">
        <button v-for="option in rangeOptions" :key="option.key" type="button" :title="option.label" :aria-pressed="selectedRange === option.key" :disabled="loading" @click="selectRange(option.key)">{{ option.shortLabel }}</button>
      </div>
      <div class="dch-tools">
        <span v-if="snapshot" :title="snapshot.buildDurationMs ? `Read in ${snapshot.buildDurationMs} ms` : undefined">Updated {{ formatDateTime(snapshot.generatedAt) }}</span>
        <label class="dch-tick"><input v-model="includeArchived" type="checkbox" :disabled="loading" />Include shelved Stewards</label>
        <button type="button" class="dmx-btn dmx-btn--sm" :disabled="loading" @click="load(true)"><DemiurgeIcon name="refresh" />{{ loading ? 'Refreshing' : 'Refresh' }}</button>
      </div>
    </div>
    <form v-if="selectedRange === 'custom'" class="dch-dates" aria-label="Chosen dates" @submit.prevent="load()">
      <label class="dmx-field" :title="localTimezone"><span class="dmx-field__label">From</span><input v-model="customFrom" class="dmx-input" type="datetime-local" required :disabled="loading" /></label>
      <label class="dmx-field" :title="localTimezone"><span class="dmx-field__label">To</span><input v-model="customTo" class="dmx-input" type="datetime-local" required :disabled="loading" /></label>
      <button type="submit" class="dmx-btn" :disabled="loading">Apply range</button>
    </form>
    <p v-if="rangeError" class="dch-fault" role="alert">{{ rangeError }}</p>

    <div v-if="loading && !snapshot" class="dch-state" role="status">
      <span class="dch-wait" aria-hidden="true"></span><p>Reading what every Steward used</p>
    </div>
    <div v-else-if="error && !snapshot" class="dch-state" role="alert">
      <p><b>The usage could not be loaded</b>{{ error }}</p>
      <button type="button" class="dmx-btn" @click="load()">Try again</button>
    </div>

    <template v-else-if="snapshot">
      <p v-if="error" class="dch-fault" role="alert">{{ error }} The last figures are still shown.</p>

      <section aria-label="Simulated total" data-testid="cost-total">
        <dl class="dch-cost">
          <div class="dch-cost__big"><dt>{{ pricesSet ? 'At your prices' : 'What it really cost' }}</dt><dd>{{ pricesSet ? money(totals.cost) : money(fleet.actualCostUsd) }}</dd></div>
          <div class="dch-cost__side">
            <div v-if="pricesSet" title="From the Demiurge ledger: what these calls were really charged"><dt>What it really cost</dt><dd>{{ money(fleet.actualCostUsd) }}</dd></div>
            <div v-if="pricesSet && hasBookedCost"><dt>Difference</dt><dd :data-good="totals.cost > fleet.actualCostUsd ? 'no' : 'yes'">{{ signedMoney(totals.cost - fleet.actualCostUsd) }}<small>{{ deltaDetail }}</small></dd></div>
            <div :title="`${count(fleet.requests)} calls to models`"><dt>Tokens</dt><dd>{{ tokens(fleet.totalTokens) }}<small>{{ snapshot.range.label.toLowerCase() }}</small></dd></div>
          </div>
        </dl>
        <p v-if="!pricesSet" class="dch-note" style="margin-top: 14px">Type a price below to see what the same work would have cost.</p>
      </section>

      <section aria-labelledby="cost-breakdown-heading">
        <header class="dch-head">
          <h3 id="cost-breakdown-heading">Each Steward</h3>
          <span v-if="pricesSet" class="dch-key" :style="{ '--key': DCH.main }">at your prices</span><span class="dch-key" style="--key: #cdd1e2">really cost</span>
        </header>
        <p v-if="!rows.length" class="dch-none">Nothing was used in this time. Try a longer one, or include shelved Stewards.</p>
        <ul v-else class="dch-who">
          <li v-for="row in more ? rows : rows.slice(0, SHOWN)" :key="row.stewardID" data-testid="cost-row" @contextmenu="stewardMenu($event, row)">
            <NuxtLink :to="`/demiurge/${row.stewardID}`" class="dch-who__row" :title="`${count(row.requests)} calls, ${tokens(row.totalTokens)} tokens, ${sharePct(row).toFixed(1)}% of the total`">
              <DemiurgeFace :name="row.name || 'Untitled'" :size="26" />
              <span class="dch-who__name">{{ row.name || 'Untitled' }}</span>
              <span class="dch-twin"><i v-if="pricesSet" :style="{ width: `${barPct(row.cost)}%`, background: DCH.main }"></i><i :style="{ width: `${barPct(row.actualCostUsd)}%`, background: '#cdd1e2' }"></i></span>
              <b>{{ money(pricesSet ? row.cost : row.actualCostUsd) }}</b><small>{{ pricesSet ? `was ${money(row.actualCostUsd)}` : `${tokens(row.totalTokens)} tokens` }}</small>
            </NuxtLink>
          </li>
          <li v-if="rows.length > SHOWN"><button type="button" class="dch-more" :aria-expanded="more" @click="more = !more">{{ more ? 'Show fewer' : `${rows.length - SHOWN} more` }}</button></li>
        </ul>
      </section>
    </template>

    <form aria-label="Simulated prices" @submit.prevent="load()">
      <header class="dch-head"><h3 title="Prices are worked out in your browser, so a change shows at once. Nothing is charged.">Your prices</h3><span>dollars for a million tokens</span></header>
      <div class="dch-prices">
        <label v-for="p in priceFields" :key="p.key" :title="p.title">{{ p.label }}
          <input v-model="p.model.value" class="dmx-input" type="number" min="0" step="0.01" inputmode="decimal" :placeholder="p.placeholder" :aria-label="`${p.label}, dollars for a million tokens`" />
          <span v-if="snapshot" class="dch-foot">{{ p.used }}</span>
        </label>
      </div>
    </form>

    <div v-if="snapshot && rows.length">
      <button type="button" class="dch-fold" :aria-expanded="showAll" @click="showAll = !showAll">All the figures<DemiurgeIcon name="chevron-down" /></button>
      <div v-if="showAll" class="dch-all">
        <div class="dch-scroll">
          <table class="dch-table">
            <caption>What each Steward and each of its agents used and cost</caption>
            <thead><tr>
              <th scope="col">Steward</th><th scope="col" class="num" title="Calls to models">Calls</th><th scope="col" class="num" title="Input tokens the provider read fresh">Read fresh</th><th scope="col" class="num" title="Cache-read tokens">Reused</th><th scope="col" class="num" title="Output tokens">Written</th>
              <th scope="col" class="num">At your prices</th><th scope="col" class="num">Share</th><th scope="col" class="num">Really cost</th>
            </tr></thead>
            <tbody v-for="row in rows" :key="row.stewardID">
              <tr @contextmenu="stewardMenu($event, row)">
                <th scope="row">
                  <button type="button" class="dch-open" :aria-expanded="expanded.has(row.stewardID)" :aria-label="`${expanded.has(row.stewardID) ? 'Hide' : 'Show'} agents for ${row.name}`" @click="toggle(row.stewardID)">
                    <DemiurgeIcon name="chevron-right" />{{ row.name || 'Untitled' }}
                  </button>
                </th>
                <td class="num">{{ count(row.requests) }}</td><td class="num">{{ tokens(row.inputTokens) }}</td><td class="num">{{ tokens(row.cacheReadTokens) }}</td><td class="num">{{ tokens(row.outputTokens) }}</td>
                <td class="num">{{ pricesSet ? money(row.cost) : '—' }}</td><td class="num">{{ sharePct(row).toFixed(1) }}%</td><td class="num">{{ money(row.actualCostUsd) }}</td>
              </tr>
              <template v-if="expanded.has(row.stewardID)">
                <tr v-for="agent in row.agents" :key="agent.agentID" class="dch-sub">
                  <th scope="row">{{ agent.label || (agent.isCommander ? 'Commander' : 'An agent') }}<small v-if="agent.isCommander && !/commander/i.test(agent.label)">commander</small><small v-else-if="!agent.isCommander && !agent.onRoster">no longer on the team</small></th>
                  <td class="num">{{ count(agent.requests) }}</td><td class="num">{{ tokens(agent.inputTokens) }}</td><td class="num">{{ tokens(agent.cacheReadTokens) }}</td><td class="num">{{ tokens(agent.outputTokens) }}</td>
                  <td class="num">{{ pricesSet ? money(agent.cost) : '—' }}</td><td class="num">{{ row.cost > 0 ? (100 * agent.cost / row.cost).toFixed(1) + '%' : '—' }}</td><td class="num">{{ money(agent.actualCostUsd) }}</td>
                </tr>
              </template>
            </tbody>
            <tfoot><tr>
              <th scope="row">All Stewards</th><td class="num">{{ count(fleet.requests) }}</td><td class="num">{{ tokens(fleet.inputTokens) }}</td><td class="num">{{ tokens(fleet.cacheReadTokens) }}</td><td class="num">{{ tokens(fleet.outputTokens) }}</td>
              <td class="num">{{ pricesSet ? money(totals.cost) : '—' }}</td><td class="num">100%</td><td class="num">{{ money(fleet.actualCostUsd) }}</td>
            </tr></tfoot>
          </table>
        </div>
        <section v-if="snapshot.models.length" aria-label="Models used">
          <header class="dch-head"><h3 title="One set of prices is applied to all of them here">Models used</h3><span>{{ snapshot.models.length }}</span></header>
          <dl class="dch-facts"><div v-for="m in snapshot.models" :key="m.key" :title="m.key"><dt>{{ m.key.split('/').pop() }}</dt><dd>{{ share(m.totalTokens) }}</dd><dd>{{ tokens(m.totalTokens) }} tokens, {{ count(m.requests) }} calls</dd></div></dl>
        </section>
        <p class="dch-note">{{ [
          snapshot.note,
          fleet.unmeasuredCacheRequests ? `${count(fleet.unmeasuredCacheRequests)} calls with ${tokens(fleet.unmeasuredCachePromptTokens)} tokens did not say what was reused, so all of it is priced as read fresh.` : '',
          snapshot.silentStewards ? `${snapshot.silentStewards} ${snapshot.silentStewards === 1 ? 'Steward' : 'Stewards'} used nothing in this time.` : '',
        ].filter(Boolean).join(' ') }}</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { DCH } from './ExecutionTrends.vue';
import DemiurgeFace from './Face.vue';
import DemiurgeIcon from './Icon.vue';
import { useDmxMenu } from '~/composables/useDemiurgeMenu';
import { RequestGETFromKliveAPI } from '~/scripts/APIInterface';

type RangeKey = '1h' | '6h' | '24h' | '7d' | '30d' | '90d' | '365d' | 'all' | 'custom';

interface Buckets {
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  totalTokens: number;
  requests: number;
  actualCostUsd: number;
  unmeasuredCachePromptTokens: number;
  unmeasuredCacheRequests: number;
}

interface AgentBuckets extends Buckets {
  agentID: string;
  label: string;
  role: string;
  onRoster: boolean;
  isCommander: boolean;
}

interface StewardBuckets extends Buckets {
  stewardID: string;
  name: string;
  status: string;
  agents: AgentBuckets[];
}

interface Snapshot {
  generatedAt: string;
  buildDurationMs: number;
  range: { key: string; label: string; fromUtc: string; toUtc: string };
  totals: Buckets;
  stewards: StewardBuckets[];
  models: Array<{ key: string; totalTokens: number; requests: number }>;
  silentStewards: number;
  note: string;
}

const rangeOptions: Array<{ key: RangeKey; label: string; shortLabel: string }> = [
  { key: '24h', label: 'Last 24 hours', shortLabel: '24h' },
  { key: '7d', label: 'Last 7 days', shortLabel: '7d' },
  { key: '30d', label: 'Last 30 days', shortLabel: '30d' },
  { key: '90d', label: 'Last 90 days', shortLabel: '90d' },
  { key: '365d', label: 'Last year', shortLabel: '1y' },
  { key: 'all', label: 'All time', shortLabel: 'All' },
  { key: 'custom', label: 'Custom range', shortLabel: 'Custom' },
];

const PRICE_STORAGE_KEY = 'demiurge-cost-simulator-prices';
const inputPrice = ref('0');
const outputPrice = ref('0');
const cacheReadPrice = ref('0');
const cacheWritePrice = ref('');

const selectedRange = ref<RangeKey>('30d');
const localTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
function localInputValue(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
const customFrom = ref(localInputValue(new Date(Date.now() - 7 * 86_400_000)));
const customTo = ref(localInputValue(new Date()));
const includeArchived = ref(true);

const snapshot = ref<Snapshot | null>(null);
const loading = ref(false);
const error = ref('');
const rangeError = ref('');
const expanded = ref(new Set<string>());
/** The full table, folded away until asked for; and the Stewards past the first ones. */
const showAll = ref(false);
const more = ref(false);
const SHOWN = 10;
let requestGeneration = 0;
let requestController: AbortController | null = null;

// Prices are a per-viewer convenience, not shared state: a blocked or cleared store must leave the
// simulator working with its zero defaults rather than throwing on load.
onMounted(() => {
  try {
    const saved = JSON.parse(localStorage.getItem(PRICE_STORAGE_KEY) ?? 'null');
    if (saved && typeof saved === 'object') {
      inputPrice.value = String(saved.input ?? '0');
      outputPrice.value = String(saved.output ?? '0');
      cacheReadPrice.value = String(saved.cacheRead ?? '0');
      cacheWritePrice.value = saved.cacheWrite == null ? '' : String(saved.cacheWrite);
    }
  } catch { /* fall back to the defaults above */ }
  load();
});

watch([inputPrice, outputPrice, cacheReadPrice, cacheWritePrice], () => {
  try {
    localStorage.setItem(PRICE_STORAGE_KEY, JSON.stringify({
      input: inputPrice.value,
      output: outputPrice.value,
      cacheRead: cacheReadPrice.value,
      cacheWrite: cacheWritePrice.value,
    }));
  } catch { /* the simulator does not depend on the value surviving a reload */ }
});

watch(includeArchived, () => load());

/** A number field hands its value over as a number once it is typed in, and as '' when emptied. */
const price = (raw: string | number) => {
  const parsed = Number.parseFloat(String(raw));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};
const prices = computed(() => ({
  input: price(inputPrice.value),
  output: price(outputPrice.value),
  cacheRead: price(cacheReadPrice.value),
  // Blank means a cache write is just an input token, which is what it costs on providers that do
  // not surcharge one. Only pull those tokens into their own rate when a price is actually given.
  cacheWrite: String(cacheWritePrice.value ?? '').trim() === '' ? null : price(cacheWritePrice.value),
}));
const pricesSet = computed(() =>
  prices.value.input > 0 || prices.value.output > 0 || prices.value.cacheRead > 0);

function costOf(bucket: Buckets): number {
  const { input, output, cacheRead, cacheWrite } = prices.value;
  const writeTokens = cacheWrite == null ? 0 : Math.min(bucket.cacheWriteTokens, bucket.inputTokens);
  const plainInput = bucket.inputTokens - writeTokens;
  return (
    plainInput * input +
    writeTokens * (cacheWrite ?? input) +
    bucket.cacheReadTokens * cacheRead +
    bucket.outputTokens * output
  ) / 1_000_000;
}

const emptyBuckets: Buckets = {
  inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0,
  totalTokens: 0, requests: 0, actualCostUsd: 0,
  unmeasuredCachePromptTokens: 0, unmeasuredCacheRequests: 0,
};
const fleet = computed<Buckets>(() => snapshot.value?.totals ?? emptyBuckets);
const totals = computed(() => ({ cost: costOf(fleet.value) }));

const rows = computed(() =>
  (snapshot.value?.stewards ?? [])
    .map(steward => ({
      ...steward,
      cost: costOf(steward),
      agents: steward.agents
        .map(agent => ({ ...agent, cost: costOf(agent) }))
        .sort((a, b) => b.cost - a.cost || b.totalTokens - a.totalTokens),
    }))
    .sort((a, b) => b.cost - a.cost || (pricesSet.value ? 0 : b.actualCostUsd - a.actualCostUsd) || b.totalTokens - a.totalTokens));

const hasBookedCost = computed(() => Math.abs(fleet.value.actualCostUsd) > 0.000001);
const deltaDetail = computed(() => {
  const pct = 100 * (totals.value.cost - fleet.value.actualCostUsd) / Math.abs(fleet.value.actualCostUsd);
  return `${Math.abs(pct).toFixed(pct && Math.abs(pct) < 10 ? 1 : 0)}% ${pct >= 0 ? 'more' : 'less'}`;
});

/** Each price beside what was used of it, and what that comes to. */
const priceFields = computed(() => {
  const b = fleet.value, p = prices.value, sent = b.inputTokens + b.cacheReadTokens;
  const written = p.cacheWrite == null ? 0 : Math.min(b.cacheWriteTokens, b.inputTokens);
  const used = (n: number, rate: number) => `${tokens(n)}${pricesSet.value ? `, ${money(n * rate / 1_000_000)}` : ' tokens'}`;
  return [
    { key: 'input', label: 'Read fresh', model: inputPrice, placeholder: '3.00', used: used(b.inputTokens - written, p.input), title: 'Input tokens the provider had to read' },
    { key: 'read', label: 'Reused', model: cacheReadPrice, placeholder: '0.30', used: used(b.cacheReadTokens, p.cacheRead), title: `Cache-read tokens: ${sent > 0 ? (100 * b.cacheReadTokens / sent).toFixed(1) : '0'}% of everything sent` },
    { key: 'output', label: 'Written', model: outputPrice, placeholder: '15.00', used: used(b.outputTokens, p.output), title: 'Output tokens: what the models wrote' },
    { key: 'write', label: 'Saved for reuse', model: cacheWritePrice, placeholder: 'as fresh', used: p.cacheWrite == null ? `${tokens(b.cacheWriteTokens)}, counted as fresh` : used(written, p.cacheWrite), title: 'Cache-write tokens. Leave this empty when the provider asks no extra for them.' },
  ];
});

const longest = computed(() => Math.max(0, ...rows.value.map(r => Math.max(r.actualCostUsd, pricesSet.value ? r.cost : 0))));
const barPct = (value: number) => longest.value > 0 ? 100 * Math.max(0, value) / longest.value : 0;

const { openMenu, openPageMenu, copyText } = useDmxMenu();
function stewardMenu(e: MouseEvent, row: { stewardID: string; name: string; status: string; cost: number; actualCostUsd: number }) {
  const when = snapshot.value?.range.label.toLowerCase() ?? '';
  openMenu(e, row.name || 'Untitled', [
    ...(row.status === 'Archived' ? [] : [{ label: 'Open its story', icon: 'eye', to: `/demiurge?steward=${row.stewardID}` }]),
    { label: 'Open its workspace', icon: 'layers', to: `/demiurge/${row.stewardID}` },
    { label: 'Its analytics', icon: 'chart', to: `/demiurge/${row.stewardID}?tab=analytics` },
    { label: 'Copy figure', icon: 'copy', gap: true, run: () => copyText(`${row.name}: ${pricesSet.value ? `${money(row.cost)} at these prices, ` : ''}${money(row.actualCostUsd)} really, ${when}`) },
  ]);
}
function pageMenu(e: MouseEvent) {
  openPageMenu(e, 'Costs', [
    { label: 'Refresh now', icon: 'refresh', disabled: loading.value, run: () => load(true) },
    ...(snapshot.value ? [{ label: showAll.value ? 'Fold the figures away' : 'All the figures', icon: 'plan', run: () => { showAll.value = !showAll.value; } }] : []),
    ...rangeOptions.map((o, i) => ({ label: o.label, icon: selectedRange.value === o.key ? 'check' : 'clock', disabled: loading.value, gap: i === 0, run: () => selectRange(o.key) })),
  ]);
}
defineExpose({ pageMenu });

function sharePct(row: { cost: number; totalTokens: number }) {
  if (pricesSet.value && totals.value.cost > 0) return 100 * row.cost / totals.value.cost;
  if (fleet.value.totalTokens > 0) return 100 * row.totalTokens / fleet.value.totalTokens;
  return 0;
}
const share = (value: number) =>
  fleet.value.totalTokens > 0 ? (100 * value / fleet.value.totalTokens).toFixed(0) + '%' : '0%';

function toggle(stewardID: string) {
  const next = new Set(expanded.value);
  if (!next.delete(stewardID)) next.add(stewardID);
  expanded.value = next;
}

const count = (n: number) => (Number(n) || 0).toLocaleString();
function tokens(n: number) {
  const value = Number(n) || 0;
  if (Math.abs(value) >= 1_000_000_000) return (value / 1_000_000_000).toFixed(2) + 'B';
  if (Math.abs(value) >= 1_000_000) return (value / 1_000_000).toFixed(2) + 'M';
  if (Math.abs(value) >= 1_000) return (value / 1_000).toFixed(1) + 'K';
  return value.toLocaleString();
}
function money(n: number) {
  const value = Number(n) || 0;
  // Sub-cent agent rows are the normal case; rounding them all to $0.00 would hide the breakdown.
  const digits = value !== 0 && Math.abs(value) < 0.01 ? 4 : 2;
  return '$' + value.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
const signedMoney = (n: number) => (n > 0 ? '+' : n < 0 ? '-' : '') + money(Math.abs(n));
const formatDateTime = (iso: string) =>
  iso ? new Date(iso).toLocaleString('en-GB', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

function selectRange(key: RangeKey) {
  if (key === selectedRange.value || loading.value) return;
  selectedRange.value = key;
  rangeError.value = '';
  if (key !== 'custom') load();
}

async function load(forceRefresh = false) {
  rangeError.value = '';
  const query = new URLSearchParams({ range: selectedRange.value });
  if (!includeArchived.value) query.set('includeArchived', '0');
  if (selectedRange.value === 'custom') {
    const from = new Date(customFrom.value);
    const to = new Date(customTo.value);
    if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from >= to) {
      rangeError.value = 'Choose a valid start time before the end time.';
      return;
    }
    if (to.getTime() > Date.now() + 60_000) {
      rangeError.value = 'The end time cannot be in the future.';
      return;
    }
    query.set('from', from.toISOString());
    query.set('to', to.toISOString());
  }
  if (forceRefresh) query.set('fresh', '1');

  const generation = ++requestGeneration;
  requestController?.abort();
  const controller = new AbortController();
  requestController = controller;
  loading.value = true;
  error.value = '';
  try {
    let payload: Snapshot;
    const deadline = Date.now() + 6 * 60_000;
    for (;;) {
      const response = await RequestGETFromKliveAPI(
        `/demiurge/cost-simulator?${query}`,
        false,
        false,
        forceRefresh || query.has('after') ? { 'Cache-Control': 'no-cache' } : {},
        controller.signal,
      );
      if (generation !== requestGeneration) return;
      if (response.status === 202) {
        const pending = await response.json() as {
          pending?: boolean; after?: string; from?: string; to?: string;
        };
        if (!pending.pending || !pending.after || Date.now() >= deadline)
          throw new Error('The server is still reading this time. Try again shortly.');
        query.delete('fresh');
        query.set('after', pending.after);
        if (pending.from && pending.to) {
          query.set('from', pending.from);
          query.set('to', pending.to);
        }
        await new Promise(resolve => setTimeout(resolve, 1500));
        if (generation !== requestGeneration) return;
        continue;
      }
      if (!response.ok) {
        const detail = (await response.text().catch(() => '')).trim();
        throw new Error(detail || `Request failed with HTTP ${response.status}.`);
      }
      payload = await response.json() as Snapshot;
      break;
    }
    if (generation !== requestGeneration) return;
    payload.stewards = Array.isArray(payload.stewards) ? payload.stewards : [];
    payload.models = Array.isArray(payload.models) ? payload.models : [];
    for (const steward of payload.stewards)
      steward.agents = Array.isArray(steward.agents) ? steward.agents : [];
    snapshot.value = payload;
  } catch (cause: any) {
    if (generation !== requestGeneration) return;
    error.value = cause?.message ? String(cause.message) : 'The server did not send the figures.';
  } finally {
    if (generation === requestGeneration) {
      loading.value = false;
      if (requestController === controller) requestController = null;
    }
  }
}
</script>

<style lang="scss" src="~/assets/scss/demiurge-charts.scss"></style>
