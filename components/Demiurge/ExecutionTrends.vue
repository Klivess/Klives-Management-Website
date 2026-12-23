<template>
  <section class="dch-turns" aria-label="Agent turns">
    <p v-if="!execution" class="dch-note">This server does not say how turns went. How they ended is still shown.</p>
    <p v-else-if="!execution.outcomes && !total" class="dch-note">No agent finished a turn in this time.</p>
    <template v-if="total">
      <div class="dch-sec">
        <div>
          <header class="dch-head">
            <h3 title="A turn (a wake) is one stretch of work by one agent. Each bar counts the turns that ended in that time, UTC.">Agent turns</h3>
            <span>{{ total.toLocaleString('en-GB') }}</span>
            <div class="dmap-range" role="group" aria-label="Show agent turns as">
              <button type="button" :aria-pressed="mode === 'count'" @click="mode = 'count'">Number</button>
              <button type="button" :aria-pressed="mode === 'share'" @click="mode = 'share'">Share</button>
            </div>
          </header>
          <div class="dch-frame"><canvas ref="endedCanvas" role="img" aria-label="How agent turns ended over time"></canvas></div>
        </div>
        <ul class="dch-rows" aria-label="How agent turns ended">
          <li v-for="r in ended" :key="r.label" :title="r.title">
            <span class="dch-row__top"><i :style="{ background: r.color }"></i><span>{{ r.label }}</span><b>{{ r.count.toLocaleString('en-GB') }}</b><small>{{ Math.round(100 * r.count / total) }}%</small></span>
            <span class="dch-hair"><i :style="{ width: `${100 * r.count / total}%`, background: r.color }"></i></span>
          </li>
        </ul>
      </div>
      <div v-if="execution" class="dch-sec">
        <div>
          <header class="dch-head"><h4 title="Share of measured turns in each interval, UTC. A gap means nothing was measured.">Turns that moved work on</h4></header>
          <div class="dch-frame dch-frame--low"><canvas ref="ratesCanvas" role="img" aria-label="Turns that got going and turns that moved work on over time"></canvas></div>
        </div>
        <ul class="dch-rows" aria-label="How well turns went">
          <li v-for="r in quality" :key="r.label" :title="r.title">
            <span class="dch-row__top"><i v-if="r.color" :style="{ background: r.color }"></i><span>{{ r.label }}</span><b>{{ r.value }}</b></span>
          </li>
          <li v-for="[reason, count] in reasons" :key="reason" title="Why a turn was put off or cancelled">
            <span class="dch-row__top"><span>{{ humanize(reason) }}</span><small style="margin-left: auto">{{ count.toLocaleString('en-GB') }}</small></span>
          </li>
        </ul>
      </div>
    </template>
  </section>
</template>

<script lang="ts">
import Chart from 'chart.js/auto';
import { dmxZoom } from '~/composables/useDemiurgeConsole';

/** The chart colours of Analytics and Costs. Checked for colour blindness against the page background. */
export const DCH = { main: '#8f80ff', good: '#2f9e73', bad: '#d9596c', quiet: '#6b7189', faint: '#444a60', page: '#0b0c11' };
export interface DchLabels { full: string[]; short: string[] }
export interface DchSet { label: string; values: (number | null)[]; color: string; dashed?: boolean; fill?: boolean }

const SMALL = ['minute', '5minute', '15minute', 'hour'];
/** The words under a chart, and the longer ones its tooltip shows. The server cuts time in UTC. */
export function dchLabels(dates: string[], bucket = 'hour'): DchLabels {
  const at = dates.map(d => new Date(d)), last = at[at.length - 1];
  const small = SMALL.includes(bucket), sameDay = !!last && +last - +at[0] <= 36 * 3_600_000, long = !!last && +last - +at[0] > 300 * 86_400_000;
  const say = (d: Date, o: Intl.DateTimeFormatOptions) => (Number.isNaN(+d) ? '' : d.toLocaleString('en-GB', { timeZone: 'UTC', ...o }));
  return {
    full: at.map(d => small ? `${say(d, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} UTC`
      : bucket === 'month' ? say(d, { month: 'long', year: 'numeric' }) : `${bucket === 'week' ? 'Week of ' : ''}${say(d, { day: 'numeric', month: 'short', year: 'numeric' })}`),
    short: at.map(d => small && sameDay ? say(d, { hour: '2-digit', minute: '2-digit' })
      : bucket === 'month' || long ? say(d, { month: 'short', year: '2-digit' }) : say(d, { day: 'numeric', month: 'short' })),
  };
}

