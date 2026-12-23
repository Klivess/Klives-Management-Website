<template>
  <section ref="root" class="dmap" :data-focus="focusId ? '' : undefined" :data-narrow="narrow || undefined" :data-settled="settled || undefined" :data-size="focusId ? undefined : layout.size.key" :style="{ minHeight: `${height}px` }" aria-label="Map of your Stewards" data-testid="fleet-map">
    <template v-if="!focusId">
      <svg class="dmap__spokes" :viewBox="`0 0 ${layout.width} ${layout.height}`" :width="layout.width * layout.scale" :height="layout.height * layout.scale" aria-hidden="true">
        <defs>
          <linearGradient v-for="s in spokes" :id="s.fade" :key="s.id" gradientUnits="userSpaceOnUse" :x1="s.x1" :y1="s.y1" :x2="s.x2" :y2="s.y2">
            <stop offset="0" :stop-color="s.asks ? '#f3b54a' : '#a8b0d6'" :stop-opacity="s.asks ? 0.85 : 0.38" /><stop offset="1" :stop-color="s.asks ? '#f3b54a' : '#a8b0d6'" :stop-opacity="s.asks ? 0.45 : 0.14" />
          </linearGradient>
          <!-- Lines pass behind every Steward, never through a name. -->
          <mask id="dmap-behind" maskUnits="userSpaceOnUse" x="0" y="0" :width="layout.width" :height="layout.height">
            <rect :width="layout.width" :height="layout.height" fill="#fff" />
            <template v-for="(p, i) in layout.points" :key="i"><circle :cx="p.x" :cy="p.y" :r="layout.size.r + 4" /><rect :x="p.x - layout.nodeW / 2 + 6" :y="p.y" :width="layout.nodeW - 12" :height="layout.size.under - 2" /></template>
          </mask>
        </defs>
        <g mask="url(#dmap-behind)">
        <path v-for="s in spokes" :key="s.id" :d="s.d" fill="none" :stroke="`url(#${s.fade})`" :data-asks="s.asks || undefined" />
        </g>
      </svg>
      <div class="dmap__you" :data-asks="waiting.length || undefined" :style="{ left: `${layout.you.x * layout.scale}px`, top: `${layout.you.y * layout.scale}px`, transform: `scale(${layout.scale})` }">
        <b>You</b><span>{{ waitingCount ? `${waitingCount} waiting` : 'All clear' }}</span>
      </div>
    </template>
    <NuxtLink v-else class="dmap__back" to="/demiurge"><DemiurgeIcon name="chevron-left" />Whole fleet</NuxtLink>

    <nav ref="list" class="dmap__nodes" :data-long="focusId && stewards.length > 11 || undefined" aria-label="Stewards">
      <NuxtLink
        v-for="n in nodes" :key="n.p.stewardID" class="dmap-node" :to="{ path: '/demiurge', query: { steward: n.p.stewardID } }"
        :style="n.style" :data-tone="n.state.tone" :data-still="n.still || undefined" :data-asks="n.asks || undefined"
        :aria-current="n.p.stewardID === focusId ? 'page' : undefined" :aria-label="n.say" :title="(small ? '' : n.p.summary) || undefined" :data-edge="n.edge" @contextmenu="$emit('menu', $event, n.p.stewardID)" :data-steward-id="n.p.stewardID"
      >
        <span class="dmap-node__disc">
          <svg class="dmap-ring" viewBox="-56 -56 112 112" aria-hidden="true"><path v-for="(a, i) in n.arcs" :key="i" :d="a.d" :data-status="a.status" /><circle v-if="!n.arcs.length" r="54" /></svg>
          <DemiurgePicture class="dmap-node__face" :steward-id="n.p.stewardID" :artifact-id="n.p.latestMade?.artifactID" :file-path="imageFile(n.p)" alt="">
            <span class="dmap-face" :style="{ '--hue': n.face.hue }">{{ n.face.letter }}</span>
          </DemiurgePicture>
        </span>
        <span class="dmap-node__text">
          <span class="dmap-node__name"><i v-if="focusId && n.mark" class="dmap-dot" :data-live="n.state.live || undefined"></i><b><i v-if="!focusId && n.mark" class="dmap-dot" :data-live="n.state.live || undefined"></i>{{ n.p.name || 'Untitled' }}</b></span>
          <span v-if="!focusId" class="dmap-node__line">{{ small ? n.brief : n.line }}</span>
          <span v-if="!focusId && !small && n.small" class="dmap-node__small"><DemiurgeSpark v-if="n.trend.some(v => v > 0)" :values="n.trend" bars :h="12" label="Recent activity" />{{ n.small }}</span>
        </span>
        <span v-if="small" class="dmap-node__more" aria-hidden="true">
          <b>{{ n.p.name || 'Untitled' }}</b>
          <span>{{ n.line }}</span>
          <span v-if="n.small" class="dmap-node__small"><DemiurgeSpark v-if="n.trend.some(v => v > 0)" :values="n.trend" bars :h="12" label="Recent activity" />{{ n.small }}</span>
        </span>
      </NuxtLink>
    </nav>

    <Transition name="dmap-story"><div v-if="focusId" class="dmap__story"><slot /></div></Transition>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { OverviewSteward } from '~/composables/useDemiurgeOverview';
