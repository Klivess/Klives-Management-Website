<template>
    <OmniscienceV3Shell>
        <div class="omni-pagehead">
            <div>
                <h1>Communities</h1>
                <p class="subtitle">Servers and group chats as places (who carries them, who is rising, their tone and what they say about you), the circles people form, and a map of who resembles whom.</p>
            </div>
            <div class="omni-actions">
                <button v-if="canManage && filters.tab === 'circles'" class="omni-btn ghost" type="button" :disabled="busy !== null" @click="refreshCircles()">Recompute circles</button>
            </div>
        </div>

        <div class="omni-segment tabs" role="tablist" aria-label="Communities">
            <button v-for="t in TABS" :key="t.value" type="button" role="tab" :aria-selected="filters.tab === t.value" :aria-pressed="filters.tab === t.value"
                    :data-testid="`communities-tab-${t.value}`" @click="filters.tab = t.value">{{ t.label }}</button>
        </div>

        <!-- ── places ───────────────────────────────────────────────────── -->
        <div v-if="filters.tab === 'places'" class="omni-grid sidebar-left">
            <OmniscienceV3Panel title="Places" :subtitle="spaces.data.value ? `last ${spaces.data.value.windowDays} days` : undefined" flush
                                :loading="spaces.loading.value" :error="spaces.error.value" :has-data="!!spaces.data.value"
                                :empty="!!spaces.data.value && !spaces.data.value.spaces.length" empty-title="No community pages yet"
                                empty-text="Pages are built each night for the busiest servers and group chats." @retry="spaces.refresh()">
                <ul v-if="spaces.data.value" class="places" data-testid="spaces-list">
                    <li v-for="s in spaces.data.value.spaces" :key="s.scopeKind + s.scopeId" :class="{ active: isOpen(s.scopeKind, s.scopeId) }">
                        <button type="button" @click="open(s.scopeKind, s.scopeId)">
                            <span class="title">{{ s.title ?? unnamedPlace(s.scopeKind) }}</span>
                            <span class="omni-muted">{{ s.scopeKind === 'guild' ? 'server' : 'group chat' }}{{ s.platform ? ` · ${s.platform}` : '' }}</span>
                            <span class="omni-muted">{{ omniCount(s.messages) }} messages <span :class="trend(s.messages, s.previousMessages)">{{ change(s.messages, s.previousMessages) }}</span>
                                · {{ omniCount(s.people) }} people<template v-if="s.aboutKlives"> · {{ omniCount(s.aboutKlives) }} about you</template></span>
                        </button>
                    </li>
                </ul>
            </OmniscienceV3Panel>

            <div class="stack">
                <OmniscienceV3Panel :title="page.data.value?.title ?? openedName" data-testid="space-page"
                                    :subtitle="page.data.value ? `${page.data.value.fromDay} → ${page.data.value.toDay}` : undefined"
                                    :loading="page.loading.value && !!filters.scopeId" :error="notBuilt ? null : page.error.value" :has-data="!!page.data.value"
                                    :empty="!filters.scopeId || notBuilt" :empty-title="notBuilt ? 'No page for this place yet' : 'Pick a place'"
                                    :empty-text="notBuilt ? `Pages are built each night for the busiest servers and group chats.${canManage ? ' Build this one now with the button above.' : ''}` : 'Open a server or group chat from the list.'"
                                    @retry="page.refresh()">
                    <template v-if="canManage && filters.scopeId" #controls>
                        <button class="omni-btn sm" type="button" :disabled="busy !== null" data-testid="space-refresh" @click="rebuild()">{{ notBuilt ? 'Build this page now' : 'Rebuild this page' }}</button>
                    </template>
                    <template v-if="p">
                        <div class="omni-kpis tight">
                            <OmniscienceV3Kpi label="Messages" :value="omniCount(p.messages)" small :foot="`before: ${omniCount(p.previousMessages)}`" />
                            <OmniscienceV3Kpi label="People" :value="omniCount(p.people)" small :foot="`before: ${omniCount(p.previousPeople)}`" />
                            <OmniscienceV3Kpi label="About you" :value="omniCount(p.aboutKlives.messages)" small :foot="`before: ${omniCount(p.aboutKlives.previousMessages)}`" />
                            <OmniscienceV3Kpi label="Conflict" :value="omniPercent(p.tone.conflictRecent)" small :foot="`usual ${omniPercent(p.tone.conflictBaseline)}`" />
                        </div>
                        <svg class="series" :viewBox="`0 0 ${Math.max(1, p.days.length)} 40`" preserveAspectRatio="none" role="img" aria-label="Messages per day">
                            <rect v-for="(day, i) in p.days" :key="day.day" :x="i + 0.1" width="0.8" :y="40 - bar(day.messages, maxDay)" :height="bar(day.messages, maxDay)"><title>{{ day.day }}: {{ day.messages }} messages, {{ day.people }} people</title></rect>
                        </svg>
                        <p class="omni-muted">{{ p.coverage.note }}<template v-if="p.peopleLeftOut"> · {{ omniCount(p.peopleLeftOut) }} people are left out of the names below.</template></p>
                        <p v-if="p.latestDigestId"><NuxtLink :to="`${OMNI_BASE}/digests?digest=${encodeURIComponent(p.latestDigestId)}`">Latest digest of this place →</NuxtLink></p>
                    </template>
                </OmniscienceV3Panel>

                <div v-if="p" class="omni-grid two">
                    <OmniscienceV3Card title="Who carries it" flush>
                        <table class="omni-table" data-testid="space-core">
                            <thead><tr><th>Person</th><th class="num">Messages</th><th class="num">Share</th><th class="num">Days</th></tr></thead>
                            <tbody><tr v-for="m in p.core" :key="m.personId">
                                <td><NuxtLink :to="personLink(m.personId)">{{ omniPersonLabel(m.name) }}</NuxtLink></td>
                                <td class="num">{{ omniCount(m.messages) }}</td><td class="num">{{ omniPercent(m.share) }}</td><td class="num">{{ m.activeDays }}</td>
                            </tr></tbody>
                        </table>
                    </OmniscienceV3Card>
                    <OmniscienceV3Card title="Rising" flush :empty="!p.rising.length" empty-title="Nobody rising">
                        <table class="omni-table">
                            <thead><tr><th>Person</th><th class="num">Recent</th><th class="num">Earlier</th><th></th></tr></thead>
                            <tbody><tr v-for="r in p.rising" :key="r.personId">
                                <td><NuxtLink :to="personLink(r.personId)">{{ omniPersonLabel(r.name) }}</NuxtLink></td>
                                <td class="num">{{ omniCount(r.recent) }}</td><td class="num">{{ omniCount(r.earlier) }}</td>
                                <td><span v-if="r.isNew" class="omni-chip sm info">new</span><span v-if="r.everywhere" class="omni-chip sm" title="As busy everywhere, not just here">everywhere</span></td>
                            </tr></tbody>
                        </table>
                    </OmniscienceV3Card>
                    <OmniscienceV3Card title="Tone">
                        <div v-for="label in TONE" :key="label" class="tone">
                            <span class="lbl">{{ label }}</span>
                            <span class="bars"><span class="now" :style="{ width: share(p.tone.recent, label) }"></span></span>
                            <span class="omni-muted">{{ share(p.tone.recent, label) }} <span class="base">(usual {{ share(p.tone.baseline, label) }})</span></span>
                        </div>
                    </OmniscienceV3Card>
                    <OmniscienceV3Card title="What it says about you" :empty="!p.aboutKlives.messages" empty-title="Nothing about you here">
                        <p class="omni-muted">{{ Object.entries(p.aboutKlives.kinds).map(([k, n]) => `${omniHumanise(k).toLowerCase()} ${n}`).join(' · ') }}</p>
                        <div v-for="label in TONE" :key="label" class="tone">
                            <span class="lbl">{{ label }}</span>
                            <span class="bars"><span class="now" :style="{ width: share(p.aboutKlives.sentiment, label) }"></span></span>
                            <span class="omni-muted">{{ share(p.aboutKlives.sentiment, label) }}</span>
                        </div>
                        <p class="omni-muted">Mostly from: <template v-for="(t, i) in p.aboutKlives.people" :key="t.personId"><template v-if="i">, </template>
                            <NuxtLink :to="personLink(t.personId)">{{ omniPersonLabel(t.name) }}</NuxtLink> ({{ t.messages }})</template></p>
                    </OmniscienceV3Card>
                </div>

                <OmniscienceV3Card v-if="p && p.events.length" title="What changed">
                    <ul class="events"><li v-for="e in p.events" :key="e.day + e.kind"><span class="omni-muted">{{ e.day }}</span> {{ e.text }}</li></ul>
                </OmniscienceV3Card>
                <div v-if="p && (p.factions.length || p.channels.length)" class="omni-grid two">
                    <OmniscienceV3Card title="Factions" :subtitle="p.factionModularity != null ? `modularity ${p.factionModularity.toFixed(2)}` : undefined" :empty="!p.factions.length" empty-title="One group">
                        <div v-for="f in p.factions" :key="f.factionId" class="faction">
                            <strong>{{ f.size }} people</strong>
                            <span class="omni-muted"><template v-for="(m, i) in f.members" :key="m.personId"><template v-if="i">, </template>
                                <NuxtLink :to="personLink(m.personId)">{{ omniPersonLabel(m.name) }}</NuxtLink></template></span>
                        </div>
                    </OmniscienceV3Card>
                    <OmniscienceV3Card title="Channels" flush :empty="!p.channels.length">
                        <table class="omni-table"><tbody>
                            <tr v-for="c in p.channels" :key="c.conversationId"><td><NuxtLink :to="omniPlaceLink('conversation', c.conversationId)!">{{ c.title ? `#${c.title}` : 'A channel with no name' }}</NuxtLink></td><td class="num">{{ omniCount(c.messages) }}</td><td class="num">{{ c.people }} people</td></tr>
                        </tbody></table>
                    </OmniscienceV3Card>
                </div>
            </div>
        </div>

        <!-- ── circles (N12) ─────────────────────────────────────────────── -->
        <template v-else-if="filters.tab === 'circles'">
            <OmniscienceV3Panel title="Circles" :subtitle="circles.data.value ? `${omniCount(circles.data.value.people)} people · modularity ${circles.data.value.modularity.toFixed(2)}` : undefined"
                                :loading="circles.loading.value" :error="circles.error.value" :has-data="!!circles.data.value"
                                :empty="!!circles.data.value && !circles.data.value.communities.length" empty-title="No circles yet"
                                :empty-text="circles.data.value?.note" @retry="circles.refresh()">
                <template v-if="circles.data.value">
                    <p class="omni-muted">{{ circles.data.value.note }}</p>
                    <div class="circles" data-testid="circles">
                        <div v-for="c in circles.data.value.communities" :key="c.communityId" class="circle">
                            <span class="circle-head">
                                <strong>{{ c.label ?? `${c.size} people` }}</strong>
                                <span class="omni-muted">{{ c.size }} people<template v-if="c.place"> · mostly in
                                    <NuxtLink v-if="c.placeId && omniPlaceLink('guild', c.placeId)" :to="omniPlaceLink('guild', c.placeId)!">{{ c.place }}</NuxtLink><template v-else>{{ c.place }}</template></template></span>
                                <NuxtLink class="onmap" :to="{ query: { tab: 'map', only: c.communityId } }" :data-testid="`circle-on-map-${c.communityId}`">On the map →</NuxtLink>
                            </span>
                            <span class="omni-muted"><template v-for="(m, i) in c.top" :key="m.personId"><template v-if="i">, </template>
                                <NuxtLink :to="personLink(m.personId)">{{ omniPersonLabel(m.name) }}</NuxtLink></template></span>
                        </div>
                    </div>
                    <section v-if="circles.data.value.bridges.length" class="omni-section">
                        <h4>Bridges between circles</h4>
                        <ul><li v-for="b in circles.data.value.bridges" :key="b.personId">
                            <NuxtLink :to="personLink(b.personId)">{{ omniPersonLabel(b.name) }}</NuxtLink> · {{ omniPercent(b.outsideShare) }} of their ties reach another circle</li></ul>
                    </section>
                </template>
            </OmniscienceV3Panel>
        </template>

        <!-- ── map (N16) ────────────────────────────────────────────────── -->
        <template v-else>
            <OmniscienceV3Panel title="People map" :subtitle="mapSubtitle"
                                :loading="map.loading.value" :error="map.error.value" :has-data="!!map.data.value"
                                :empty="!!map.data.value && !map.data.value.points.length" empty-title="No map yet"
                                empty-text="People are placed by what they talk about, their tone, style and rhythm; similar people sit close together. The map is laid out each night." @retry="map.refresh()">
                <template v-if="canManage" #controls>
                    <button class="omni-btn ghost sm" type="button" :disabled="busy !== null" title="Recomputes the circles, then lays the map out again" @click="refreshCircles()">Rebuild the map</button>
                </template>
                <OmniscienceV3PeopleMapExplorer v-if="map.data.value && map.data.value.points.length" :map="map.data.value" :communities="circles.data.value" />
            </OmniscienceV3Panel>
        </template>
    </OmniscienceV3Shell>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue';
