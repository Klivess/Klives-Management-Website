<template>
  <section class="adm-panel shx-answer" :data-tone="answer.tone" aria-label="Is the server all right" data-testid="shx-answer">
    <div class="shx-answer__main">
      <span class="shx-answer__glyph"><AdminIcon :name="glyph" /></span>
      <div class="shx-answer__text">
        <h2 class="shx-answer__title" data-testid="shx-verdict">{{ answer.title }}</h2>
        <p class="adm-sr" role="status" data-testid="shx-spoken">{{ spoken }}</p>
        <p v-if="answer.detail" class="shx-answer__detail">{{ answer.detail }}</p>
        <p v-if="answer.advice" class="shx-answer__advice" data-testid="shx-advice"><b>What to do</b> {{ answer.advice }}</p>
        <p v-if="answer.since" class="shx-answer__since">{{ answer.since }}</p>
      </div>
    </div>

    <dl v-if="facts.length" class="shx-answer__facts">
      <div v-for="fact in facts" :key="fact.label" class="shx-fact" :title="fact.title">
        <dt>{{ fact.label }}</dt>
        <dd :class="{ 'adm-dim': fact.dim }">{{ fact.value }}</dd>
      </div>
    </dl>

    <ul v-if="answer.others.length" class="shx-answer__others" :aria-label="answer.others[0].endedMs == null ? 'Also going on now' : 'Just over'">
      <li v-for="incident in answer.others" :key="incident.id">
        <button class="shx-also" type="button" :data-tone="incident.severity" @click="emit('open', incident.id)">
          <AdminIcon :name="incident.severity === 'crit' ? 'octagon-x' : 'alert'" />
          <span class="shx-also__title">{{ incident.title }}</span>
          <span class="shx-also__since">{{ incident.endedMs == null ? `since ${whenText(incident.startedMs, at)}` : whenText(lastHappenedMs(incident), at) }}</span>
        </button>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { lastHappenedMs, type Tone } from '~/scripts/adminConsole';
import { whenText, type Answer } from '~/scripts/serverHealth';

/* The question the page exists for, answered first: is the server all right, and if not, whose fault is it. */
const props = defineProps<{
  answer: Answer;
  facts: { label: string; value: string; title?: string; dim?: boolean }[];
  at: number;
}>();
const emit = defineEmits<{ open: [id: number] }>();

/** Read out by itself when the answer turns to something else. The title also counts the minutes, and that is not news. */
const spoken = ref(props.answer.title);
watch(() => `${props.answer.tone} ${props.answer.about}`, () => { spoken.value = props.answer.title; });

const glyph = computed(() => (({ ok: 'check-circle', warn: 'alert', crit: 'octagon-x', info: 'refresh', neutral: 'clock' }) as Record<Tone, string>)[props.answer.tone]);
</script>
