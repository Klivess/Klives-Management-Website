<template>
    <div class="explorer" data-testid="people-map-explorer">
        <OmniscienceV3PeopleMapControls v-model:find="find" :state="state" :modes="modes" :trait-keys="traitKeys" :options="filterOptions" :max-messages="maxMessages"
                                        :filter-count="filterCount" :isolating="isolated.length > 0" :shown="shownCount" :total="points.length" :found="found"
                                        :can-close="canClose" @pick="onFindPick" @clear-filters="clearFilters" />

        <div v-if="missing.length" class="omni-banner info" data-testid="map-missing">
            <span><template v-for="(id, n) in missing" :key="id"><template v-if="n">, </template><NuxtLink :to="omniPersonLink(id)">{{ nameOfId(id) }}</NuxtLink></template>
                {{ missing.length === 1 ? 'is' : 'are' }} not on the map: it places people with at least {{ omniCount(map.minMessages ?? 50) }} messages in a year, and nobody whose analysis is switched off.</span>
            <button class="omni-btn ghost sm" type="button" @click="state.person = selectedIds.join(',')">Dismiss</button>
        </div>

        <div class="omni-grid sidebar body">
            <div class="main">
                <OmniscienceV3DataTable v-if="state.as === 'list'" :rows="rows" :columns="columns" :row-key="r => r.personId" label="people" selectable pinned
                                        :selected-key="selectedIds[0] ?? null" default-sort="messages" data-testid="map-list" @select="select($event.i, false)">
                    <template #cell-name="{ row }">
                        <span class="listwho"><span class="omni-swatch" :class="{ hollow: hollow[row.i] }" :style="{ '--swatch': fills[row.i] }"></span>
                            <NuxtLink :to="omniPersonLink(row.personId)" @click.stop>{{ row.name }}</NuxtLink></span>
                    </template>
                    <template #cell-messages="{ row }">{{ omniCount(row.messages) }}</template>
                    <template #cell-msgs30="{ row }">{{ row.msgs30 == null ? '—' : omniCount(row.msgs30) }}</template>
                    <template #cell-lastSeenMs="{ row }"><OmniscienceV3Time v-if="row.lastSeenMs" :ms="row.lastSeenMs" mode="age" /><span v-else class="omni-muted">—</span></template>
                    <template #cell-closeness="{ row }">{{ row.closeness == null ? '—' : omniPercent(row.closeness) }}</template>
                </OmniscienceV3DataTable>

                <OmniscienceV3PeopleMap v-else ref="mapRef" :points="points" :xs="positions.xs" :ys="positions.ys" :fills="fills" :radii="radiiPx" :dim="dim" :hidden="hiddenAll"
                                        :hollow="hollow" :names="names" :order="order" :selected="selected" :focus="focus" :matches="matchRings" :self-index="selfIndex"
                                        :show-names="layerSet.has('names')" :captions="captions" :hulls="hulls" :ties="tieLines" :like-lines="likeLines" :trails="trails"
                                        :bridges="bridgeRings" :box-mode="state.pick === '1'" :expanded="expanded" :home="home" :initial="initialView"
                                        @hover="hovered = $event" @select="select" @box="onBox" @clear="state.person = ''" @caption="frameHood" @expand="expanded = $event" @view="onView">
                    <template #hover="{ index: i }">
                        <div class="who"><span class="omni-swatch" :class="{ hollow: hollow[i] }" :style="{ '--swatch': fills[i] }"></span>{{ names[i] }}
                            <span v-if="points[i]!.isSelf" class="omni-chip sm accent">you</span></div>
                        <div v-for="(line, n) in describe(i)" :key="n" class="line" :class="{ muted: n > 1 }">{{ line }}</div>
                        <div v-if="apartOf(i).length" class="tags"><span v-for="t in apartOf(i)" :key="t" class="omni-chip sm">{{ t }}</span></div>
                        <div class="line muted hint">{{ selectedIds.includes(points[i]!.personId) ? 'Picked' : 'Click to pick · shift-click to add' }}</div>
                    </template>
                </OmniscienceV3PeopleMap>

                <div class="legendbar" data-testid="map-legend">
                    <p v-if="scheme.hint" class="omni-muted hintline">{{ scheme.hint }}</p>
                    <div v-else-if="scheme.kind === 'category'" class="omni-legend">
                        <button v-for="r in scheme.rows" :key="r.key" type="button" class="row" :class="{ off: isolated.length > 0 && !isolated.includes(r.key) }"
                                :aria-pressed="isolated.includes(r.key)" :title="`Show only ${r.label} (shift-click to add)`" :data-testid="`legend-${r.key}`"
                                @click="toggleOnly(r.key, $event.shiftKey)" @pointerenter="legendHover = r.key" @pointerleave="legendHover = null">
                            <span class="omni-swatch" :class="{ hollow: r.hollow }" :style="{ '--swatch': r.colour }"></span>
                            <span class="text">{{ r.label }}</span><span class="n">{{ omniCount(r.count) }}</span>
                        </button>
                        <button v-if="isolated.length" type="button" class="omni-btn ghost sm" data-testid="legend-all" @click="state.only = ''">Show everyone</button>
                    </div>
                    <div v-else class="omni-legend">
                        <span class="scale">
                            <span class="omni-muted">{{ scheme.low }}</span>
                            <span class="bar" :style="{ background: `linear-gradient(90deg, ${(scheme.stops ?? []).join(', ')})` }"></span>
                            <span class="omni-muted">{{ scheme.high }}</span>
                        </span>
                        <span v-if="scheme.missing && scheme.missing.count > 0" class="row"><span class="omni-swatch" :style="{ '--swatch': NONE }"></span><span class="text">{{ scheme.missing.label }}</span><span class="n">{{ omniCount(scheme.missing.count) }}</span></span>
                        <span v-if="colour === 'like' && likeness.loading.value" class="note">Comparing everyone…</span>
                        <span v-if="colour === 'like' && likeness.error.value" class="note">{{ likeness.error.value.message }}</span>
                    </div>
                    <p class="omni-muted meaning">{{ scheme.title }}. {{ sizeTitle(sizeMode, points) }}. Position is likeness: people who write about the same things, in the same tone,
                        style and hours sit close together, and a place carries over from night to night, so someone who moves really changed.</p>
                    <p v-if="layerSet.has('ties') && tiesRes.error.value" class="omni-muted meaning">Ties could not be read: {{ tiesRes.error.value.message }}</p>
                    <p v-if="layerSet.has('trails') && historyRes.error.value" class="omni-muted meaning">The past nights could not be read: {{ historyRes.error.value.message }}</p>
                </div>

                <div v-if="replayable && state.as !== 'list'" class="scrub" data-testid="map-replay">
                    <button class="omni-btn sm" type="button" :aria-label="playing ? 'Pause' : 'Replay the nights'" @click="togglePlay">{{ playing ? '❚❚' : '▶' }}</button>
                    <input class="omni-range" type="range" min="0" :max="nights.length - 1" step="0.01" :value="replayAt ?? nights.length - 1" aria-label="Night"
                           @input="onScrub(Number(($event.target as HTMLInputElement).value))" />
                    <span class="night">{{ replayAt == null ? 'Last night' : nightLabel(nights[Math.round(replayAt)]) }}</span>
                </div>
            </div>

            <OmniscienceV3PeopleMapPanel :map="map" :circles="circles" :circle-colour="circleColour" :hood-colour="hoodColour" :selected="selected" :isolated="colour === 'circle' ? isolated : []"
                                         @select="select" @focus="focus = $event" @isolate="isolateCircle" @outline="legendHover = $event" @hood="frameHood"
                                         @frame="frame" @like="state.colour = 'like'" @peek="peekId = $event" @compare="openCompare" @tactic="sendToTactic" @clear="state.person = ''" />
        </div>

        <OmniscienceV3PersonPeek :person-id="peekId || null" on-map @close="peekId = ''" />
        <OmniscienceV3PairCompare :open="comparing" :a="cards[0] ?? null" :b="cards[1] ?? null" @close="comparing = false" />
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { OMNI_BASE, omniGet } from '~/scripts/omniscience/api';
import type { CommunitiesDto, MapHistoryDto, MapResemblanceDto, MapTiesDto, MapTrackDto, PeopleMapDto, PersonCardDto, PersonCardsDto } from '~/scripts/omniscience/contracts';
import type { OmniOption } from '~/scripts/omniscience/filters';
import { omniCount, omniPercent } from '~/scripts/omniscience/format';
import {
    activeBucket, circleColours, colourScheme, COLOUR_MODES, DEFAULT_LAYERS, filterActive, fold, hoodColours, mapCircles, nightLabel, NONE, OTHER, passes, radii, sizeTitle, topTraits,
    type LikePart, type MapColour, type MapFilter, type MapLayer, type MapSize,
} from '~/scripts/omniscience/peopleMap';
import { omniPersonLabel, omniPersonLink, omniPlatformLabel, useOmniCarry, useOmniNames, useOmniResource, useOmniUrlState } from '~/composables/useOmniscienceV3';
import type { TableColumn } from '~/components/OmniscienceV3/DataTable.vue';
import type { MapHull, MapTie } from '~/components/OmniscienceV3/PeopleMap.vue';

