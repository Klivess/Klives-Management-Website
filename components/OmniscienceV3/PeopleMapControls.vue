<template>
    <div class="controls" data-testid="map-controls">
        <div class="find omni-search">
            <span class="glyph" aria-hidden="true">⌕</span>
            <input ref="findBox" class="omni-input" type="search" :value="find" placeholder="Find a person…" aria-label="Find a person on the map" autocomplete="off"
                   role="combobox" :aria-expanded="showFound" aria-controls="map-found" data-testid="map-find"
                   @input="onFindInput" @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)" @keydown.enter.prevent="choose(cursor)"
                   @keydown.esc="emit('update:find', '')" @focus="focused = true" @blur="onBlur" />
            <ul v-if="showFound" id="map-found" class="found" role="listbox">
                <li v-for="(f, n) in found" :key="f.i" role="option" :aria-selected="n === cursor" :class="{ on: n === cursor }" @pointerdown.prevent="choose(n)">
                    <span class="omni-swatch" :style="{ '--swatch': f.colour }"></span><span class="label">{{ f.label }}</span><span class="omni-muted">{{ f.detail }}</span>
                </li>
                <li v-if="!found.length" class="none omni-muted">Nobody on the map by that name</li>
            </ul>
        </div>

        <label class="pair">
            <span class="k">Colour</span>
            <select v-model="state.colour" class="omni-select sm auto" data-testid="map-colour" aria-label="Colour people by">
                <option v-for="m in modes" :key="m.value" :value="m.value">{{ m.label }}</option>
            </select>
        </label>
        <select v-if="state.colour === 'like'" v-model="state.part" class="omni-select sm auto" aria-label="Likeness in what">
            <option v-for="p in LIKE_PARTS" :key="p.value" :value="p.value">{{ p.label }}</option>
        </select>
        <select v-if="state.colour === 'trait'" v-model="state.trait" class="omni-select sm auto trait" aria-label="Which trait" data-testid="map-trait">
            <option value="">Choose a trait…</option>
            <optgroup v-for="g in traitGroups" :key="g.label" :label="g.label">
                <option v-for="t in g.traits" :key="t.trait" :value="t.trait">{{ t.high }} / {{ t.low }}</option>
            </optgroup>
        </select>
        <label class="pair">
            <span class="k">Size</span>
            <select v-model="state.size" class="omni-select sm auto" aria-label="Size people by">
                <option v-for="m in sizes" :key="m.value" :value="m.value">{{ m.label }}</option>
            </select>
        </label>

        <OmniscienceV3Popover v-model:open="layersOpen" label="What the map shows" width="300px">
            <template #trigger="{ toggle }">
                <button class="omni-btn sm" type="button" :aria-expanded="layersOpen" data-testid="map-layers" @click="toggle">Layers <span class="omni-muted">{{ layerCount }}</span></button>
            </template>
            <div class="pop">
                <label v-for="l in layers" :key="l.value" class="omni-switch layer">
                    <input type="checkbox" :checked="on(l.value)" :data-testid="`map-layer-${l.value}`" @change="toggleLayer(l.value)" />
                    <span><span class="t">{{ l.label }}</span><span class="omni-muted h">{{ l.help }}</span></span>
                </label>
                <div v-if="on('trails')" class="since">
                    <span class="omni-muted">Movement since</span>
                    <div class="omni-segment sm" role="group" aria-label="Movement since">
                        <button v-for="s in SPANS" :key="s.value" type="button" :aria-pressed="state.since === s.value" @click="state.since = s.value">{{ s.label }}</button>
                    </div>
                </div>
            </div>
        </OmniscienceV3Popover>

        <OmniscienceV3Popover v-model:open="filtersOpen" label="Who is shown" width="340px">
            <template #trigger="{ toggle }">
                <button class="omni-btn sm" :class="{ active: filterCount > 0 }" type="button" :aria-expanded="filtersOpen" data-testid="map-filters" @click="toggle">
                    Filters<span v-if="filterCount" class="omni-badge">{{ filterCount }}</span>
                </button>
            </template>
            <div class="pop filters">
                <OmniscienceV3Pick v-if="options.circles.length" :model-value="list(state.circles)" kind="options" label="Circle" :options="options.circles" variant="field"
                                   testid="map-filter-circle" @update:model-value="state.circles = $event.join(',')" />
                <OmniscienceV3Pick v-if="options.places.length" :model-value="list(state.places)" kind="options" label="Server" :options="options.places" variant="field"
                                   @update:model-value="state.places = $event.join(',')" />
                <OmniscienceV3Pick v-if="options.platforms.length" :model-value="list(state.platforms)" kind="options" label="Platform" :options="options.platforms" variant="field"
                                   @update:model-value="state.platforms = $event.join(',')" />
                <OmniscienceV3Pick v-if="options.tiers.length" :model-value="list(state.tiers)" kind="options" label="Tier" :options="options.tiers" variant="field"
                                   @update:model-value="state.tiers = $event.join(',')" />
                <label class="omni-field">
                    <span class="lbl">At least {{ omniCount(minValue) }} messages this year</span>
                    <input class="omni-range" type="range" min="0" :max="sliderMax" :step="sliderStep" :value="minValue" aria-label="At least this many messages"
                           data-testid="map-filter-min" @input="state.min = ($event.target as HTMLInputElement).value === '0' ? '' : ($event.target as HTMLInputElement).value" />
                </label>
                <div class="omni-field">
                    <span class="lbl">Seen within</span>
                    <div class="omni-segment sm" role="group" aria-label="Seen within">
                        <button v-for="w in ACTIVE_WINDOWS" :key="w.value" type="button" :aria-pressed="state.active === w.value" @click="state.active = w.value">{{ w.label }}</button>
                    </div>
                </div>
                <label class="omni-switch">
                    <input type="checkbox" :checked="state.hide === '1'" data-testid="map-filter-hide" @change="state.hide = state.hide === '1' ? '' : '1'" />
                    <span>Hide the people left out, instead of dimming them</span>
                </label>
                <div class="row">
                    <span class="omni-muted">{{ omniCount(shown) }} of {{ omniCount(total) }} shown</span>
                    <button class="omni-btn ghost sm" type="button" :disabled="!filterCount" @click="emit('clearFilters')">Clear filters</button>
                </div>
            </div>
        </OmniscienceV3Popover>

        <span class="spacer"></span>
        <span v-if="filterCount || isolating" class="omni-muted shown" data-testid="map-shown">{{ omniCount(shown) }} of {{ omniCount(total) }} shown</span>
        <button class="omni-btn sm" :class="{ active: state.pick === '1' }" type="button" :aria-pressed="state.pick === '1'" data-testid="map-select-mode"
                title="Drag a box to pick everyone in it (shift-drag works any time)" @click="state.pick = state.pick === '1' ? '' : '1'">Select</button>
        <div class="omni-segment sm" role="group" aria-label="Show as">
            <button type="button" :aria-pressed="state.as !== 'list'" @click="state.as = 'map'">Map</button>
            <button type="button" :aria-pressed="state.as === 'list'" data-testid="map-as-list" @click="state.as = 'list'">List</button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { MapTraitKeyDto } from '~/scripts/omniscience/contracts';
