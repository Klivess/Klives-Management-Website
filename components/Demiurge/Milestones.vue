<template>
  <div ref="road" class="dstory__road" role="group" aria-label="Milestones">
    <div class="dstory__track" :style="{ '--n': stones.length, '--reach': reach }">
      <button v-for="(m, i) in stones" :key="m.milestoneID" class="dstone" :data-status="m.status" :data-late="m.overdue || undefined" :aria-pressed="i === selected" :title="m.title" @click="$emit('select', i)" @contextmenu="stoneMenu($event, m, i)">
        <span class="dstone__title">{{ m.title }}</span>
        <span class="dstone__dot"></span>
        <span class="dstone__date">{{ milestoneDate(m, now) }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useDmxMenu } from '~/composables/useDemiurgeMenu';
import { artifactPath, currentStone, milestoneDate, type StoryMilestone } from '~/scripts/demiurgeMap';

/** The road: every milestone in order, with the day it was reached or is expected. */
const props = defineProps<{ stewardId: string; stones: StoryMilestone[]; selected: number; now: number }>();
const emit = defineEmits<{ (e: 'select', index: number): void }>();
const { openMenu, copyText, pictureItems } = useDmxMenu();

// The line is bright up to the milestone being worked on.
const reach = computed(() => {
  if (!props.stones.length) return 0;
  return props.stones.every(s => s.status === 'Done') ? 1 : (currentStone(props.stones) + 0.5) / props.stones.length;
});
function stoneMenu(e: MouseEvent, m: StoryMilestone, index: number) {
  openMenu(e, m.title, [
    { label: 'Show details', icon: 'eye', run: () => emit('select', index) },
    { label: 'Open the plan', icon: 'plan', to: `/demiurge/${props.stewardId}?tab=plan` },
    ...(m.artifactID ? pictureItems(artifactPath(props.stewardId, m.artifactID), m.title) : []),
    { label: 'Copy text', icon: 'copy', gap: !m.artifactID, run: () => copyText([m.title, m.detail].filter(Boolean).join('\n')) },
  ]);
}

// A long road scrolls sideways inside its own box; start it at the milestone being worked on.
const road = ref<HTMLElement | null>(null);
watch(() => [props.stewardId, props.stones.length], async () => {
  await nextTick();
  const box = road.value, stone = box?.querySelectorAll<HTMLElement>('.dstone')[props.selected];
  if (box && stone && box.scrollWidth > box.clientWidth) box.scrollLeft = stone.offsetLeft - (box.clientWidth - stone.offsetWidth) / 2;
}, { immediate: true });
</script>
