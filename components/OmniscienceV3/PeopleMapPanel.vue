<template>
    <aside class="panel" data-testid="map-panel">
        <!-- ── nobody picked: the map as a whole ─────────────────────────────── -->
        <template v-if="!selected.length">
            <h3>The map</h3>
            <dl class="kv">
                <dt>On the map</dt><dd>{{ omniCount(map.points.length) }} {{ map.points.length === 1 ? 'person' : 'people' }}</dd>
                <template v-if="map.unplaced != null"><dt>Too few messages</dt><dd>{{ omniCount(map.unplaced) }} not placed (fewer than {{ omniCount(map.minMessages ?? 50) }} a year)</dd></template>
                <dt>Circles</dt><dd>{{ omniCount(circles.length) }}</dd>
                <template v-if="map.hoods"><dt>Neighbourhoods</dt><dd>{{ omniCount(map.hoods.length) }}</dd></template>
                <template v-if="map.asOfMs"><dt>Laid out</dt><dd><OmniscienceV3Time :ms="map.asOfMs" mode="age" /></dd></template>
            </dl>
            <p class="hint">Point at someone to see who they are; click to pick them. Shift-click, or drag a box with Select on, to pick several.</p>

            <section v-if="circleRows.length" class="block" data-testid="map-panel-circles">
                <h4>Circles <span class="omni-muted">who talks with whom</span></h4>
                <button v-for="c in circleRows" :key="c.communityId" type="button" class="row" :aria-pressed="isolated.includes(c.communityId)"
                        @click="emit('isolate', c.communityId)" @pointerenter="emit('outline', c.communityId)" @pointerleave="emit('outline', null)">
                    <span class="omni-swatch" :style="{ '--swatch': circleColour.get(c.communityId) ?? OTHER }"></span>
                    <span class="grow">{{ c.label }}<span v-if="c.place" class="omni-muted"> · mostly in {{ c.place }}</span></span>
                    <span class="omni-muted n">{{ c.onMap }}</span>
                </button>
            </section>

            <section v-if="map.hoods?.length" class="block" data-testid="map-panel-hoods">
                <h4>Neighbourhoods <span class="omni-muted">who is alike</span></h4>
                <button v-for="h in map.hoods" :key="h.hoodId" type="button" class="row" @click="emit('hood', h.hoodId)">
                    <span class="omni-swatch" :style="{ '--swatch': hoodColour.get(h.hoodId) ?? OTHER }"></span>
                    <span class="grow">{{ h.label }}</span>
                    <span class="omni-muted n">{{ h.size }}</span>
                </button>
            </section>

            <section v-if="moved.length" class="block" data-testid="map-panel-moved">
                <h4>Moved most <span class="omni-muted">since {{ nightLabel(map.prevDay) }}</span></h4>
                <div v-for="m in moved" :key="m.i" class="row static">
                    <button type="button" class="link" @click="emit('select', m.i, false)" @pointerenter="emit('focus', m.i)" @pointerleave="emit('focus', null)">{{ nameOf(m.i) }}</button>
                    <span class="omni-muted n">{{ Math.round(m.share * 100) }}% of the map</span>
                </div>
            </section>

            <section v-if="bridges.length" class="block">
                <h4>Bridges <span class="omni-muted">between circles</span></h4>
                <div v-for="b in bridges" :key="b.i" class="row static">
                    <button type="button" class="link" @click="emit('select', b.i, false)" @pointerenter="emit('focus', b.i)" @pointerleave="emit('focus', null)">{{ nameOf(b.i) }}</button>
                    <span class="omni-muted n">{{ omniPercent(points[b.i]!.outsideShare ?? 0) }} toward {{ circleName(points[b.i]!.bridgeTo) }}</span>
                </div>
            </section>
        </template>

        <!-- ── one person ───────────────────────────────────────────────────── -->
        <template v-else-if="one">
            <div class="head">
                <NuxtLink class="name" :to="omniPersonLink(one.personId)" data-testid="map-panel-name">{{ one.isSelf ? 'You' : omniPersonLabel(one.name) }}</NuxtLink>
                <span v-if="one.isSelf" class="omni-chip sm accent">you</span>
                <span v-if="one.pinned" class="omni-chip sm">pinned</span>
                <span v-if="one.tier" class="omni-chip sm" :class="one.tier === 'tracked' ? 'ok' : one.tier === 'watch' ? 'warn' : ''">{{ one.tier }}</span>
            </div>
            <p class="line">{{ omniCount(one.messages) }} messages this year<template v-if="one.msgs30 != null"> · {{ omniCount(one.msgs30) }} in the last 30 days</template></p>
            <p v-if="one.lastSeenMs" class="line omni-muted">Last seen <OmniscienceV3Time :ms="one.lastSeenMs" mode="age" /><template v-if="one.platforms?.length"> · on {{ one.platforms.map(omniPlatformLabel).join(', ') }}</template></p>
            <p v-if="placesOf(one).length" class="line omni-muted">Writes most in
                <template v-for="(pl, n) in placesOf(one)" :key="pl.id"><template v-if="n">, </template><NuxtLink v-if="omniPlaceLink('guild', pl.id)" :to="omniPlaceLink('guild', pl.id)!">{{ pl.name ?? 'a server with no name' }}</NuxtLink></template>
            </p>

            <dl class="kv">
                <dt>Circle</dt>
                <dd>
                    <button v-if="one.communityId" type="button" class="link swatched" @click="emit('isolate', one.communityId)">
                        <span class="omni-swatch" :style="{ '--swatch': circleColour.get(one.communityId) ?? OTHER }"></span>{{ circleName(one.communityId) }}</button>
                    <span v-else class="omni-muted">in no circle</span>
                    <span v-if="one.bridgeTo" class="omni-muted"> · bridges to {{ circleName(one.bridgeTo) }} ({{ omniPercent(one.outsideShare ?? 0) }} of their ties)</span>
                </dd>
                <template v-if="hoodOf(one)"><dt>Neighbourhood</dt><dd><button type="button" class="link" @click="emit('hood', hoodOf(one)!.hoodId)">{{ hoodOf(one)!.label }}</button></dd></template>
                <template v-if="one.closeness != null && !one.isSelf"><dt>With you</dt><dd>closeness {{ omniPercent(one.closeness) }}<template v-if="one.trend"> · {{ one.trend }}</template></dd></template>
                <template v-if="one.mood != null"><dt>Mood</dt><dd>{{ moodWord(one.mood) }}</dd></template>
                <template v-if="one.laidOut === false"><dt>Placed</dt><dd class="omni-muted">beside the people they resemble (not laid out with the busiest)</dd></template>
            </dl>

            <section v-if="apart.length" class="block">
                <h4>Sets them apart</h4>
                <div class="chips"><span v-for="t in apart" :key="t.text" class="omni-chip" :class="t.z > 0 ? 'info' : ''">{{ t.text }}</span></div>
            </section>

            <section class="block" data-testid="map-panel-similar">
                <h4>Most like them</h4>
                <p v-if="similar.loading.value && !similar.data.value" class="omni-muted">Comparing…</p>
                <p v-else-if="similar.error.value" class="omni-muted">{{ similar.error.value.message }}</p>
                <p v-else-if="similar.data.value?.note" class="omni-muted">{{ similar.data.value.note }}</p>
                <template v-else-if="similar.data.value">
                    <div v-for="s in similar.data.value.people.slice(0, 6)" :key="s.personId" class="like">
                        <div class="row static">
                            <button type="button" class="link" @click="pick(s.personId)" @pointerenter="focusId(s.personId)" @pointerleave="emit('focus', null)">{{ omniPersonLabel(s.name) }}</button>
                            <span class="bar"><span :style="{ width: `${Math.max(0, s.similarity) * 100}%` }"></span></span>
                            <span class="n">{{ Math.round(s.similarity * 100) }}%</span>
                        </div>
                        <div class="parts">
                            <span v-for="part in PARTS" :key="part.key" :title="`${part.label}: ${Math.round((s as any)[part.key] * 100)}%`">
                                <i :style="{ height: `${2 + 10 * Math.max(0, (s as any)[part.key])}px` }"></i>{{ part.short }}
                            </span>
                            <span v-if="s.shared.length" class="why omni-muted">both {{ s.shared.slice(0, 2).map(t => t.text).join(', ') }}</span>
                        </div>
                    </div>
                    <p v-if="!similar.data.value.people.length" class="omni-muted">Nobody alike enough yet.</p>
                    <button class="omni-btn sm" type="button" data-testid="map-like" @click="emit('like', selected[0]!)">Colour everyone by likeness to them</button>
                </template>
            </section>

            <section class="block" data-testid="map-panel-ties">
                <h4>Talks most with</h4>
                <p v-if="ties.loading.value && !ties.data.value" class="omni-muted">Reading…</p>
                <p v-else-if="ties.error.value" class="omni-muted">{{ ties.error.value.message }}</p>
                <template v-else-if="ties.data.value">
                    <div v-for="r in ties.data.value.relationships.slice(0, 6)" :key="r.a + r.b" class="row static">
                        <button type="button" class="link" @click="pick(other(r).id)" @pointerenter="focusId(other(r).id)" @pointerleave="emit('focus', null)">{{ omniPersonLabel(other(r).name) }}</button>
                        <span class="omni-muted n">{{ omniPercent(r.closeness) }}</span>
                        <span class="omni-chip sm" :class="r.trend === 'closer' ? 'ok' : r.trend === 'drifting' ? 'warn' : ''">{{ r.trend }}</span>
                    </div>
                    <p v-if="!ties.data.value.relationships.length" class="omni-muted">Nobody they talk with often enough to follow.</p>
                </template>
            </section>

            <div class="actions">
                <NuxtLink class="omni-btn primary sm" :to="omniPersonLink(one.personId)">Open their page</NuxtLink>
                <button class="omni-btn sm" type="button" data-testid="map-peek" @click="emit('peek', one.personId)">Quick look</button>
                <button class="omni-btn ghost sm" type="button" @click="emit('clear')">Clear</button>
            </div>
            <p class="hint">Shift-click someone else to compare the two.</p>
        </template>

        <!-- ── several people ───────────────────────────────────────────────── -->
        <template v-else>
            <h3 data-testid="map-panel-group">{{ selected.length }} people picked</h3>
            <div class="chips">
                <span v-for="i in selected" :key="i" class="omni-filterchip">
                    <button type="button" class="link" @click="emit('frame', [i])" @pointerenter="emit('focus', i)" @pointerleave="emit('focus', null)">{{ nameOf(i) }}</button>
                    <button type="button" class="x" :aria-label="`Remove ${nameOf(i)}`" @click="emit('select', i, true)">×</button>
                </span>
            </div>
            <section v-if="groupTraits.length" class="block">
                <h4>What they share</h4>
                <div class="chips"><span v-for="t in groupTraits" :key="t.text" class="omni-chip info">{{ t.text }}</span></div>
            </section>
            <section v-if="groupPlaces.length" class="block">
                <h4>Where they write</h4>
                <div v-for="g in groupPlaces" :key="g.id" class="row static">
                    <NuxtLink v-if="omniPlaceLink('guild', g.id)" :to="omniPlaceLink('guild', g.id)!">{{ g.name ?? 'A server with no name' }}</NuxtLink>
                    <span class="omni-muted n">{{ g.n }} of {{ selected.length }}</span>
                </div>
            </section>
            <section v-if="groupCircles.length" class="block">
                <h4>Their circles</h4>
                <div v-for="c in groupCircles" :key="c.id" class="row static">
                    <span class="omni-swatch" :style="{ '--swatch': circleColour.get(c.id) ?? (c.id === 'none' ? NONE : OTHER) }"></span>
                    <span class="grow">{{ c.id === 'none' ? 'In no circle' : circleName(c.id) }}</span>
                    <span class="omni-muted n">{{ c.n }}</span>
                </div>
            </section>
            <div class="actions">
                <button class="omni-btn primary sm" type="button" :disabled="selected.length !== 2" data-testid="map-compare" @click="emit('compare')">Compare the two</button>
                <button class="omni-btn sm" type="button" data-testid="map-tactic" @click="emit('tactic')">Send to a tactic</button>
                <button class="omni-btn sm" type="button" @click="emit('frame', selected)">Show them all</button>
                <button class="omni-btn ghost sm" type="button" @click="emit('clear')">Clear</button>
            </div>
            <p v-if="selected.length !== 2" class="hint">Compare works on exactly two people.</p>
        </template>
    </aside>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue';
