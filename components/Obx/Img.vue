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
 * they shared the line, so the first rows came last. Six at a time, nearest the top of the view first; one that has
 * left the page or shows something else by now is not asked for any more.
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
/** A picture that failed is asked for again after these waits. A 404 is not: there is no picture. */
const AGAIN_MS = [5_000, 20_000, 60_000];
let failures = 0;
let again: ReturnType<typeof setTimeout> | null = null;

async function load() {
  const mine = ++request;
  stopWaiting();
  if (again) { clearTimeout(again); again = null; }
  if (!props.path) { url.value = null; state.value = 'missing'; return; }
  if (!url.value && !failures) state.value = 'loading';
  let next: MediaResult;
  if (props.hero) {
    // A picture nobody waits for any more must not keep a request open while the server is slow.
    giveUp = new AbortController();
    const from = performance.now();
    busy.value = true;
    waited.value = 0;
    waiting = setInterval(() => { waited.value = performance.now() - from; }, 250);
    next = await loadMedia(props.path, giveUp.signal);
    if (mine !== request) return;
    giveUp = null;
    stopWaiting();
  } else next = await queued(props.path, () => mine === request, root.value, props.eager);
  if (mine !== request) return;
  url.value = next.url;
  error.value = next.error;
  state.value = next.url ? 'ready' : 'missing';
  if (next.url) failures = 0;
  // A hero picture says what went wrong and has Try again.
  else if (!props.hero && next.status !== 404 && failures < AGAIN_MS.length)
    again = setTimeout(() => { again = null; void load(); }, AGAIN_MS[failures++]);
}

function stopWaiting() {
  giveUp?.abort();
  giveUp = null;
  busy.value = false;
  if (waiting) clearInterval(waiting);
  waiting = null;
}

function onError() { url.value = null; state.value = 'missing'; }

watch(() => props.path, () => { failures = 0; if (visible || props.eager) void load(); });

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
onBeforeUnmount(() => { observer?.disconnect(); request++; stopWaiting(); if (again) clearTimeout(again); });
</script>

<script lang="ts">
/** More at once shared the line, and each took longer. */
const LIMIT = 6;
let active = 0;
interface Waiting { alive: () => boolean; element: HTMLElement | null; eager: boolean; start: () => void; drop: () => void }
let line: Waiting[] = [];
let due = false;

/** loadMedia, at most LIMIT at a time; one nobody waits for any more when its turn comes is dropped. */
function queued(path: string, alive: () => boolean, element: HTMLElement | null, eager: boolean): Promise<MediaResult> {
  return new Promise(resolve => {
    const nothing = () => resolve({ url: null, error: null, status: 0 });
    line.push({
      alive, element, eager, drop: nothing,
      start() {
        active++;
        loadMedia(path).then(resolve, nothing).finally(() => { active--; startNext(); });
      },
    });
    // A list's pictures come one by one, the last tile first: wait for all of them before choosing.
    if (due) return;
    due = true;
    setTimeout(() => { due = false; startNext(); });
  });
}

function startNext() {
  for (const gone of line.filter(w => !w.alive())) gone.drop();
  line = line.filter(w => w.alive());
  while (line.length && active < LIMIT) {
    const places = line.map(w => place(w));
    let first = 0;
    for (let i = 1; i < places.length; i++) {
      const by = places[i]!.findIndex((n, k) => n !== places[first]![k]);
      if (by >= 0 && places[i]![by]! < places[first]![by]!) first = i;
    }
    line.splice(first, 1)[0]!.start();
  }
}

/** Where a picture stands in the line: opened by hand, then down from the top of the view, then what has scrolled out above. */
function place(w: Waiting): number[] {
  const box = w.element?.getBoundingClientRect();
  if (!box) return [w.eager ? 0 : 1, 0, 0];
  return [w.eager ? 0 : 1, box.bottom > 0 ? Math.max(0, box.top) : window.innerHeight - box.bottom, box.left];
}
</script>
