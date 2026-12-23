<template>
  <div class="dstory" data-testid="story">
    <p class="dstory__sum">{{ summary }}</p>

    <slot name="figures" />

    <p v-if="!story" class="dstory__note" role="status">{{ waitingText }} <button v-if="state === 'failed'" class="dmx-btn dmx-btn--sm" @click="$emit('reload')">Try again</button></p>

    <template v-else>
      <DemiurgeMilestones v-if="story.milestones.length" :steward-id="story.stewardID" :stones="story.milestones" :selected="selected" :now="now" @select="i => $emit('select', i)" />
      <p v-else class="dstory__note">Its plan is still being written. The road ahead appears here once it is set.</p>

      <div class="dstory__cols">
        <section aria-label="Made so far">
          <h2>Made so far</h2>
          <DemiurgeMadeGallery ref="gallery" :steward-id="story.stewardID" :items="story.made" :now="now" />
        </section>

        <section aria-label="Right now">
          <h2>Right now</h2>
          <button class="dstory__screen" :disabled="!screen" :aria-label="screen ? 'Enlarge the latest screen' : 'No screen yet'" @click="screen && gallery?.enlarge(screen)" @contextmenu="screen && gallery?.itemMenu($event, screen, true)">
            <DemiurgePicture :steward-id="story.stewardID" :artifact-id="story.now.artifactID" alt="Latest screen"><span class="dmade__none"><DemiurgeIcon name="monitor" /></span></DemiurgePicture>
          </button>
          <p v-if="story.now.artifactID && story.now.pictureAt" class="dstory__age">Screen from {{ ageWords(story.now.pictureAt, now) }} ago</p>
          <p class="dstory__doing">{{ plainNote(story.now.text, 160) || 'Resting between pieces of work.' }}</p>
          <template v-if="story.progress">
            <div v-if="story.progress.percent != null" class="dstory__bar" role="progressbar" :aria-valuenow="Math.round(story.progress.percent)" aria-valuemin="0" aria-valuemax="100" :aria-label="story.progress.name"><span :style="{ width: `${story.progress.percent}%` }"></span></div>
            <p class="dstory__count">{{ progressText(story.progress) }}<template v-if="story.progress.stale && story.progress.observedAt"> · {{ ageWords(story.progress.observedAt, now) }} old</template></p>
          </template>
        </section>

        <section aria-label="The strategy">
          <h2>The strategy</h2>
          <ol v-if="story.strategy.length" class="dstory__bets"><li v-for="s in story.strategy" :key="s.title" @contextmenu="betMenu($event, s)"><b>{{ s.title }}</b><span v-if="s.why">{{ s.why }}</span></li></ol>
          <p v-else class="dstory__note">Not written yet.</p>
        </section>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { OverviewSteward } from '~/composables/useDemiurgeOverview';
import type { StoryState } from '~/composables/useDemiurgeStory';
import { useDmxMenu } from '~/composables/useDemiurgeMenu';
import { ageWords, plainNote } from '~/scripts/demiurgeConsole';
import { latestScreen, progressText, type StoryView } from '~/scripts/demiurgeMap';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgePicture from '~/components/Demiurge/Picture.vue';
import DemiurgeMilestones from '~/components/Demiurge/Milestones.vue';
import DemiurgeMadeGallery from '~/components/Demiurge/MadeGallery.vue';

const props = defineProps<{ story: StoryView | null; state: StoryState; row: OverviewSteward | null; selected: number; now: number }>();
defineEmits<{ (e: 'select', index: number): void; (e: 'reload'): void }>();
const { openMenu, copyText } = useDmxMenu();

const summary = computed(() => props.story?.summary || props.row?.summary || plainNote(props.row?.currentWork, 160));
const waitingText = computed(() => ({
  loading: 'Loading the story…', idle: '', ready: '',
  denied: 'Your profile can see the fleet but not the details of a Steward.',
  missing: 'The server has no story for this Steward yet. Its workspace has everything it is doing.',
  failed: 'The story did not load.',
})[props.state]);
const gallery = ref<InstanceType<typeof DemiurgeMadeGallery> | null>(null);
const screen = computed(() => latestScreen(props.story));
function betMenu(e: MouseEvent, s: { title: string; why: string }) {
  openMenu(e, s.title, [
    { label: 'Open the plan', icon: 'plan', to: `/demiurge/${props.story?.stewardID}?tab=plan` },
    { label: 'Copy text', icon: 'copy', run: () => copyText([s.title, s.why].filter(Boolean).join('\n')) },
  ]);
}
</script>
