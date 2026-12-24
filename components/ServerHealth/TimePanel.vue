<template>
  <section class="adm-panel shx-time" aria-label="Over time" data-testid="shx-time">
    <header class="adm-panel__head">
      <h2 class="adm-panel__title"><AdminIcon name="history" />Over time</h2>
      <span class="adm-panel__meta" data-testid="shx-moment">{{ moment }}</span>
      <div class="adm-panel__tools">
        <button v-if="usable" class="adm-btn adm-btn--sm adm-btn--ghost" type="button" :aria-pressed="table" data-testid="shx-table-toggle" @click="table = !table"><AdminIcon name="logs" />{{ table ? 'Charts' : 'Table' }}</button>
        <div class="adm-seg" role="group" aria-label="How far back">
          <button v-for="option in HISTORY_RANGES" :key="option.value" class="adm-seg__opt" type="button" :aria-pressed="range === option.value" :aria-label="option.words" :data-testid="`shx-range-${option.value}`" @click="emit('range', option.value)">{{ option.label }}</button>
        </div>
      </div>
    </header>

    <div class="adm-panel__body">
      <div v-if="!usable" class="adm-empty shx-time__empty" data-testid="shx-time-empty">
        <template v-if="busy || (!report && !problem)">Reading {{ rangeWords(range) }}…</template>
        <template v-else-if="problem">What was measured could not be read. It is asked for again every few seconds.</template>
        <template v-else>
          <b>No history yet</b>
          <span>The first figures appear within a minute of Omnipotent starting.</span>
        </template>
      </div>

      <div v-else-if="history && table" class="shx-scroll" :data-busy="busy">
        <table class="shx-table shx-table--plain" data-testid="shx-totals">
          <caption class="shx-table__caption">Who used the server in {{ rangeWords(history.range) }}</caption>
          <thead>
            <tr>
              <th scope="col">Who</th>
              <th scope="col" class="shx-table__num">Processor</th>
              <th scope="col" class="shx-table__num">Highest</th>
              <th scope="col" class="shx-table__num">Memory, on average</th>
              <th scope="col" class="shx-table__num">Allocated</th>
              <th scope="col" class="shx-table__num">Files, network</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="total in history.usage.totals" :key="total.key">
              <th scope="row"><span class="shx-swatch" :style="{ '--paint': paintOf(total.key, total.kind, slots).fill }" aria-hidden="true"></span>{{ total.name }}</th>
              <td class="shx-table__num">{{ pctText(total.cpuPct) }}</td>
              <td class="shx-table__num">{{ pctText(total.peakCpuPct) }}</td>
              <td class="shx-table__num">{{ total.memoryMB != null ? sizeText(total.memoryMB) : total.kind === 'service' ? 'shared' : '' }}</td>
              <td class="shx-table__num">{{ total.allocMBPerSec != null ? rateText(total.allocMBPerSec) : '' }}</td>
              <td class="shx-table__num">{{ total.ioMBPerSec != null ? rateText(total.ioMBPerSec) : '' }}</td>
            </tr>
          </tbody>
        </table>
        <table class="shx-table shx-table--plain">
          <caption class="shx-table__caption">The machine</caption>
          <thead><tr><th scope="col">What</th><th scope="col" class="shx-table__num">Average</th><th scope="col" class="shx-table__num">Highest</th></tr></thead>
          <tbody>
            <tr><th scope="row">Processor</th><td class="shx-table__num">{{ pctText(averageOf(report?.avg.cpu)) }}</td><td class="shx-table__num">{{ pctText(highestOf(report?.peak.cpu)) }}</td></tr>
            <template v-for="row in rows" :key="row.track.id">
              <tr v-for="line in row.lines" :key="line.key">
                <th scope="row">{{ row.track.label }}{{ line.label ? `, ${line.label}` : '' }}</th>
                <td class="shx-table__num">{{ row.track.format(averageOf(report?.avg[line.key])) }}</td>
                <td class="shx-table__num">{{ row.track.format(highestOf(report?.peak[line.key])) }}</td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>

      <div v-else-if="history" class="shx-charts" :data-busy="busy">
        <!-- ── what went wrong, on the same axis ── -->
        <div v-if="marks.length || laneNote" class="shx-charts__label shx-charts__label--lane">
          What went wrong
          <p v-if="laneNote" class="shx-lane__note" data-testid="shx-lane-note">{{ laneNote }}</p>
        </div>
        <!-- One stop for the Tab key, however many there are: the arrow keys go from one to the next. -->
        <div v-if="marks.length" ref="lane" class="shx-lane" role="toolbar" aria-label="What went wrong, oldest first" :style="{ height: `${laneRows * 9}px` }" data-testid="shx-lane" @keydown="onLaneKey">
          <button
            v-for="mark in marks"
            :key="mark.incident.id"
            v-memo="[mark, at, mark.incident.id === laneStop]"
            class="shx-lane__mark"
            type="button"
            :tabindex="mark.incident.id === laneStop ? 0 : -1"
            :data-tone="mark.incident.severity"
            :style="{ left: `${mark.left}%`, width: `${mark.width}%`, top: `${mark.row * 9}px` }"
            :title="[`${mark.incident.title}. ${whenText(mark.incident.startedMs, at)}`, lastedText(mark.incident, at).toLowerCase()].filter(Boolean).join(', ')"
            :aria-label="`${mark.incident.title}, ${whenText(mark.incident.startedMs, at)}. Show it in the list.`"
            @focus="visited = mark.incident.id"
            @click="emit('incident', mark.incident.id)"
          ></button>
        </div>
        <!-- Label and lane are a row of the grid: without the lane every chart below would move into the wrong column. -->
        <div v-else-if="laneNote" class="shx-lane" aria-hidden="true" />

        <!-- ── who used the processor ── -->
        <div class="shx-charts__label shx-charts__label--stack">
          <div class="shx-read shx-read--total">
            <span class="shx-read__name">Processor</span>
            <b class="adm-num" data-testid="shx-read-cpu">{{ pctText(cpuAt) }}</b>
          </div>
          <ul class="shx-read__list">
            <li v-for="layer in legend" :key="layer.key" class="shx-read" :data-off="lit != null && lit !== layer.key" @pointerenter="lit = layer.key" @pointerleave="lit = null">
              <span class="shx-swatch" :style="{ '--paint': layer.paint.fill }" aria-hidden="true"></span>
              <span class="shx-read__name" :title="layer.name">{{ layer.name }}</span>
              <span class="shx-read__value adm-num">{{ pctText(usageIndex >= 0 ? layer.values[usageIndex] : cross == null ? layer.average : null) }}</span>
            </li>
          </ul>
        </div>
        <div
          ref="stack"
          class="shx-charts__stack"
          tabindex="0"
          role="slider"
          aria-label="Processor use over time. Left and right arrows read it moment by moment."
          :aria-valuemin="0"
          :aria-valuemax="Math.max(0, history.t.length - 1)"
          :aria-valuenow="index >= 0 ? index : history.t.length - 1"
          :aria-valuetext="spoken"
          data-testid="shx-stack"
          @keydown="onKey"
          @blur="crossT = null"
        >
          <ServerHealthPlot :width="width" :height="STACK_HEIGHT" :scale="percentScale" :ticks="tickX" :bands="bands" :starts="startX" :cross="cross" @cross="onCross">
            <path v-for="layer in layers" :key="layer.key" :d="layer.path" :fill="layer.paint.fill" class="shx-layer" :data-off="lit != null && lit !== layer.key" />
            <path class="shx-peak" :d="bandPath(stackFrame, history.t, history.avg.cpu ?? [], history.peak.cpu ?? [], stepMs)" />
            <path class="shx-top" :d="linePath(stackFrame, history.t, history.avg.cpu ?? [], stepMs)" />
            <template #over>
              <span v-for="gap in gapLabels" :key="gap.x" class="shx-gap" :style="{ left: `${gap.x}px`, width: `${gap.width}px` }">{{ gap.text }}</span>
            </template>
          </ServerHealthPlot>
          <div class="shx-axis" aria-hidden="true">
            <span v-for="tick in ticks" :key="tick.t" class="shx-axis__tick" :style="{ left: `${Math.min(width - 12, Math.max(12, xAt(stackFrame, tick.t)))}px` }">{{ tick.label }}</span>
          </div>
        </div>

        <!-- ── the machine, on the same axis ── -->
        <template v-for="row in rows" :key="row.track.id">
          <div class="shx-charts__label">
            <div class="shx-read shx-read--track">
              <span class="shx-read__name">{{ row.track.label }}</span>
              <span class="shx-read__pair adm-num">
                <span v-for="(line, position) in row.lines" :key="line.key" :data-second="line.second"><small v-if="line.label">{{ line.label }}</small> <b>{{ position < row.lines.length - 1 ? row.track.format(line.now).replace(' MB/s', '') : row.track.format(line.now) }}</b></span>
                <span v-if="!row.known" class="adm-dim">Not known</span>
              </span>
            </div>
          </div>
          <ServerHealthPlot :width="width" :height="TRACK_HEIGHT" :scale="row.scale" :ticks="tickX" :bands="bands" :starts="startX" :cross="cross" :data-testid="`shx-track-${row.track.id}`" @cross="onCross">
            <template v-for="line in row.lines" :key="line.key">
              <path class="shx-peak" :d="line.band" />
              <path class="shx-line" :data-second="line.second" :d="line.path" />
            </template>
            <template v-if="!row.known" #over><span class="shx-gap" style="left: 0; width: 100%">The machine does not say</span></template>
          </ServerHealthPlot>
        </template>

        <div class="shx-charts__label"></div>
        <p class="shx-charts__foot">
          <span><i class="shx-legend shx-legend--line"></i>average</span>
          <span><i class="shx-legend shx-legend--peak"></i>highest within each {{ stepWords }}</span>
          <span v-if="startX.length"><i class="shx-legend shx-legend--start"></i>Omnipotent started</span>
          <span v-if="bands.length"><i class="shx-legend shx-legend--band"></i>something was wrong</span>
        </p>
      </div>
      <p v-if="usable && problem" class="shx-note" role="status">The newest readings did not arrive. These are the ones from before.</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  HISTORY_RANGES, TRACKS, averageOf, bandPath, dayText, drawable, gapsOf, hasValues, highestOf, incidentLane, isOnCharts, lastedText, linePath, measuredSteps, momentText, nearest,
  paintOf, pctText, rangeWords, rateText, sizeText, stackLayers, timeTicks, trackMax, whenText, xAt,
  type Frame, type HistoryRange, type HistoryReport, type SlotBook,
} from '~/scripts/serverHealth';

