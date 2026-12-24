<template>
  <div ref="root" class="live-desktop" :class="{ clickable, bare }" @click="clickable && $emit('maximize')">
    <div v-if="!bare" class="ld-head">
      <span class="ld-label">{{ label || 'Live screen' }}</span>
      <span class="ld-status" :class="{ on: connected }">{{ connected ? 'Live' : 'Offline' }}</span>
    </div>
    <div class="ld-frame">
      <img v-if="frameSrc" :src="frameSrc" :alt="label ? `${label}'s screen` : 'An agent\'s screen'" />
      <div v-else class="ld-empty"><slot />{{ still ? '' : connected ? 'Waiting for the picture…' : containerId ? 'Connecting…' : 'No screen' }}</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useDmxScreenAwake } from '~/composables/useDmxScreenAwake';
import { KliveAPIUrl, GetAuthToken } from '~/scripts/APIInterface';

const props = defineProps<{
  containerId: string; fps?: number; label?: string; clickable?: boolean;
  /** One picture a minute instead of a stream. A stream makes the server read, compress and send this
      screen several times a second for as long as it is open, so a page full of screens starts with these. */
  still?: boolean;
  /** Only the picture: no name bar. The slot stands in until there is one. */
  bare?: boolean;
}>();
defineEmits<{ (e: 'maximize'): void }>();

const STILL_EVERY = 60_000, STILL_WAIT = 15_000;
const root = ref<HTMLElement | null>(null);
const frameSrc = ref('');
const connected = ref(false);
const near = ref(false);
const awake = useDmxScreenAwake(near);
let ws: WebSocket | null = null;
let lastUrl = '';
let timer: ReturnType<typeof setTimeout> | null = null;
let observer: IntersectionObserver | null = null;

/** This browser's sign-in (a revocable session token): WebSockets carry it as `authorization=`. */
function authCredential() { return GetAuthToken(); }
function wsBase() { return KliveAPIUrl.replace('https', 'wss').replace('http', 'ws'); }

function connect() {
  disconnect();
  if (!props.containerId || typeof window === 'undefined') return;
  if (props.still && (!near.value || document.hidden)) { again(5_000); return; }
  if (!props.still && !awake.value) return;
  const url = `${wsBase()}/demiurge/containers/screen/stream?containerID=${encodeURIComponent(props.containerId)}&fps=${props.still ? 1 : props.fps ?? 4}&authorization=${encodeURIComponent(authCredential())}`;
  try {
    const mine = ws = new WebSocket(url);
    mine.binaryType = 'blob';
    mine.onopen = () => { if (mine === ws) connected.value = true; };
    mine.onclose = () => { if (mine === ws) { connected.value = false; if (!props.still) again(2_000); } };
    mine.onerror = () => { try { mine.close(); } catch { /* ignore */ } };
    mine.onmessage = e => {
      if (mine !== ws || !(e.data instanceof Blob)) return;
      if (lastUrl) URL.revokeObjectURL(lastUrl);
      frameSrc.value = lastUrl = URL.createObjectURL(e.data);
      if (props.still) { disconnect(); again(STILL_EVERY); }
    };
    if (props.still) again(STILL_WAIT);
  } catch { again(props.still ? STILL_WAIT : 2_000); }
}

/** The next try. Only one is ever waiting. */
function again(ms: number) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; connect(); }, ms);
}

function disconnect() {
  if (timer) { clearTimeout(timer); timer = null; }
  const old = ws;
  ws = null;
  if (old) { try { old.close(); } catch { /* ignore */ } }
  connected.value = false;
}

function forget() {
  frameSrc.value = '';
  if (lastUrl) URL.revokeObjectURL(lastUrl);
  lastUrl = '';
}

watch(() => props.containerId, forget);
watch(() => [props.containerId, props.fps, props.still, near.value], (next, before) => {
  // Scrolling into view only matters to a still; a stream is already open.
  if (before && !props.still && next[3] !== before[3]) return;
  if (props.still && frameSrc.value && before && next[3] !== before[3]) return;
  connect();
}, { immediate: true });
// The last picture stays up while its stream rests.
watch(awake, on => { if (props.still) return; if (on) connect(); else disconnect(); });
onMounted(() => {
  observer = new IntersectionObserver(entries => { near.value = entries[entries.length - 1].isIntersecting; }, { rootMargin: '200px' });
  if (root.value) observer.observe(root.value);
});
onBeforeUnmount(() => { observer?.disconnect(); disconnect(); forget(); });
</script>

<style scoped>
/* Also shown outside the Demiurge pages, so every --dmx-* token has an ot-os fallback. */
.live-desktop { display: flex; flex-direction: column; overflow: hidden; }
.live-desktop.clickable { cursor: pointer; }
.ld-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding: 0 0 8px; font-size: 13.5px; }
.ld-label { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ld-status { flex: none; display: inline-flex; align-items: center; gap: 7px; font-size: 12.5px; color: var(--dmx-ink-3, var(--ot-muted)); }
.ld-status.on::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--dmx-work, var(--ot-positive)); }
.ld-frame { position: relative; flex: 1; min-height: 120px; display: flex; align-items: center; justify-content: center; border-radius: 10px; overflow: hidden; }
.ld-frame::after { content: ''; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 1px rgba(168, 176, 214, 0.12); pointer-events: none; }
.ld-frame img { max-width: 100%; max-height: 100%; display: block; }
.ld-empty { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 20px; font-size: 13px; text-align: center; color: var(--dmx-ink-3, var(--ot-muted)); }
.bare .ld-frame { min-height: 0; border-radius: inherit; }
.bare .ld-frame img { width: 100%; height: 100%; object-fit: cover; object-position: top; }
</style>
