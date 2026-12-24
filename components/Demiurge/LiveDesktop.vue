<template>
  <div ref="root" class="live-desktop" :class="{ clickable, bare }" @click="clickable && $emit('maximize')">
    <div v-if="!bare" class="ld-head">
      <span class="ld-label">{{ label || 'Live screen' }}</span>
      <span class="ld-status" :class="{ on: live }">{{ live ? 'Live' : asleep ? 'Asleep' : connected ? 'Connecting…' : 'Offline' }}</span>
    </div>
    <div class="ld-frame">
      <img v-if="src" :src="src" :alt="label ? `${label}'s screen` : 'An agent\'s screen'" />
      <div v-else class="ld-empty"><slot />{{ still ? '' : connected ? 'Waiting for the picture…' : containerId ? 'Connecting…' : 'No screen' }}</div>
      <span v-if="age" class="ld-age">{{ age }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useDmxScreenAwake } from '~/composables/useDmxScreenAwake';
import { useComputerScreen } from '~/composables/useComputerScreen';
import { useDmxPoll } from '~/composables/useDemiurgeConsole';
import { ageWords } from '~/scripts/demiurgeConsole';

const props = defineProps<{
  containerId: string; fps?: number; label?: string; clickable?: boolean;
  /** The last picture at once and a new one a minute, instead of a stream. A stream makes the server read, compress and send this
      screen several times a second for as long as it is open, so a page full of screens starts with these. */
  still?: boolean;
  /** Only the picture: no name bar. The slot stands in until there is one. */
  bare?: boolean;
}>();
defineEmits<{ (e: 'maximize'): void }>();

const STILL_EVERY = 60_000, STILL_WAIT = 15_000, STREAM_AGAIN = 2_000;
/** A stored picture this young is as good as the one a minute a still shows anyway. */
const RECENT = 2 * 60_000;
const root = ref<HTMLElement | null>(null);
const near = ref(false);
const awake = useDmxScreenAwake(near);
let timer: ReturnType<typeof setTimeout> | null = null;
let observer: IntersectionObserver | null = null;

const { src, live, takenAt, asleep, connected, open, close } = useComputerScreen({
  picture: isLive => {
    if (!props.still || (!isLive && !asleep.value && Date.now() - (takenAt.value ?? 0) > RECENT)) return;
    close();
    if (!asleep.value) again(STILL_EVERY); // one that sleeps shows the same tomorrow
  },
  closed: () => { if (!props.still) again(STREAM_AGAIN); },
});
/** Said under a picture that is neither live nor recent. A sleeping computer says so itself. */
const now = ref(Date.now());
useDmxPoll(() => { now.value = Date.now(); }, 30_000);
const age = computed(() => src.value && !live.value && !asleep.value && takenAt.value && now.value - takenAt.value > RECENT
  ? `Picture from ${ageWords(new Date(takenAt.value).toISOString(), now.value)} ago` : '');

function connect() {
  stop();
  if (!props.containerId || typeof window === 'undefined') { close(); return; }
  if (props.still && (!near.value || document.hidden)) { again(5_000); return; }
  if (!props.still && !awake.value) { close(); return; }
  const asked = open(props.containerId, { fps: props.still ? 1 : props.fps ?? 4 });
  if (props.still) again(src.value ? STILL_EVERY : STILL_WAIT);
  else if (!asked) again(STREAM_AGAIN);
}

/** The next try. Only one is ever waiting. */
function again(ms: number) { stop(); timer = setTimeout(() => { timer = null; connect(); }, ms); }
function stop() { if (timer) { clearTimeout(timer); timer = null; } }

watch(() => [props.containerId, props.fps, props.still, near.value], (next, before) => {
  // Scrolling into view only matters to a still that has nothing to show yet; a stream is already open.
  if (before && next[3] !== before[3] && (!props.still || src.value)) return;
  connect();
}, { immediate: true });
// The last picture stays up while its stream rests.
watch(awake, on => { if (props.still) return; if (on) connect(); else { stop(); close(); } });
onMounted(() => {
  observer = new IntersectionObserver(entries => { near.value = entries[entries.length - 1].isIntersecting; }, { rootMargin: '200px' });
  if (root.value) observer.observe(root.value);
});
onBeforeUnmount(() => { observer?.disconnect(); stop(); });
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
.ld-age { position: absolute; left: 8px; bottom: 8px; padding: 3px 8px; border-radius: 6px; font-size: 12px; color: #e6e8f2; background: rgba(9, 10, 15, 0.78); pointer-events: none; }
.bare .ld-frame { min-height: 0; border-radius: inherit; }
.bare .ld-frame img { width: 100%; height: 100%; object-fit: cover; object-position: top; }
</style>