/*
 * One time axis for everything: who used the processor on top, the machine underneath, and one
 * crosshair through all of it. The column on the left is legend and readout in one: the average of
 * the range, or the moment under the crosshair.
 */
const props = defineProps<{ report: HistoryReport | null; range: HistoryRange; slots: SlotBook; busy: boolean; problem: boolean; at: number }>();
const emit = defineEmits<{ range: [range: HistoryRange]; incident: [id: number] }>();

const STACK_HEIGHT = 236;
const TRACK_HEIGHT = 46;

const table = ref(false);
/** The layer the pointer is on in the legend: the rest step back. */
const lit = ref<string | null>(null);
const stack = ref<HTMLElement | null>(null);
const width = ref(0);
const crossT = ref<number | null>(null);

const history = computed(() => (props.report ? drawable(props.report, width.value) : null));
/** Counted before steps are joined: on a phone the first quarter of an hour of a day is a single step. */
const usable = computed(() => measuredSteps(props.report) > 0);

let watcher: ResizeObserver | null = null;
function measure() {
  watcher?.disconnect();
  if (!stack.value) return;
  width.value = Math.floor(stack.value.clientWidth);
  watcher = new ResizeObserver(entries => { width.value = Math.floor(entries[0].contentRect.width); });
  watcher.observe(stack.value);
}
onMounted(measure);
// The charts come and go with the table and with the first history.
watch([usable, table], () => { crossT.value = null; void nextTick(measure); });
watch(() => props.range, () => { crossT.value = null; });
onBeforeUnmount(() => watcher?.disconnect());

