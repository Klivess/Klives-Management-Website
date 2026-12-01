<template>
    <div ref="frame" class="omni-map" :class="{ boxing: boxMode, expanded, grabbing }" tabindex="0" role="application"
         :aria-label="`Map of ${points.length} people. Arrow keys move it, plus and minus zoom, 0 fits everyone, Escape clears what is picked.`"
         @keydown="onKey">
        <svg class="surface" :width="view.size.w" :height="view.size.h" role="img" aria-hidden="true">
            <!-- screen-space underlay: circle outlines -->
            <g v-if="hulls.length" class="hulls">
                <path v-for="h in hullPaths" :key="h.key" :d="h.d" :fill="h.colour" :stroke="h.colour" />
            </g>
            <!-- map-space: everything that moves with the map -->
            <g :transform="transform">
                <OmniscienceV3PeopleMapLines :xs="xs" :ys="ys" :ties="ties" :trails="trails" :like-lines="likeLines" />
                <OmniscienceV3PeopleMapDots :xs="xs" :ys="ys" :r="mapRadii" :fills="fills" :dim="dim" :hidden="hidden" :hollow="hollow" />
            </g>
            <!-- screen-space overlay: rings, captions, names, the selection box -->
            <g class="rings">
                <path v-for="b in bridgeRings" :key="`b${b.i}`" :d="ring(b.x, b.y, b.r + 3)" class="bridge" :stroke="b.colour" />
                <path v-for="m in matchRings" :key="`m${m.i}`" :d="ring(m.x, m.y, m.r + 4)" class="match" />
                <path v-for="s in selectedRings" :key="`s${s.i}`" :d="ring(s.x, s.y, s.r + 3.5)" class="picked" />
                <path v-if="selfRing" :d="ring(selfRing.x, selfRing.y, selfRing.r + 3)" class="self" />
                <path v-if="hoverRing" :d="ring(hoverRing.x, hoverRing.y, hoverRing.r + 3)" class="hover" />
            </g>
            <g v-if="captions.length" class="captions" data-testid="map-captions">
                <text v-for="c in captions" :key="c.id" :x="c.x" :y="c.y" text-anchor="middle" data-map-ui @click="emit('caption', c.id)">{{ c.label }}</text>
            </g>
            <g class="labels" data-testid="map-labels">
                <text v-for="l in placed" :key="l.i" :x="l.x" :y="l.y" :text-anchor="l.anchor" :class="{ strong: l.strong }">{{ l.text }}</text>
            </g>
            <rect v-if="box" class="box" :x="box.x0" :y="box.y0" :width="box.x1 - box.x0" :height="box.y1 - box.y0" />
        </svg>

        <div v-if="hoverIndex != null && hoverAt" class="omni-hovercard" :style="cardStyle" data-testid="map-hovercard">
            <slot name="hover" :index="hoverIndex" />
        </div>

        <div class="tools" data-map-ui>
            <button class="omni-btn sm tool" type="button" aria-label="Zoom in" title="Zoom in (+)" @click="view.zoomAt(1.5)">+</button>
            <button class="omni-btn sm tool" type="button" aria-label="Zoom out" title="Zoom out (−)" @click="view.zoomAt(1 / 1.5)">−</button>
            <button class="omni-btn sm tool" type="button" aria-label="Fit everyone" title="Fit everyone (0)" data-testid="map-fit" @click="view.fit()">⤢</button>
            <button class="omni-btn sm tool" type="button" :aria-pressed="expanded" :aria-label="expanded ? 'Smaller map' : 'Taller map'"
                    :title="expanded ? 'Smaller map' : 'Taller map'" @click="emit('expand', !expanded)">{{ expanded ? '▭' : '▯' }}</button>
        </div>

        <svg v-if="view.relK.value > 1.6" class="mini" :viewBox="`${home.x0} ${home.y0} ${home.x1 - home.x0} ${home.y1 - home.y0}`" preserveAspectRatio="xMidYMid meet"
             data-map-ui role="img" aria-label="Where you are on the whole map" @click="onMini">
            <path :d="miniDots" class="mini-dots" />
            <rect :x="view.visible.value.x0" :y="view.visible.value.y0" :width="view.visible.value.x1 - view.visible.value.x0" :height="view.visible.value.y1 - view.visible.value.y0" class="mini-view"
                  vector-effect="non-scaling-stroke" />
        </svg>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { MapPointDto } from '~/scripts/omniscience/contracts';
