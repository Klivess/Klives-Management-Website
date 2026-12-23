<template>
  <Teleport to="body">
    <template v-if="p">
      <div class="dmx-layer dmx-scrim" @click="$emit('close')"></div>
      <aside class="dmx-layer dmx-sheet" role="dialog" aria-modal="true" :aria-label="`${p.name} at a glance`" data-testid="steward-sheet" @keydown.esc="$emit('close')">
        <header class="dmx-sheet__head">
          <DemiurgeFace :name="p.name || '?'" :size="56" :steward-id="p.stewardID" :artifact-id="p.latestMade?.artifactID" :file-path="cover" />
          <div class="dmx-sheet__titles">
            <div class="dmx-sheet__title">{{ p.name || '(untitled)' }}</div>
            <div class="dmx-sheet__sub"><span class="dmx-chip" :data-tone="state.tone" :data-live="state.live || undefined"><span class="dmx-chip__dot"></span>{{ state.label }}</span></div>
          </div>
          <button ref="closeBtn" class="dmx-iconbtn" aria-label="Close" @click="$emit('close')"><DemiurgeIcon name="x" /></button>
        </header>

        <div class="dmx-sheet__body">
          <p v-if="p.blocker" class="dmx-banner" data-tone="need"><DemiurgeIcon name="alert" /><span class="dmx-banner__body">{{ p.blocker }}</span></p>

          <section aria-label="Main result" class="dsheet-result">
            <span>{{ p.result?.name || 'Main result' }}<template v-if="p.result?.selection === 'pinned'">, your pick</template></span>
            <strong>{{ resultValue(p.result) }}</strong>
            <DemiurgeSpark v-if="history.length > 1" :values="history" :label="`${p.result?.name} over time`" :h="56" />
            <small>{{ resultMeta }}</small>
            <p v-if="p.result?.rationale">{{ p.result.rationale }}</p>
          </section>

          <section aria-label="Current work">
            <h3 class="dmx-h3">Doing now</h3>
            <p class="dsheet-work">{{ p.currentWork || 'Nothing yet' }}</p>
            <template v-if="p.milestones?.length"><DemiurgeRoad :stones="p.milestones" /><small class="dmx-dim">{{ doneCount(p.milestones) }} of {{ p.milestones.length }} milestones done</small></template>
          </section>

          <DemiurgeFigures :items="figures" label="Figures" />

          <section v-if="canPin && p.resultOptions?.length" aria-label="Main result selection">
            <h3 class="dmx-h3">Which number is its main result?</h3>
            <div class="dsheet-pin">
              <select v-model="pinID" class="dmx-select" aria-label="Primary result">
                <option value="">Let the Commander choose</option>
                <option v-for="o in p.resultOptions" :key="o.observableID" :value="o.observableID">{{ o.name }}</option>
              </select>
              <select v-model="pinDirection" class="dmx-select" :disabled="!pinID" aria-label="Favourable direction">
                <option value="higher">Higher is better</option>
                <option value="lower">Lower is better</option>
                <option value="neutral">Neither</option>
              </select>
              <button v-if="pinChanged" class="dmx-btn dmx-btn--sm" :disabled="busy" @click="$emit('pin', p.stewardID, pinID || null, pinDirection)">{{ busy ? 'Saving…' : 'Save selection' }}</button>
            </div>
          </section>
        </div>

        <footer class="dmx-sheet__foot">
          <template v-if="canManage && p.status !== 'Archived'">
            <button v-if="runnable" class="dmx-btn dmx-btn--stop" :disabled="busy" @click="$emit('pause', p.stewardID)"><DemiurgeIcon name="pause" />Pause</button>
            <button v-else-if="resumable" class="dmx-btn dmx-btn--go" :disabled="busy" @click="$emit('resume', p.stewardID)"><DemiurgeIcon name="play" />{{ p.status === 'Blocked' ? 'Unblock' : 'Resume' }}</button>
          </template>
          <NuxtLink class="dmx-btn" :to="`/demiurge/${p.stewardID}?tab=conversation`"><DemiurgeIcon name="message" />Message</NuxtLink>
          <NuxtLink class="dmx-btn" :to="`/demiurge?steward=${p.stewardID}`"><DemiurgeIcon name="target" />Story</NuxtLink>
          <NuxtLink class="dmx-btn dmx-btn--primary" :to="`/demiurge/${p.stewardID}`">Open workspace<DemiurgeIcon name="arrow-right" /></NuxtLink>
        </footer>
      </aside>
    </template>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import type { OverviewSteward } from '~/composables/useDemiurgeOverview';
