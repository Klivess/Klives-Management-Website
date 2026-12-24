<template>
  <div class="shx-plot" :style="{ height: `${height}px` }" @pointermove="onMove" @pointerdown="onMove" @pointerleave="emit('cross', null)">
    <span v-for="mark in scale" :key="mark.at" class="shx-plot__y" :data-edge="mark.at === 0 ? 'top' : mark.at === 1 ? 'bottom' : undefined" :style="{ top: `${mark.at * 100}%` }" aria-hidden="true">{{ mark.label }}</span>
    <svg v-if="width > 0" class="shx-plot__svg" :width="width" :height="height" :viewBox="`0 0 ${width} ${height}`" aria-hidden="true">
      <line v-for="mark in scale" :key="mark.at" class="shx-plot__grid" x1="0" :x2="width" :y1="line(mark.at)" :y2="line(mark.at)" />
      <line v-for="x in ticks" :key="x" class="shx-plot__grid" :x1="x" :x2="x" y1="0" :y2="height" />
      <!-- Behind the figures: a tint over them would change whose colour is whose. Faint as a group, so where two overlap it is no darker. -->
      <g v-memo="[bands, height]" class="shx-plot__bands">
        <rect v-for="band in bands" :key="band.id" class="shx-plot__band" :data-tone="band.tone" :x="band.x" y="0" :width="band.width" :height="height" />
      </g>
      <slot />
      <line v-for="x in starts" :key="`s${x}`" class="shx-plot__start" :x1="x" :x2="x" y1="0" :y2="height" />
      <line v-if="cross != null" class="shx-plot__cross" :x1="cross" :x2="cross" y1="0" :y2="height" />
    </svg>
    <slot name="over" />
  </div>
</template>

<script setup lang="ts">
/* The frame every chart of the section shares: scale, time lines, incidents, restarts and the crosshair. */
const props = defineProps<{
  width: number;
  height: number;
  /** Lines across, from 0 (top) to 1 (bottom). */
  scale: { at: number; label: string }[];
  ticks: number[];
  bands: { id: number; tone: string; x: number; width: number }[];
  starts: number[];
  cross: number | null;
}>();
const emit = defineEmits<{ cross: [x: number | null] }>();

/** On a half pixel, so a hairline is one pixel and not two dim ones. */
const line = (at: number) => Math.min(props.height - 0.5, Math.max(0.5, Math.round(at * props.height) + 0.5));

function onMove(event: PointerEvent) {
  const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
  emit('cross', Math.min(props.width, Math.max(0, event.clientX - bounds.left)));
}
</script>