import { OMNI_BASE, omniGet, omniPost } from '~/scripts/omniscience/api';
import type { CommunitiesDto, InsightsRefreshDto, PeopleMapDto, SpaceListDto, SpacePageDto } from '~/scripts/omniscience/contracts';
import { omniCount, omniPercent } from '~/scripts/omniscience/format';
import { omniHumanise } from '~/scripts/omniscience/findings';
import { OMNI_NAMING, omniPersonLabel, omniPlaceLink, useOmniAction, useOmniResource } from '~/composables/useOmniscienceV3';
import { useOmniUrlState } from '~/composables/useOmniscienceV3';
import { useOmniPickLabels } from '~/composables/useOmniFilters';
import { useAccess } from '~/composables/useAccess';

definePageMeta({ layout: 'navbar' });
useHead({ title: 'Omniscience · Communities' });

type Tab = 'places' | 'circles' | 'map';
const TABS: { value: Tab; label: string }[] = [{ value: 'places', label: 'Places' }, { value: 'circles', label: 'Circles' }, { value: 'map', label: 'People map' }];
const TONE = ['positive', 'neutral', 'negative'];

const { can } = useAccess();
const canManage = computed(() => can('omniscience.engine.manage'));
const { busy, run } = useOmniAction();
const { state: filters } = useOmniUrlState({ tab: 'places' as Tab, scopeKind: '', scopeId: '' });