import { hullPath, placeLabels, type LabelCandidate } from '~/scripts/omniscience/peopleMap';
import { useOmniMapView, type MapBox, type ScreenBox } from '~/composables/useOmniMapView';

export interface MapTie { a: number; b: number; colour: string; width: number; faint: boolean }
export interface MapHull { key: string; colour: string; members: number[] }
export interface MapCaption { id: string; label: string; x: number; y: number }

/**
 * The people map's surface: everyone as a dot where the layout put them, drawn in the colours and sizes the page
 * chose, with names that fit, outlines, ties, look-alike lines, trails and rings for whoever is picked, pointed at or
 * found. It pans and zooms (wheel, drag, pinch, keys, buttons), says who is under the pointer through the `hover`
 * slot, and reports picks: a click, a shift-click to add, a dragged box in select mode (or with shift held).
 */
const props = withDefaults(defineProps<{
    points: MapPointDto[];
    /** Where to draw each person (today's map, or a past night while replaying). */
    xs: number[];
    ys: number[];
    fills: string[];
    /** Dot radius in pixels at the fitted zoom. */
    radii: number[];
    dim: boolean[];
    hidden: boolean[];
    hollow: boolean[];
    /** The name to write beside each dot. */
    names: string[];
    /** Who gets a name first when not all fit (indexes, most important first). */
    order: number[];
    selected: number[];
    focus?: number | null;
    matches?: number[];
    selfIndex?: number | null;
    showNames?: boolean;
    captions?: MapCaption[];
    hulls?: MapHull[];
    ties?: MapTie[];
    likeLines?: { a: number; b: number }[];
    trails?: { i: number; x: number; y: number }[];
    bridges?: { i: number; colour: string }[];
    boxMode?: boolean;
    expanded?: boolean;
    /** The box the whole map fits in: what "fit" frames and zoom is measured from. */
    home: MapBox;
    /** Where to open (from the link), as the centre and the zoom relative to fitted. */
    initial?: { cx: number; cy: number; rel: number } | null;
}>(), {
    focus: null, matches: () => [], selfIndex: null, showNames: true, captions: () => [], hulls: () => [], ties: () => [], likeLines: () => [], trails: () => [],
    bridges: () => [], boxMode: false, expanded: false, initial: null,
});

const emit = defineEmits<{
    hover: [index: number | null];
    select: [index: number, additive: boolean];
    box: [indexes: number[], additive: boolean];
    clear: [];
    caption: [id: string];
    expand: [on: boolean];
    view: [at: { cx: number; cy: number; rel: number }];
}>();

const frame = ref<HTMLElement | null>(null);
const view = useOmniMapView();
const hoverIndex = ref<number | null>(null);
const hoverAt = ref<{ x: number; y: number } | null>(null);
const box = ref<ScreenBox | null>(null);
const grabbing = ref(false);
let placedOnce = false;

const transform = computed(() => `translate(${view.size.w / 2 - view.view.cx * view.view.k} ${view.size.h / 2 - view.view.cy * view.view.k}) scale(${view.view.k})`);
/** Dots grow a little as you zoom in, so a close look has room to point at. */
const boost = computed(() => Math.min(2.2, Math.max(1, Math.sqrt(view.relK.value))));
const mapRadii = computed(() => props.radii.map(r => (r * boost.value) / view.view.k));

function screenOf(i: number): [number, number] { return view.toScreen(props.xs[i]!, props.ys[i]!); }
function onScreen(x: number, y: number, pad = 0): boolean { return x >= -pad && y >= -pad && x <= view.size.w + pad && y <= view.size.h + pad; }
function pxRadius(i: number): number { return props.radii[i]! * boost.value; }

/** The person under a point of the screen: the nearest dot within reach (a small dot is still easy to hit). */
function hit(sx: number, sy: number): number | null {
    let best: number | null = null, bestD = Infinity;
    for (let i = 0; i < props.xs.length; i++) {
        if (props.hidden[i]) continue;
        const [x, y] = screenOf(i);
        const d = Math.hypot(x - sx, y - sy);
        // A dimmed dot has to be clearly nearer to win over one that is not.
        if (d <= Math.max(12, pxRadius(i) + 5) && d < bestD - (props.dim[i] ? 4 : 0)) { best = i; bestD = d; }
    }
    return best;
}

