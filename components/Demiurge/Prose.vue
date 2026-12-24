<template>
  <div class="dm-prose" v-html="html"></div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { renderMarkdown } from '~/scripts/agentMarkdown';

/** One message's Markdown, read again only when its own text changes, however often the list around it is drawn. */
const props = defineProps<{ text?: string }>();
const html = computed(() => renderMarkdown(props.text));
</script>