function personLink(id: string): string { return `${OMNI_BASE}/people/${encodeURIComponent(id)}`; }
function isOpen(kind: string, id: string): boolean { return filters.scopeKind === kind && filters.scopeId === id; }
function open(kind: string, id: string) { filters.scopeKind = kind; filters.scopeId = id; }

const spaces = useOmniResource(signal => omniGet<SpaceListDto>('insights/spaces', {}, signal));
const page = useOmniResource(signal => (filters.scopeId
    ? omniGet<SpacePageDto>('insights/space', { scopeKind: filters.scopeKind, scopeId: filters.scopeId }, signal)
    : Promise.resolve(null as SpacePageDto | null)));
watch(() => `${filters.scopeKind}|${filters.scopeId}`, () => { page.data.value = null; void page.refresh(); });
const p = computed(() => page.data.value);
/** A place opened by a link (a name on the Review page, a person's servers) whose page is not built: said so, with its name. */
const notBuilt = computed(() => !!filters.scopeId && !page.data.value && (page.error.value?.kind === 'not_found' || page.error.value?.kind === 'not_built'));

// The opened place's name before (or without) its page: from the list, else asked for. Never its id.
const { labels: placeLabels, want: wantPlace } = useOmniPickLabels();
watch(() => `${filters.scopeKind}|${filters.scopeId}`, () => {
    if (filters.scopeId) wantPlace(filters.scopeKind === 'guild' ? 'guild' : 'conversation', [filters.scopeId]);
}, { immediate: true });
const openedName = computed(() => {
    if (!filters.scopeId) return 'A place';
    const listed = spaces.data.value?.spaces.find(s => s.scopeKind === filters.scopeKind && s.scopeId === filters.scopeId);
    if (listed?.title) return listed.title;
    const known = placeLabels.value[`${filters.scopeKind === 'guild' ? 'guild' : 'conversation'}:${filters.scopeId}`];
    if (known) return known;
    return spaces.loading.value || page.loading.value ? OMNI_NAMING : unnamedPlace(filters.scopeKind);
});
function unnamedPlace(kind: string): string { return kind === 'guild' ? 'A server with no name' : 'A chat with no name'; }
const maxDay = computed(() => Math.max(1, ...(p.value?.days ?? []).map(d => d.messages)));