// ── names ───────────────────────────────────────────────────────────────────
let measurer: CanvasRenderingContext2D | null = null;
const widths = new Map<string, number>();
function measure(text: string, strong: boolean): number {
    const key = (strong ? 'b' : 'n') + text;
    const known = widths.get(key);
    if (known != null) return known;
    if (!measurer && typeof document !== 'undefined') measurer = document.createElement('canvas').getContext('2d');
    let w = text.length * 6.4;
    if (measurer) {
        measurer.font = `${strong ? 650 : 500} 11.5px 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif`;
        w = measurer.measureText(text).width;
    }
    widths.set(key, w);
    return w;
}

const strongSet = computed(() => new Set<number>([...props.selected, ...props.matches, ...(props.focus != null ? [props.focus] : []), ...(hoverIndex.value != null ? [hoverIndex.value] : []),
    ...(props.selfIndex != null ? [props.selfIndex] : [])]));

const placed = computed(() => {
    const strong = strongSet.value;
    const cands: LabelCandidate[] = [];
    const push = (i: number, isStrong: boolean) => {
        if (props.hidden[i] || !props.names[i]) return;
        const [x, y] = screenOf(i);
        if (!onScreen(x, y)) return;
        cands.push({ i, x, y, r: pxRadius(i), text: props.names[i]!, strong: isStrong });
    };
    for (const i of strong) push(i, true);
    if (props.showNames) for (const i of props.order) if (!strong.has(i) && !props.dim[i]) push(i, false);
    const budget = Math.round((view.size.w * view.size.h) / 16000 * Math.min(2.5, Math.sqrt(view.relK.value)));
    const w = view.size.w, h = view.size.h;
    const taken: [number, number, number, number][] = [[w - 44, 0, w, 136]];
    if (view.relK.value > 1.6) taken.push([w - 166, h - 116, w, h]);
    return placeLabels(cands, w, h, measure, budget, taken);
});

// ── rings and outlines (screen space) ───────────────────────────────────────
function ring(x: number, y: number, r: number): string {
    return `M${(x - r).toFixed(1)},${y.toFixed(1)}a${r.toFixed(1)},${r.toFixed(1)} 0 1,0 ${(2 * r).toFixed(1)},0a${r.toFixed(1)},${r.toFixed(1)} 0 1,0 ${(-2 * r).toFixed(1)},0`;
}
function ringOf(i: number) {
    const [x, y] = screenOf(i);
    return onScreen(x, y, 20) && !props.hidden[i] ? { i, x, y, r: pxRadius(i) } : null;
}
const selectedRings = computed(() => props.selected.map(ringOf).filter((r): r is NonNullable<typeof r> => !!r));
const matchRings = computed(() => props.matches.map(ringOf).filter((r): r is NonNullable<typeof r> => !!r));
const selfRing = computed(() => (props.selfIndex != null ? ringOf(props.selfIndex) : null));
const hoverRing = computed(() => {
    const i = hoverIndex.value ?? props.focus;
    return i != null ? ringOf(i) : null;
});
const bridgeRings = computed(() => props.bridges.map(b => ({ ...ringOf(b.i), colour: b.colour })).filter((r): r is { i: number; x: number; y: number; r: number; colour: string } => r.x != null));
const hullPaths = computed(() => props.hulls.map(h => ({
    key: h.key, colour: h.colour, d: hullPath(h.members.filter(i => !props.hidden[i]).map(i => screenOf(i))),
})).filter(h => h.d));
const captions = computed(() => props.captions.map(c => {
    const [x, y] = view.toScreen(c.x, c.y);
    return { ...c, x, y };
}).filter(c => onScreen(c.x, c.y, -10)));

const miniDots = computed(() => {
    const s = Math.max(props.home.x1 - props.home.x0, props.home.y1 - props.home.y0) * 0.012;
    return props.xs.map((x, i) => (props.hidden[i] ? '' : `M${x.toFixed(4)},${props.ys[i]!.toFixed(4)}h${s}v${s}h${-s}Z`)).join('');
});

