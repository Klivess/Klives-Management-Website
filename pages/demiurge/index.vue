<template>
  <DemiurgeShell :working="working > 0" :commands="paletteCommands" @contextmenu="pageMenu">
    <header class="dmap-head" :data-tone="focus ? undefined : verdict.tone">
      <div class="dmap-head__text">
        <template v-if="focusID">
          <h1>{{ focus?.name || story?.name || 'Steward' }}</h1>
          <span v-if="focusState" class="dmap-state" :data-tone="focusState.tone"><i class="dmap-dot" :data-live="focusState.live || undefined"></i>{{ focusState.label }}</span>
        </template>
        <div v-else data-testid="fleet-verdict"><h1>{{ verdict.headline }}</h1><p>{{ verdict.sub }}</p></div>
      </div>
      <div class="dmap-head__actions">
        <div class="dmap-range" role="group" aria-label="Time range">
          <button v-for="r in RANGES" :key="r" :aria-pressed="range === r" @click="range = r">{{ r }}</button>
        </div>
        <template v-if="focusID">
          <NuxtLink v-if="can.message" class="dmx-btn dmx-btn--primary" :to="`/demiurge/${focusID}?tab=conversation`"><DemiurgeIcon name="message" />Message</NuxtLink>
          <template v-if="can.manage && focus">
            <button v-if="focus.status === 'Active' || focus.status === 'Planning'" class="dmx-btn" :disabled="busy || focus.halted" :title="focus.halted ? 'Halted with the fleet: use Unhalt all' : undefined" @click="act('pause', focusID)"><DemiurgeIcon name="pause" />Pause</button>
            <button v-else-if="focus.status === 'Paused' || focus.status === 'BudgetPaused'" class="dmx-btn dmx-btn--go" :disabled="busy" @click="act('resume', focusID)"><DemiurgeIcon name="play" />Resume</button>
          </template>
          <NuxtLink class="dmx-btn" :to="`/demiurge/${focusID}`"><DemiurgeIcon name="layers" />Workspace</NuxtLink>
        </template>
        <template v-else>
          <template v-if="cacheHalt?.engaged && can.fleet">
            <button class="dmx-btn dmx-btn--go" :disabled="busy" @click="clearCacheHalt(true)"><DemiurgeIcon name="play" />Clear halt &amp; resume</button>
            <button class="dmx-btn" :disabled="busy" title="Open the latch but leave every Steward halted, so nothing restarts while you check the cause" @click="clearCacheHalt(false)">Clear latch only</button>
          </template>
          <template v-else-if="can.fleet && live.length">
            <button v-if="haltedCount" class="dmx-btn dmx-btn--go" :disabled="busy" data-testid="fleet-unhalt" @click="confirm = 'unhalt'"><DemiurgeIcon name="play" />Unhalt all <span class="dmx-num">{{ haltedCount }}</span></button>
            <button v-if="haltable" class="dmx-btn dmx-btn--stop" :disabled="busy" data-testid="fleet-halt" @click="confirm = 'halt'"><DemiurgeIcon name="pause" />Halt all</button>
          </template>
          <button v-if="can.message && live.length" class="dmx-btn" :disabled="busy" @click="openBroadcast"><DemiurgeIcon name="broadcast" />Message all</button>
        </template>
      </div>
    </header>

    <div v-if="loading" class="dmx-banner" role="status"><DemiurgeIcon name="refresh" class="dmx-spin" /><div class="dmx-banner__body"><b>{{ loadingMessage }}</b>The map opens as soon as this step finishes.</div></div>
    <div v-else-if="error" class="dmx-banner" data-tone="need" role="status">
      <DemiurgeIcon name="alert" />
      <div class="dmx-banner__body"><b>{{ data ? 'Showing the last good picture' : 'The map is unavailable' }}</b>{{ error }}</div>
      <div class="dmx-banner__actions"><button class="dmx-btn dmx-btn--sm" @click="refresh">Retry</button></div>
    </div>

    <DemiurgeFigures v-if="data && live.length && !focusID" class="dfig--fleet" :items="fleetFigures(data)" label="Fleet figures" data-testid="fleet-figures" />

    <div v-if="data && (live.length || focusID)" class="dmap-layout">
      <DemiurgeFleetMap :below="shelved ? 30 : 0" :stewards="ordered" :focus-id="focusID" :waiting="waiting" :waiting-count="needs.length" @menu="stewardMenu">
        <DemiurgeStoryPanel :story="story" :state="storyState" :row="focus" :selected="selected" :now="now" @select="pick" @reload="reload">
          <template v-if="focus" #figures><DemiurgeFigures :items="stewardFigures(focus, data.range.key, now)" label="Figures" data-testid="steward-figures" /></template>
        </DemiurgeStoryPanel>
      </DemiurgeFleetMap>

      <aside v-if="stone || shownNeeds.length || team.length" ref="side" class="dmap-side" :data-first="focusID ? undefined : ''" aria-label="Details and decisions">
        <article v-if="stone" class="dmap-stone" :data-status="stone.status" data-testid="stone">
          <header><h2>{{ stone.title }}</h2><span>{{ stone.overdue ? 'Late' : STONE_WORDS[stone.status] }}</span></header>
          <DemiurgePicture v-if="stone.artifactID" class="dmap-stone__pic" :steward-id="focusID" :artifact-id="stone.artifactID" :alt="stone.title" />
          <p v-if="stone.detail && stone.detail.trim() !== stone.title.trim()">{{ stone.detail }}</p>
          <p v-if="milestoneSentence(stone)">{{ milestoneSentence(stone) }}</p>
          <p v-if="stone.obstacle && stone.status !== 'Done'" class="dmap-stone__obstacle">{{ stone.obstacle }}</p>
          <dl>
            <div><dd>{{ milestoneDate(stone, now) }}</dd><dt>{{ milestoneDateNote(stone) }}</dt></div>
            <div v-if="stone.owner"><dd>{{ stone.owner }}</dd><dt>{{ stone.status === 'Done' ? 'did it' : 'is on it' }}</dt></div>
          </dl>
        </article>
        <template v-if="shownNeeds.length">
          <h2 class="dmap-side__title">{{ needs.length === shownNeeds.length ? `${needs.length} waiting on you` : 'Waiting on you' }}</h2>
          <DemiurgeNeedCard v-for="n in shownNeeds" :key="n.key" :need="n" :now="now" :busy="busy" :can-resolve="can.gates" :can-control="can.manage" @resolve="resolveGate" @resume="id => act('resume', id)" @contextmenu="stewardMenu($event, n.stewardID, focusID ? 'story' : '')" />
        </template>
        <section v-if="fresh.length" class="dmap-fresh" aria-label="Newest work" data-testid="fresh">
          <h2 class="dmap-side__title">Newest work</h2>
          <ul>
            <li v-for="p in fresh" :key="p.stewardID" @contextmenu="stewardMenu($event, p.stewardID)">
              <NuxtLink class="dmade" :to="{ path: '/demiurge', query: { steward: p.stewardID } }">
                <DemiurgePicture class="dmade__pic" :steward-id="p.stewardID" :artifact-id="p.latestMade!.artifactID" :file-path="isImageFile(p.latestMade!) ? p.latestMade!.filePath : null" alt=""><span class="dmade__none"><DemiurgeIcon :name="madeIcon(p.latestMade!)" /></span></DemiurgePicture>
                <b>{{ p.latestMade!.title }}</b><span>{{ p.name }}, {{ shortDate(p.latestMade!.at, now) }}</span>
              </NuxtLink>
            </li>
          </ul>
        </section>
        <section v-if="team.length" class="dmap-team" aria-label="Team" data-testid="team">
          <h2 class="dmap-side__title">Team</h2>
          <ul><li v-for="(a, i) in team" :key="i" :data-state="a.state"><b>{{ a.name }}</b><span>{{ a.words }}</span></li></ul>
        </section>
      </aside>
    </div>
    <div v-else-if="data" class="dmx-empty dmap-empty">
      <DemiurgeIcon name="rocket" /><b>No Stewards are running</b>
      <span>A Steward is a team of agents that works on one goal for as long as it takes.</span>
      <NuxtLink v-if="can.manage" to="/demiurge/new" class="dmx-btn dmx-btn--primary"><DemiurgeIcon name="plus" />New Steward</NuxtLink>
    </div>
    <NuxtLink v-if="shelved && !focusID" class="dmap-shelf" to="/demiurge/board?show=shelved">{{ shelved }} {{ shelved === 1 ? 'Steward' : 'Stewards' }} on the shelf</NuxtLink>

    <DemiurgeFleetDialogs :fleet="ops" />
  </DemiurgeShell>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useDemiurgeOverview } from '~/composables/useDemiurgeOverview';
