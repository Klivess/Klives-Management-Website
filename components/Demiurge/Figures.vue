<template>
  <dl class="dfig" :aria-label="label" role="group">
    <div v-for="f in items" :key="f.label" class="dfig__one" :title="f.title">
      <dt>{{ f.label }}</dt>
      <dd class="dfig__value">{{ f.value }}<small v-if="f.change" :data-good="f.good">{{ f.change }}</small></dd>
      <dd class="dfig__trend">
        <DemiurgeSpark v-if="f.trend && f.trend.length > 1" :values="f.trend" :bars="f.bars" :label="`${f.label} over time`" :h="26" />
        <span v-else-if="f.share != null" class="dfig__share"><i :data-low="f.low || undefined" :style="{ width: `${Math.max(0, Math.min(100, f.share))}%` }"></i></span>
      </dd>
      <dd class="dfig__sub">{{ f.sub }}</dd>
    </div>
  </dl>
</template>

<script setup lang="ts">
import type { DmFigure } from '~/scripts/demiurgeMap';
import DemiurgeSpark from '~/components/Demiurge/Spark.vue';

/** A row of short figures, each with its own small trend or share. */
defineProps<{ items: DmFigure[]; label: string }>();
</script>