/**
 * The people map, whole: the controls, the map (or the same people as a list), the legend, the replay of past nights
 * and the panel, all driven by one set of choices kept in the link. It reads the map it is given and fetches the rest
 * only when a choice needs it: ties when they are drawn, likeness when everyone is coloured by it, past nights when
 * movement is shown.
 */
const props = defineProps<{ map: PeopleMapDto; communities?: CommunitiesDto | null }>();

const router = useRouter();
const carry = useOmniCarry();
const mapRef = ref<{ flyTo: (i: number) => void; frame: (indexes: number[]) => void; fit: () => void } | null>(null);
const now = Date.now();
const DEFAULTS = {
    colour: 'circle', part: 'overall', trait: '', size: 'messages', layers: DEFAULT_LAYERS, since: '1', only: '',
    circles: '', places: '', platforms: '', tiers: '', min: '', active: '', hide: '', pick: '', as: 'map', person: '', z: '',
};
const { state } = useOmniUrlState(DEFAULTS);
const list = (v: string) => (v ? v.split(',').filter(Boolean) : []);

// ── what there is ───────────────────────────────────────────────────────────
const points = computed(() => props.map.points);
const index = computed(() => new Map(points.value.map((p, i) => [p.personId, i] as const)));
const circles = computed(() => mapCircles(props.map, props.communities));
const circleById = computed(() => new Map(circles.value.map(c => [c.communityId, c])));
const circleColour = computed(() => circleColours(circles.value));
const hoods = computed(() => props.map.hoods ?? []);
const hoodColour = computed(() => hoodColours(hoods.value));
const placeIds = computed(() => (props.map.places ?? []).map(p => p.guildId));
const traitKeys = computed(() => props.map.traitKeys ?? []);
const layerSet = computed(() => new Set(list(state.layers) as MapLayer[]));
const selfIndex = computed(() => {
    const i = points.value.findIndex(p => p.isSelf);
    return i < 0 ? null : i;
});
const names = computed(() => points.value.map(p => (p.isSelf ? 'You' : omniPersonLabel(p.name))));
const canClose = computed(() => points.value.some(p => p.closeness != null));
const maxMessages = computed(() => Math.max(0, ...points.value.map(p => p.messages)));

