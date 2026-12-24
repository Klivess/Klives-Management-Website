<template>
  <section id="shx-incidents" class="adm-panel shx-incidents" aria-label="What went wrong">
    <header class="adm-panel__head">
      <h2 class="adm-panel__title"><AdminIcon name="alert" />What went wrong</h2>
      <span class="adm-panel__meta" data-testid="shx-incident-count">{{ summary }}</span>
    </header>
    <div class="adm-panel__body adm-panel__body--flush">
      <ul v-if="shown.length" class="shx-troubles">
        <li v-for="incident in shown" :id="`shx-incident-${incident.id}`" :key="incident.id" class="shx-trouble" :data-tone="incident.severity" :data-open="incident.endedMs == null" :data-flash="flash === incident.id" :data-testid="`shx-incident-${incident.id}`">
          <AdminIcon class="shx-trouble__mark" :name="incident.endedMs != null ? 'check-circle' : incident.severity === 'crit' ? 'octagon-x' : 'alert'" />
          <div class="shx-trouble__text">
            <h3 class="shx-trouble__title">{{ incident.title }}<span v-if="incident.endedMs == null" class="adm-state" :data-tone="incident.severity">going on</span></h3>
            <p class="shx-trouble__detail">{{ incident.detail }}</p>
            <p v-if="incident.advice && incident.endedMs == null" class="shx-trouble__advice">{{ incident.advice }}</p>
            <ul v-if="incident.causes.length" class="shx-causes" :aria-label="causesTitle(incident)">
              <li v-for="cause in incident.causes" :key="cause.key" class="shx-cause" :title="cause.activity ? `${cause.name}: ${cause.activity}` : cause.name">
                <span class="shx-swatch" :style="{ '--paint': causePaint(cause, slots).fill }" aria-hidden="true"></span>
                <span class="shx-cause__name">{{ cause.name }}</span>
                <b class="adm-num">{{ pctText(cause.pct) }}</b>
                <span v-if="cause.activity" class="shx-cause__why">{{ cause.activity }}</span>
              </li>
            </ul>
          </div>
          <div class="shx-trouble__when">
            <b>{{ whenText(incident.startedMs, at) }}</b>
            <span v-if="lastedText(incident, at)">{{ lastedText(incident, at) }}</span>
            <span v-if="peakText(incident)">{{ incident.endedMs == null ? 'worst so far' : 'at worst' }} <i class="adm-num">{{ peakText(incident) }}</i></span>
          </div>
        </li>
      </ul>
      <div v-else class="adm-empty">{{ empty }}</div>
      <button v-if="incidents.length > FIRST" class="adm-btn adm-btn--sm adm-btn--ghost shx-more" type="button" @click="all = !all">{{ all ? `Show the last ${FIRST}` : `Show all ${incidents.length}` }}</button>
      <p v-if="problem && known" class="shx-note">The list could not be read again. It may miss the newest.</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { fmtInt } from '~/scripts/adminConsole';
import { causePaint, causesTitle, coveredWords, lastedText, nothingWrong, pctText, peakText, whenText, type Incident, type SlotBook } from '~/scripts/serverHealth';

const props = defineProps<{
  incidents: Incident[];
  /** One from before the month the list covers, when its mark on the charts was pressed. */
  older: Incident | null;
  /** When watching began. Null when that is not known. */
  since: number | null;
  known: boolean;
  problem: boolean;
  at: number;
  slots: SlotBook;
  flash: number | null;
}>();

const FIRST = 6;
const all = ref(false);
/** A link from elsewhere on the page can point at one further down than the first few. It stays when its flash has faded. */
const pointed = ref<number | null>(null);
watch(() => props.flash, id => { if (id != null) pointed.value = id; });
const shown = computed(() => {
  const few = all.value ? props.incidents : props.incidents.filter((incident, index) => index < FIRST || incident.endedMs == null || incident.id === pointed.value);
  return props.older ? [...few, props.older] : few;
});

const open = computed(() => props.incidents.filter(incident => incident.endedMs == null).length);
const summary = computed(() => {
  if (!props.known) return open.value ? `${open.value} going on` : '';
  const covered = coveredWords(props.since, props.at);
  if (!props.incidents.length) return covered ?? '';
  return `${open.value ? `${open.value} going on, ` : ''}${fmtInt(props.incidents.length)} ${covered ?? 'in 30 days'}`;
});
const empty = computed(() => {
  if (props.known) return nothingWrong(props.since, props.at);
  return props.problem ? 'The list could not be read. It is asked for again shortly.' : 'Reading the last 30 days…';
});
</script>
