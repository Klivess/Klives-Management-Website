<template>
  <div class="dmx-ob">
    <div v-if="!observables.length" class="dmx-empty">
      <DemiurgeIcon name="gauge" /><b>No results yet</b>
      <span>The agents put numbers here as they work: balances, followers, items sold.</span>
    </div>

    <!-- Each result is its number and its trend. The one you open spreads across the row below it. -->
    <template v-for="o in observables" :key="o.observableID">
      <button type="button" class="dmx-ob__tile" :aria-pressed="selectedId === o.observableID" :data-stale="isStale(o) || undefined" :title="o.description || undefined"
        @click="select(o.observableID)" @contextmenu="openMenu($event, o.name, valueMenu(o))">
        <span class="dmx-ob__name">{{ o.name }}</span>
        <template v-if="o.type === 'Numeric'">
          <b class="dmx-ob__value dmx-truncate">{{ o.displayValue }}</b>
          <span class="dmx-ob__trend"><DemiurgeSpark v-if="observableSeries(o).length > 1" :values="observableSeries(o)" :w="300" :h="46" :label="`${o.name} over time`" /></span>
        </template>
        <b v-else class="dmx-ob__text">{{ o.textValue || 'Nothing yet' }}</b>
        <span class="dmx-ob__sub">
          <span v-if="changeOf(o)" class="dmx-ob__delta dmx-num"><DemiurgeIcon :name="changeOf(o)! > 0 ? 'arrow-up' : 'arrow-down'" />{{ format(o, Math.abs(changeOf(o)!)) }}</span>
          <span v-if="o.validity === 'Invalid'" class="dmx-chip" data-tone="fault">failed its check</span>
          <span v-else-if="isStale(o)" :title="`It should change at least every ${staleWords(o)}`">not updated for {{ ageWords(o.observedAt || o.updatedAt, now) }}</span>
          <span v-else>{{ ago(o.updatedAt) }}</span>
        </span>
      </button>

      <section v-if="selectedId === o.observableID" class="dmx-ob__detail" :aria-label="`${o.name} in detail`">
        <header>
          <p><template v-if="o.description">{{ o.description }} </template><span class="dmx-dim">Updated {{ ago(o.updatedAt) }} by {{ who(o.updatedBy) }}.</span></p>
          <template v-if="!confirmDelete">
            <button class="dmx-btn dmx-btn--ghost dmx-btn--sm" @click="confirmDelete = true"><DemiurgeIcon name="trash" />Delete</button>
          </template>
          <template v-else>
            <span class="dmx-dim">Delete it and its history?</span>
            <button class="dmx-btn dmx-btn--danger dmx-btn--sm" :disabled="deleting" @click="del(o)">{{ deleting ? 'Deleting…' : 'Delete' }}</button>
            <button class="dmx-btn dmx-btn--ghost dmx-btn--sm" @click="confirmDelete = false">Keep</button>
          </template>
          <button class="dmx-iconbtn dmx-iconbtn--sm" title="Close" aria-label="Close the detail" @click="selectedId = null"><DemiurgeIcon name="x" /></button>
        </header>
        <p v-if="deleteError" class="dmx-note" data-tone="fault" role="alert">{{ deleteError }}</p>

        <div v-if="observableSeries(o).length > 1" class="dmx-ob__chart"><canvas ref="chartCanvas" role="img" :aria-label="`${o.name} over time`"></canvas></div>
        <p v-else-if="o.type === 'Numeric'" class="dmx-dim">One more reading and this becomes a chart.</p>

        <dl v-if="facts.length" class="dfig dmx-ob__facts">
          <div v-for="f in facts" :key="f.label"><dt>{{ f.label }}</dt><dd class="dfig__value">{{ f.value }}</dd></div>
        </dl>
        <button v-if="recentSamples.length" class="dmx-btn dmx-btn--ghost dmx-btn--sm dmx-ob__more" :aria-expanded="showSamples" @click="showSamples = !showSamples">
          <DemiurgeIcon :name="showSamples ? 'chevron-down' : 'chevron-right'" />{{ showSamples ? 'Hide the readings' : `Latest ${recentSamples.length === 1 ? 'reading' : `${recentSamples.length} readings`}` }}
        </button>
        <div v-if="showSamples && recentSamples.length" class="dmx-ob__samples">
          <table>
            <thead><tr><th>When</th><th>Value</th><th>By</th></tr></thead>
            <tbody>
              <tr v-for="(s, i) in recentSamples" :key="i">
                <td class="dmx-dim">{{ fmtTime(s.timestamp) }}</td>
                <td class="dmx-num">{{ o.type === 'Numeric' ? format(o, s.numericValue) : s.textValue }}</td>
                <td class="dmx-dim">{{ who(s.updatedBy) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Chart from 'chart.js/auto';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgeSpark from '~/components/Demiurge/Spark.vue';
import { dmxGet, dmxPost, dmxZoom } from '~/composables/useDemiurgeConsole';
import { useDmxMenu, type DmxMenuItem } from '~/composables/useDemiurgeMenu';
import { ageWords, observableSeries } from '~/scripts/demiurgeConsole';

const props = defineProps<{ stewardId: string; observables: any[] }>();
const emit = defineEmits<{ (e: 'changed'): void }>();
const { openMenu, copyText } = useDmxMenu();

const selectedId = ref<string | null>(null);
const selected = computed(() => props.observables.find(o => o.observableID === selectedId.value) ?? null);
const recentSamples = computed(() => [...(selected.value?.history ?? [])].reverse().slice(0, 40)); // newest first
const showSamples = ref(false);
const confirmDelete = ref(false);
const now = ref(Date.now());
let clock: ReturnType<typeof setInterval> | null = null;

function select(id: string) {
  selectedId.value = selectedId.value === id ? null : id;
  confirmDelete.value = showSamples.value = false;
  deleteError.value = '';
  if (selectedId.value) loadNames();
}
function valueMenu(o: any): DmxMenuItem[] {
  const open = selectedId.value === o.observableID, history = o.history ?? [], text = o.type === 'Numeric' ? o.displayValue : o.textValue;
  return [
    { label: open ? 'Close the chart' : o.type === 'Numeric' ? 'Open the chart' : 'Open the history', icon: open ? 'x' : 'chart', run: () => select(o.observableID) },
    { label: 'Copy the value', icon: 'copy', gap: true, disabled: !text, run: () => copyText(String(text)) },
    { label: 'Copy every reading', icon: 'copy', disabled: !history.length, run: () => copyText(['When\tValue', ...history.map((s: any) => `${s.timestamp}\t${s.numericValue ?? s.textValue ?? ''}`)].join('\n')) },
    { label: 'Delete', icon: 'trash', tone: 'stop', gap: true, run: () => { if (!open) select(o.observableID); confirmDelete.value = true; } },
  ];
}

// Readings name an agent by its id. The names are fetched once, when the first value is opened.
const names = ref<Record<string, string>>({});
async function loadNames() {
  if (Object.keys(names.value).length) return;
  const r = await dmxGet<any[]>(`/demiurge/agents?stewardID=${encodeURIComponent(props.stewardId)}`);
  if (r.ok && Array.isArray(r.body)) names.value = Object.fromEntries(r.body.map(a => [a.agentID, a.isCommander ? 'the Commander' : a.name || a.role || 'an agent']));
}
function who(by: string | null | undefined): string {
  return by === 'commander' ? 'the Commander' : /^klives$/i.test(by ?? '') ? 'you' : names.value[by ?? ''] ?? 'an agent';
}

/** The size of the last change; null when there is nothing to compare, or nothing moved. */
function changeOf(o: any): number | null {
  const series = observableSeries(o);
  return series.length < 2 ? null : series[series.length - 1] - series[series.length - 2] || null;
}
function format(o: any, value: number): string {
  const s = Number(value).toLocaleString('en-US', { maximumFractionDigits: Math.abs(value) >= 1000 ? 0 : 2 });
  return o.format === 'Currency' ? (value < 0 ? `-$${s.slice(1)}` : `$${s}`) : o.format === 'Percent' ? `${s}%` : s;
}
const facts = computed(() => {
  const o = selected.value, series = observableSeries(o);
  if (series.length < 3) return [];
  return [
    { label: 'First', value: format(o, series[0]) }, { label: 'Lowest', value: format(o, Math.min(...series)) }, { label: 'Highest', value: format(o, Math.max(...series)) },
    { label: 'Average', value: format(o, series.reduce((a, b) => a + b, 0) / series.length) }, { label: 'Now', value: format(o, series[series.length - 1]) },
  ];
});

// StaleAfter arrives as a .NET TimeSpan ("d.hh:mm:ss"); a value older than that is no longer being kept.
function staleMs(o: any): number | null {
  const m = /^(?:(\d+)\.)?(\d+):(\d+):(\d+)/.exec(String(o?.staleAfter ?? ''));
  if (!m) return null;
  return (((Number(m[1] || 0) * 24 + Number(m[2])) * 60 + Number(m[3])) * 60 + Number(m[4])) * 1000;
}
function isStale(o: any): boolean {
  const ms = staleMs(o);
  const at = Date.parse(o?.observedAt || o?.updatedAt || '');
  return ms != null && ms > 0 && !Number.isNaN(at) && now.value - at > ms;
}
function staleWords(o: any): string {
  const ms = staleMs(o) ?? 0;
  return ageWords(new Date(now.value - ms).toISOString(), now.value);
}
function ago(iso: string): string {
  const words = ageWords(iso, now.value);
  return words === 'moments' ? 'just now' : `${words} ago`;
}
function fmtTime(iso: string): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// ── delete ──
const deleting = ref(false);
const deleteError = ref('');
async function del(o: any) {
  if (deleting.value) return;
  deleting.value = true;
  deleteError.value = '';
  const r = await dmxPost('/demiurge/observables/delete', { stewardID: props.stewardId, name: o.name });
  deleting.value = false;
  if (!r.ok) { deleteError.value = r.error; return; }
  selectedId.value = null;
  confirmDelete.value = false;
  emit('changed');
}

// ── the full chart (chart.js, one series). The canvas sits in the list, so its ref is an array. ──
const chartCanvas = ref<HTMLCanvasElement[] | HTMLCanvasElement | null>(null);
let chart: Chart | null = null;
function destroyChart() { if (chart) { chart.destroy(); chart = null; } }
function renderChart() {
  destroyChart();
  const o = selected.value, canvas = Array.isArray(chartCanvas.value) ? chartCanvas.value[0] : chartCanvas.value;
  if (!o || !canvas) return;
  const hist = (o.history ?? []).filter((s: any) => typeof s.numericValue === 'number');
  if (hist.length < 2) return;
  const k = dmxZoom(), ticks = { color: '#7e8399', font: { size: 12 * k } };
  chart = new Chart(canvas, {
    type: 'line',
    data: {
      labels: hist.map((s: any) => fmtTime(s.timestamp)),
      datasets: [{
        label: o.name,
        data: hist.map((s: any) => s.numericValue),
        borderColor: '#a99dff',
        backgroundColor: 'rgba(143, 128, 255, 0.05)',
        borderWidth: 1.5 * k,
        fill: true,
        tension: 0.15,
        pointRadius: 0,
        pointHoverRadius: 4,
        pointHoverBackgroundColor: '#a99dff',
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false }, // one series: the value above names it
        tooltip: { backgroundColor: '#171923', borderColor: 'rgba(168, 176, 214, 0.18)', borderWidth: 1, titleColor: '#aeb3c6', bodyColor: '#eceef6', titleFont: { size: 12 * k }, bodyFont: { size: 12 * k }, padding: 8 * k, displayColors: false, callbacks: { label: c => format(o, Number(c.parsed.y)) } },
      },
      scales: {
        x: { ticks: { ...ticks, maxTicksLimit: 6, maxRotation: 0 }, grid: { display: false }, border: { display: false } },
        y: { ticks: { ...ticks, maxTicksLimit: 5, callback: v => format(o, Number(v)) }, grid: { color: 'rgba(168, 176, 214, 0.07)' }, border: { display: false } },
      },
    },
  });
}

// Re-render on a new selection, and when the selected value's data updates (live push).
watch([selectedId, () => selected.value?.updatedAt], () => nextTick(renderChart));
onMounted(() => { clock = setInterval(() => { now.value = Date.now(); }, 30000); });
onBeforeUnmount(() => { destroyChart(); if (clock) clearInterval(clock); });
</script>