/** A colour or size the data cannot support (an older server, nobody tied to Klives) is not offered. */
const modes = computed(() => COLOUR_MODES.filter(m => {
    const any = (f: (p: (typeof points.value)[number]) => unknown) => points.value.some(p => f(p) != null && f(p) !== false);
    switch (m.value) {
        case 'hood': return hoods.value.length > 0;
        case 'like': return !!props.map.traitKeys;
        case 'close': return canClose.value;
        case 'trend': return any(p => p.msgs30);
        case 'active': return any(p => p.lastSeenMs);
        case 'mood': return any(p => p.mood);
        case 'platform': return points.value.some(p => p.platforms?.length);
        case 'tier': return any(p => p.tier);
        case 'trait': return traitKeys.value.length > 0;
        default: return true;
    }
}));
const colour = computed<MapColour>(() => (modes.value.some(m => m.value === state.colour) ? (state.colour as MapColour) : 'circle'));
const sizeMode = computed<MapSize>(() => (['messages', 'recent', 'same'].includes(state.size) || (state.size === 'close' && canClose.value) ? (state.size as MapSize) : 'messages'));

// ── who is picked ───────────────────────────────────────────────────────────
const selectedIds = computed(() => list(state.person).filter(id => index.value.has(id)));
const selected = computed(() => selectedIds.value.map(id => index.value.get(id)!));
const hovered = ref<number | null>(null);
const focus = ref<number | null>(null);

