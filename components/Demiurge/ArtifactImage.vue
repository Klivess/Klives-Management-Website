<template>
  <div class="artifact">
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
import { ref, watch, onBeforeUnmount } from 'vue';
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

async function load() {
  cleanup();
  loading.value = true;
  error.value = false;
  degraded.value = false;
  try {
    const res = await RequestGETFromKliveAPI(
      `/demiurge/artifacts/get?stewardID=${props.stewardId}&artifactID=${props.artifactId}`, false, false);
    if (res.status === 410) {
      // Past 48h raw retention — the JSON body carries the permanent description.
      try { const j = await res.json(); description.value = j.description || ''; } catch { /* ignore */ }
      degraded.value = true;
      return;
    }
    if (!res.ok) { error.value = true; return; }
    const blob = await res.blob();
    objectUrl = URL.createObjectURL(blob);
    src.value = objectUrl;
  } catch { error.value = true; }
  finally { loading.value = false; }
}

function cleanup() { if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = ''; } src.value = ''; }

const { openMenu, pictureItems } = useDmxMenu();
function pictureMenu(e: MouseEvent) {
  openMenu(e, description.value || 'Picture', [
    { label: 'Open full size', icon: 'external', run: () => { window.open(src.value, '_blank'); } },
    ...pictureItems(`/demiurge/artifacts/get?stewardID=${encodeURIComponent(props.stewardId)}&artifactID=${encodeURIComponent(props.artifactId)}`, description.value || 'Picture'),
  ]);
}

watch(() => [props.stewardId, props.artifactId], load, { immediate: true });
onBeforeUnmount(cleanup);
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
/* 16:9 of the 180px cap — the size a desktop screenshot resolves to, so the row barely moves. */
.art-skeleton-thumb { width: 320px; max-width: 100%; height: 180px; }
.art-note { font-size: 13px; line-height: 1.5; color: var(--dmx-ink-3); overflow-wrap: anywhere; }
.art-note b { font-weight: 550; color: var(--dmx-ink-2); }
.art-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