const crosshair = {
  id: 'dchCrosshair',
  beforeDatasetsDraw(chart: any) {
    const hit = chart.tooltip?.getActiveElements?.()[0];
    if (!hit) return;
    const { ctx, chartArea } = chart;
    ctx.save();
    ctx.strokeStyle = 'rgba(168, 176, 214, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(hit.element.x, chartArea.top);
    ctx.lineTo(hit.element.x, chartArea.bottom);
    ctx.stroke();
    ctx.restore();
  },
};

/** One chart: thin marks, one axis, a faint grid, and a line that follows the pointer. */
export function dchDraw(canvas: HTMLCanvasElement, o: {
  type: 'bar' | 'line'; labels: DchLabels; sets: DchSet[]; format: (v: number) => string; max?: number; whole?: boolean; note?: (i: number) => string[];
}): Chart {
  const stacked = o.type === 'bar' && o.sets.length > 1, family = getComputedStyle(canvas).fontFamily || 'sans-serif', k = dmxZoom();
  return new Chart(canvas, {
    type: o.type,
    data: {
      labels: o.labels.full,
      datasets: o.sets.map(s => o.type === 'bar'
        ? { label: s.label, data: s.values, backgroundColor: s.color, hoverBackgroundColor: s.color, maxBarThickness: 7 * k, borderRadius: 2 * k, borderSkipped: 'bottom', borderColor: DCH.page, borderWidth: stacked ? { top: 1.5, bottom: 0, left: 0, right: 0 } : 0 }
        : { label: s.label, data: s.values, borderColor: s.color, backgroundColor: `${s.color}14`, fill: s.fill ? 'origin' : false, borderWidth: (s.dashed ? 1 : 2) * k, borderDash: s.dashed ? [4, 5] : [], tension: 0.25, cubicInterpolationMode: 'monotone', spanGaps: false,
            pointRadius: !s.dashed && s.values.filter(v => v != null).length < 3 ? 3 : 0, pointHoverRadius: s.dashed ? 0 : 4, pointBackgroundColor: s.color, pointBorderColor: DCH.page, pointHoverBorderColor: DCH.page, pointHoverBackgroundColor: s.color, pointHoverBorderWidth: 2 }),
    },
    plugins: [crosshair],
    options: {
      responsive: true, maintainAspectRatio: false, animation: false, font: { family, size: 12 * k },
      interaction: { mode: 'index', intersect: false },
      layout: { padding: { top: 6 } },
      scales: {
        x: { stacked, border: { color: 'rgba(168, 176, 214, 0.17)' }, grid: { display: false },
          ticks: { color: '#7e8399', maxTicksLimit: 8, maxRotation: 0, autoSkipPadding: 18, callback: (v: any) => o.labels.short[Number(v)] ?? '' } },
        y: { stacked, beginAtZero: true, max: o.max, border: { display: false }, grid: { color: 'rgba(168, 176, 214, 0.07)', drawTicks: false },
          ticks: { color: '#7e8399', padding: 10, maxTicksLimit: 5, precision: o.whole ? 0 : undefined, callback: (v: any) => o.format(Number(v)) } },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#14161f', borderColor: 'rgba(168, 176, 214, 0.17)', borderWidth: 1, cornerRadius: 7 * k, padding: 11 * k, caretSize: 0, caretPadding: 12,
          titleColor: '#aeb3c6', titleFont: { family, size: 12 * k, weight: 'normal' }, bodyFont: { family, size: 12 * k }, bodyColor: '#eceef6', footerColor: '#7e8399', footerFont: { family, size: 12 * k, weight: 'normal' }, bodySpacing: 5 * k,
          usePointStyle: true, boxWidth: 7 * k, boxHeight: 7 * k, boxPadding: 5 * k,
          filter: (item: any) => item.raw != null,
          callbacks: {
            label: (item: any) => `${item.dataset.label}  ${o.format(Number(item.raw))}`,
            labelColor: (item: any) => ({ borderColor: o.sets[item.datasetIndex].color, backgroundColor: o.sets[item.datasetIndex].color }),
            labelPointStyle: () => ({ pointStyle: 'circle', rotation: 0 }),
            footer: (items: any[]) => (items.length && o.note ? o.note(items[0].dataIndex) : []),
          },
        },
      },
    },
  } as any);
}
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

interface ExecutionMetrics {
  outcomes: number; observedWakes: number; activeWakes: number; productiveWakes: number;
  interruptedWakes: number; providerRetries: number; providerWaitMs: number; loopTrips: number;
  activeRate: number | null; productiveRate: number | null; interruptionRate: number | null;
  meetsActiveTarget?: boolean;
  coveragePct: number; interruptionReasons: Record<string, number>;
}
interface Point {
  date: string; successfulWakes: number; failedWakes: number; deferredWakes?: number; cancelledWakes?: number;
  execution?: ExecutionMetrics;
}
const props = defineProps<{
  execution?: ExecutionMetrics | null; series: Point[];
  /** How the turns of the whole range ended, as the report counts them. */
  outcomes?: { key: string; count: number }[];
  bucket?: string;
}>();
const endedCanvas = ref<HTMLCanvasElement | null>(null);
const ratesCanvas = ref<HTMLCanvasElement | null>(null);
const mode = ref<'count' | 'share'>('count');
let charts: Chart[] = [];
let mounted = false;