// ── the hover card ──────────────────────────────────────────────────────────
const cardStyle = computed(() => {
    const at = hoverAt.value!;
    const right = at.x > view.size.w - 300, below = at.y < view.size.h * 0.55;
    return {
        left: right ? undefined : `${at.x + 16}px`, right: right ? `${view.size.w - at.x + 16}px` : undefined,
        top: below ? `${at.y + 14}px` : undefined, bottom: below ? undefined : `${view.size.h - at.y + 14}px`,
    };
});

function setHover(i: number | null, at: { x: number; y: number } | null) {
    if (hoverIndex.value !== i) emit('hover', i);
    hoverIndex.value = i;
    hoverAt.value = at;
}

// ── gestures and keys ───────────────────────────────────────────────────────
function boxed(b: ScreenBox): number[] {
    const out: number[] = [];
    for (let i = 0; i < props.xs.length; i++) {
        if (props.hidden[i]) continue;
        const [x, y] = screenOf(i);
        if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) out.push(i);
    }
    return out;
}

function onKey(e: KeyboardEvent) {
    if ((e.target as HTMLElement) !== frame.value) return;
    const step = 80;
    switch (e.key) {
        case 'ArrowLeft': view.panBy(step, 0); break;
        case 'ArrowRight': view.panBy(-step, 0); break;
        case 'ArrowUp': view.panBy(0, step); break;
        case 'ArrowDown': view.panBy(0, -step); break;
        case '+': case '=': view.zoomAt(1.4); break;
        case '-': case '_': view.zoomAt(1 / 1.4); break;
        case '0': view.fit(); break;
        case 'Escape': emit('clear'); break;
        default: return;
    }
    e.preventDefault();
}

function onMini(e: MouseEvent) {
    const svg = e.currentTarget as SVGSVGElement;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const m = svg.getScreenCTM();
    if (!m) return;
    const at = pt.matrixTransform(m.inverse());
    view.flyTo(at.x, at.y, view.relK.value);
}

let observer: ResizeObserver | null = null;
let viewTimer: ReturnType<typeof setTimeout> | null = null;

function placeHome(first: boolean) {
    view.setHome(props.home);
    if (first && props.initial) {
        Object.assign(view.view, { cx: props.initial.cx, cy: props.initial.cy, k: view.fitK.value * Math.max(0.5, Math.min(60, props.initial.rel)) });
    } else if (first || Math.abs(view.relK.value - 1) < 0.02) view.fit(false);
}

onMounted(() => {
    const el = frame.value!;
    const measureFrame = () => {
        const r = el.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) return;
        const wasHome = Math.abs(view.relK.value - 1) < 0.02;
        view.size.w = Math.round(r.width);
        view.size.h = Math.round(r.height);
        view.setHome(props.home);
        if (!placedOnce) { placeHome(true); placedOnce = true; }
        else if (wasHome) view.fit(false);
    };
    measureFrame();
    observer = new ResizeObserver(measureFrame);
    observer.observe(el);
    view.attach(el, {
        boxes: e => props.boxMode || e.shiftKey,
        hover: (x, y) => {
            const i = hit(x, y);
            setHover(i, i == null ? null : { x, y });
        },
        leave: () => setHover(null, null),
        click: (x, y, e) => {
            el.focus({ preventScroll: true });
            const i = hit(x, y);
            if (i != null) emit('select', i, e.shiftKey || e.ctrlKey || e.metaKey);
            else if (!e.shiftKey) emit('clear');
        },
        box: (b, done, e) => {
            box.value = done ? null : b;
            if (done && b.x1 - b.x0 > 3) emit('box', boxed(b), e.shiftKey || !props.boxMode ? true : e.ctrlKey || e.metaKey);
        },
    });
    el.addEventListener('pointerdown', () => { grabbing.value = !props.boxMode; });
    el.addEventListener('pointerup', () => { grabbing.value = false; });
});

onBeforeUnmount(() => {
    observer?.disconnect();
    if (viewTimer) clearTimeout(viewTimer);
});

