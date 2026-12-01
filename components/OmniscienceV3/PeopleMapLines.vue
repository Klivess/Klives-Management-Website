<template>
    <!-- The map's lines (ties, movement, look-alikes), in map units inside the pan and zoom transform. Their own
         component, like the dots, so that panning re-renders none of them: there can be thousands of ties. -->
    <g v-if="ties.length" class="ties">
        <line v-for="(t, n) in ties" :key="n" :x1="xs[t.a]" :y1="ys[t.a]" :x2="xs[t.b]" :y2="ys[t.b]" :stroke="t.colour"
              :stroke-width="t.width" :class="{ faint: t.faint }" vector-effect="non-scaling-stroke" />
    </g>
    <g v-if="trails.length" class="trails">
        <line v-for="t in trails" :key="t.i" :x1="t.x" :y1="t.y" :x2="xs[t.i]" :y2="ys[t.i]" vector-effect="non-scaling-stroke" />
    </g>
    <g v-if="likeLines.length" class="like">
        <line v-for="l in likeLines" :key="`${l.a}-${l.b}`" :x1="xs[l.a]" :y1="ys[l.a]" :x2="xs[l.b]" :y2="ys[l.b]" vector-effect="non-scaling-stroke" />
    </g>
</template>

<script setup lang="ts">
defineProps<{
    xs: number[];
    ys: number[];
    ties: { a: number; b: number; colour: string; width: number; faint: boolean }[];
    trails: { i: number; x: number; y: number }[];
    likeLines: { a: number; b: number }[];
}>();
</script>

<style scoped>
.ties line { stroke-opacity: 0.5; stroke-linecap: round; }
.ties line.faint { stroke-opacity: 0.09; }
.trails line { stroke: var(--omni-text-2); stroke-opacity: 0.45; stroke-width: 1px; stroke-dasharray: 2 3; }
.like line { stroke: var(--omni-accent); stroke-opacity: 0.85; stroke-width: 1.2px; stroke-dasharray: 4 3; }
</style>
