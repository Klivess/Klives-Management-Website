<template>
  <span class="droad" role="img" :aria-label="words">
    <i v-for="(s, i) in stones" :key="i" :data-status="s.status" :title="`${s.title}: ${STONE_WORDS[s.status] ?? s.status}`"></i>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { doneCount, STONE_WORDS, type StoryStone } from '~/scripts/demiurgeMap';

/** The whole plan as one thin line: a piece per milestone, bright when done, violet where the work is now. */
const props = defineProps<{ stones: StoryStone[] }>();
const words = computed(() => props.stones.length ? `${doneCount(props.stones)} of ${props.stones.length} milestones done` : 'No milestones yet');
</script>