import { omniGet } from '~/scripts/omniscience/api';
import type { MapCircleDto, MapPointDto, PairSummaryDto, PeopleMapDto, PersonRelationshipsDto, SimilarPeopleDto } from '~/scripts/omniscience/contracts';
import { omniCount, omniPercent } from '~/scripts/omniscience/format';
import { movedShare, nightLabel, NONE, OTHER, sharedTraits, topTraits } from '~/scripts/omniscience/peopleMap';
import { omniPersonLabel, omniPersonLink, omniPlaceLink, omniPlatformLabel, useOmniResource } from '~/composables/useOmniscienceV3';

/**
 * Beside the people map: the map as a whole when nobody is picked (its circles, neighbourhoods, who moved and who
 * bridges), one person when one is (who they are, what sets them apart, who is like them and why, who they talk to),
 * and what a group has in common when several are, with Compare and Send to a tactic. Every name here points out its
 * dot on the map when hovered and picks it when clicked.
 */
const props = defineProps<{
    map: PeopleMapDto;
    circles: MapCircleDto[];
    circleColour: Map<string, string>;
    hoodColour: Map<string, string>;
    selected: number[];
    isolated: string[];
}>();

const emit = defineEmits<{
    select: [index: number, additive: boolean];
    focus: [index: number | null];
    isolate: [circleId: string];
    outline: [circleId: string | null];
    hood: [hoodId: string];
    frame: [indexes: number[]];
    like: [index: number];
    peek: [personId: string];
    compare: [];
    tactic: [];
    clear: [];
}>();