function select(i: number, additive: boolean) {
    const id = points.value[i]?.personId;
    if (!id) return;
    const current = selectedIds.value;
    if (!additive) state.person = id;
    else state.person = (current.includes(id) ? current.filter(x => x !== id) : [...current, id]).join(',');
}
function onBox(indexes: number[], additive: boolean) {
    const ids = indexes.map(i => points.value[i]!.personId);
    state.person = (additive ? [...new Set([...selectedIds.value, ...ids])] : ids).join(',');
}

// ── likeness to the picked person ───────────────────────────────────────────
const likeRef = computed(() => (colour.value === 'like' ? selectedIds.value[0] ?? null : null));
const likeness = useOmniResource(signal => (likeRef.value ? omniGet<MapResemblanceDto>('insights/map/resemblance', { personId: likeRef.value }, signal) : Promise.resolve(null as MapResemblanceDto | null)));
watch(likeRef, () => { likeness.data.value = null; void likeness.refresh(); });
const likenessMap = computed(() => (likeRef.value && likeness.data.value ? new Map(likeness.data.value.people.map(l => [l.personId, l])) : null));

// ── what colour means ───────────────────────────────────────────────────────
const scheme = computed(() => colourScheme(colour.value, {
    map: props.map, circles: circles.value, now, part: state.part as LikePart, trait: state.trait, likeness: likenessMap.value, likeRef: likeRef.value,
    likeName: likeRef.value ? names.value[index.value.get(likeRef.value)!] ?? null : null, platformLabel: omniPlatformLabel,
}));
const keyOf = (i: number) => scheme.value.keyOf?.(i) ?? '';
/** Legend rows shown on their own; keys left over from another colour are ignored, not cleared, so switching back keeps them. */
const isolated = computed(() => (scheme.value.kind === 'category' ? list(state.only).filter(k => scheme.value.rows.some(r => r.key === k)) : []));
function toggleOnly(key: string, additive: boolean) {
    const current = isolated.value;
    if (additive) state.only = (current.includes(key) ? current.filter(k => k !== key) : [...current, key]).join(',');
    else state.only = current.length === 1 && current[0] === key ? '' : key;
}
function isolateCircle(id: string) {
    state.only = colour.value === 'circle' && isolated.value.length === 1 && isolated.value[0] === id ? '' : id;
    state.colour = 'circle';
}
const fills = computed(() => points.value.map((_, i) => scheme.value.colourOf(i)));
const hollow = computed(() => {
    const keys = new Set(scheme.value.rows.filter(r => r.hollow).map(r => r.key));
    return points.value.map((_, i) => keys.has(keyOf(i)));
});
const radiiPx = computed(() => radii(points.value, sizeMode.value));
const order = computed(() => points.value.map((_, i) => i).sort((a, b) => radiiPx.value[b]! - radiiPx.value[a]! || a - b));

// ── who is shown ────────────────────────────────────────────────────────────
const filter = computed<MapFilter>(() => ({
    circles: list(state.circles), places: list(state.places), platforms: list(state.platforms), tiers: list(state.tiers), min: Number(state.min) || 0, activeDays: Number(state.active) || 0,
}));
const filterCount = computed(() => filterActive(filter.value));
const keep = computed(() => points.value.map(p => passes(p, filter.value, placeIds.value, now)));
const dim = computed(() => points.value.map((_, i) => !keep.value[i] || (isolated.value.length > 0 && !isolated.value.includes(keyOf(i)))));
const shownCount = computed(() => dim.value.filter(d => !d).length);
function clearFilters() { Object.assign(state, { circles: '', places: '', platforms: '', tiers: '', min: '', active: '', hide: '' }); }