import { useDemiurgeFleet } from '~/composables/useDemiurgeFleet';
import { useDemiurgeStory } from '~/composables/useDemiurgeStory';
import { stewardState, type DmCommand } from '~/scripts/demiurgeConsole';
import { STONE_WORDS, hasPicture, isImageFile, madeIcon, shortDate, currentStone, milestoneDate, milestoneDateNote, milestoneSentence, fleetFigures, stewardFigures, teamRows } from '~/scripts/demiurgeMap';
import DemiurgeShell from '~/components/Demiurge/Shell.vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgePicture from '~/components/Demiurge/Picture.vue';
import DemiurgeFleetMap from '~/components/Demiurge/FleetMap.vue';
import DemiurgeStoryPanel from '~/components/Demiurge/StoryPanel.vue';
import DemiurgeFigures from '~/components/Demiurge/Figures.vue';
import DemiurgeNeedCard from '~/components/Demiurge/NeedCard.vue';
import DemiurgeFleetDialogs from '~/components/Demiurge/FleetDialogs.vue';

definePageMeta({ layout: 'navbar', key: 'demiurge-map' });

const route = useRoute();
const router = useRouter();
const focusID = computed(() => typeof route.query.steward === 'string' ? route.query.steward : '');

const RANGES = ['1h', '24h', '7d'] as const;
const { range, data, loading, loadingMessage, error, now, refresh } = useDemiurgeOverview();
const ops = useDemiurgeFleet(data, now, refresh);
const { can, live, working, haltedCount, haltable, cacheHalt, needs, verdict, busy, confirm, act, clearCacheHalt, openBroadcast, resolveGate, stewardMenu, fleetMenu } = ops;
const { story, state: storyState, reload } = useDemiurgeStory(focusID, data);

