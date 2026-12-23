<template>
  <!-- OmniBlox pictures sit behind auth, which an <img src> cannot send: they load as blobs. -->
  <div ref="root" class="obx-img" :data-state="state" :data-contain="contain || undefined" :style="ratio ? { aspectRatio: ratio } : undefined">
    <img v-if="url" :src="url" :alt="alt" draggable="false" @error="onError" />
    <template v-if="hero">
      <!-- A picture the server has to make: say that it is coming, how long it has taken, and what went wrong. -->
      <span v-if="waited >= 1000 && busy" class="obx-img__wait" :data-over="url ? '' : undefined" role="status">
        <ObxIcon name="refresh" class="obx-spin" />{{ working }}<span class="obx-num">{{ Math.floor(waited / 1000) }} s</span>
        <span v-if="waited >= 20_000" class="obx-dim">The server is taking its time. It stops waiting for a turn after 2 minutes and says so.</span>
      </span>
      <span v-else-if="state === 'missing'" class="obx-img__wait" data-tone="crit" role="alert">
        <ObxIcon name="octagon" /><span>{{ error || fallback }}</span>
        <button class="obx-btn obx-btn--sm" @click="load"><ObxIcon name="refresh" />Try again</button>
      </span>
    </template>
    <span v-else-if="!url && state === 'missing'" class="obx-img__ph">{{ fallback }}</span>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { loadMedia, type MediaResult } from '~/composables/useOmniTumblr';

/**
 * An authenticated picture, loaded when it scrolls into view and through a small queue. The Assets page
 * used to start 60 fetches at once (asset/image peaked at 106 in flight): each took 1.6 s to arrive while
 * they shared the line, so the first rows came last. Six at a time, nearest first, the top row lands at once.
 */
const props = withDefaults(defineProps<{
  path: string | null;
  alt?: string;
  ratio?: string;
  fallback?: string;
  contain?: boolean;
  /** Load at once (a hero picture) rather than when it scrolls into view. */
  eager?: boolean;
  /** The page's main picture, made by the server on demand: shows the wait and the reason it failed, with Try again. */
  hero?: boolean;
  /** What a hero picture's wait is called. */
  working?: string;
}>(), { alt: '', fallback: 'No picture yet', contain: false, eager: false, hero: false, working: 'Loading' });

const root = ref<HTMLElement | null>(null);
const url = ref<string | null>(null);
const state = ref<'loading' | 'ready' | 'missing'>('loading');
const error = ref<string | null>(null);
const busy = ref(false);
const waited = ref(0);
let request = 0;
let giveUp: AbortController | null = null;
let waiting: ReturnType<typeof setInterval> | null = null;
let observer: IntersectionObserver | null = null;
let visible = false;

async function load() {
  const mine = ++request;
  stopWaiting();
  if (!props.path) { url.value = null; state.value = 'missing'; return; }
  if (!url.value) state.value = 'loading';
  let next: MediaResult;
  if (props.hero) {
    // A browser opens six connections to the server at most, for every tab together: a picture nobody waits for
    // any more must not keep one while the server is slow.
    giveUp = new AbortController();
    const from = performance.now();
    busy.value = true;
    waited.value = 0;
    waiting = setInterval(() => { waited.value = performance.now() - from; }, 250);
    next = await loadMedia(props.path, giveUp.signal);
    if (mine !== request) return;
    giveUp = null;
    stopWaiting();
  } else next = await queued(props.path);
  if (mine !== request) return;
  url.value = next.url;
  error.value = next.error;
  state.value = next.url ? 'ready' : 'missing';
}

function stopWaiting() {
  giveUp?.abort();
  giveUp = null;
  busy.value = false;
  if (waiting) clearInterval(waiting);
  waiting = null;
}

function onError() { url.value = null; state.value = 'missing'; }

watch(() => props.path, () => { if (visible || props.eager) void load(); });

onMounted(() => {
  if (props.eager || typeof IntersectionObserver === 'undefined') { visible = true; void load(); return; }
  observer = new IntersectionObserver(entries => {
    if (entries.some(e => e.isIntersecting) && !visible) {
      visible = true;
      observer?.disconnect();
      void load();
    }
  }, { rootMargin: '240px' });
  if (root.value) observer.observe(root.value);
});
onBeforeUnmount(() => { observer?.disconnect(); request++; stopWaiting(); });
</script>

<script lang="ts">
const LIMIT = 6;
let active = 0;
const line: (() => void)[] = [];

/** loadMedia, at most LIMIT at a time (cached results come straight back). */
function queued(path: string): Promise<MediaResult> {
  return new Promise(resolve => {
    const start = () => {
      active++;
      loadMedia(path).then(resolve, () => resolve({ url: null, error: null, status: 0 })).finally(() => {
        active--;
        line.shift()?.();
      });
    };
    if (active < LIMIT) start(); else line.push(start);
  });
}
</script>