const PARTS = [
    { key: 'content', short: 'topics', label: 'What they write about' },
    { key: 'tone', short: 'tone', label: 'How their messages read' },
    { key: 'style', short: 'style', label: 'How they write' },
    { key: 'rhythm', short: 'hours', label: 'When they write' },
];

const points = computed(() => props.map.points);
const index = computed(() => new Map(points.value.map((p, i) => [p.personId, i])));
const keys = computed(() => props.map.traitKeys ?? []);
const circleById = computed(() => new Map(props.circles.map(c => [c.communityId, c])));
const one = computed<MapPointDto | null>(() => (props.selected.length === 1 ? points.value[props.selected[0]!] ?? null : null));

function nameOf(i: number): string {
    const p = points.value[i];
    return p?.isSelf ? 'You' : omniPersonLabel(p?.name);
}
function circleName(id: string | null | undefined): string { return (id && circleById.value.get(id)?.label) || 'another circle'; }
function hoodOf(p: MapPointDto) { return p.hood ? props.map.hoods?.find(h => h.hoodId === p.hood) ?? null : null; }
function placesOf(p: MapPointDto) {
    return (p.places ?? []).slice(0, 3).map(i => props.map.places?.[i]).filter((x): x is NonNullable<typeof x> => !!x).map(x => ({ id: x.guildId, name: x.name }));
}
function moodWord(m: number): string { return m > 0.25 ? 'mostly positive' : m > 0.08 ? 'leaning positive' : m < -0.25 ? 'mostly negative' : m < -0.08 ? 'leaning negative' : 'even'; }
function focusId(id: string) { emit('focus', index.value.get(id) ?? null); }
/** A name in the panel picks that person on the map, or opens their page when they are not on it. */
function pick(id: string) {
    const i = index.value.get(id);
    if (i != null) emit('select', i, false);
    else void navigateTo(omniPersonLink(id));
}
function other(r: PairSummaryDto): { id: string; name: string | null | undefined } {
    const mine = one.value?.personId;
    return r.a === mine ? { id: r.b, name: r.bName } : { id: r.a, name: r.aName };
}