// By name, so a Steward keeps its place on the map from one refresh to the next.
const ordered = computed(() => [...live.value].sort((a, b) => (a.name || '').localeCompare(b.name || '') || a.stewardID.localeCompare(b.stewardID)));
const shelved = computed(() => (data.value?.stewards.length ?? 0) - live.value.length);
const waiting = computed(() => [...new Set(needs.value.map(n => n.stewardID))]);
const focus = computed(() => data.value?.stewards.find(p => p.stewardID === focusID.value) ?? null);
const focusState = computed(() => focus.value ? stewardState(focus.value) : null);
const shownNeeds = computed(() => focusID.value ? needs.value.filter(n => n.stewardID === focusID.value) : needs.value);
useHead({ title: computed(() => focus.value ? `${focus.value.name} · Demiurge` : 'Demiurge') });

// The milestone being worked on is open until another is picked.
const picked = ref<number | null>(null);
watch(focusID, () => { picked.value = null; if (import.meta.client) window.scrollTo({ top: 0 }); });
const selected = computed(() => picked.value ?? currentStone(story.value?.milestones ?? []));
// Beside the decisions, the newest pictures from the fleet use the rest of the column's height.
const fresh = computed(() => focusID.value || !shownNeeds.value.length ? [] : live.value.filter(p => p.latestMade && hasPicture(p.latestMade))
  .sort((a, b) => Date.parse(b.latestMade!.at) - Date.parse(a.latestMade!.at)).slice(0, Math.max(0, 6 - 2 * shownNeeds.value.length)));
const team = computed(() => focusID.value ? teamRows(focus.value, now.value) : []);
const stone = computed(() => focusID.value ? story.value?.milestones[selected.value] ?? null : null);

// On a narrow screen the milestone's panel is under the story, so picking one brings it into view.
const side = ref<HTMLElement | null>(null);
async function pick(index: number) {
  picked.value = index;
  await nextTick();
  if (side.value && side.value.getBoundingClientRect().top > window.innerHeight - 80) side.value.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function pageMenu(e: MouseEvent) {
  if (focus.value) stewardMenu(e, focusID.value, 'story', true);
  else if (data.value) fleetMenu(e);
}
const paletteCommands = computed<DmCommand[]>(() => ops.commands.value);
function onKey(e: KeyboardEvent) {
  const target = e.target as HTMLElement | null;
  if (e.key !== 'Escape' || !focusID.value || (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
  if (document.querySelector('.dmx-layer:not(.dmx-toasts)')) return;
  router.push('/demiurge');
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>