import { dmxZoom } from '~/composables/useDemiurgeConsole';
import { needsYou, stewardState } from '~/scripts/demiurgeConsole';
import { doneCount, face, isImageFile, mapBrief, mapLayout, mapLine, mapSmall, ringArcs, seats, spoke, turnTrend } from '~/scripts/demiurgeMap';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgeSpark from '~/components/Demiurge/Spark.vue';
import DemiurgePicture from '~/components/Demiurge/Picture.vue';

const props = defineProps<{ stewards: OverviewSteward[]; focusId: string; waiting: string[]; waitingCount: number; /** Height kept free under the map. */ below?: number }>();

defineEmits<{ (e: 'menu', event: MouseEvent, stewardID: string): void }>();

const root = ref<HTMLElement | null>(null);
const list = ref<HTMLElement | null>(null);
const width = ref(1060);
// The height left for the map on this screen: it decides how large the Stewards can be.
const tall = ref(700);
// Stewards slide only between layouts: the first one is drawn where it belongs.
const settled = ref(false);
const narrow = computed(() => width.value < 820);
let observer: ResizeObserver | null = null;
function measure() {
  if (!root.value) return;
  const box = root.value.getBoundingClientRect(), zoom = dmxZoom();
  width.value = Math.round(box.width / zoom);
  if (!props.focusId && width.value >= 620) tall.value = Math.max(590, Math.round((window.innerHeight - (box.top + window.scrollY)) / zoom - 12 - (props.below ?? 0)));
}
onMounted(() => {
  observer = new ResizeObserver(measure);
  if (root.value) { measure(); observer.observe(root.value); }
  window.addEventListener('resize', measure);
  requestAnimationFrame(() => requestAnimationFrame(() => { settled.value = true; }));
});
onBeforeUnmount(() => { observer?.disconnect(); window.removeEventListener('resize', measure); });
// In a long list beside a story, keep the open Steward in view.
watch(() => props.focusId, async id => {
  await nextTick();
  const i = props.stewards.findIndex(p => p.stewardID === id);
  if (list.value) list.value.scrollTop = Math.max(0, i * 48 - 200);
}, { immediate: true });

const layout = computed(() => mapLayout(props.stewards.length, width.value, tall.value));
const small = computed(() => !props.focusId && ['s', 'xs'].includes(layout.value.size.key));
const asking = computed(() => props.stewards.map(p => props.waiting.includes(p.stewardID) || needsYou(p)));
const places = computed(() => seats(layout.value, asking.value));
const height = computed(() => props.focusId ? (narrow.value ? 0 : Math.max(590, 84 + Math.min(11, props.stewards.length) * 48)) : layout.value.height * layout.value.scale);
const nodes = computed(() => props.stewards.map((p, i) => {
  const state = stewardState(p), stones = p.milestones ?? [], at = places.value[i];
  const asks = asking.value[i], line = mapLine(p, asks);
  const w = layout.value.nodeW, size = layout.value.size, k = layout.value.scale, long = props.stewards.length > 11;
  return {
    p, state, line, asks, brief: mapBrief(p, asks), edge: at.x < 110 ? 'left' : at.x > layout.value.width - 110 ? 'right' : undefined, face: face(p.name || '?'), arcs: ringArcs(stones), small: mapSmall(p), trend: turnTrend(p),
    // A dot only for what is happening: working now, or waiting on Klives.
    mark: state.live || asks,
    still: p.halted || ['Paused', 'BudgetPaused', 'Completed'].includes(p.status),
    style: props.focusId
      ? { left: '0px', top: `${(long ? 0 : 62) + i * 48}px`, width: '180px', height: '44px' }
      : { left: `${(at.x - w / 2) * k}px`, top: `${(at.y - size.y) * k}px`, width: `${w}px`, height: `${size.h}px`, transform: `scale(${k})` },
    say: `Open ${p.name}. ${state.label}${asks ? ', needs you' : ''}. ${line}${stones.length ? `. ${doneCount(stones)} of ${stones.length} milestones done` : ''}`,
  };
}));
// In a crowd only what needs Klives gets a line, since the rest would pass behind other Stewards; packed
// tighter still there is no room for any, and an amber ring marks them instead.
const spokes = computed(() => nodes.value.map((n, i) => ({ id: n.p.stewardID, fade: `dmap-fade-${i}`, ...spoke(layout.value.you, places.value[i], layout.value.size), asks: n.asks })).filter(s => layout.value.roomy || (s.asks && layout.value.size.key !== 'xs')).sort((a, b) => Number(a.asks) - Number(b.asks)));
function imageFile(p: OverviewSteward) { return p.latestMade && isImageFile(p.latestMade) ? p.latestMade.filePath : null; }
</script>