const from = computed(() => history.value?.fromMs ?? 0);
const to = computed(() => history.value?.toMs ?? 1);
const stepMs = computed(() => (history.value?.stepSeconds ?? 60) * 1000);
/** The whole machine, unless hardly any of it was used: a quiet day would be a stripe along the bottom. */
const top = computed(() => { const highest = highestOf(history.value?.peak.cpu) ?? 100; return highest <= 24 ? 25 : highest <= 48 ? 50 : 100; });
const percentScale = computed(() => [{ at: 0, label: `${top.value}%` }, { at: 0.5, label: `${top.value / 2}%` }, { at: 1, label: '0' }]);
const stackFrame = computed<Frame>(() => ({ from: from.value, to: to.value, width: width.value, height: STACK_HEIGHT, max: top.value }));

const layers = computed(() => (history.value && width.value ? stackLayers(stackFrame.value, history.value.usage, props.slots) : []));
/** Read off largest first; the picture keeps its own order. */
const legend = computed(() => [...layers.value].sort((a, b) => Number(isRest(a.kind)) - Number(isRest(b.kind)) || b.average - a.average));
/** "Everything else" is not somebody: it goes last, however much it adds up to. */
const isRest = (kind: string) => !['service', 'runtime', 'program', 'system'].includes(kind);