// Read when a tab that shows them first opens (the map also draws the circles); the map is the heaviest read here.
const circles = useOmniResource(signal => omniGet<CommunitiesDto>('insights/communities', {}, signal), { when: () => filters.tab !== 'places' });
const map = useOmniResource(signal => omniGet<PeopleMapDto>('insights/map', { limit: 5000 }, signal), { when: () => filters.tab !== 'places' && filters.tab !== 'circles' });

async function rebuild() {
    await run('space-refresh', () => omniPost<InsightsRefreshDto>('insights/space/refresh', { scopeKind: filters.scopeKind, scopeId: filters.scopeId }),
        r => `Rebuilding this page (job #${r.jobId}); refresh in a minute.`);
}
async function refreshCircles() {
    await run('insights-refresh', () => omniPost<InsightsRefreshDto>('insights/refresh', {}), r => `Recomputing circles and relationships (job #${r.jobId}).`);
}

function bar(n: number, max: number): number { return n <= 0 ? 0 : Math.max(1.5, (n / max) * 38); }
function total(mix: Record<string, number>): number { return Object.values(mix).reduce((a, b) => a + b, 0); }
function share(mix: Record<string, number>, label: string): string {
    const t = total(mix);
    return t ? `${Math.round(((mix[label] ?? 0) / t) * 100)}%` : '0%';
}
function change(now: number, before: number): string {
    if (!before) return now ? '(new)' : '';
    const pct = Math.round(((now - before) / before) * 100);
    return pct === 0 ? '(same)' : `(${pct > 0 ? '+' : ''}${pct}%)`;
}
function trend(now: number, before: number): string { return now > before * 1.2 ? 'pos' : now < before * 0.8 ? 'neg' : ''; }

