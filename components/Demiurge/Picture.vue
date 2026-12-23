<template>
  <span ref="root" class="dmap-pic" :data-state="src ? 'ready' : path && !failed ? 'loading' : 'none'">
    <img v-if="src" :src="src" :alt="alt" decoding="async" />
    <slot v-else-if="!path || failed" />
  </span>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { dmxHoldPicture, dmxReleasePicture } from '~/composables/useDemiurgeStory';

/** A Steward's picture, fetched when it comes near the screen. The slot stands in when there is none. */
const props = defineProps<{ stewardId: string; artifactId?: string | null; filePath?: string | null; alt: string }>();

const path = computed(() => props.artifactId
  ? `/demiurge/artifacts/get?stewardID=${encodeURIComponent(props.stewardId)}&artifactID=${encodeURIComponent(props.artifactId)}`
  : props.filePath ? `/demiurge/files/download?${new URLSearchParams({ stewardID: props.stewardId, path: props.filePath })}` : '');
const root = ref<HTMLElement | null>(null);
const src = ref('');
const failed = ref(false);
const near = ref(false);
let held: ReturnType<typeof dmxHoldPicture> | null = null;
let observer: IntersectionObserver | null = null;
let turn = 0;

function release() { if (held) dmxReleasePicture(held); held = null; }
async function load() {
  const mine = ++turn;
  if (!near.value) return;
  if (!path.value) { release(); src.value = ''; failed.value = false; return; }
  // The old picture stays up until the new one is in, so a live screen never blinks.
  const next = dmxHoldPicture(path.value);
  const url = next.value ?? await next.url;
  if (mine !== turn) { dmxReleasePicture(next); return; }
  release();
  held = next;
  src.value = url ?? '';
  failed.value = !url;
}
watch([path, near], load);
watch(() => props.stewardId, () => { src.value = ''; failed.value = false; });
onMounted(() => {
  observer = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) { near.value = true; observer?.disconnect(); } }, { rootMargin: '300px' });
  if (root.value) observer.observe(root.value);
});
onBeforeUnmount(() => { turn++; observer?.disconnect(); release(); });
</script>
