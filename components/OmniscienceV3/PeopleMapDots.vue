<template>
    <!-- One circle per person, in map units inside the map's pan and zoom transform. A component of its own so that
         panning (which only changes the transform around it) re-renders none of them. -->
    <g class="dots" data-testid="people-map">
        <template v-for="(x, i) in xs" :key="i">
            <circle v-if="!hidden[i]" :cx="x" :cy="ys[i]" :r="r[i]" :class="{ dim: dim[i], hollow: hollow[i] }"
                    :fill="hollow[i] ? 'none' : fills[i]" :stroke="hollow[i] ? fills[i] : undefined" vector-effect="non-scaling-stroke" />
        </template>
    </g>
</template>

<script setup lang="ts">
defineProps<{
    xs: number[];
    ys: number[];
    /** Radius of each, in map units (the caller divides pixels by the zoom). */
    r: number[];
    fills: string[];
    dim: boolean[];
    hidden: boolean[];
    hollow: boolean[];
}>();
</script>

<style scoped>
circle { opacity: 0.9; transition: opacity var(--omni-fast); }
circle.hollow { stroke-width: 1.5px; }
circle.dim { opacity: 0.12; }
</style>
