<template>
  <div ref="root" class="artifact" :class="{ 'art-held': held }">
    <!-- The skeleton reserves the thumbnail's footprint: a placeholder that grew from one line to
         180px on load is what shoved the conversation out from under the reader. -->
    <div v-if="loading" class="art-skeleton" :class="{ 'art-skeleton-thumb': thumb }"><DemiurgeIcon name="refresh" class="dmx-spin" /><span class="art-sr">Loading the picture</span></div>
    <p v-else-if="degraded" class="art-note"><b>The picture is no longer kept.</b> {{ description || 'Pictures are kept for two days.' }}</p>
    <p v-else-if="error" class="art-note">The picture did not load. <button class="dmx-btn dmx-btn--ghost dmx-btn--xs" @click.stop="load">Try again</button></p>
    <a v-else-if="src" :href="src" target="_blank" class="art-link" :title="description || 'Open full size'" @contextmenu="pictureMenu">
      <img :src="src" :alt="description || 'Picture from the agent’s screen'" class="art-img" :class="{ 'art-thumb': thumb }" />
      <span v-if="thumb" class="art-expand"><DemiurgeIcon name="external" /></span>
    </a>
  </div>
</template>

<script setup lang="ts">
import { ref, watch, onMounted, onBeforeUnmount } from 'vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import { useDmxMenu } from '~/composables/useDemiurgeMenu';
import { RequestGETFromKliveAPI } from '~/scripts/APIInterface';

// `thumb` caps the render height: a desktop screenshot is 1080px tall and would otherwise push a
// whole screen of conversation out of view for one tool result. The link still opens full size.
const props = withDefaults(
  defineProps<{ stewardId: string; artifactId: string; thumb?: boolean }>(),
  { thumb: false });

const src = ref('');
const loading = ref(true);
const error = ref(false);
const degraded = ref(false);
const description = ref('');
let objectUrl = '';
let turn = 0;

async function load() {
  const mine = ++turn;
  asked = true;
  cleanup();
  loading.value = true;
  error.value = false;
  degraded.value = false;
  try {
    const res = await RequestGETFromKliveAPI(
      `/demiurge/artifacts/get?stewardID=${props.stewardId}&artifactID=${props.artifactId}`, false, false);
    if (mine !== turn) return;
    if (res.status === 410) {
      // Past 48h raw retention — the JSON body carries the permanent description.
      try { const j = await res.json(); if (mine === turn) description.value = j.description || ''; } catch { /* ignore */ }
      if (mine === turn) degraded.value = true;
      return;
    }
    if (!res.ok) { error.value = true; return; }
    const blob = await res.blob();
    if (mine !== turn) return;
    objectUrl = URL.createObjectURL(blob);
    src.value = objectUrl;
  } catch { if (mine === turn) error.value = true; }
  finally { if (mine === turn) { hold(); loading.value = false; } }
}

function cleanup() { if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = ''; } src.value = ''; }

const { openMenu, pictureItems } = useDmxMenu();
function pictureMenu(e: MouseEvent) {
  openMenu(e, description.value || 'Picture', [
    { label: 'Open full size', icon: 'external', run: () => { window.open(src.value, '_blank'); } },
    ...pictureItems(`/demiurge/artifacts/get?stewardID=${encodeURIComponent(props.stewardId)}&artifactID=${encodeURIComponent(props.artifactId)}`, description.value || 'Picture'),
  ]);
}

// Asked for when it comes near the screen: the chat behind the other tabs holds the pictures of its last 500 events.
const root = ref<HTMLElement | null>(null);
let near = false, asked = false;
let observer: IntersectionObserver | null = null;
watch(() => [props.stewardId, props.artifactId], () => {
  asked = false;
  if (near) { load(); return; }
  turn++;
  cleanup();
  loading.value = true;
});
onMounted(() => {
  if (typeof IntersectionObserver === 'undefined') { near = true; load(); return; }
  observer = new IntersectionObserver(entries => {
    near = entries[entries.length - 1].isIntersecting;
    if (near && !asked) load();
  }, { rootMargin: '300px', scrollMargin: '300px' } as IntersectionObserverInit); // the second for a list that scrolls by itself
  if (root.value) observer.observe(root.value);
});
onBeforeUnmount(() => { turn++; observer?.disconnect(); view?.disconnect(); cleanup(); });

// An answer can come after its row is on screen, and a picture no longer kept is one line where 180px were reserved:
// the row keeps its height until it is out of sight, so nothing moves under the reader.
const held = ref(false);
let view: IntersectionObserver | null = null;
function hold() {
  view?.disconnect();
  if (!props.thumb || !root.value || typeof IntersectionObserver === 'undefined') return;
  held.value = true;
  view = new IntersectionObserver(entries => {
    const e = entries[entries.length - 1];
    if (e.isIntersecting) return;
    // Above the reader it may shrink only where the browser keeps the text below in its place.
    if (e.boundingClientRect.top < window.innerHeight / 2 && !CSS.supports('overflow-anchor', 'auto')) return;
    held.value = false;
    view?.disconnect();
  });
  view.observe(root.value);
}
</script>

<style scoped>
.artifact { margin-top: 8px; }
.art-img { display: block; max-width: 100%; border-radius: 10px; box-shadow: 0 0 0 1px rgba(168, 176, 214, 0.12); }
/* Screenshots are landscape and tall; cap the height and letterbox rather than scaling the width
   down to a stamp, so the thumbnail is still readable at a glance. */
.art-thumb { max-height: 180px; width: auto; object-fit: contain; object-position: left top; }
.art-link { display: inline-block; position: relative; max-width: 100%; border-radius: 10px; }
.art-link:focus-visible { outline: 1.5px solid var(--dmx-focus); outline-offset: 3px; }
.art-expand { position: absolute; right: 8px; bottom: 8px; display: grid; font-size: 15px; color: #fff; filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.9)); opacity: 0; transition: opacity 0.12s; }
.art-link:is(:hover, :focus-visible) .art-expand { opacity: 1; }
.art-skeleton { position: relative; display: grid; place-items: center; min-height: 72px; color: var(--dmx-ink-4); border-radius: 10px; box-shadow: inset 0 0 0 1px var(--dmx-line); }
/* 16:9 of the 180px cap — the size a desktop screenshot resolves to, and the 5px a picture's line leaves under it,
   so the row does not move. */
.art-skeleton-thumb { width: 320px; max-width: 100%; height: 180px; margin-bottom: 5px; }
.art-note { font-size: 13px; line-height: 1.5; color: var(--dmx-ink-3); overflow-wrap: anywhere; }
.art-held { min-height: 185px; }
.art-held .art-note { height: 180px; overflow: auto; padding: 12px 14px; border-radius: 10px; box-shadow: inset 0 0 0 1px var(--dmx-line); }
.art-note b { font-weight: 550; color: var(--dmx-ink-2); }
.art-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
