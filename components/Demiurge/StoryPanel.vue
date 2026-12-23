<template>
  <div class="dstory" data-testid="story">
    <p class="dstory__sum">{{ summary }}</p>

    <slot name="figures" />

    <p v-if="!story" class="dstory__note" role="status">{{ waitingText }} <button v-if="state === 'failed'" class="dmx-btn dmx-btn--sm" @click="$emit('reload')">Try again</button></p>

    <template v-else>
      <!-- ── the road ── -->
      <div v-if="story.milestones.length" ref="road" class="dstory__road" role="group" aria-label="Milestones">
        <div class="dstory__track" :style="{ '--n': story.milestones.length, '--reach': reach }">
          <button v-for="(m, i) in story.milestones" :key="m.milestoneID" class="dstone" :data-status="m.status" :data-late="m.overdue || undefined" :aria-pressed="i === selected" :title="m.title" @click="$emit('select', i)" @contextmenu="stoneMenu($event, m, i)">
            <span class="dstone__title">{{ m.title }}</span>
            <span class="dstone__dot"></span>
            <span class="dstone__date">{{ milestoneDate(m, now) }}</span>
          </button>
        </div>
      </div>
      <p v-else class="dstory__note">Its plan is still being written. The road ahead appears here once it is set.</p>

      <div class="dstory__cols">
        <section aria-label="Made so far">
          <h2>Made so far</h2>
          <ul v-if="made.length" class="dstory__made" data-testid="made">
            <li v-for="(m, i) in made" :key="i">
              <button class="dmade" :aria-label="`${m.title}, ${shortDate(m.at, now)}`" @click="open = m" @contextmenu="madeMenu($event, m)">
                <DemiurgePicture class="dmade__pic" :steward-id="story.stewardID" :artifact-id="m.artifactID" :file-path="isImageFile(m) ? m.filePath : null" alt="">
                  <span class="dmade__none"><DemiurgeIcon :name="madeIcon(m)" /></span>
                </DemiurgePicture>
                <b>{{ m.title }}</b><span>{{ m.count > 1 ? `Latest ${shortDate(m.at, now).toLowerCase() === 'today' ? 'today' : shortDate(m.at, now)}` : shortDate(m.at, now) }}</span>
              </button>
            </li>
          </ul>
          <p v-else class="dstory__note">Nothing finished yet.</p>
          <button v-if="story.made.length > FIRST" class="dmx-btn dmx-btn--ghost dmx-btn--sm" @click="all = !all">{{ all ? 'Show fewer' : `Show all ${story.made.length}` }}</button>
        </section>

        <section aria-label="Right now">
          <h2>Right now</h2>
          <button class="dstory__screen" :disabled="!story.now.artifactID" :aria-label="story.now.artifactID ? 'Enlarge the latest screen' : 'No screen yet'" @click="open = screenItem" @contextmenu="screenItem && madeMenu($event, screenItem, true)">
            <DemiurgePicture :steward-id="story.stewardID" :artifact-id="story.now.artifactID" alt="Latest screen"><span class="dmade__none"><DemiurgeIcon name="monitor" /></span></DemiurgePicture>
          </button>
          <p v-if="story.now.artifactID && story.now.pictureAt" class="dstory__age">Screen from {{ ageWords(story.now.pictureAt, now) }} ago</p>
          <p class="dstory__doing">{{ story.now.text || 'Resting between pieces of work.' }}</p>
          <template v-if="story.progress">
            <div v-if="story.progress.percent != null" class="dstory__bar" role="progressbar" :aria-valuenow="Math.round(story.progress.percent)" aria-valuemin="0" aria-valuemax="100" :aria-label="story.progress.name"><span :style="{ width: `${story.progress.percent}%` }"></span></div>
            <p class="dstory__count">{{ progressText(story.progress) }}<template v-if="story.progress.stale && story.progress.observedAt"> · {{ ageWords(story.progress.observedAt, now) }} old</template></p>
          </template>
        </section>

        <section aria-label="The strategy">
          <h2>The strategy</h2>
          <ol v-if="story.strategy.length" class="dstory__bets"><li v-for="s in story.strategy" :key="s.title" @contextmenu="openMenu($event, s.title, [planItem, copyItem([s.title, s.why])])"><b>{{ s.title }}</b><span v-if="s.why">{{ s.why }}</span></li></ol>
          <p v-else class="dstory__note">Not written yet.</p>
        </section>
      </div>
    </template>

    <Teleport to="body">
      <template v-if="open && story">
        <div class="dmx-layer dmx-scrim" @click="open = null"></div>
        <section ref="viewer" class="dmx-layer dmap-viewer" role="dialog" aria-modal="true" :aria-label="open.title" tabindex="-1" @keydown.esc.stop="open = null">
          <DemiurgePicture v-if="hasPicture(open)" class="dmap-viewer__pic" @contextmenu="openMenu($event, open.title, pictureItems(picturePath(open), open.title))" :steward-id="story.stewardID" :artifact-id="open.artifactID" :file-path="isImageFile(open) ? open.filePath : null" :alt="open.title"><span class="dmade__none"><DemiurgeIcon :name="madeIcon(open)" /></span></DemiurgePicture>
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
import type { OverviewSteward } from '~/composables/useDemiurgeOverview';
import type { StoryState } from '~/composables/useDemiurgeStory';
import { useDmxToasts } from '~/composables/useDemiurgeConsole';
import { useDmxMenu, type DmxMenuItem } from '~/composables/useDemiurgeMenu';
import { useStewardFiles } from '~/composables/useStewardFiles';
import { ageWords } from '~/scripts/demiurgeConsole';
import { currentStone, galleryOrder, hasPicture, isImageFile, madeIcon, milestoneDate, progressText, shortDate, type StoryMadeItem, type StoryMilestone, type StoryView } from '~/scripts/demiurgeMap';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgePicture from '~/components/Demiurge/Picture.vue';

