<template>
  <form class="dmsg" @submit.prevent="submit">
    <textarea ref="box" v-model="text" class="dmsg__input" rows="1" :disabled="sending" placeholder="Message the Commander…" aria-label="Message the Commander"
      title="Enter sends it, Shift and Enter starts a new line" @keydown.enter.exact.prevent="submit" @input="autosize"></textarea>
    <button class="dmsg__send" type="submit" :disabled="sending || !text.trim()" aria-label="Send" title="Send"><DemiurgeIcon name="arrow-up" /></button>
  </form>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';

/** The one box he writes to a Steward in. It never asks what kind of message it is. */
const props = defineProps<{ sending?: boolean }>();
const emit = defineEmits<{ (e: 'send', text: string): void }>();
const text = defineModel<string>({ default: '' });
const box = ref<HTMLTextAreaElement | null>(null);

function submit() {
  const value = text.value.trim();
  if (value && !props.sending) emit('send', value);
}
function autosize() {
  const el = box.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
}
watch(text, () => nextTick(autosize));
defineExpose({ focus: () => box.value?.focus() });
</script>
