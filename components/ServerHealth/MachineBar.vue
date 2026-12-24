<template>
  <div class="shx-machine">
    <!-- The whole machine, edge to edge. Every block is a control: it opens the row behind it. -->
    <div ref="track" class="shx-bar" role="group" :aria-label="label" data-testid="shx-bar" @pointerleave="emit('hover', null)">
      <component
        :is="block.row ? 'button' : 'div'"
        v-for="block in view.blocks"
        :key="block.key"
        class="shx-block"
        :type="block.row ? 'button' : undefined"
        :role="block.row ? undefined : 'img'"
        :data-group="block.group"
        :data-ink="block.paint.ink"
        :data-on="block.row != null && (block.row === hovered || block.row === selected)"
        :data-quiet="hovered != null && block.row !== hovered"
        :style="{ flexGrow: Math.max(block.share, 0.05), '--paint': block.paint.fill }"
        :aria-label="`${block.name}, ${block.valueText}`"
        :aria-pressed="block.row ? block.row === selected : undefined"
        :title="`${block.name}: ${block.valueText}`"
        :data-testid="`shx-block-${block.key}`"
        @pointerenter="emit('hover', block.row)"
        @focus="emit('hover', block.row)"
        @blur="emit('hover', null)"
        @click="block.row && emit('select', block.row)"
      >
        <template v-if="fits(block) === 'both'">
          <span class="shx-block__name">{{ block.name }}</span>
          <span class="shx-block__value">{{ block.valueText }}</span>
        </template>
        <span v-else-if="fits(block) === 'value'" class="shx-block__value">{{ block.valueText }}</span>
      </component>
    </div>
    <div class="shx-scale" aria-hidden="true">
      <span v-for="tick in view.ticks" :key="tick.at" class="shx-scale__tick" :data-edge="tick.at <= 0 ? 'start' : tick.at >= 100 ? 'end' : undefined" :style="{ left: `${tick.at}%` }">{{ tick.label }}</span>
    </div>

    <ul v-if="view.groups.length > 1" class="shx-key" aria-label="What the colours mean">
      <li v-for="group in view.groups" :key="group.id" class="shx-key__item" :data-testid="`shx-group-${group.id}`">
        <span class="shx-key__swatch" :data-group="group.id" aria-hidden="true"><i v-for="fill in group.fills" :key="fill" :style="{ background: fill }"></i></span>
        {{ group.label }} <b class="adm-num">{{ group.valueText }}</b>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { ShareBlock, ShareView } from '~/scripts/serverHealth';

const props = defineProps<{ view: ShareView; selected: string | null; hovered: string | null }>();
const emit = defineEmits<{ select: [key: string]; hover: [key: string | null] }>();

const track = ref<HTMLElement | null>(null);
const width = ref(0);
let watcher: ResizeObserver | null = null;
onMounted(() => {
  if (!track.value) return;
  width.value = track.value.clientWidth;
  watcher = new ResizeObserver(entries => { width.value = entries[0].contentRect.width; });
  watcher.observe(track.value);
});
onBeforeUnmount(() => watcher?.disconnect());

/** A name is printed whole or not at all: half a name is worse than the row below saying it. */
function fits(block: ShareBlock): 'both' | 'value' | 'none' {
  const room = (width.value * block.share) / 100 - 18;
  const value = block.valueText.length * 7.6;
  if (room >= Math.max(value, block.name.length * 6.7)) return 'both';
  return room >= value ? 'value' : 'none';
}

const label = computed(() => `${props.view.figure} ${props.view.figureUnit}. ${props.view.groups.map(group => `${group.label} ${group.valueText}`).join(', ')}.`);
</script>