const filterOptions = computed(() => {
    const count = (f: (p: (typeof points.value)[number]) => string[]) => {
        const n = new Map<string, number>();
        for (const p of points.value) for (const k of f(p)) n.set(k, (n.get(k) ?? 0) + 1);
        return n;
    };
    const byCircle = count(p => [p.communityId ?? 'none']);
    const byPlace = count(p => (p.places ?? []).map(i => placeIds.value[i] ?? '').filter(Boolean));
    const byPlatform = count(p => p.platforms ?? []);
    const byTier = count(p => (p.tier ? [p.tier] : []));
    const opts = (n: Map<string, number>, label: (k: string) => string): OmniOption[] => [...n.entries()].sort((a, b) => b[1] - a[1])
        .map(([id, c]) => ({ id, label: label(id), count: c, detail: `${c} on the map` }));
    const placeName = new Map((props.map.places ?? []).map(p => [p.guildId, p.name]));
    return {
        circles: opts(byCircle, id => (id === 'none' ? 'In no circle' : circleById.value.get(id)?.label ?? 'A circle')),
        places: opts(byPlace, id => placeName.get(id) ?? 'A server with no name'),
        platforms: opts(byPlatform, omniPlatformLabel),
        tiers: opts(byTier, t => (t === 'watch' ? 'Watched' : t[0]!.toUpperCase() + t.slice(1))),
    };
});

// ── finding someone ─────────────────────────────────────────────────────────
const find = ref('');
const folded = computed(() => points.value.map(p => fold(p.isSelf ? `you ${p.name ?? ''}` : p.name ?? '')));
const matches = computed(() => {
    const q = fold(find.value.trim());
    if (!q) return [];
    return folded.value.map((n, i) => (n.includes(q) ? i : -1)).filter(i => i >= 0).sort((a, b) => Number(!folded.value[a]!.startsWith(q)) - Number(!folded.value[b]!.startsWith(q)) || a - b);
});
const matchRings = computed(() => (find.value.trim().length >= 2 ? matches.value.slice(0, 40) : []));
const found = computed(() => matches.value.slice(0, 8).map(i => ({ i, label: names.value[i]!, detail: circleName(points.value[i]!.communityId), colour: fills.value[i]! })));
function onFindPick(i: number) {
    select(i, false);
    find.value = '';
    if (state.as === 'list') state.as = 'map';
    setTimeout(() => mapRef.value?.flyTo(i), 0);
}
function circleName(id: string | null | undefined): string { return id ? circleById.value.get(id)?.label ?? 'a smaller circle' : 'in no circle'; }

// ── the past nights ─────────────────────────────────────────────────────────
const historyRes = useOmniResource(signal => (layerSet.value.has('trails') ? omniGet<MapHistoryDto>('insights/map/history', { days: 30 }, signal) : Promise.resolve(null as MapHistoryDto | null)));
watch(() => layerSet.value.has('trails'), on => { if (on && !historyRes.data.value) void historyRes.refresh(); if (!on) stopReplay(); });
const nights = computed(() => historyRes.data.value?.days ?? []);
const tracks = computed(() => new Map<string, MapTrackDto>((historyRes.data.value?.people ?? []).map(t => [t.personId, t])));
const replayable = computed(() => layerSet.value.has('trails') && nights.value.length >= 2);
const replayAt = ref<number | null>(null);
const playing = ref(false);
let playFrame = 0;

/** Where each person is drawn: today's map, or (while replaying) between the two nights either side of the slider. */
const positions = computed(() => {
    const at = replayAt.value;
    if (at == null) return { xs: points.value.map(p => p.x), ys: points.value.map(p => p.y), missing: null as boolean[] | null };
    const lo = Math.floor(at), hi = Math.min(lo + 1, nights.value.length - 1), f = at - lo;
    const xs: number[] = [], ys: number[] = [], missing: boolean[] = [];
    points.value.forEach((p, i) => {
        const t = tracks.value.get(p.personId);
        const ax = t?.x[lo] as number | null | undefined, ay = t?.y[lo] as number | null | undefined, bx = t?.x[hi] as number | null | undefined, by = t?.y[hi] as number | null | undefined;
        if (ax != null && ay != null && bx != null && by != null) { xs[i] = ax + (bx - ax) * f; ys[i] = ay + (by - ay) * f; missing[i] = false; }
        else if (ax != null && ay != null) { xs[i] = ax; ys[i] = ay; missing[i] = false; }
        else if (bx != null && by != null) { xs[i] = bx; ys[i] = by; missing[i] = f < 0.5; }
        else { xs[i] = p.x; ys[i] = p.y; missing[i] = true; }
    });
    return { xs, ys, missing };
});
const hiddenAll = computed(() => points.value.map((_, i) => (state.hide === '1' && dim.value[i]) || !!positions.value.missing?.[i]));