import { ageWords, isRunnable, resultValue, stewardState } from '~/scripts/demiurgeConsole';
import { doneCount, isImageFile, rangeWords, stewardFigures } from '~/scripts/demiurgeMap';
import DemiurgeFace from '~/components/Demiurge/Face.vue';
import DemiurgeRoad from '~/components/Demiurge/Road.vue';
import DemiurgeFigures from '~/components/Demiurge/Figures.vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgeSpark from '~/components/Demiurge/Spark.vue';

const props = defineProps<{ p: OverviewSteward | null; now: number; rangeKey: string; busy?: boolean; canManage?: boolean; canPin?: boolean }>();
defineEmits<{
  (e: 'close'): void; (e: 'pause', id: string): void; (e: 'resume', id: string): void;
  (e: 'pin', id: string, observableID: string | null, direction: string): void;
}>();

const state = computed(() => props.p ? stewardState(props.p) : stewardState({ status: 'Paused', halted: false, workingAgents: 0, executionDisposition: '' }));
const cover = computed(() => props.p?.latestMade && isImageFile(props.p.latestMade) ? props.p.latestMade.filePath : null);
const history = computed(() => (props.p?.result?.history ?? []).map(h => Number(h.value)).filter(Number.isFinite));
/** The main result is already shown large, so the figures leave it out. */
const figures = computed(() => props.p ? stewardFigures(props.p, props.rangeKey, props.now).filter(f => !['Milestones', props.p?.result?.name].includes(f.label)) : []);
const runnable = computed(() => !!props.p && isRunnable(props.p) && !props.p.halted);
const resumable = computed(() => !!props.p && (['Paused', 'Blocked'].includes(props.p.status) || props.p.halted));
const resultMeta = computed(() => {
  const r = props.p?.result;
  if (!r || r.value == null) return 'Nothing measured yet';
  if (r.selection === 'fallback') return `Steps finished in the ${rangeWords(props.rangeKey)}: it has not chosen a result yet`;
  const parts = [r.observedAt ? `Measured ${ageWords(r.observedAt, props.now)} ago` : 'Measured at an unknown time'];
  if (r.stale) parts.push('not updated lately');
  if (r.validity !== 'Valid') parts.push(r.validity === 'Invalid' ? 'marked wrong' : 'not checked');
  const proof = r.evidenceArtifactIDs?.length ?? 0;
  if (proof) parts.push(`backed by ${proof} ${proof === 1 ? 'file' : 'files'}`);
  else if (r.evidenceEventSequence) parts.push('backed by its own record');
  return parts.join(' · ');
});

const pinID = ref('');
const pinDirection = ref('higher');
const closeBtn = ref<HTMLButtonElement | null>(null);
watch(() => props.p?.stewardID, async id => {
  if (!id || !props.p) return;
  pinID.value = props.p.result?.selection === 'pinned' ? props.p.result.observableID ?? '' : '';
  pinDirection.value = props.p.result?.direction || 'higher';
  await nextTick();
  closeBtn.value?.focus();
}, { immediate: true });
const pinChanged = computed(() => {
  const r = props.p?.result;
  const current = r?.selection === 'pinned' ? r.observableID ?? '' : '';
  return current !== pinID.value || (!!pinID.value && pinDirection.value !== (r?.direction || 'higher'));
});
</script>
