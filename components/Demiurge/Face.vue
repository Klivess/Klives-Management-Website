<template>
  <span class="dface" :data-state="state || undefined" :data-live="live || undefined" :style="{ '--size': `${size}px`, '--hue': own.hue }" aria-hidden="true">
    <DemiurgePicture v-if="stewardId && (artifactId || filePath)" class="dface__pic" :steward-id="stewardId" :artifact-id="artifactId" :file-path="filePath" alt=""><span class="dmap-face">{{ own.letter }}</span></DemiurgePicture>
    <span v-else class="dface__pic"><span class="dmap-face"><slot>{{ own.letter }}</slot></span></span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { face } from '~/scripts/demiurgeMap';
import DemiurgePicture from '~/components/Demiurge/Picture.vue';

/** A round picture, or a steady letter and colour, for a Steward, an agent, a site or a service. `state` adds a small dot. */
const props = withDefaults(defineProps<{
  name: string; size?: number; state?: 'work' | 'need' | 'rest' | null; live?: boolean;
  stewardId?: string; artifactId?: string | null; filePath?: string | null;
}>(), { size: 40, state: null, live: false, stewardId: '', artifactId: null, filePath: null });
const own = computed(() => face(props.name));
</script>