import type { OmniOption } from '~/scripts/omniscience/filters';
import { omniCount } from '~/scripts/omniscience/format';
import { ACTIVE_WINDOWS, LAYERS, LIKE_PARTS, SIZE_MODES, type MapColour, type MapLayer } from '~/scripts/omniscience/peopleMap';

export interface MapControlState {
    colour: string; part: string; trait: string; size: string; layers: string; since: string;
    circles: string; places: string; platforms: string; tiers: string; min: string; active: string; hide: string;
    pick: string; as: string;
}
export interface FoundPerson { i: number; label: string; detail: string; colour: string }

/**
 * The people map's controls: find someone, what colour and size mean, which layers are drawn, who is shown, select
 * mode, and map or list. They write straight into the page's link state (the `state` object), so every choice is in
 * the address; finding someone is reported back as `pick`.
 */
const props = defineProps<{
    /** The page's link state: the controls change its fields. */
    state: MapControlState;
    modes: { value: MapColour; label: string }[];
    traitKeys: MapTraitKeyDto[];
    options: { circles: OmniOption[]; places: OmniOption[]; platforms: OmniOption[]; tiers: OmniOption[] };
    maxMessages: number;
    filterCount: number;
    isolating: boolean;
    shown: number;
    total: number;
    find: string;
    found: FoundPerson[];
    /** Whether "size by closeness to you" means anything (somebody has a tie with Klives). */
    canClose: boolean;
}>();
const emit = defineEmits<{ 'update:find': [text: string]; pick: [index: number]; clearFilters: [] }>();

