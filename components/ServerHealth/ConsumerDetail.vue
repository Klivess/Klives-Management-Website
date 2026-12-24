<template>
  <div class="shx-detail" :style="{ '--paint': view.paint.fill }" data-testid="shx-detail">
    <header class="shx-detail__head">
      <span class="shx-swatch" aria-hidden="true"></span>
      <h3 class="shx-detail__name">{{ view.name }}</h3>
    </header>
    <p class="shx-detail__lead">{{ view.lead }}</p>
    <p v-if="view.about" class="shx-detail__about">{{ view.about }}</p>

    <template v-if="view.barsTitle">
      <h4 class="adm-subhead">{{ view.barsTitle }}</h4>
      <ol v-if="view.bars.length" class="shx-parts">
        <li v-for="bar in view.bars" :key="bar.name" class="shx-part">
          <span class="shx-part__name" :title="bar.name">
            <NuxtLink v-if="bar.route && canTelemetry" :to="{ path: '/administration/api-telemetry', query: { tab: 'routes', route: bar.route.path, method: bar.route.method } }" title="Open this route in API telemetry">{{ bar.name }}</NuxtLink>
            <template v-else>{{ bar.name }}</template>
          </span>
          <span class="shx-part__value adm-num">{{ bar.text }}</span>
          <span class="shx-part__second adm-num">{{ bar.second }}</span>
          <span class="shx-part__track" aria-hidden="true"><i :style="{ width: `${Math.min(100, bar.part)}%` }"></i></span>
        </li>
      </ol>
      <p v-else class="adm-dim">{{ view.barsEmpty }}</p>
    </template>

    <template v-if="view.reasons.length">
      <h4 class="adm-subhead">Why it ran, in five minutes</h4>
      <ul class="shx-reasons">
        <li v-for="reason in view.reasons" :key="reason">{{ reason }}</li>
      </ul>
    </template>

    <dl v-if="view.facts.length" class="shx-pairs">
      <template v-for="fact in view.facts" :key="fact.label">
        <dt>{{ fact.label }}</dt>
        <dd class="adm-num">{{ fact.value }}</dd>
      </template>
    </dl>

    <div v-if="view.goto || (view.logsOf && canLogs)" class="shx-detail__acts">
      <button v-if="view.goto" class="adm-btn adm-btn--sm" type="button" @click="emit('mode', view.goto.mode)">{{ view.goto.label }}</button>
      <NuxtLink v-if="view.logsOf && canLogs" class="adm-btn adm-btn--sm" :to="logsLink(view.logsOf)"><AdminIcon name="logs" />Its log</NuxtLink>
    </div>
  </div>
</template>

<script setup lang="ts">
import { logsLink } from '~/scripts/adminConsole';
import type { ConsumerView, ShareMode } from '~/scripts/serverHealth';

defineProps<{ view: ConsumerView; canTelemetry: boolean; canLogs: boolean }>();
const emit = defineEmits<{ mode: [mode: ShareMode] }>();
</script>