const ticks = computed(() => timeTicks(from.value, to.value, width.value));
const tickX = computed(() => ticks.value.map(tick => Math.round(xAt(stackFrame.value, tick.t)) + 0.5));
/** One line where several starts fall on the same pixel. */
const startX = computed(() => [...new Set((history.value?.starts ?? []).filter(t => t >= from.value && t <= to.value).map(t => Math.round(xAt(stackFrame.value, t)) + 0.5))]);
const marks = computed(() => incidentLane(history.value?.incidents ?? [], from.value, to.value, width.value));
/** An empty row must not look like a time without trouble. And a long range can hold more than the server sends. */
const laneNote = computed(() => {
  if (history.value?.incidentsUnread) return 'The earlier ones could not be read, so some may be missing.';
  const since = history.value?.incidentsFromMs;
  return since != null && since > from.value ? `Before ${dayText(since, props.at)} only the most serious and the longest are shown.` : '';
});
const laneRows = computed(() => Math.max(1, ...marks.value.map(mark => mark.row + 1)));
/** Behind the charts too, except what they do not show, and what lasted nearly the whole range: a tint over everything points at nothing. */
const bands = computed(() => marks.value.filter(mark => mark.width < 75 && isOnCharts(mark.incident)).map(mark => {
  const x = Math.max(0, xAt(stackFrame.value, mark.incident.startedMs));
  const end = Math.min(width.value, xAt(stackFrame.value, mark.incident.endedMs ?? to.value));
  return { id: mark.incident.id, tone: mark.incident.severity, x, width: Math.max(1.5, end - x) };
}).sort((a, b) => Number(a.tone === 'crit') - Number(b.tone === 'crit')));

const lane = ref<HTMLElement | null>(null);
const visited = ref<number | null>(null);
/** The mark the Tab key lands on: the one last visited, or else the newest. */
const laneStop = computed(() => (marks.value.some(mark => mark.incident.id === visited.value) ? visited.value : marks.value[marks.value.length - 1]?.incident.id ?? null));
function onLaneKey(event: KeyboardEvent) {
  const last = marks.value.length - 1;
  const here = marks.value.findIndex(mark => mark.incident.id === laneStop.value);
  const next = ({ ArrowLeft: here - 1, ArrowRight: here + 1, Home: 0, End: last } as Record<string, number>)[event.key];
  if (next == null) return;
  event.preventDefault();
  (lane.value?.children[Math.min(last, Math.max(0, next))] as HTMLElement | undefined)?.focus();
}

const gapLabels = computed(() => (history.value ? gapsOf(history.value) : [])
  .map(gap => {
    const x = xAt(stackFrame.value, gap.from);
    return { x, width: xAt(stackFrame.value, gap.to) - x, text: gap.first ? `Nothing measured before ${whenText(gap.to, props.at)}` : 'Nothing measured' };
  })
  .filter(gap => gap.width > gap.text.length * 6.4 + 12));

// ── the moment under the crosshair ──

