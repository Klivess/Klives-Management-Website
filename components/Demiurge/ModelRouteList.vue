<template>
  <div class="dmx-rt">
    <div class="dmx-rt__head"><b>{{ label }}</b><span class="dmx-dim">Tried from the top; the next one takes over when it fails.</span></div>
    <ol class="dmx-rt__list">
      <li v-for="(route, index) in modelValue" :key="index">
        <span class="dmx-dim">{{ index === 0 ? 'First' : 'Then' }}</span>
        <input
          :value="route"
          class="dmx-input"
          :placeholder="index === 0 ? placeholder : 'provider/model'"
          :aria-label="`${label} ${index === 0 ? 'primary' : `fallback ${index}`}`"
          :aria-invalid="!route.trim() || undefined"
          @input="onInput(index, $event)"
        />
        <button type="button" class="dmx-iconbtn dmx-iconbtn--sm" title="Move up" aria-label="Move up" :disabled="index === 0" @click="move(index, -1)"><DemiurgeIcon name="arrow-up" /></button>
        <button type="button" class="dmx-iconbtn dmx-iconbtn--sm" title="Move down" aria-label="Move down" :disabled="index === modelValue.length - 1" @click="move(index, 1)"><DemiurgeIcon name="arrow-down" /></button>
        <button type="button" class="dmx-iconbtn dmx-iconbtn--sm" title="Remove" aria-label="Remove" :disabled="modelValue.length === 1" @click="remove(index)"><DemiurgeIcon name="x" /></button>
      </li>
    </ol>

    <p v-if="parametersNote" class="dmx-dim">{{ parametersNote }}</p>
    <template v-if="showParameters">
      <!-- What these models let you set, asked of the server for each set of models. -->
      <div v-for="p in configured" :key="p.name" class="dmx-rt__param">
        <span :title="p.description">{{ p.label }}<small>normally {{ p.defaultHint }}<template v-if="p.unsupported">, and ignored by {{ p.unsupportedBy }}</template></small></span>
        <details v-if="p.kind === 'multi-enum'" class="dmx-rt__multi">
          <summary class="dmx-btn dmx-btn--sm" :aria-label="`${label} ${p.label}`">{{ multiEnumSummary(p.name) }}<DemiurgeIcon name="chevron-down" /></summary>
          <div>
            <label v-for="o in p.options || []" :key="optionValue(o)">
              <input type="checkbox" :checked="selectedValues(p.name).includes(optionValue(o))" @change="toggleMultiParam(p.name, optionValue(o), ($event.target as HTMLInputElement).checked)" />
              {{ optionLabel(o) }}
            </label>
            <span v-if="!p.options?.length" class="dmx-dim">No providers found for this model.</span>
          </div>
        </details>
        <select v-else-if="p.kind === 'enum'" class="dmx-select" :value="String(parameters[p.name])" :aria-label="`${label} ${p.label}`" @change="setParam(p.name, ($event.target as HTMLSelectElement).value)">
          <option v-for="o in p.options || []" :key="optionValue(o)" :value="optionValue(o)">{{ optionLabel(o) }}</option>
        </select>
        <span v-else class="dmx-rt__number">
          <input type="range" :min="p.min ?? 0" :max="p.max ?? 1" :step="p.step ?? 0.01" :value="Number(parameters[p.name])" :aria-label="`${label} ${p.label}`" @input="setParam(p.name, Number(($event.target as HTMLInputElement).value))" />
          <input type="number" class="dmx-input dmx-num" :min="p.min ?? undefined" :max="p.max ?? undefined" :step="p.step ?? 'any'" :value="Number(parameters[p.name])" :aria-label="`${label} ${p.label} value`" @change="setParam(p.name, Number(($event.target as HTMLInputElement).value))" />
        </span>
        <button type="button" class="dmx-iconbtn dmx-iconbtn--sm" :title="`Leave ${p.label} to the model`" :aria-label="`Leave ${p.label} to the model`" @click="removeParam(p.name)"><DemiurgeIcon name="x" /></button>
      </div>
    </template>
    <div class="dmx-rt__foot">
      <button type="button" class="dmx-btn dmx-btn--ghost dmx-btn--sm" @click="add"><DemiurgeIcon name="plus" />Another model</button>
      <template v-if="showParameters">
        <select class="dmx-select" :disabled="loading || !addable.length" :aria-label="`Add a parameter to the ${label} route`" @change="onAdd">
          <option value="">{{ addable.length ? 'Fine-tune…' : loading ? 'Asking the model…' : 'Nothing to fine-tune' }}</option>
          <optgroup v-if="fullySupported.length" label="All of these models">
            <option v-for="p in fullySupported" :key="p.name" :value="p.name">{{ p.label }}</option>
          </optgroup>
          <optgroup v-if="partiallySupported.length" label="Only some of these models">
            <option v-for="p in partiallySupported" :key="p.name" :value="p.name">{{ p.label }}</option>
          </optgroup>
        </select>
        <span v-if="!loading && !fromCatalog" class="dmx-dim" :title="catalogNote">Not in the model catalogue, so some of these may be ignored.</span>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import { RequestGETFromKliveAPI } from '~/scripts/APIInterface';