watch(() => props.home, (now, before) => {
    if (!before || now.x0 !== before.x0 || now.x1 !== before.x1 || now.y0 !== before.y0 || now.y1 !== before.y1) placeHome(!placedOnce);
});

// The view goes into the link once it settles, so a reload or a shared link opens where you were.
watch(() => [view.view.cx, view.view.cy, view.view.k], () => {
    if (viewTimer) clearTimeout(viewTimer);
    viewTimer = setTimeout(() => emit('view', { cx: view.view.cx, cy: view.view.cy, rel: view.relK.value }), 450);
    if (hoverIndex.value != null && hoverAt.value) {
        const [x, y] = screenOf(hoverIndex.value);
        hoverAt.value = { x, y };
    }
});

/** Bounds of some people, in map units. */
function boundsOf(indexes: number[]): MapBox | null {
    const shown = indexes.filter(i => !props.hidden[i]);
    if (!shown.length) return null;
    const xs = shown.map(i => props.xs[i]!), ys = shown.map(i => props.ys[i]!);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

defineExpose({
    /** Brings someone into view, zooming in if the map is zoomed out. */
    flyTo(i: number) { view.flyTo(props.xs[i]!, props.ys[i]!); },
    /** Frames a group of people. */
    frame(indexes: number[]) {
        const b = boundsOf(indexes);
        if (!b) return;
        if (indexes.length === 1) view.flyTo(b.x0, b.y0);
        else view.fitTo(b);
    },
    fit() { view.fit(); },
});
</script>

<style scoped>
.omni-map { position: relative; height: min(68vh, 640px); min-height: 320px; overflow: hidden; border-radius: 10px; background: var(--omni-inset); border: 1px solid var(--omni-line);
    touch-action: none; user-select: none; cursor: grab; outline: none; }
.omni-map:focus-visible { box-shadow: 0 0 0 2px rgba(159, 143, 255, 0.55); }
.omni-map.expanded { height: calc(100vh - 150px); }
.omni-map.grabbing { cursor: grabbing; }
.omni-map.boxing { cursor: crosshair; }
.surface { display: block; position: absolute; inset: 0; }

.hulls path { fill-opacity: 0.07; stroke-opacity: 0.16; stroke-width: 26px; stroke-linejoin: round; stroke-linecap: round; pointer-events: none; }

.rings path { fill: none; pointer-events: none; }
.rings .picked { stroke: var(--omni-accent); stroke-width: 2.2px; }
.rings .hover { stroke: #fff; stroke-width: 1.5px; stroke-opacity: 0.85; }
.rings .match { stroke: var(--omni-warning); stroke-width: 1.8px; }
.rings .self { stroke: var(--omni-accent-2); stroke-width: 1.6px; stroke-dasharray: 3 2; }
.rings .bridge { stroke-width: 1.6px; stroke-opacity: 0.9; }

.labels text, .captions text { font-size: 11.5px; paint-order: stroke; stroke: var(--omni-inset); stroke-width: 3.5px; stroke-linejoin: round; pointer-events: none; }
.labels text { fill: var(--omni-text-2); font-weight: 500; }
.labels text.strong { fill: var(--omni-text); font-weight: 650; }
.captions text { fill: var(--omni-muted); font-size: 12px; font-style: italic; letter-spacing: 0.01em; pointer-events: auto; cursor: pointer; }
.captions text:hover { fill: var(--omni-text); }
.box { fill: rgba(159, 143, 255, 0.1); stroke: var(--omni-accent); stroke-width: 1px; stroke-dasharray: 4 3; }

.tools { position: absolute; top: 8px; right: 8px; display: flex; flex-direction: column; gap: 4px; }
.tools .tool { width: 28px; padding: 0; font-size: 14px; }
.mini { position: absolute; right: 8px; bottom: 8px; width: 150px; height: 100px; border: 1px solid var(--omni-line-strong); border-radius: 7px; background: rgba(16, 18, 24, 0.92); cursor: pointer; }
.mini-dots { fill: var(--omni-muted); }
@container omni (max-width: 480px) {
    .mini { width: 104px; height: 70px; }
    .omni-map { height: min(62vh, 520px); }
}
.mini-view { fill: rgba(159, 143, 255, 0.12); stroke: var(--omni-accent); stroke-width: 1px; }
</style>