// ── overview ─────────────────────────────────────────────────────────────────
const circleRows = computed(() => [...props.circles].filter(c => c.onMap > 0).sort((a, b) => b.onMap - a.onMap || b.size - a.size).slice(0, 12));
/** The map's width in its own units, so a move reads as a share of it. */
const width = computed(() => {
    const xs = points.value.map(p => p.x);
    return xs.length ? Math.max(...xs) - Math.min(...xs) : 2;
});
const moved = computed(() => points.value.map((p, i) => ({ i, share: movedShare(p.prevX != null && p.prevY != null ? [p.prevX, p.prevY] : null, [p.x, p.y], width.value) }))
    .filter((m): m is { i: number; share: number } => m.share != null && m.share > 0.01).sort((a, b) => b.share - a.share).slice(0, 5));
const bridges = computed(() => points.value.map((p, i) => ({ i, p })).filter(x => x.p.bridgeTo).sort((a, b) => (b.p.outsideShare ?? 0) - (a.p.outsideShare ?? 0)).slice(0, 5));

// ── one person ───────────────────────────────────────────────────────────────
const apart = computed(() => (one.value ? topTraits(one.value, keys.value, 6, 1) : []));
const oneId = computed(() => one.value?.personId ?? null);
const similar = useOmniResource(signal => (oneId.value ? omniGet<SimilarPeopleDto>('insights/similar', { personId: oneId.value, limit: 8 }, signal) : Promise.resolve(null as SimilarPeopleDto | null)));
const ties = useOmniResource(signal => (oneId.value ? omniGet<PersonRelationshipsDto>('insights/person', { personId: oneId.value, limit: 8 }, signal) : Promise.resolve(null as PersonRelationshipsDto | null)));
watch(oneId, () => {
    similar.data.value = null;
    ties.data.value = null;
    void similar.refresh();
    void ties.refresh();
});