const index = computed(() => (crossT.value == null || !history.value ? -1 : nearest(history.value.t, crossT.value, stepMs.value)));
const usageIndex = computed(() => {
  if (crossT.value == null || !history.value) return -1;
  const { usage } = history.value;
  return nearest(usage.t, index.value >= 0 ? history.value.t[index.value] : crossT.value, usage.stepSeconds * 1000);
});
/** Where the crosshair is drawn: on the reading it reads, or under the pointer where there is none. */
const cross = computed(() => {
  if (crossT.value == null || !history.value) return null;
  return Math.round(xAt(stackFrame.value, index.value >= 0 ? history.value.t[index.value] : crossT.value)) + 0.5;
});
function onCross(x: number | null) {
  crossT.value = x == null || !width.value ? null : from.value + (x / width.value) * (to.value - from.value);
}
function onKey(event: KeyboardEvent) {
  const t = history.value?.t;
  if (!t?.length) return;
  const here = index.value >= 0 ? index.value : t.length - 1;
  const page = Math.max(1, Math.round(t.length / 12));
  const next = ({ ArrowLeft: here - 1, ArrowRight: here + 1, PageDown: here - page, PageUp: here + page, Home: 0, End: t.length - 1 } as Record<string, number>)[event.key];
  if (event.key === 'Escape') { crossT.value = null; return; }
  if (next == null) return;
  event.preventDefault();
  crossT.value = t[Math.min(t.length - 1, Math.max(0, crossT.value == null ? t.length - 1 : next))];
}

/** The average of the range, from every step of it, or the moment under the crosshair. */
const reading = (metric: string) => (crossT.value == null ? averageOf(props.report?.avg[metric]) : index.value >= 0 ? history.value?.avg[metric]?.[index.value] ?? null : null);
const cpuAt = computed(() => reading('cpu'));

const rows = computed(() => {
  const drawn = history.value;
  if (!drawn) return [];
  return TRACKS.map(track => {
    const max = trackMax(track, drawn);
    const frame: Frame = { ...stackFrame.value, height: TRACK_HEIGHT, max };
    const lines = track.metrics.filter(metric => hasValues(drawn.avg[metric.key])).map((metric, position) => ({
      key: metric.key,
      label: metric.label,
      second: position > 0,
      now: reading(metric.key),
      path: linePath(frame, drawn.t, drawn.avg[metric.key], stepMs.value),
      band: bandPath(frame, drawn.t, drawn.avg[metric.key], drawn.peak[metric.key] ?? drawn.avg[metric.key], stepMs.value),
    }));
    return { track, lines, known: lines.length > 0, scale: lines.length ? [{ at: 0, label: track.format(max).replace(' MB/s', '').replace('.0 GB', ' GB') }, { at: 1, label: '0' }] : [{ at: 1, label: '' }] };
  }).filter(row => row.known || !row.track.optional);
});

const moment = computed(() => {
  if (!history.value || !usable.value) return '';
  if (crossT.value == null) return `average of ${rangeWords(history.value.range)}`;
  // A reading is drawn in the middle of its step and named by when the step began.
  const t = index.value >= 0 ? history.value.t[index.value] - stepMs.value / 2 : crossT.value;
  return `${momentText(t, history.value.stepSeconds, to.value - from.value)}${index.value < 0 ? ': nothing measured' : ''}`;
});
const spoken = computed(() => {
  const top = legend.value.map(layer => ({ name: layer.name, value: usageIndex.value >= 0 ? layer.values[usageIndex.value] ?? 0 : layer.average })).sort((a, b) => b.value - a.value).slice(0, 3);
  return `${moment.value}: processor ${pctText(cpuAt.value)}. ${top.map(item => `${item.name} ${pctText(item.value)}`).join(', ')}.`;
});
const stepWords = computed(() => {
  const seconds = history.value?.stepSeconds ?? 60;
  const [size, name] = seconds % 86_400 === 0 ? [86_400, 'day'] : seconds % 3600 === 0 ? [3600, 'hour'] : seconds % 60 === 0 ? [60, 'minute'] : [1, 'second'];
  return seconds === size ? name : `${seconds / Number(size)} ${name}s`;
});
</script>