type ParameterValue = number | string | string[];
type ParameterOption = string | { value: string; label: string };
type ParameterDefinition = {
  name: string;
  label: string;
  kind: 'number' | 'integer' | 'enum' | 'multi-enum';
  min: number | null;
  max: number | null;
  step: number | null;
  description: string;
  defaultHint: string;
  openRouterOnly: boolean;
  options: ParameterOption[] | null;
  supportedBy: string[];
  supportedByAll: boolean;
};

const props = withDefaults(defineProps<{
  modelValue: string[];
  label: string;
  placeholder: string;
  parameters?: Record<string, ParameterValue>;
  // A route whose models are folded into another route's single request has no parameters of its
  // own; it shows `parametersNote` instead of a panel that could never take effect.
  showParameters?: boolean;
  parametersNote?: string;
}>(), { parameters: () => ({}), showParameters: true, parametersNote: '' });

const emit = defineEmits<{
  'update:modelValue': [value: string[]];
  'update:parameters': [value: Record<string, ParameterValue>];
}>();

// ── route models ──
function set(index: number, value: string) {
  const next = [...props.modelValue];
  next[index] = value;
  emit('update:modelValue', next);
}
function onInput(index: number, event: Event) { set(index, (event.target as HTMLInputElement).value); }
function add() { emit('update:modelValue', [...props.modelValue, '']); }
function remove(index: number) {
  if (props.modelValue.length <= 1) return;
  emit('update:modelValue', props.modelValue.filter((_, i) => i !== index));
}
function move(index: number, direction: number) {
  const target = index + direction;
  if (target < 0 || target >= props.modelValue.length) return;
  const next = [...props.modelValue];
  [next[index], next[target]] = [next[target], next[index]];
  emit('update:modelValue', next);
}

// ── parameter discovery ──
// One in-flight request per distinct model set, shared across every route list on the page: the
// settings page renders nine of them and their models overlap heavily.
const catalogCache = new Map<string, Promise<{ parameters: ParameterDefinition[]; fromCatalog: boolean }>>();

const definitions = ref<ParameterDefinition[]>([]);
const fromCatalog = ref(true);
const loading = ref(false);
let debounce: ReturnType<typeof setTimeout> | null = null;

const modelKey = computed(() => props.modelValue
  .map(m => (m ?? '').trim()).filter(Boolean).join(','));

const catalogNote = computed(() => fromCatalog.value
  ? ''
  : 'These models are not in the live OpenRouter catalog, so every parameter is offered. '
    + 'A parameter a model does not implement is ignored rather than rejected.');

async function fetchDefinitions(models: string) {
  if (!models) { definitions.value = []; fromCatalog.value = true; return; }
  loading.value = true;
  try {
    let pending = catalogCache.get(models);
    if (!pending) {
      pending = RequestGETFromKliveAPI(`/demiurge/models/parameters?models=${encodeURIComponent(models)}`, false, false)
        .then(async res => {
          if (!res.ok) throw new Error(String(res.status));
          const body = await res.json();
          return { parameters: (body.parameters ?? []) as ParameterDefinition[], fromCatalog: !!body.fromCatalog };
        });
      catalogCache.set(models, pending);
      // A failed lookup must not be cached, or a transient blip empties the dropdown until reload.
      pending.catch(() => catalogCache.delete(models));
    }
    const result = await pending;
    if (modelKey.value !== models) return; // the route changed while this was in flight
    definitions.value = result.parameters;
    fromCatalog.value = result.fromCatalog;
  } catch {
    if (modelKey.value === models) fromCatalog.value = false;
  } finally {
    if (modelKey.value === models) loading.value = false;
  }
}