const props = defineProps<{ story: StoryView | null; state: StoryState; row: OverviewSteward | null; selected: number; now: number }>();
const emit = defineEmits<{ (e: 'select', index: number): void; (e: 'reload'): void }>();
const FIRST = 4;
const { toast } = useDmxToasts();
const files = useStewardFiles();

const summary = computed(() => props.story?.summary || props.row?.summary || props.row?.currentWork || '');
const waitingText = computed(() => ({
  loading: 'Loading the story…', idle: '', ready: '',
  denied: 'Your profile can see the fleet but not the details of a Steward.',
  missing: 'The server has no story for this Steward yet. Its workspace has everything it is doing.',
  failed: 'The story did not load.',
})[props.state]);

// The line is green up to the milestone being worked on.
const reach = computed(() => {
  const stones = props.story?.milestones ?? [];
  if (!stones.length) return 0;
  return stones.every(s => s.status === 'Done') ? 1 : (currentStone(stones) + 0.5) / stones.length;
});
const all = ref(false);
const made = computed(() => {
  const items = galleryOrder(props.story?.made ?? []);
  return all.value ? items : items.slice(0, FIRST);
});
const open = ref<StoryMadeItem | null>(null);
const viewer = ref<HTMLElement | null>(null);
const screenItem = computed<StoryMadeItem | null>(() => props.story?.now.artifactID ? {
  kind: 'highlight', title: 'Latest screen', detail: props.story.now.text, at: props.story.now.pictureAt ?? props.story.generatedAt, count: 1,
  by: props.story.now.by, artifactID: props.story.now.artifactID, filePath: null, mimeType: null,
} : null);
// ── right-click menus ──
const { openMenu, copyText, pictureItems } = useDmxMenu();
const planItem = computed<DmxMenuItem>(() => ({ label: 'Open the plan', icon: 'plan', to: `/demiurge/${props.story?.stewardID}?tab=plan` }));
const copyItem = (lines: (string | null)[]): DmxMenuItem => ({ label: 'Copy text', icon: 'copy', run: () => copyText(lines.filter(Boolean).join('\n')) });
function picturePath(m: { artifactID: string | null; filePath?: string | null }) {
  const stewardID = props.story!.stewardID;
  return m.artifactID ? `/demiurge/artifacts/get?${new URLSearchParams({ stewardID, artifactID: m.artifactID })}` : `/demiurge/files/download?${new URLSearchParams({ stewardID, path: m.filePath ?? '' })}`;
}
function stoneMenu(e: MouseEvent, m: StoryMilestone, index: number) {
  openMenu(e, m.title, [
    { label: 'Show details', icon: 'eye', run: () => emit('select', index) }, planItem.value,
    ...(m.artifactID ? pictureItems(picturePath(m), m.title) : []), { ...copyItem([m.title, m.detail]), gap: !m.artifactID },
  ]);
}
function madeMenu(e: MouseEvent, m: StoryMadeItem, screen = false) {
  const picture = hasPicture(m), file = !picture && m.filePath ? m.filePath : '';
  openMenu(e, m.title, [
    { label: picture ? 'Enlarge' : 'Show details', icon: 'eye', run: () => { open.value = m; } },
    ...(screen ? [{ label: 'Watch its screens live', icon: 'monitor', to: `/demiurge/${props.story!.stewardID}?tab=computers` }] : []),
    ...(picture ? pictureItems(picturePath(m), m.title) : []),
    ...(file ? [{ label: 'Download', icon: 'download', gap: true, run: () => save(file) }] : []),
    { ...copyItem([m.title, m.detail]), gap: !picture && !file },
  ]);
}
let opener: HTMLElement | null = null;
watch(open, async (value, before) => {
  if (value && !before) { opener = document.activeElement as HTMLElement | null; await nextTick(); viewer.value?.focus(); }
  else if (!value) opener?.focus();
});
async function save(path: string) {
  try { await files.download(props.story!.stewardID, path); }
  catch (e: any) { toast(e?.message || 'The file could not be downloaded.', 'fault', 6000); }
}

// A long road scrolls sideways inside itself; it opens at the milestone being worked on.
const road = ref<HTMLElement | null>(null);
watch(() => props.story?.stewardID, async () => {
  all.value = false;
  open.value = null;
  await nextTick();
  const el = road.value, stones = props.story?.milestones ?? [];
  if (el && el.scrollWidth > el.clientWidth) el.scrollLeft = ((currentStone(stones) + 0.5) / stones.length) * el.scrollWidth - el.clientWidth / 2;
}, { immediate: true });
</script>
