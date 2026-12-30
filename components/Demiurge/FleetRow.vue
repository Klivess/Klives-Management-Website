<template>
  <li
    class="dmx-row"
    tabindex="0"
    :data-steward-id="p.stewardID"
    :data-active="active || undefined"
    :data-attention="attention || undefined"
    :data-still="shelved || undefined"
    :data-picked="picked || undefined"
    :aria-label="`${p.name || 'Untitled Steward'}: ${state.label}`"
    @click="$emit('peek', p.stewardID)"
    @keydown.enter.prevent="$emit('go', p.stewardID)"
    @keydown.space.prevent="$emit('peek', p.stewardID)"
  >
    <div class="dmx-row__who">
      <label v-if="pickable" class="dmx-pick" @click.stop @keydown="$event.key === 'Escape' || $event.stopPropagation()"><input type="checkbox" :checked="picked" :aria-label="`Select ${p.name || 'this Steward'}`" @click="$emit('pick', p.stewardID, $event.shiftKey)" /></label>
      <DemiurgeFace :name="p.name || '?'" :size="46" :steward-id="p.stewardID" :artifact-id="p.latestMade?.artifactID" :file-path="cover" :state="attention ? 'need' : state.tone === 'work' ? 'work' : 'rest'" :live="state.live" />
      <div class="dmx-row__name">
        <NuxtLink class="dmx-row__title" :to="`/demiurge/${p.stewardID}`" :title="p.name" @click.stop>{{ p.name || '(untitled)' }}</NuxtLink>
        <span class="dmx-row__state" :data-need="attention || undefined">{{ stateWords }}</span>
      </div>
    </div>

    <div class="dmx-row__work">
      <span class="dmx-row__work-text" :title="workWords(p, now)">{{ shelved ? 'On the shelf' : workWords(p, now) }}</span>
      <small v-if="workNote">{{ workNote }}</small>
    </div>

    <div class="dmx-row__plan">
      <template v-if="stones.length"><DemiurgeRoad :stones="stones" /><small>{{ doneCount(stones) }} of {{ stones.length }}<template v-if="p.expectedFinishAt"> · done about {{ shortDate(p.expectedFinishAt, now) }}</template></small></template>
      <small v-else>{{ p.status === 'Planning' ? 'Writing its plan' : 'No milestones yet' }}</small>
    </div>

    <div class="dmx-row__result" :title="p.result?.rationale || p.result?.name || ''">
      <div>
        <b>{{ loadingHistory ? '…' : resultValue(p.result) }}<i v-if="p.result?.delta" :data-good="good">{{ p.result.delta > 0 ? '+' : '' }}{{ Number(p.result.delta).toLocaleString(undefined, { maximumFractionDigits: 2 }) }}</i></b>
        <small>{{ resultName }}</small>
      </div>
      <DemiurgeSpark v-if="resultSeries.length > 1" :values="resultSeries" :label="`${resultName} trend`" :h="24" />
    </div>

    <div class="dmx-row__turns" :title="turnWords">
      <b>{{ loadingHistory ? '…' : fmtInt(turns) }}</b>
      <DemiurgeSpark v-if="!loadingHistory && turns" :values="turnTrend(p)" bars :label="`${p.name}: agent turns over time`" :h="18" />
    </div>

    <div class="dmx-row__spend">
      <b>{{ loadingHistory ? '…' : dmUsd(spendInRange(p)) }}</b>
      <span v-if="pct != null" class="dmx-meter" :data-tone="pct >= 85 ? 'need' : undefined"><span class="dmx-meter__fill" :style="{ width: `${pct}%` }"></span></span>
      <small>{{ dmUsd(p.tokenSpendUsd) }} {{ isUnlimited(p.tokenBudgetUsd) ? 'in all' : `of ${dmUsd(p.tokenBudgetUsd)}` }}</small>
    </div>

    <div class="dmx-row__acts" @click.stop>
      <button v-if="shelved" class="dmx-btn dmx-btn--xs" :disabled="busy || !canManage" @click="$emit('unshelve', p.stewardID)"><DemiurgeIcon name="unarchive" />Unshelve</button>
      <template v-else-if="canManage">
        <button v-if="runnable" class="dmx-iconbtn dmx-iconbtn--sm" :disabled="busy" :title="`Pause ${p.name}`" :aria-label="`Pause ${p.name}`" @click="$emit('pause', p.stewardID)"><DemiurgeIcon name="pause" /></button>
        <button v-else-if="resumable" class="dmx-iconbtn dmx-iconbtn--sm" :disabled="busy" :title="p.status === 'Blocked' ? `Unblock ${p.name}` : `Resume ${p.name}`" :aria-label="`Resume ${p.name}`" @click="$emit('resume', p.stewardID)"><DemiurgeIcon name="play" /></button>
      </template>
      <NuxtLink v-if="!shelved" class="dmx-iconbtn dmx-iconbtn--sm" :to="`/demiurge/${p.stewardID}?tab=conversation`" :title="`Message ${p.name}`" :aria-label="`Message ${p.name}`"><DemiurgeIcon name="message" /></NuxtLink>
    </div>
  </li>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { OverviewSteward } from '~/composables/useDemiurgeOverview';
