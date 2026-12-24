<template>
  <div class="timeline">
    <div class="tl-toolbar">
      <div class="dmx-seg" role="group" aria-label="Time window">
        <button v-for="z in zooms" :key="z.label" type="button" class="dmx-seg__opt" :aria-pressed="nearSpan(z.ms) && following" @click="setWindow(z.ms)">{{ z.label }}</button>
        <button type="button" class="dmx-seg__opt" title="Show everything that has happened" @click="fitAll">All</button>
      </div>
      <span class="tl-range">{{ rangeLabel }}</span>
      <div class="tl-controls">
        <button class="dmx-iconbtn dmx-iconbtn--sm tl-zoom" title="Zoom out" aria-label="Zoom out" @click="zoomBy(1.6)">−</button>
        <button class="dmx-iconbtn dmx-iconbtn--sm" title="Zoom in" aria-label="Zoom in" @click="zoomBy(1 / 1.6)"><DemiurgeIcon name="plus" /></button>
        <button class="dmx-btn dmx-btn--ghost dmx-btn--sm tl-live" :data-on="following || undefined" :aria-pressed="following" title="Follow what happens now" @click="goLive"><i></i>Live</button>
      </div>
    </div>

    <div class="tl-board">
      <!-- who -->
      <ul class="tl-names" aria-label="Who">
        <li v-for="(lane, i) in lanes" :key="lane" :style="{ height: `${laneH}px` }" :title="laneNames[i]"><DemiurgeFace :name="laneNames[i]" :size="26" /><span class="tl-names__name">{{ laneNames[i] }}</span></li>
        <li class="tl-names__tools" :style="{ height: `${toolsH}px` }"><span class="tl-names__name">Tools used</span><b v-if="toolCount" class="dmx-num">{{ toolCount.toLocaleString() }}</b></li>
      </ul>

      <!-- when -->
      <div
        ref="wrap"
        class="tl-canvas-wrap"
        :class="{ grabbing: panning }"
        @wheel.prevent="onWheel"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointerleave="onPointerLeave"
      >
        <svg :width="width" :height="height" class="tl-svg" role="img" :aria-label="`${placedEvents.length} events, ${rangeLabel}`">
          <g v-for="t in ticks" :key="'t' + t.x">
            <line :x1="t.x" :y1="0" :x2="t.x" :y2="laneArea + toolsH" class="grid" />
            <text :x="t.x + 4" :y="height - 4" class="tick-label">{{ t.label }}</text>
          </g>

          <line v-for="(lane, i) in lanes" :key="lane" :x1="0" :x2="width" :y1="midY(i)" :y2="midY(i)" class="lane-line" :class="{ 'lane-commander': lane === 'commander' }" />

          <!-- tools used, adding up -->
          <polyline v-if="spendPath" :points="spendPath" class="spend-line" />

          <!-- one thin mark per event; the clear strip around it makes it easy to hit. A mark is placed anew whenever
               anything it shows changes, so the others are left alone while the pointer moves. -->
          <g v-for="ev in placedEvents" :key="ev.eventID" v-memo="[ev, laneH]" class="tl-mark" :data-type="ev.type" :data-family="ev.family"
            @click.stop="onMarkerClick(ev)" @contextmenu="eventMenu($event, ev)" @pointerenter="hovered = ev" @pointerleave="hovered = null">
            <rect :x="ev.x - 5" :y="ev.y - laneH / 2" width="10" :height="laneH" class="tl-hit" />
            <rect :x="ev.x - ev.w / 2" :y="ev.y - ev.tall / 2" :width="ev.w" :height="ev.tall" :rx="ev.w / 2" :fill="ev.ink" class="marker" />
          </g>

          <!-- hover crosshair -->
          <line v-if="hoverX !== null" :x1="hoverX" :y1="0" :x2="hoverX" :y2="laneArea + toolsH" class="hair" />

          <!-- now, when it is in view -->
          <template v-if="nowX !== null">
            <line :x1="nowX" :y1="0" :x2="nowX" :y2="laneArea + toolsH" class="now-edge" />
            <circle :cx="nowX - 3" :cy="3" r="2.5" class="now-head" />
          </template>
        </svg>
      </div>
    </div>

    <p class="tl-say" :data-idle="!hovered || undefined">
      <template v-if="hovered"><span>{{ fmtTs(hovered.ts) }}</span><b>{{ hovered.who }}</b><span>{{ hovered.word }}</span><span class="tl-say__text">{{ trunc(hovered.text) }}</span></template>
      <template v-else-if="hoverX !== null">{{ hoverLabel }}</template>
      <template v-else>{{ placedEvents.length ? 'Point at a mark to see what it was. Click it for everything.' : 'Nothing happened in this stretch of time.' }}</template>
    </p>

    <div class="tl-legend" role="group" aria-label="Kinds of events shown">
      <button v-for="f in families" :key="f.key" type="button" class="lg" :aria-pressed="!f.hidden" :title="f.hidden ? `Show: ${f.label}` : `Hide: ${f.label}`" @click="toggleFamily(f.types)" @contextmenu="familyMenu($event, f)">
        <i :style="{ background: f.ink }"></i>{{ f.label }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { dmxZoom } from '~/composables/useDemiurgeConsole';
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import DemiurgeFace from '~/components/Demiurge/Face.vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import { EVENT_FAMILIES, eventFamily, eventWho, eventWord, type EventFamily } from '~/components/Demiurge/eventWords';
import { useDmxMenu } from '~/composables/useDemiurgeMenu';

const props = defineProps<{ events: any[]; agentLabels?: Record<string, string> }>();
const emit = defineEmits<{ (e: 'select', ev: any): void }>();

const MIN_SPAN = 60_000;                       // 1 minute
const MAX_SPAN = 30 * 24 * 3600_000;           // 30 days

const zooms = [
  { label: '15 min', ms: 15 * 60_000 },
  { label: '1 hour', ms: 60 * 60_000 },
  { label: '6 hours', ms: 6 * 60 * 60_000 },
  { label: '1 day', ms: 24 * 60 * 60_000 },
  { label: '1 week', ms: 7 * 24 * 60 * 60_000 },
];

// ── viewport: an explicit [start, end] time window, decoupled from "now" so you can
// pan into history. `following` re-pins the right edge to now each tick. ──
const span = ref(60 * 60_000);
const viewEnd = ref(Date.now());
const following = ref(true);
const now = ref(Date.now());
const viewStart = computed(() => viewEnd.value - span.value);

const wrap = ref<HTMLElement | null>(null);
const width = ref(800);
const toolsH = 42;
// Rows share out the height left in the window, within reason.
const room = ref(0), laneH = computed(() => Math.round(Math.min(76, Math.max(42, (room.value - toolsH - 20) / lanes.value.length))));
let tick: ReturnType<typeof setInterval> | null = null;

// The legend doubles as a filter. A word hides its whole family; its right-click menu has each kind in it.
const hidden = ref(new Set<string>());
function toggle(t: string) { hovered.value = null; const s = new Set(hidden.value); s.has(t) ? s.delete(t) : s.add(t); hidden.value = s; }
function toggleFamily(types: string[]) {
  const s = new Set(hidden.value), hide = types.some(t => !s.has(t));
  for (const t of types) hide ? s.add(t) : s.delete(t);
  hidden.value = s;
}
const families = computed(() => {
  const by = new Map<EventFamily, string[]>();
  for (const t of new Set(props.events.map(e => e.type as string))) by.set(eventFamily(t), [...(by.get(eventFamily(t)) ?? []), t]);
  return (Object.keys(EVENT_FAMILIES) as EventFamily[]).filter(k => by.has(k))
    .map(k => ({ key: k, ...EVENT_FAMILIES[k], types: by.get(k)!.sort(), hidden: by.get(k)!.every(t => hidden.value.has(t)) }));
});

const lanes = computed(() => {
  const set = new Set<string>(['commander']);
  for (const e of props.events) if (e.agentID && e.agentID !== 'commander') set.add(e.agentID);
  return Array.from(set);
});
/** One name per lane. Agents that have left the team are told apart by a number, never by an id. */
const laneNames = computed(() => {
  let gone = 0;
  return lanes.value.map(lane => {
    if (lane === 'commander') return 'Commander';
    const name = eventWho({ agentID: lane }, props.agentLabels);
    return name === 'An agent' ? (++gone > 1 ? `Former agent ${gone}` : 'Former agent') : name;
  });
});
const laneArea = computed(() => lanes.value.length * laneH.value);
const height = computed(() => laneArea.value + toolsH + 20);
function midY(i: number) { return (i + 0.5) * laneH.value; }

function tsMs(e: any): number { return new Date(e.timestamp).getTime(); }
const eventTimes = computed(() => props.events.map(tsMs).filter(t => !isNaN(t)).sort((a, b) => a - b));
const firstTs = computed(() => eventTimes.value[0] ?? now.value);

function xFor(ts: number) { return ((ts - viewStart.value) / span.value) * width.value; }
function tsForX(px: number) { return viewStart.value + (px / width.value) * span.value; }

// Drawn taller than the rest of their family. A handover is one of them: it marks work that lost its owner, which is
// a bigger event than the retirement that caused it.
const STRONG = new Set(['approval-requested', 'human-assistance-requested', 'watchdog-escalation', 'agent-spawned', 'agent-handover', 'budget-warning', 'budget-paused', 'wake-failed']);
const hovered = ref<any>(null);

const placedEvents = computed(() => {
  const laneIndex = new Map(lanes.value.map((l, i) => [l, i]));
  const lo = viewStart.value, hi = viewEnd.value;
  const out: any[] = [];
  for (const e of props.events) {
    if (hidden.value.has(e.type)) continue;
    const ts = tsMs(e);
    if (isNaN(ts) || ts < lo || ts > hi) continue;
    const lane = e.agentID && laneIndex.has(e.agentID) ? e.agentID : 'commander';
    const row = laneIndex.get(lane) ?? 0, family = eventFamily(e.type), look = EVENT_FAMILIES[family], strong = STRONG.has(e.type);
    out.push({
      event: e, eventID: e.eventID, type: e.type, text: e.text, ts, x: xFor(ts), y: midY(row), family, ink: look.ink,
      w: strong ? 3 : 2, tall: strong ? Math.max(24, look.tall) : look.tall,
      word: eventWord(e.type), lane: laneNames.value[row], who: eventWho({ author: e.author, agentID: e.agentID, agentName: laneNames.value[row] }),
    });
  }
  // The tall marks lie on top of the small ones they share a moment with.
  return out.sort((a, b) => a.tall - b.tall);
});

const nowX = computed(() => {
  if (now.value < viewStart.value || now.value > viewEnd.value) return null;
  return xFor(now.value);
});

const toolTimes = computed(() => props.events.filter(e => e.type === 'tool-call').map(tsMs)
  .filter(ts => !isNaN(ts) && ts >= viewStart.value && ts <= viewEnd.value).sort((a, b) => a - b));
const toolCount = computed(() => toolTimes.value.length);
const spendPath = computed(() => {
  const calls = toolTimes.value, floor = laneArea.value + toolsH - 8, rise = toolsH - 16;
  if (!calls.length) return '';
  const end = Math.min(width.value, xFor(now.value));
  return [`0,${floor}`, ...calls.map((ts, i) => `${xFor(ts).toFixed(1)},${(floor - (i + 1) / calls.length * rise).toFixed(1)}`), `${end.toFixed(1)},${floor - rise}`].join(' ');
});

// ── nice, adaptive gridlines ──
const TICK_STEPS = [
  1_000, 5_000, 15_000, 30_000,
  60_000, 5 * 60_000, 15 * 60_000, 30 * 60_000,
  3600_000, 3 * 3600_000, 6 * 3600_000, 12 * 3600_000,
  24 * 3600_000, 2 * 24 * 3600_000, 7 * 24 * 3600_000, 14 * 24 * 3600_000, 30 * 24 * 3600_000,
];
function niceStep(spanMs: number) {
  const ideal = spanMs / 6;
  return TICK_STEPS.find(s => s >= ideal) ?? TICK_STEPS[TICK_STEPS.length - 1];
}
const ticks = computed(() => {
  const step = niceStep(span.value);
  const out: { x: number; label: string }[] = [];
  const start = Math.ceil(viewStart.value / step) * step;
  const sub60 = step < 60_000, subDay = step < 24 * 3600_000;
  for (let t = start; t <= viewEnd.value; t += step) {
    const d = new Date(t);
    const label = sub60
      ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      : subDay
        ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    out.push({ x: xFor(t), label });
  }
  return out;
});

const rangeLabel = computed(() => {
  const s = new Date(viewStart.value), e = new Date(viewEnd.value);
  const sameDay = s.toDateString() === e.toDateString();
  const d = (x: Date) => x.toLocaleDateString([], { month: 'short', day: 'numeric' });
  const t = (x: Date) => x.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return sameDay ? `${d(s)} ${t(s)} – ${t(e)}` : `${d(s)} ${t(s)} – ${d(e)} ${t(e)}`;
});

// ── zoom / pan / follow ──
function clampView() {
  span.value = Math.max(MIN_SPAN, Math.min(MAX_SPAN, span.value));
  const maxEnd = now.value + span.value * 0.05;             // a sliver of future padding
  const minEnd = firstTs.value + span.value * 0.15;          // keep at least the earliest events reachable
  viewEnd.value = Math.max(minEnd, Math.min(maxEnd, viewEnd.value));
}

function nearSpan(ms: number) { return Math.abs(span.value - ms) / ms < 0.02; }

function setWindow(ms: number) { span.value = ms; following.value = true; viewEnd.value = now.value; clampView(); }
function goLive() { following.value = true; viewEnd.value = now.value; clampView(); }
function fitAll() {
  if (eventTimes.value.length) {
    const pad = Math.max((now.value - firstTs.value) * 0.04, 30_000);
    span.value = Math.max(MIN_SPAN, (now.value - firstTs.value) + pad * 2);
    viewEnd.value = now.value + pad;
  } else {
    span.value = 60 * 60_000; viewEnd.value = now.value;
  }
  following.value = false;
  clampView();
}

function zoomAround(factor: number, pivotTs: number) {
  const frac = (pivotTs - viewStart.value) / span.value;
  span.value = Math.max(MIN_SPAN, Math.min(MAX_SPAN, span.value * factor));
  viewEnd.value = pivotTs + (1 - frac) * span.value;
  // Re-pin to live if we zoomed right up against now.
  following.value = now.value - viewEnd.value < span.value * 0.05;
  if (following.value) viewEnd.value = now.value;
  clampView();
}
function zoomBy(factor: number) { zoomAround(factor, following.value ? now.value : (viewStart.value + span.value / 2)); }

function onWheel(e: WheelEvent) {
  const rect = wrap.value?.getBoundingClientRect();
  if (!rect) return;
  const px = (e.clientX - rect.left) / dmxZoom();
  zoomAround(e.deltaY > 0 ? 1.15 : 1 / 1.15, tsForX(px));
}

// panning
const panning = ref(false);
let panStartX = 0, panStartEnd = 0, panMoved = false;
function onPointerDown(e: PointerEvent) {
  if (e.button !== 0 || (e.target as Element)?.closest?.('.tl-mark')) return; // a mark handles its own click
  panning.value = true; panMoved = false;
  panStartX = e.clientX; panStartEnd = viewEnd.value;
  (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
}
function onPointerMove(e: PointerEvent) {
  pointerX = e.clientX;
  hoverFrame ||= requestAnimationFrame(moveHair);
  if (!panning.value) return;
  const dx = (e.clientX - panStartX) / dmxZoom();
  if (Math.abs(dx) > 2) { panMoved = true; following.value = false; }
  if (!panMoved) return;
  const dms = (dx / width.value) * span.value;
  viewEnd.value = panStartEnd - dms;
  clampView();
}
function onPointerUp(e: PointerEvent) {
  panning.value = false;
  (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
}
function onPointerLeave() { panning.value = false; stopHair(); hoverX.value = null; }

// hover crosshair
const hoverX = ref<number | null>(null);
let pointerX = 0, hoverFrame = 0;
/** Once a frame, however often the pointer reports. */
function moveHair() {
  hoverFrame = 0;
  const rect = wrap.value?.getBoundingClientRect();
  if (rect) hoverX.value = (pointerX - rect.left) / dmxZoom();
}
function stopHair() { cancelAnimationFrame(hoverFrame); hoverFrame = 0; }
const hoverLabel = computed(() => hoverX.value === null ? '' : fmtTs(tsForX(hoverX.value)));
// `agentName` rides along so the detail view can say who it was.
const show = (ev: any) => emit('select', { ...ev.event, agentName: ev.lane });
function onMarkerClick(ev: any) { panMoved = false; show(ev); }

const { openMenu, copyText } = useDmxMenu();
function eventMenu(e: MouseEvent, ev: any) {
  openMenu(e, `${ev.word}, ${fmtTs(ev.ts)}`, [
    { label: 'Show details', icon: 'eye', run: () => show(ev) },
    { label: 'Zoom in here', icon: 'search', run: () => { following.value = false; span.value = Math.max(MIN_SPAN, span.value / 4); viewEnd.value = ev.ts + span.value / 2; clampView(); } },
    { label: `Hide “${ev.word}”`, icon: 'eye-off', run: () => toggle(ev.type) },
    { label: 'Copy text', icon: 'copy', gap: true, disabled: !ev.text, run: () => copyText(ev.text) },
  ]);
}
function familyMenu(e: MouseEvent, f: { label: string; types: string[] }) {
  openMenu(e, f.label, [
    { label: 'Show only these', icon: 'eye', run: () => { hidden.value = new Set(props.events.map(x => x.type).filter(t => !f.types.includes(t))); } },
    { label: 'Show everything', icon: 'refresh', disabled: !hidden.value.size, run: () => { hidden.value = new Set(); } },
    ...f.types.map((t, i) => ({ label: `${hidden.value.has(t) ? 'Show' : 'Hide'} “${eventWord(t)}”`, icon: hidden.value.has(t) ? 'eye' : 'eye-off', gap: i === 0, run: () => toggle(t) })),
  ]);
}

function fmtTs(ts: number) {
  const d = new Date(ts);
  return span.value < 24 * 3600_000
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function trunc(s: string) { return s && s.length > 120 ? s.slice(0, 120) + '…' : (s || ''); }
function measure() {
  if (!wrap.value || !wrap.value.clientWidth) return;
  width.value = wrap.value.clientWidth;
  room.value = (window.innerHeight - (wrap.value.getBoundingClientRect().top + window.scrollY)) / dmxZoom() - 100;
}

// The workspace keeps this tab mounted with v-show (so pan/zoom survives tab switches), which means
// it first measures while hidden (clientWidth 0). A ResizeObserver re-measures the moment it becomes
// visible — without it the SVG stays 0-wide and the timeline renders blank.
let ro: ResizeObserver | null = null;

onMounted(() => {
  measure();
  window.addEventListener('resize', measure);
  if (typeof ResizeObserver !== 'undefined' && wrap.value) {
    ro = new ResizeObserver(() => measure());
    ro.observe(wrap.value);
  }
  tick = setInterval(() => {
    now.value = Date.now();
    if (following.value) viewEnd.value = now.value;
  }, 1000);
});
onBeforeUnmount(() => {
  window.removeEventListener('resize', measure);
  if (ro) { ro.disconnect(); ro = null; }
  if (tick) clearInterval(tick);
  stopHair();
});
</script>

<style scoped>
.tl-toolbar { display: flex; align-items: center; gap: 6px 18px; flex-wrap: wrap; margin-bottom: 14px; }
.tl-toolbar .dmx-seg { max-width: 100%; margin-left: -8px; overflow-x: auto; scrollbar-width: none; }
.tl-range { color: var(--dmx-ink-3); font-size: 13px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.tl-controls { display: flex; align-items: center; gap: 4px; margin-left: auto; }
.dmx .tl-zoom { font-size: 16px; line-height: 1; }
.tl-live i { width: 6px; height: 6px; border-radius: 50%; background: var(--dmx-ink-4); }
.dmx .tl-live[data-on] { color: var(--dmx-ink); }
.tl-live[data-on] i { background: var(--dmx-work); animation: dmx-breathe 2.2s ease-in-out infinite; }

.tl-board { display: grid; grid-template-columns: minmax(0, 150px) minmax(0, 1fr); gap: 0 14px; }
.tl-names li { display: flex; align-items: center; gap: 10px; min-width: 0; font-size: 13.5px; color: var(--dmx-ink-2); }
.tl-names__name { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.tl-names li:first-child { color: var(--dmx-ink); font-weight: 550; }
.dmx .tl-names .tl-names__tools { justify-content: space-between; font-size: 12.5px; font-weight: 400; color: var(--dmx-ink-3); }
.tl-names__tools b { font-weight: 550; color: var(--dmx-ink-2); }

.tl-canvas-wrap { min-width: 0; overflow: hidden; cursor: crosshair; touch-action: pan-y; }
.tl-canvas-wrap.grabbing { cursor: grabbing; }
.tl-svg { display: block; user-select: none; }
.lane-line { stroke: rgba(168, 176, 214, 0.1); }
.lane-commander { stroke: rgba(168, 176, 214, 0.2); }
.grid { stroke: rgba(168, 176, 214, 0.045); }
.tick-label { fill: var(--dmx-ink-3); font-size: 12px; font-variant-numeric: tabular-nums; }
.tl-mark { cursor: pointer; }
.tl-hit { fill: transparent; }
.tl-mark:hover .marker, .tl-mark[data-menu] .marker { fill: #fff; }
.spend-line { fill: none; stroke: rgba(205, 209, 226, 0.45); stroke-width: 1.25; }
.hair { stroke: rgba(168, 176, 214, 0.28); pointer-events: none; }
.now-edge { stroke: rgba(61, 220, 151, 0.35); }
.now-head { fill: var(--dmx-work); }

.tl-say { display: flex; align-items: baseline; gap: 10px; min-height: 22px; margin-top: 10px; font-size: 13.5px; line-height: 22px; color: var(--dmx-ink-2); white-space: nowrap; overflow: hidden; }
.tl-say[data-idle] { color: var(--dmx-ink-3); font-size: 13px; }
.tl-say span:first-child { color: var(--dmx-ink-3); font-variant-numeric: tabular-nums; }
.tl-say b { font-weight: 600; color: var(--dmx-ink); }
.tl-say__text { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--dmx-ink-3); }

.tl-legend { display: flex; gap: 6px 18px; flex-wrap: wrap; margin-top: 14px; }
.dmx .lg { display: inline-flex; align-items: center; gap: 8px; padding: 3px 0; font-size: 13px; color: var(--dmx-ink-2); cursor: pointer; }
.dmx .lg:hover { color: var(--dmx-ink); }
.dmx .lg:focus-visible { outline: 1.5px solid var(--dmx-focus); outline-offset: 3px; border-radius: 4px; }
.dmx .lg[aria-pressed='false'] { color: var(--dmx-ink-4); text-decoration: line-through; }
.lg i { width: 2px; height: 12px; border-radius: 1px; }
.dmx .lg[aria-pressed='false'] i { opacity: 0.35; }

@media (max-width: 720px) {
  .tl-board { grid-template-columns: 30px minmax(0, 1fr); gap: 0 8px; }
  .tl-names__name { display: none; }
  .tl-controls { margin-left: 0; }
  .tl-say { flex-wrap: wrap; white-space: normal; min-height: 44px; gap: 0 10px; }
}
@media (prefers-reduced-motion: reduce) { .tl-live[data-on] i { animation: none; } }
</style>
