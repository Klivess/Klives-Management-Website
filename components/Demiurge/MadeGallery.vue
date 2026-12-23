<template>
  <div>
    <ul v-if="items.length" class="dstory__made" data-testid="made">
      <li v-for="(m, i) in shown" :key="i">
        <button class="dmade" :aria-label="`${m.title}, ${shortDate(m.at, now)}`" @click="open = m" @contextmenu="itemMenu($event, m)">
          <DemiurgePicture class="dmade__pic" :steward-id="stewardId" :artifact-id="m.artifactID" :file-path="isImageFile(m) ? m.filePath : null" alt="">
            <span class="dmade__none"><DemiurgeIcon :name="madeIcon(m)" /></span>
          </DemiurgePicture>
          <b>{{ m.title }}</b><span>{{ dateWords(m) }}</span>
        </button>
      </li>
    </ul>
    <p v-else class="dstory__note">Nothing finished yet.</p>
    <button v-if="items.length > first" class="dmx-btn dmx-btn--ghost dmx-btn--sm" @click="all = !all">{{ all ? 'Show fewer' : `Show all ${items.length}` }}</button>

    <Teleport to="body">
      <template v-if="open">
        <div class="dmx-layer dmx-scrim" @click="open = null"></div>
        <section ref="viewer" class="dmx-layer dmap-viewer" role="dialog" aria-modal="true" :aria-label="open.title" tabindex="-1" @keydown.esc.stop="open = null">
          <DemiurgePicture v-if="hasPicture(open)" class="dmap-viewer__pic" :steward-id="stewardId" :artifact-id="open.artifactID" :file-path="open.filePath" :alt="open.title" @contextmenu="openMenu($event, open!.title, pictureItems(picturePath(open!), open!.title))" />
          <div class="dmap-viewer__text">
            <div><h2>{{ open.title }}</h2><p v-if="open.detail">{{ open.detail }}</p><p class="dmx-dim">{{ [new Date(open.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }), open.by].filter(Boolean).join(' · ') }}</p></div>
            <button v-if="open.filePath" class="dmx-btn" @click="save(open.filePath)"><DemiurgeIcon name="download" />Download</button>
            <button class="dmx-iconbtn" aria-label="Close" @click="open = null"><DemiurgeIcon name="x" /></button>
          </div>
        </section>
      </template>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useDmxToasts } from '~/composables/useDemiurgeConsole';
import { useDmxMenu } from '~/composables/useDemiurgeMenu';
import { useStewardFiles } from '~/composables/useStewardFiles';
import { artifactPath, galleryOrder, hasPicture, isImageFile, madeIcon, shortDate, type StoryMadeItem } from '~/scripts/demiurgeMap';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgePicture from '~/components/Demiurge/Picture.vue';

/** What a Steward has made, pictures first, with the large view each one opens. */
const props = withDefaults(defineProps<{ stewardId: string; items: StoryMadeItem[]; now: number; first?: number }>(), { first: 4 });
const { toast } = useDmxToasts();
const files = useStewardFiles();
const { openMenu, copyText, pictureItems } = useDmxMenu();

const all = ref(false);
const shown = computed(() => { const list = galleryOrder(props.items); return all.value ? list : list.slice(0, props.first); });
const open = ref<StoryMadeItem | null>(null);
const viewer = ref<HTMLElement | null>(null);
watch(() => props.stewardId, () => { all.value = false; open.value = null; });

function dateWords(m: StoryMadeItem) {
  const day = shortDate(m.at, props.now);
  return m.count > 1 ? `Latest ${day === 'Today' ? 'today' : day}` : day;
}
const picturePath = (m: StoryMadeItem) => m.artifactID ? artifactPath(props.stewardId, m.artifactID) : `/demiurge/files/download?${new URLSearchParams({ stewardID: props.stewardId, path: m.filePath ?? '' })}`;
/** `screen` is the latest screen, which can also be watched live. */
function itemMenu(e: MouseEvent, m: StoryMadeItem, screen = false) {
  const picture = hasPicture(m), file = !picture && m.filePath ? m.filePath : '';
  openMenu(e, m.title, [
    { label: picture ? 'Enlarge' : 'Show details', icon: 'eye', run: () => { open.value = m; } },
    ...(screen ? [{ label: 'Watch its screens live', icon: 'monitor', to: `/demiurge/${props.stewardId}?tab=computers` }] : []),
    ...(picture ? pictureItems(picturePath(m), m.title) : []),
    ...(file ? [{ label: 'Download', icon: 'download', gap: true, run: () => save(file) }] : []),
    { label: 'Copy text', icon: 'copy', gap: !picture && !file, run: () => copyText([m.title, m.detail].filter(Boolean).join('\n')) },
  ]);
}
let opener: HTMLElement | null = null;
watch(open, async (value, before) => {
  if (value && !before) { opener = document.activeElement as HTMLElement | null; await nextTick(); viewer.value?.focus(); }
  else if (!value) opener?.focus();
});
async function save(path: string) {
  try { await files.download(props.stewardId, path); }
  catch (e: any) { toast(e?.message || 'The file could not be downloaded.', 'fault', 6000); }
}
defineExpose({ enlarge: (m: StoryMadeItem) => { open.value = m; }, itemMenu });
</script>