watch(modelKey, key => {
  if (!props.showParameters) return;
  if (debounce) clearTimeout(debounce);
  debounce = setTimeout(() => fetchDefinitions(key), 400);
});
onMounted(() => { if (props.showParameters) fetchDefinitions(modelKey.value); });
onBeforeUnmount(() => { if (debounce) clearTimeout(debounce); });

// ── configured values ──
// A saved parameter is always rendered, even if the catalog no longer offers it, so Klives can see
// and clear it instead of it silently persisting out of sight.
const configured = computed(() => Object.keys(props.parameters ?? {}).map(name => {
  const definition = definitions.value.find(d => d.name === name);
  const unsupportedBy = definition && !definition.supportedByAll
    ? props.modelValue.map(m => m.trim()).filter(m => m && !definition.supportedBy.includes(m))
    : [];
  const options = [...(definition?.options ?? [])];
  const optionValues = new Set(options.map(optionValue));
  // Keep a saved provider visible even if the endpoint catalog changed, so it can be unchecked
  // instead of silently persisting outside the dropdown.
  for (const selected of selectedValues(name)) {
    if (!optionValues.has(selected)) options.push(selected);
  }
  return {
    name,
    label: definition?.label ?? name,
    kind: definition?.kind ?? 'number',
    min: definition?.min ?? null,
    max: definition?.max ?? null,
    step: definition?.step ?? null,
    description: definition?.description ?? '',
    defaultHint: definition?.defaultHint ?? 'the model default',
    options,
    unsupported: unsupportedBy.length > 0,
    unsupportedBy: unsupportedBy.join(', '),
  };
}).sort((a, b) =>
  definitions.value.findIndex(d => d.name === a.name) - definitions.value.findIndex(d => d.name === b.name)));

const addable = computed(() => definitions.value.filter(d =>
  !(d.name in (props.parameters ?? {}))
  && (d.kind !== 'multi-enum' || !!d.options?.length)));
const fullySupported = computed(() => addable.value.filter(d => d.supportedByAll));
const partiallySupported = computed(() => addable.value.filter(d => !d.supportedByAll));

function emitParameters(next: Record<string, ParameterValue>) { emit('update:parameters', next); }

function onAdd(event: Event) {
  const select = event.target as HTMLSelectElement;
  const name = select.value;
  select.value = '';
  const definition = definitions.value.find(d => d.name === name);
  if (!definition) return;
  emitParameters({ ...(props.parameters ?? {}), [name]: startingValue(definition) });
}

// A new parameter starts at its neutral/no-op value where one exists, so adding it never silently
// changes behaviour before Klives has moved the control.
function startingValue(d: ParameterDefinition): ParameterValue {
  // 'medium' matches the global ThinkingType default, so pinning reasoning starts where the route
  // already was rather than jumping the effort up or down on the first click.
  if (d.kind === 'multi-enum') return [];
  if (d.kind === 'enum') {
    const options = d.options ?? [];
    return optionValue(options.find(o => optionValue(o) === 'medium') ?? options[0] ?? '');
  }
  const neutral: Record<string, number> = {
    temperature: 1, top_p: 1, top_k: 0, frequency_penalty: 0, presence_penalty: 0,
    repetition_penalty: 1, min_p: 0, top_a: 0, seed: 0,
  };
  const value = neutral[d.name] ?? d.min ?? 0;
  return Math.min(d.max ?? value, Math.max(d.min ?? value, value));
}

function setParam(name: string, value: ParameterValue) {
  if (typeof value === 'number' && !Number.isFinite(value)) return;
  emitParameters({ ...(props.parameters ?? {}), [name]: value });
}

function optionValue(option: ParameterOption): string {
  return typeof option === 'string' ? option : option.value;
}

function optionLabel(option: ParameterOption): string {
  return typeof option === 'string' ? option : option.label;
}

function selectedValues(name: string): string[] {
  const value = props.parameters?.[name];
  return Array.isArray(value) ? value.map(String) : [];
}

function multiEnumSummary(name: string): string {
  const count = selectedValues(name).length;
  return count === 0 ? 'Choose providers' : `${count} provider${count === 1 ? '' : 's'}`;
}

function toggleMultiParam(name: string, option: string, checked: boolean) {
  const selected = new Set(selectedValues(name));
  if (checked) selected.add(option); else selected.delete(option);
  setParam(name, [...selected]);
}

function removeParam(name: string) {
  const next = { ...(props.parameters ?? {}) };
  delete next[name];
  emitParameters(next);
}
</script>