// ── a group ──────────────────────────────────────────────────────────────────
const group = computed(() => props.selected.map(i => points.value[i]!).filter(Boolean));
const groupTraits = computed(() => sharedTraits(group.value, keys.value, 6));
const groupPlaces = computed(() => {
    const n = new Map<number, number>();
    for (const p of group.value) for (const i of p.places ?? []) n.set(i, (n.get(i) ?? 0) + 1);
    return [...n.entries()].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, 4)
        .map(([i, c]) => ({ id: props.map.places?.[i]?.guildId ?? '', name: props.map.places?.[i]?.name ?? null, n: c })).filter(g => g.id);
});
const groupCircles = computed(() => {
    const n = new Map<string, number>();
    for (const p of group.value) n.set(p.communityId ?? 'none', (n.get(p.communityId ?? 'none') ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, c]) => ({ id, n: c }));
});
</script>

<style scoped>
.panel { display: flex; flex-direction: column; gap: 10px; min-width: 0; font-size: 12.5px; }
h3 { margin: 0; font-size: 14px; font-weight: 650; }
h4 { margin: 0 0 4px; font-size: 11px; font-weight: 650; letter-spacing: 0.06em; text-transform: uppercase; color: var(--omni-text-2); }
h4 .omni-muted { text-transform: none; letter-spacing: 0; font-weight: 500; }
.head { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.head .name { font-size: 15px; font-weight: 650; color: var(--omni-text); }
.line { margin: 0; }
.kv { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 3px 12px; margin: 0; }
.kv dt { color: var(--omni-muted); }
.kv dd { margin: 0; min-width: 0; color: var(--omni-text-2); }
.hint { margin: 0; color: var(--omni-muted); font-size: 11.5px; }
.block { display: flex; flex-direction: column; gap: 2px; }
.chips { display: flex; flex-wrap: wrap; gap: 4px; }
.row { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 26px; padding: 2px 6px; border-radius: 6px; border: 1px solid transparent; text-align: left; color: var(--omni-text-2); }
button.row { cursor: pointer; }
button.row:hover { background: var(--omni-surface-2); border-color: var(--omni-line); color: var(--omni-text); }
button.row[aria-pressed='true'] { background: var(--omni-accent-soft); border-color: rgba(159, 143, 255, 0.45); color: var(--omni-text); }
.row.static { padding: 1px 0; }
.row .grow { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row .n { flex: 0 0 auto; font-size: 11.5px; }
button.link { padding: 0; border: 0; background: none; color: var(--omni-text); cursor: pointer; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; max-width: 100%; }
button.link:hover { color: var(--omni-accent); text-decoration: underline; }
button.swatched { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; white-space: normal; }
button.swatched .omni-swatch { flex: 0 0 auto; }
.like { padding: 3px 0; border-bottom: 1px solid var(--omni-line); }
.like .row { gap: 8px; }
.like .row .link { flex: 0 1 45%; }
.like .bar { flex: 1 1 auto; height: 6px; border-radius: 3px; background: var(--omni-line); overflow: hidden; }
.like .bar span { display: block; height: 100%; background: var(--omni-accent); }
.parts { display: flex; align-items: flex-end; gap: 8px; font-size: 10.5px; color: var(--omni-muted); }
.parts span { display: inline-flex; align-items: flex-end; gap: 3px; }
.parts i { display: inline-block; width: 4px; background: var(--omni-accent-2); border-radius: 1px; opacity: 0.8; }
.parts .why { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.actions { display: flex; flex-wrap: wrap; gap: 6px; }
.omni-filterchip .link { color: var(--omni-text); font-size: 11.5px; }
.omni-filterchip .x { padding: 0 0 0 4px; border: 0; background: none; cursor: pointer; }
</style>