import { fmtInt } from '~/scripts/adminConsole';
import { ageShort, budgetPct, dmUsd, isRunnable, isUnlimited, needsYou, outcomeTotals, resultTone, resultValue, spendInRange, stewardState, workWords } from '~/scripts/demiurgeConsole';
import { doneCount, isImageFile, shortDate, turnTrend } from '~/scripts/demiurgeMap';
import DemiurgeFace from '~/components/Demiurge/Face.vue';
import DemiurgeRoad from '~/components/Demiurge/Road.vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgeSpark from '~/components/Demiurge/Spark.vue';

const props = defineProps<{ p: OverviewSteward; now: number; active?: boolean; busy?: boolean; canManage?: boolean; pickable?: boolean; picked?: boolean }>();
defineEmits<{
  (e: 'peek', id: string): void; (e: 'go', id: string): void;
  (e: 'pause', id: string): void; (e: 'resume', id: string): void; (e: 'unshelve', id: string): void;
  /** `range`: with Shift, everything between this one and the last one he clicked. */
  (e: 'pick', id: string, range: boolean): void;
}>();

const state = computed(() => stewardState(props.p));
const shelved = computed(() => props.p.status === 'Archived');
const attention = computed(() => !shelved.value && needsYou(props.p));
const runnable = computed(() => isRunnable(props.p) && !props.p.halted);
const resumable = computed(() => ['Paused', 'Blocked'].includes(props.p.status) || props.p.halted);
const loadingHistory = computed(() => props.p.historicalReady === false);
const cover = computed(() => props.p.latestMade && isImageFile(props.p.latestMade) ? props.p.latestMade.filePath : null);
const stones = computed(() => props.p.milestones ?? []);
const pct = computed(() => budgetPct(props.p.tokenSpendUsd, props.p.tokenBudgetUsd));
const totals = computed(() => outcomeTotals(props.p.series));
const turns = computed(() => totals.value.completed + totals.value.failed + totals.value.deferred + totals.value.cancelled);
const turnWords = computed(() => `${totals.value.completed} finished, ${totals.value.failed} failed, ${totals.value.deferred} put off, ${totals.value.cancelled} stopped`);
const stateWords = computed(() => {
  if (props.p.pendingApprovals) return props.p.pendingApprovals === 1 ? 'Needs a decision' : `Needs ${props.p.pendingApprovals} decisions`;
  if (props.p.workingAgents) return `${props.p.workingAgents} ${props.p.workingAgents === 1 ? 'agent' : 'agents'} working`;
  return state.value.label;
});
const workNote = computed(() => {
  if (shelved.value) return '';
  if (!props.p.workingAgents && props.p.nextRetryAt) return `Tries again ${retryText.value}`;
  return props.p.currentWorkAt ? `${ageShort(props.p.currentWorkAt, props.now)} ago`.replace('now ago', 'just now') : '';
});
const resultName = computed(() => {
  const r = props.p.result;
  if (!r || r.value == null) return 'nothing measured yet';
  return r.stale ? `${r.name}, not updated lately` : r.name;
});
const resultSeries = computed(() => (props.p.result?.history ?? []).map(h => Number(h.value)).filter(Number.isFinite));
const good = computed(() => ({ work: 'yes', fault: 'no' } as Record<string, string>)[resultTone(props.p.result)]);
const retryText = computed(() => {
  const t = props.p.nextRetryAt ? Date.parse(props.p.nextRetryAt) : NaN;
  if (Number.isNaN(t)) return 'soon';
  const m = Math.round((t - props.now) / 60000);
  return m <= 0 ? 'any moment' : m < 60 ? `in ${m}m` : `in ${Math.round(m / 60)}h`;
});
</script>
