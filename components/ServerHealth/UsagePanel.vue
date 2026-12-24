<template>
  <section class="adm-panel shx-usage" aria-label="What is using the server">
    <header class="adm-panel__head">
      <h2 class="adm-panel__title"><AdminIcon name="cpu" />What is using it</h2>
      <div class="adm-panel__tools">
        <div class="adm-seg" role="group" aria-label="Show the use of">
          <button v-for="option in SHARE_MODES" :key="option.value" class="adm-seg__opt" type="button" :aria-pressed="mode === option.value" :data-testid="`shx-mode-${option.value}`" @click="emit('mode', option.value)">{{ option.label }}</button>
        </div>
      </div>
    </header>

    <div class="adm-panel__body">
      <div class="shx-lead">
        <div class="shx-lead__figure" data-testid="shx-figure">{{ view.figure }}<small>{{ view.figureUnit }}</small></div>
        <div class="shx-lead__text">
          <p>{{ view.sentence }}</p>
          <p class="shx-lead__asides"><span v-for="aside in view.asides" :key="aside">{{ aside }}</span></p>
        </div>
        <div v-if="mode === 'cpu' && now.cpu.corePct.length > 1 && now.cpu.corePct.length <= 32" class="shx-cores" role="img" :aria-label="`Each core right now: ${now.cpu.corePct.map(pctText).join(', ')}`">
          <div class="shx-cores__bars">
            <span v-for="(core, index) in now.cpu.corePct" :key="index" class="shx-core" :title="`Core ${index + 1}: ${pctText(core)} right now`"><i :style="{ height: `${Math.min(100, Math.max(0, core))}%` }"></i></span>
          </div>
          <span class="shx-cores__label">each core, now</span>
        </div>
      </div>

      <ServerHealthMachineBar v-if="view.blocks.length" :view="view" :selected="opened" :hovered="hovered" @select="pick" @hover="key => (hovered = key)" />

      <div v-if="view.empty" class="adm-empty">{{ view.empty }}</div>
      <div v-else class="shx-split" :data-wide="wide">
        <div class="shx-list">
          <table class="shx-table" data-testid="shx-consumers">
            <caption class="adm-sr">{{ SHARE_MODES.find(option => option.value === mode)?.label }}, by who uses it, largest first</caption>
            <colgroup><col class="shx-col-who" /><col /><col class="shx-col-value" :data-mode="view.mode" /><col class="shx-col-second" /></colgroup>
            <thead>
              <tr>
                <th scope="col">Who</th>
                <th scope="col" class="shx-table__num" colspan="2">{{ view.columns[0] }}</th>
                <th scope="col" class="shx-table__num shx-table__second">{{ view.columns[1] }}</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="row in shown" :key="row.key">
                <tr
                  class="shx-row"
                  :data-on="row.key === opened"
                  :data-hover="row.key === hovered"
                  :style="{ '--paint': row.paint.fill }"
                  :data-testid="`shx-row-${row.key}`"
                  @pointerenter="hovered = row.key"
                  @pointerleave="hovered = null"
                  @click="pick(row.key)"
                >
                  <th scope="row">
                    <button class="shx-row__open" type="button" :aria-expanded="row.key === opened" :title="row.name" @click.stop="pick(row.key)">
                      <span class="shx-swatch" aria-hidden="true"></span>
                      <span class="shx-row__words">
                        <span class="shx-row__name">{{ row.name }}</span>
                        <span v-if="row.sub" class="shx-row__sub" :title="row.sub">{{ row.sub }}</span>
                      </span>
                    </button>
                  </th>
                  <td class="shx-row__bar" aria-hidden="true"><span class="shx-row__track"><i :style="{ width: `${barOf(row)}%` }"></i></span></td>
                  <td class="shx-table__num shx-row__value">{{ row.valueText }}</td>
                  <td class="shx-table__num shx-table__second">{{ row.secondText }}</td>
                </tr>
                <tr v-if="!wide && row.key === opened && detail" class="shx-row__drawer">
                  <td colspan="4"><ServerHealthConsumerDetail :view="detail" :can-telemetry="canTelemetry" :can-logs="canLogs" @mode="next => emit('mode', next)" /></td>
                </tr>
              </template>
            </tbody>
          </table>
          <button v-if="hidden.length || all" class="adm-btn adm-btn--sm adm-btn--ghost shx-more" type="button" data-testid="shx-more" @click="all = !all">
            {{ all ? `Show the first ${FIRST}` : `Show ${hidden.length} more, ${restText} together` }}
          </button>
        </div>

        <aside v-if="wide && detail" class="shx-aside" aria-label="The one selected">
          <ServerHealthConsumerDetail :view="detail" :can-telemetry="canTelemetry" :can-logs="canLogs" @mode="next => emit('mode', next)" />
        </aside>
      </div>

      <p v-for="note in view.notes" :key="note" class="shx-note">{{ note }}</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  SHARE_MODES, consumerView, pctText, rateText, shareView, sizeText,
  type HealthNow, type ShareMode, type ShareRow, type SlotBook,
} from '~/scripts/serverHealth';

/*
 * The machine as one bar, and who fills it. The list says the same in figures, and opening one shows
 * the routes and jobs behind it: beside the list where there is room, under the row where there is not.
 */
const props = defineProps<{ now: HealthNow; mode: ShareMode; slots: SlotBook; canTelemetry: boolean; canLogs: boolean }>();
const emit = defineEmits<{ mode: [mode: ShareMode] }>();

const FIRST = 10;

const view = computed(() => shareView(props.mode, props.now, props.slots));
const hovered = ref<string | null>(null);
const all = ref(false);
/** What was picked. Undefined until somebody picks: the wide layout then shows the largest user. */
const picked = ref<string | null | undefined>(undefined);
watch(() => props.mode, () => { picked.value = undefined; hovered.value = null; all.value = false; });

const wide = ref(false);
let query: MediaQueryList | null = null;
const onWidth = () => { wide.value = Boolean(query?.matches); };
onMounted(() => {
  query = window.matchMedia('(min-width: 1180px)');
  query.addEventListener('change', onWidth);
  onWidth();
});
onBeforeUnmount(() => query?.removeEventListener('change', onWidth));

const opened = computed<string | null>(() => {
  const rows = view.value.rows;
  // Somebody who has stopped running is no longer in the list.
  if (picked.value != null && rows.some(row => row.key === picked.value)) return picked.value;
  return wide.value ? (rows.find(row => row.group !== 'rest') ?? rows[0])?.key ?? null : null;
});
const detail = computed(() => {
  const row = view.value.rows.find(candidate => candidate.key === opened.value);
  return row ? consumerView(row, props.mode, props.now, props.slots) : null;
});

function pick(key: string) {
  picked.value = !wide.value && opened.value === key ? null : key;
}

/** The first ten, and whoever is open: a block of the bar can open somebody further down. */
const shown = computed<ShareRow[]>(() => (all.value ? view.value.rows : view.value.rows.filter((row, index) => index < FIRST || row.key === opened.value)));
const hidden = computed(() => (all.value ? [] : view.value.rows.filter(row => !shown.value.includes(row))));
const restText = computed(() => {
  const sum = hidden.value.reduce((total, row) => total + row.value, 0);
  return props.mode === 'cpu' ? pctText(sum) : props.mode === 'memory' ? sizeText(sum) : rateText(sum);
});

const largest = computed(() => Math.max(1e-6, ...view.value.rows.map(row => row.value)));
const barOf = (row: ShareRow) => Math.max(row.value > 0 ? 0.6 : 0, (row.value / largest.value) * 100);
</script>