function stopReplay() {
    if (playFrame) cancelAnimationFrame(playFrame);
    playFrame = 0;
    playing.value = false;
    replayAt.value = null;
}
function onScrub(v: number) {
    if (playFrame) cancelAnimationFrame(playFrame);
    playing.value = false;
    replayAt.value = v >= nights.value.length - 1 - 0.005 ? null : v;
}
function togglePlay() {
    if (playing.value) {
        if (playFrame) cancelAnimationFrame(playFrame);
        playFrame = 0;
        playing.value = false;
        return;
    }
    const last = nights.value.length - 1;
    let at = replayAt.value == null || replayAt.value >= last ? 0 : replayAt.value;
    const perNight = Math.max(250, Math.min(900, 6000 / last));
    let before = performance.now();
    playing.value = true;
    const step = (t: number) => {
        at += (t - before) / perNight;
        before = t;
        if (at >= last) { stopReplay(); return; }
        replayAt.value = at;
        playFrame = requestAnimationFrame(step);
    };
    playFrame = requestAnimationFrame(step);
}
onBeforeUnmount(() => { if (playFrame) cancelAnimationFrame(playFrame); });

// ── layers ──────────────────────────────────────────────────────────────────
const tiesRes = useOmniResource(signal => (layerSet.value.has('ties') ? omniGet<MapTiesDto>('insights/map/ties', { per: 3 }, signal) : Promise.resolve(null as MapTiesDto | null)));
watch(() => layerSet.value.has('ties'), on => { if (on && !tiesRes.data.value) void tiesRes.refresh(); });
const TREND: Record<string, string> = { closer: '#55d39a', new: '#5fd3ff', drifting: '#f2b94b', quiet: '#5c6278' };
const centre = computed(() => hovered.value ?? focus.value ?? (selected.value.length === 1 ? selected.value[0]! : null));
const tieLines = computed<MapTie[]>(() => {
    const ties = layerSet.value.has('ties') ? tiesRes.data.value?.ties ?? [] : [];
    if (!ties.length) return [];
    const max = Math.max(1e-6, ...ties.map(t => t.closeness));
    const c = centre.value;
    return ties.flatMap(t => {
        const a = index.value.get(t.a), b = index.value.get(t.b);
        if (a == null || b == null || hiddenAll.value[a] || hiddenAll.value[b]) return [];
        const involved = c == null ? !(dim.value[a] && dim.value[b]) : a === c || b === c;
        return [{ a, b, colour: TREND[t.trend] ?? '#9aa0b8', width: 0.7 + 2.6 * Math.sqrt(t.closeness / max), faint: !involved }];
    });
});
const likeLines = computed(() => {
    const from = centre.value;
    if (!layerSet.value.has('like') || from == null) return [];
    return (points.value[from]?.near ?? []).filter(j => !hiddenAll.value[j]).map(j => ({ a: from, b: j }));
});
const trails = computed(() => {
    if (!layerSet.value.has('trails') || replayAt.value != null) return [];
    const out: { i: number; x: number; y: number }[] = [];
    if (state.since === '1' || !nights.value.length) {
        points.value.forEach((p, i) => {
            if (p.prevX != null && p.prevY != null && !hiddenAll.value[i] && Math.hypot(p.x - p.prevX, p.y - p.prevY) > 0.004) out.push({ i, x: p.prevX, y: p.prevY });
        });
        return out;
    }
    const back = Math.max(0, nights.value.length - 1 - Number(state.since));
    points.value.forEach((p, i) => {
        const t = tracks.value.get(p.personId);
        const x = t?.x[back] as number | null | undefined, y = t?.y[back] as number | null | undefined;
        if (x != null && y != null && !hiddenAll.value[i] && Math.hypot(p.x - x, p.y - y) > 0.004) out.push({ i, x, y });
    });
    return out;
});
const bridgeRings = computed(() => (layerSet.value.has('bridges')
    ? points.value.flatMap((p, i) => (p.bridgeTo && !hiddenAll.value[i] ? [{ i, colour: circleColour.value.get(p.bridgeTo) ?? OTHER }] : []))
    : []));