const mapSubtitle = computed(() => {
    const m = map.data.value;
    if (!m) return undefined;
    const parts = [`${omniCount(m.points.length)} ${m.points.length === 1 ? 'person' : 'people'}`];
    if (m.circles) parts.push(`${omniCount(m.circles.filter(c => c.onMap > 0).length)} circles`);
    if (m.hoods) parts.push(`${omniCount(m.hoods.length)} neighbourhoods`);
    if (m.unplaced) parts.push(`${omniCount(m.unplaced)} with too few messages to place`);
    return parts.join(' · ');
});
</script>

<style scoped>
.tabs { margin-bottom: var(--omni-gutter); }
.stack { display: flex; flex-direction: column; gap: var(--omni-gutter); min-width: 0; }
.places { list-style: none; margin: 0; padding: 0; }
.places li button { all: unset; box-sizing: border-box; width: 100%; display: flex; flex-direction: column; gap: 2px; padding: 10px 12px; border-bottom: 1px solid var(--omni-line); cursor: pointer; font-size: 13px; }
.places li button:hover { background: var(--omni-surface-3); }
.places li.active button { background: var(--omni-accent-soft); box-shadow: inset 2px 0 0 var(--omni-accent); }
.places .title { font-weight: 600; }
.series { width: 100%; height: 70px; margin-top: 12px; }
.series rect { fill: var(--omni-accent, #58a6ff); }
.tone { display: grid; grid-template-columns: 70px 1fr auto; gap: 8px; align-items: center; font-size: 12.5px; margin: 4px 0; }
.tone .bars { height: 8px; background: var(--omni-line); border-radius: 4px; overflow: hidden; }
.tone .bars .now { display: block; height: 100%; background: var(--omni-accent, #58a6ff); }
.tone .base { font-size: 11px; }
.events { margin: 0; padding-left: 18px; font-size: 13px; }
.faction, .circle { display: flex; flex-direction: column; gap: 2px; padding: 6px 0; border-bottom: 1px solid var(--omni-line); font-size: 13px; }
.circles { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 0 16px; }
.circle-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; }
.circle-head .onmap { margin-left: auto; font-size: 12px; }
</style>