const KINDS = [
  { field: 'successfulWakes', key: 'wake-completed', label: 'Finished', color: DCH.good, title: 'The agent ended its turn itself.' },
  { field: 'deferredWakes', key: 'wake-deferred', label: 'Put off', color: DCH.main, title: 'Deferred: the turn stopped and was set to run again later, most often because a model was busy.' },
  { field: 'cancelledWakes', key: 'wake-cancelled', label: 'Cancelled', color: DCH.quiet, title: 'The turn was stopped, for example by a pause or a restart.' },
  { field: 'failedWakes', key: 'wake-failed', label: 'Failed', color: DCH.bad, title: 'The turn ended with an error.' },
] as const;
const ended = computed(() => KINDS.map(k => ({ ...k,
  count: Number(props.outcomes?.find(o => o.key === k.key)?.count ?? props.series.reduce((sum, p) => sum + (p[k.field] ?? 0), 0)) || 0 })));
const total = computed(() => ended.value.reduce((sum, r) => sum + r.count, 0));
const percent = (value: number | null | undefined) => value == null ? '—' : `${value.toFixed(1)}%`;
const quality = computed(() => {
  const e = props.execution;
  if (!e) return [];
  const measured = `${e.observedWakes} of ${e.outcomes} turns measured`;
  return [
    { label: 'Got going', value: percent(e.activeRate), color: DCH.main, title: `Active execution: the agent got an answer from a model or used a tool. ${e.activeWakes} turns; the goal is 99%. ${measured}.` },
    { label: 'Moved work on', value: percent(e.productiveRate), color: DCH.good, title: `Productive wakes: the turn did something new that worked. ${e.productiveWakes} turns. ${measured}.` },
    { label: 'Put off or cancelled', value: percent(e.interruptionRate), title: `${e.interruptedWakes} of all the turns that ended.` },
    ...(e.coveragePct < 100 ? [{ label: 'Turns measured', value: `${e.coveragePct}%`, title: 'Older turns were not measured, so they are left out of the first two figures.' }] : []),
    { label: 'Tried again', value: String(e.providerRetries), title: `In-wake retries: calls sent to a model again within the same turn. ${Math.round(e.providerWaitMs / 1000)} s spent waiting on models, ${e.loopTrips} loop ${e.loopTrips === 1 ? 'trip' : 'trips'}.` },
  ] as { label: string; value: string; color?: string; title: string }[];
});
const reasons = computed(() => Object.entries(props.execution?.interruptionReasons ?? {}).sort((a, b) => b[1] - a[1]));
const humanize = (value: string) => value.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/^./, c => c.toUpperCase());

function destroy() { charts.forEach(chart => chart.destroy()); charts = []; }
function render() {
  if (!mounted) return;
  destroy();
  const labels = dchLabels(props.series.map(p => p.date), props.bucket), share = mode.value === 'share';
  if (endedCanvas.value) {
    const sums = props.series.map(p => KINDS.reduce((sum, k) => sum + (p[k.field] ?? 0), 0));
    charts.push(dchDraw(endedCanvas.value, { type: 'bar', labels, max: share ? 100 : undefined, whole: !share,
      format: v => share ? `${Math.round(v)}%` : v.toLocaleString('en-GB'),
      sets: KINDS.map(k => ({ label: k.label, color: k.color, values: props.series.map((p, i) => share ? (sums[i] ? 100 * (p[k.field] ?? 0) / sums[i] : null) : p[k.field] ?? 0) })) }));
  }
  if (ratesCanvas.value) {
    charts.push(dchDraw(ratesCanvas.value, { type: 'line', labels, max: 100, format: v => `${Math.round(v)}%`, sets: [
      { label: 'Got going', color: DCH.main, values: props.series.map(p => p.execution?.activeRate ?? null) },
      { label: 'Moved work on', color: DCH.good, values: props.series.map(p => p.execution?.productiveRate ?? null) },
    ] }));
  }
}
onMounted(() => { mounted = true; render(); });
watch([() => props.series, () => props.execution, () => props.outcomes, mode], async () => { await nextTick(); render(); });
onBeforeUnmount(() => { mounted = false; destroy(); });
</script>

<style lang="scss" src="~/assets/scss/demiurge-charts.scss"></style>