const captions = computed(() => (layerSet.value.has('hoods') ? hoods.value.map(h => ({ id: h.hoodId, label: h.label, x: h.x, y: h.y })) : []));
const legendHover = ref<string | null>(null);
const hulls = computed<MapHull[]>(() => {
    const keys = new Set<string>();
    if (layerSet.value.has('outlines')) for (const id of circleColour.value.keys()) keys.add(`c:${id}`);
    if (colour.value === 'circle') for (const k of isolated.value) keys.add(`c:${k}`);
    if (colour.value === 'hood') for (const k of isolated.value) keys.add(`h:${k}`);
    if (legendHover.value && (colour.value === 'circle' || colour.value === 'hood')) keys.add(`${colour.value === 'hood' ? 'h' : 'c'}:${legendHover.value}`);
    return [...keys].filter(k => !/:(none|other)$/.test(k)).map(k => {
        const hood = k.startsWith('h:'), id = k.slice(2);
        const members = points.value.map((p, i) => ((hood ? p.hood : p.communityId) === id && !hiddenAll.value[i] ? i : -1)).filter(i => i >= 0);
        return { key: k, colour: (hood ? hoodColour.value.get(id) : circleColour.value.get(id)) ?? OTHER, members };
    }).filter(h => h.members.length > 0);
});
const expanded = ref(false);

// ── where the map opens, and framing ────────────────────────────────────────
const home = computed(() => {
    const xs = points.value.map(p => p.x), ys = points.value.map(p => p.y);
    if (!xs.length) return { x0: -1, y0: -1, x1: 1, y1: 1 };
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const pad = Math.max(x1 - x0, y1 - y0, 1e-6) * 0.04;
    return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
});
const initialView = (() => {
    const [cx, cy, rel] = state.z.split(',').map(Number);
    return state.z && Number.isFinite(cx) && Number.isFinite(cy) && Number.isFinite(rel) ? { cx: cx!, cy: cy!, rel: rel! } : null;
})();
function onView(at: { cx: number; cy: number; rel: number }) {
    const h = home.value, mid = [(h.x0 + h.x1) / 2, (h.y0 + h.y1) / 2];
    const atHome = Math.abs(at.rel - 1) < 0.02 && Math.hypot(at.cx - mid[0]!, at.cy - mid[1]!) < (h.x1 - h.x0) * 0.01;
    state.z = atHome ? '' : `${at.cx.toFixed(4)},${at.cy.toFixed(4)},${at.rel.toFixed(2)}`;
}
function frame(indexes: number[]) {
    if (state.as === 'list') state.as = 'map';
    setTimeout(() => mapRef.value?.frame(indexes), 0);
}
function frameHood(id: string) { frame(points.value.map((p, i) => (p.hood === id ? i : -1)).filter(i => i >= 0)); }
// Opened from a link that names someone ("Show on the map"): go to them.
if (typeof window !== 'undefined' && selected.value.length === 1 && !initialView) setTimeout(() => mapRef.value?.flyTo(selected.value[0]!), 60);

// Someone the link names who is not on the map (too few messages, or switched off): said so, by name.
const { want: wantNames, name: nameOfId } = useOmniNames();
const missing = computed(() => list(state.person).filter(id => !index.value.has(id)));
watch(missing, ids => { if (ids.length) wantNames(ids); }, { immediate: true });

// ── the hover card ──────────────────────────────────────────────────────────
function describe(i: number): string[] {
    const p = points.value[i]!;
    const lines: string[] = [];
    const circle = p.communityId ? circleName(p.communityId) : 'In no circle';
    const hood = p.hood ? hoods.value.find(h => h.hoodId === p.hood)?.label : null;
    lines.push(hood ? `${circle} · ${hood}` : circle);
    const msgs = `${omniCount(p.messages)} messages this year${p.msgs30 != null ? `, ${omniCount(p.msgs30)} in the last 30 days` : ''}`;
    lines.push(msgs);
    const seen = p.lastSeenMs ? `last seen ${ACTIVE_WORDS[activeBucket(p.lastSeenMs, now)] ?? ''}` : '';
    const where = (p.places ?? []).slice(0, 1).map(k => props.map.places?.[k]?.name).filter(Boolean)[0];
    const on = p.platforms?.length ? `on ${p.platforms.map(omniPlatformLabel).join(', ')}` : '';
    const third = [seen, on, where ? `mostly in ${where}` : ''].filter(Boolean).join(' · ');
    if (third) lines.push(third);
    if (p.closeness != null && !p.isSelf) lines.push(`Closeness to you ${omniPercent(p.closeness)}${p.trend ? `, ${p.trend}` : ''}`);
    if (colour.value === 'like' && likenessMap.value?.get(p.personId)) lines.push(`${Math.round(likenessMap.value.get(p.personId)![state.part as LikePart] * 100)}% alike`);
    return lines;
}
const ACTIVE_WORDS: Record<string, string> = { week: 'this week', month: 'this month', quarter: 'within 3 months', year: 'within a year', older: 'over a year ago' };
function apartOf(i: number): string[] { return topTraits(points.value[i]!, traitKeys.value, 3, 1).map(t => t.text); }