const SPANS = [{ value: '1', label: 'last night' }, { value: '7', label: '7 nights' }, { value: '30', label: '30 nights' }];
const layersOpen = ref(false);
const filtersOpen = ref(false);
const focused = ref(false);
const cursor = ref(0);
const findBox = ref<HTMLInputElement | null>(null);

const list = (v: string) => (v ? v.split(',').filter(Boolean) : []);
const sizes = computed(() => SIZE_MODES.filter(s => s.value !== 'close' || props.canClose));
const layers = LAYERS;
const on = (l: MapLayer) => list(props.state.layers).includes(l);
const layerCount = computed(() => list(props.state.layers).length);
function toggleLayer(l: MapLayer) {
    const now = list(props.state.layers);
    props.state.layers = (now.includes(l) ? now.filter(x => x !== l) : [...now, l]).join(',') || 'none';
}

const traitGroups = computed(() => [
    { label: 'How they write', traits: props.traitKeys.filter(t => t.group === 'style') },
    { label: 'When they write', traits: props.traitKeys.filter(t => t.group === 'rhythm') },
    { label: 'How their messages read', traits: props.traitKeys.filter(t => t.group === 'tone') },
].filter(g => g.traits.length));

// The slider runs on a rough log scale of the busiest person's messages, in round steps.
const sliderMax = computed(() => {
    const m = Math.max(100, props.maxMessages);
    const unit = Math.pow(10, Math.floor(Math.log10(m)));
    return Math.ceil(m / unit) * unit;
});
const sliderStep = computed(() => Math.max(1, Math.round(sliderMax.value / 100)));
const minValue = computed(() => Number(props.state.min) || 0);

const showFound = computed(() => focused.value && props.find.trim().length > 0);
watch(() => props.find, () => { cursor.value = 0; });
function onFindInput(e: Event) { emit('update:find', (e.target as HTMLInputElement).value); }
function move(by: number) {
    if (!props.found.length) return;
    cursor.value = (cursor.value + by + props.found.length) % props.found.length;
}
function choose(n: number) {
    const f = props.found[n];
    if (!f) return;
    emit('pick', f.i);
    focused.value = false;
    findBox.value?.blur();
}
function onBlur() { setTimeout(() => { focused.value = false; }, 120); }

/** `/` finds someone, as it searches on the other people pages. */
function onSlash(e: KeyboardEvent) {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    e.preventDefault();
    findBox.value?.focus();
}
onMounted(() => window.addEventListener('keydown', onSlash));
onBeforeUnmount(() => window.removeEventListener('keydown', onSlash));
</script>

<style scoped>
.controls { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
.find { position: relative; flex: 0 1 220px; min-width: 150px; }
.find .omni-input { height: var(--omni-control-sm); font-size: 12px; }
.found { position: absolute; z-index: 5; top: calc(100% + 4px); left: 0; width: 280px; margin: 0; padding: 4px; list-style: none; border: 1px solid var(--omni-line-strong); border-radius: 9px;
    background: var(--omni-surface-3); box-shadow: 0 12px 28px rgba(0, 0, 0, 0.5); }
.found li { display: flex; align-items: center; gap: 7px; padding: 5px 7px; border-radius: 6px; cursor: pointer; font-size: 12.5px; }
.found li .label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.found li .omni-muted { font-size: 11px; white-space: nowrap; }
.found li.on, .found li:hover { background: var(--omni-accent-soft); }
.found li.none { cursor: default; }
.pair { display: inline-flex; align-items: center; gap: 5px; }
.pair .k { color: var(--omni-muted); font-size: 11.5px; }
.trait { max-width: 260px; }
.pop { display: flex; flex-direction: column; gap: 10px; padding: 12px; }
.layer { align-items: flex-start; }
.layer > span { display: flex; flex-direction: column; }
.layer .t { color: var(--omni-text); }
.layer .h { font-size: 11px; }
.since { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.filters .lbl { font-size: 11.5px; color: var(--omni-text-2); }
.filters .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.omni-badge { margin-left: 5px; }
.spacer { flex: 1 1 auto; }
.shown { font-size: 11.5px; }
</style>
