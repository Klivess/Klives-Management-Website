<template>
  <section id="shx-storage" class="adm-panel shx-storage" aria-label="Disks and space">
    <header class="adm-panel__head">
      <h2 class="adm-panel__title"><AdminIcon name="drive" />Disks and space</h2>
    </header>
    <div class="adm-panel__body">
      <div v-if="!volumes.length" class="adm-empty">{{ problem ? 'The disks could not be read. They are asked for again shortly.' : 'Reading the disks…' }}</div>
      <ul v-else class="shx-volumes">
        <li v-for="volume in volumes" :key="volume.now.drive" class="shx-volume" :data-tone="volume.state.tone" :data-testid="`shx-volume-${volume.now.drive}`">
          <div class="shx-volume__head">
            <b class="shx-volume__drive">{{ volume.now.drive }}</b>
            <span class="adm-dim adm-truncate">{{ volume.now.label }}</span>
            <span v-if="volume.state.tone !== 'ok'" class="adm-state" :data-tone="volume.state.tone"><AdminIcon :name="volume.state.tone === 'crit' ? 'octagon-x' : 'alert'" />{{ volume.state.words }}</span>
            <span class="shx-volume__free"><b class="adm-num">{{ gbText(volume.now.freeGB) }}</b> free of {{ gbText(volume.now.totalGB) }}</span>
          </div>
          <div class="adm-meter__track" role="meter" :aria-valuenow="Math.round(volume.now.usedPct)" aria-valuemin="0" aria-valuemax="100" :aria-label="`${volume.now.drive} space used`">
            <div class="adm-meter__fill" :style="{ width: `${Math.min(100, volume.now.usedPct)}%` }"></div>
          </div>
          <p class="shx-volume__foot">{{ fullText(volume.now) }}</p>
          <svg v-if="trend(volume)" class="shx-volume__trend" viewBox="0 0 100 24" preserveAspectRatio="none" role="img" :aria-label="`Free space, from ${gbText(volume.freeGB[0])} to ${gbText(volume.freeGB[volume.freeGB.length - 1])}`"><path :d="trend(volume)" /></svg>
        </li>
      </ul>

      <h3 class="adm-subhead">What each service keeps</h3>
      <template v-if="storage && storage.folders.length">
        <ol class="shx-folders">
          <li v-for="folder in shown" :key="folder.name" class="shx-folder">
            <span class="shx-folder__name" :title="folder.name">{{ folder.name }}</span>
            <span class="shx-folder__change adm-num" :data-up="(folder.weekChangeGB ?? 0) > 1">{{ changesKnown ? changeText(folder.weekChangeGB) : '' }}</span>
            <span class="shx-folder__size adm-num">{{ folderText(folder.sizeGB) }}</span>
            <span class="shx-folder__track" aria-hidden="true"><i :style="{ width: `${(folder.sizeGB / largest) * 100}%` }"></i></span>
          </li>
        </ol>
        <button v-if="storage.folders.length > FIRST" class="adm-btn adm-btn--sm adm-btn--ghost shx-more" type="button" @click="all = !all">{{ all ? `Show the largest ${FIRST}` : `Show ${storage.folders.length - FIRST} more, ${folderText(rest)} together` }}</button>
        <p class="shx-note">{{ foot }}</p>
      </template>
      <div v-else class="adm-empty">{{ storage ? 'The folders have not been measured yet. That happens within an hour of a start.' : problem ? 'Not read yet.' : 'Reading…' }}</div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { changeText, countText, folderText, fullText, gbText, volumeState, whenText, type Incident, type StorageReport, type VolumeHistory, type VolumeNow } from '~/scripts/serverHealth';

const props = defineProps<{ storage: StorageReport | null; live: VolumeNow[]; open: Incident[]; problem: boolean; at: number }>();

const FIRST = 8;
const all = ref(false);

/** Free space from the five-second reading, its history from the slow report. */
const volumes = computed(() => {
  const known = props.storage?.volumes ?? [];
  const all: VolumeHistory[] = !props.live.length ? known : props.live.map(volume => {
    const past = known.find(entry => entry.now.drive === volume.drive);
    return { now: { ...past?.now, ...volume }, t: past?.t ?? [], freeGB: past?.freeGB ?? [] };
  });
  return all.map(volume => ({ ...volume, state: volumeState(volume.now, props.open) }));
});

/** Shape only: how free space has moved. The figures are printed above it. */
function trend(volume: VolumeHistory): string {
  const { t, freeGB } = volume;
  if (t.length < 3) return '';
  const span = Math.max(1, t[t.length - 1] - t[0]);
  const low = Math.min(...freeGB);
  const high = Math.max(...freeGB);
  // A disk that moved by a few megabytes is a flat line, not a mountain range.
  const room = Math.max(high - low, volume.now.totalGB * 0.02);
  return freeGB.map((free, index) => `${index ? 'L' : 'M'}${(((t[index] - t[0]) / span) * 100).toFixed(2)} ${(22 - ((free - low) / room) * 20).toFixed(2)}`).join('');
}

const shown = computed(() => (all.value ? props.storage?.folders ?? [] : (props.storage?.folders ?? []).slice(0, FIRST)));
const largest = computed(() => Math.max(0.001, ...(props.storage?.folders ?? []).map(folder => folder.sizeGB)));
const rest = computed(() => (props.storage?.folders ?? []).slice(FIRST).reduce((sum, folder) => sum + folder.sizeGB, 0));
const changesKnown = computed(() => (props.storage?.folders ?? []).some(folder => folder.weekChangeGB != null));
const foot = computed(() => {
  const report = props.storage;
  if (!report) return '';
  const measured = report.foldersAtMs ? `Measured ${whenText(report.foldersAtMs, props.at)}` : 'Measured once a day';
  const when = changesKnown.value ? `${measured}, with the change over a week.` : `${measured}. How much each one grows is known after a week.`;
  return report.foldersSkipped > 0 ? `${when} ${countText(report.foldersSkipped, 'folder')} could not be read in full, so the real figures are a little higher.` : when;
});
</script>