// ── as a list ───────────────────────────────────────────────────────────────
const columns: TableColumn[] = [
    { key: 'name', label: 'Person', searchValue: r => r.name },
    { key: 'circle', label: 'Circle' },
    { key: 'hood', label: 'Neighbourhood', optional: true },
    { key: 'messages', label: 'Messages', num: true },
    { key: 'msgs30', label: 'Last 30 days', num: true },
    { key: 'lastSeenMs', label: 'Last seen', num: true },
    { key: 'closeness', label: 'Closeness to you', num: true, optional: true },
    { key: 'apart', label: 'Sets them apart', sortable: false },
];
const rows = computed(() => points.value.map((p, i) => ({
    i, personId: p.personId, name: names.value[i]!, circle: circleName(p.communityId), hood: p.hood ? hoods.value.find(h => h.hoodId === p.hood)?.label ?? '' : '',
    messages: p.messages, msgs30: p.msgs30 ?? null, lastSeenMs: p.lastSeenMs ?? null, closeness: p.closeness ?? null, apart: apartOf(i).join(', '),
})).filter(r => !dim.value[r.i]));

// ── acting on who is picked ─────────────────────────────────────────────────
const peekId = ref('');
const comparing = ref(false);
const cards = ref<PersonCardDto[]>([]);
function cardFrom(id: string): PersonCardDto {
    const p = points.value[index.value.get(id)!]!;
    return {
        personId: id, displayName: names.value[index.value.get(id)!]!, isSelf: !!p.isSelf, tier: p.tier ?? 'archive', pinned: !!p.pinned, ageBand: 'Unknown', platforms: p.platforms ?? [],
        firstSeenMs: null, lastSeenMs: p.lastSeenMs ?? null, msgs: p.messages, msgs30: p.msgs30 ?? 0, msgs90: p.msgs90 ?? 0,
        topGuild: (p.places ?? []).map(k => props.map.places?.[k]?.name).find(Boolean) ?? null, sentiment90: null,
    };
}
async function openCompare() {
    const ids = selectedIds.value.slice(0, 2);
    if (ids.length !== 2) return;
    try {
        const got = await omniGet<PersonCardsDto>('people/cards', { ids });
        cards.value = ids.map(id => got.cards.find(c => c.personId === id) ?? cardFrom(id));
    } catch {
        // An older server has no cards route: the map already knows enough to put the two side by side.
        cards.value = ids.map(cardFrom);
    }
    comparing.value = true;
}
function sendToTactic() {
    carry.value = { kind: 'Person', items: selectedIds.value.map(id => ({ id, label: names.value[index.value.get(id)!] ?? null })), origin: 'the people map', sampled: false };
    void router.push(`${OMNI_BASE}/tactics`);
}
</script>

<style scoped>
.explorer { display: flex; flex-direction: column; gap: 10px; }
.body { align-items: start; }
.main { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.legendbar { display: flex; flex-direction: column; gap: 4px; }
.legendbar p { margin: 0; }
.meaning { font-size: 11.5px; line-height: 1.5; }
.hintline { font-size: 12px; }
.scrub { display: flex; align-items: center; gap: 10px; }
.scrub .omni-range { flex: 1 1 auto; }
.scrub .night { min-width: 84px; font-size: 12px; color: var(--omni-text-2); text-align: right; }
.listwho { display: inline-flex; align-items: center; gap: 7px; }
.omni-hovercard .hint { margin-top: 4px; font-size: 11px; }
</style>
