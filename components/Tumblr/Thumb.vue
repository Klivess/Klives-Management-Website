<template>
  <!-- Previews come from authenticated routes, so they are fetched as blobs (the URL carries the post's
       version, so the browser may keep them) and shown through object URLs. -->
  <span ref="root" class="tmb-thumb" :data-size="size" :title="title">
    <img v-if="url" :src="url" :alt="alt" draggable="false" />
    <TumblrIcon v-else :name="glyph" :style="{ fontSize: size === 'xs' ? '14px' : size === 'sm' ? '17px' : '26px' }" />
    <span v-if="badge" class="tmb-thumb__badge">{{ badge }}</span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useThumbPicture } from '~/composables/useOmniTumblr';

const props = withDefaults(defineProps<{
  path?: string | null;
  kind?: string | null;
  badge?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'fill';
  alt?: string;
  title?: string;
  /** Load at once (a post that was opened, the tip under the pointer) rather than in turn when near the screen. */
  eager?: boolean;
}>(), { size: 'sm', alt: '', eager: false });

const { root, url } = useThumbPicture(() => props.path, () => props.eager);

const glyph = computed(() => ({ Video: 'video', Photo: 'image', Link: 'link', Text: 'text', Reblog: 'reblog' } as Record<string, string>)[props.kind ?? ''] ?? 'image');
</script>
