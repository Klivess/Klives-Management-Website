<template>
  <div class="adm shx" data-testid="shx-root">
    <!-- ── bar ── -->
    <header class="adm-bar">
      <NuxtLink v-if="canAdmin" to="/admin" class="shx-back" title="Back to Admin"><AdminIcon name="arrow-left" />Admin</NuxtLink>
      <div class="adm-bar__id">
        <h1 class="adm-bar__title">Server health</h1>
        <span v-if="now?.machine.name" class="adm-bar__host">{{ now.machine.name }}</span>
      </div>
      <span class="adm-bar__spacer"></span>
      <div class="adm-bar__actions">
        <button class="adm-live" type="button" :data-state="link" :data-tone="linkState.tone" :title="linkState.title" :aria-label="linkState.title" data-testid="shx-live" @click="health.pressLink()">
          <span class="adm-live__dot"></span>
          <span class="adm-live__word">{{ linkState.word }}</span>
          <span v-if="link === 'live'" :key="now?.atMs" class="adm-live__sweep"></span>
        </button>
        <button class="adm-btn adm-btn--ghost" type="button" title="Read everything again (R)" aria-label="Read everything again" aria-keyshortcuts="R" data-testid="shx-refresh" @click="health.refreshAll()">
          <AdminIcon name="refresh" :class="{ 'adm-spin': fastBusy }" />
        </button>
      </div>
    </header>

    <!-- The layout already provides the page's <main>. -->
    <div class="shx-main" :data-stale="outdated != null">
      <!-- ── nothing to show yet, and why ── -->
      <section v-if="!now" class="adm-panel shx-answer" :data-tone="blank.tone" data-testid="shx-blank">
        <div class="shx-answer__main">
          <span class="shx-answer__glyph"><AdminIcon :name="blank.icon" /></span>
          <div class="shx-answer__text">
            <h2 class="shx-answer__title">{{ blank.title }}</h2>
            <p class="adm-sr" role="status">{{ blank.title }}</p>
            <p class="shx-answer__detail">{{ blank.detail }}</p>
          </div>
        </div>
        <div class="shx-bar shx-bar--blank" :data-busy="link === 'connecting' || link === 'warming'" aria-hidden="true"></div>
      </section>

      <template v-else>
        <div v-if="outdated" class="adm-banner shx-offline" :data-tone="outdated.tone" data-testid="shx-offline">
          <AdminIcon class="adm-banner__mark" :name="outdated.tone === 'crit' ? 'octagon-x' : outdated.tone === 'warn' ? 'alert' : 'clock'" />
          <div class="adm-banner__text">
            <div class="adm-banner__title" role="status">{{ outdated.title }}</div>
            <div class="adm-banner__detail">{{ outdated.detail }}</div>
          </div>
        </div>

        <ServerHealthAnswer class="shx-part-of-page" :answer="answer" :facts="facts" :at="seenAt" @open="showIncident" />

        <ServerHealthUsagePanel class="shx-part-of-page" :now="now" :mode="mode" :slots="slots" :can-telemetry="can('system.api.telemetry.read')" :can-logs="can('system.logs.read')" @mode="setMode" />

        <ServerHealthTimePanel class="shx-part-of-page" :report="history" :range="range" :slots="slots" :busy="historyBusy && history?.range !== range" :problem="failed.includes('history')" :at="seenAt" @range="next => (range = next)" @incident="showIncident" />

        <div class="shx-pair shx-part-of-page">
          <ServerHealthIncidents :incidents="incidents" :older="older" :since="since" :known="month != null" :problem="failed.includes('incidents')" :at="seenAt" :slots="slots" :flash="flash" />
          <ServerHealthStorage :storage="storage" :live="now.volumes ?? []" :open="now.open ?? []" :problem="failed.includes('storage')" :at="seenAt" />
        </div>

        <ServerHealthHardware class="shx-part-of-page" :hardware="hardware" :pending="hardwarePending" :problem="failed.includes('hardware')" :now="now" :at="seenAt" />

        <p class="shx-cost" data-testid="shx-cost">{{ monitorWords(now.monitor) }}</p>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { useServerHealth, type HealthLink } from '~/composables/useServerHealth';
import { fmtDuration, type Tone } from '~/scripts/adminConsole';
import { NOT_KNOWN, SHARE_MODES, answerOf, heatText, monitorWords, whenText, type Incident, type ShareMode } from '~/scripts/serverHealth';

definePageMeta({ layout: 'navbar' });
useHead({ title: 'Server health' });

const health = useServerHealth();
const { can, now, history, hardware, hardwarePending, storage, month, since, incidents, slots, range, clock, silentFor, link, fastBusy, historyBusy, failed } = health;

const canAdmin = computed(() => can('system.'));

// ───────────────────────────── the answer ─────────────────────────────

/** Why the figures on the page are old, when they are. */
const outdated = computed<{ tone: Tone; title: string; detail: string } | null>(() => {
  if (!now.value) return null;
  const from = `Everything below is from ${whenText(now.value.atMs, clock.value)}`;
  const ago = `${from}. The last reading came ${fmtDuration(silentFor.value ?? 0)} ago, and it is asked again every five seconds.`;
  if (link.value === 'offline') return { tone: 'crit', title: 'The server is not answering', detail: ago };
  if (link.value === 'faulty') return { tone: 'crit', title: 'The server answers, but cannot give a reading', detail: `${ago} The log of its Server Health service has the reason.` };
  if (link.value === 'stuck') return { tone: 'warn', title: 'The server has stopped watching itself', detail: `${from}: it answers, but always with that reading. Look at the Server Health service: it was stopped, or it is stuck.` };
  if (link.value === 'warming') return { tone: 'neutral', title: 'Omnipotent has just started', detail: `${from}. The first new reading is on its way.` };
  if (link.value === 'paused' && silentFor.value != null) return { tone: 'warn', title: 'The server gave no new reading', detail: `${from}. The page is paused, so it does not ask again by itself.` };
  return null;
});

/** Time stops with the last reading: nobody knows whether a trouble is still going on, or the server still up. */
const seenAt = computed(() => (outdated.value && now.value ? now.value.atMs : clock.value));

const answer = computed(() => answerOf(now.value!, month.value, seenAt.value, since.value));

const facts = computed(() => {
  const reading = now.value;
  if (!reading) return [];
  const upFor = (ms: number) => (ms > 0 ? fmtDuration((seenAt.value - ms) / 1000) : NOT_KNOWN);
  return [
    { label: 'Omnipotent up', value: upFor(reading.machine.omnipotentStartedMs), title: reading.machine.omnipotentStartedMs > 0 ? `Started ${whenText(reading.machine.omnipotentStartedMs, seenAt.value)}` : undefined },
    { label: 'Windows up', value: upFor(reading.machine.bootedMs), title: reading.machine.bootedMs > 0 ? `Started ${whenText(reading.machine.bootedMs, seenAt.value)}` : undefined },
    { label: 'Hottest sensor', value: heatText(reading.temperatureC), title: 'Of the processor, the mainboard and the disks, as far as each has one', dim: reading.temperatureC == null },
  ];
});

const blank = computed<{ tone: Tone; icon: string; title: string; detail: string }>(() => {
  if (link.value === 'missing') return { tone: 'neutral', icon: 'info', title: 'This server does not watch its own health yet', detail: 'It runs a version from before this page. The figures appear here once Omnipotent has been updated.' };
  if (link.value === 'refused') return { tone: 'neutral', icon: 'info', title: 'This profile may not see the server’s health', detail: 'The server answered, but refused to show it. It is not asked again until you press the refresh button.' };
  if (link.value === 'faulty') return { tone: 'crit', icon: 'octagon-x', title: 'The server answered, but could not give a reading', detail: 'The log of its Server Health service has the reason. It is asked again every five seconds.' };
  if (link.value === 'offline') return { tone: 'crit', icon: 'octagon-x', title: 'The server is not answering', detail: 'Nothing has been read from it yet. It is asked again every five seconds.' };
  if (link.value === 'warming') return { tone: 'neutral', icon: 'clock', title: 'Omnipotent has just started', detail: 'It is taking its first look at the machine. That takes a few seconds.' };
  return { tone: 'neutral', icon: 'clock', title: 'Reading the server…', detail: 'The first figures take a moment.' };
});

// ───────────────────────────── bar ─────────────────────────────

const linkState = computed<{ tone: Tone; word: string; title: string }>(() => {
  const silent = fmtDuration(silentFor.value ?? 0);
  const readingFrom = `Last reading from ${now.value ? whenText(now.value.atMs, clock.value) : ''}`;
  const states: Record<HealthLink, { tone: Tone; word: string; title: string }> = {
    live: { tone: 'ok', word: 'Live', title: 'Live: read every five seconds. Click to pause.' },
    paused: { tone: 'neutral', word: 'Paused', title: 'Paused. Click to go on.' },
    connecting: { tone: 'neutral', word: 'Connecting', title: 'Connecting to the server' },
    warming: { tone: 'neutral', word: 'Connecting', title: 'Waiting for the first reading' },
    missing: { tone: 'neutral', word: 'Not available', title: 'This server has no health monitoring yet' },
    refused: { tone: 'neutral', word: 'Not allowed', title: 'This profile may not see the server’s health' },
    late: { tone: 'warn', word: `Late ${silent}`, title: `No reading for ${silent}. Still trying. Click to ask now.` },
    offline: { tone: 'crit', word: `Offline ${silent}`, title: `No answer for ${silent}. Still trying. Click to ask now.` },
    faulty: { tone: 'crit', word: `No reading ${silent}`, title: `The server has not given a reading for ${silent}. Still trying. Click to ask now.` },
    stuck: { tone: 'warn', word: readingFrom, title: `${readingFrom}. The server answers, but has stopped renewing it. Click to ask now.` },
  };
  return states[link.value];
});

// ───────────────────────────── which view ─────────────────────────────

const route = useRoute();
const router = useRouter();
/** In the address, so the Admin page can point straight at memory or at churn. */
const mode = computed<ShareMode>(() => SHARE_MODES.find(option => option.value === route.query.show)?.value ?? 'cpu');
function setMode(next: ShareMode) {
  const query = { ...route.query };
  if (next === 'cpu') delete query.show; else query.show = next;
  void router.replace({ query });
}

const flash = ref<number | null>(null);
/** The list covers a month, the charts up to a year: an older one is taken from there. */
const older = shallowRef<Incident | null>(null);
let flashTimer: number | null = null;
async function showIncident(id: number) {
  if (!incidents.value.some(incident => incident.id === id)) older.value = history.value?.incidents.find(incident => incident.id === id) ?? null;
  flash.value = id;
  await nextTick();
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.getElementById(`shx-incident-${id}`)?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' });
  if (flashTimer != null) window.clearTimeout(flashTimer);
  flashTimer = window.setTimeout(() => { flash.value = null; }, 2_400);
}

function onKeydown(event: KeyboardEvent) {
  const element = event.target as HTMLElement | null;
  if (event.ctrlKey || event.metaKey || event.altKey || (element?.tagName && ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName))) return;
  if (event.key.toLowerCase() === 'r') void health.refreshAll();
}
onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  if (flashTimer != null) window.clearTimeout(flashTimer);
});
</script>

<style lang="scss" src="~/assets/scss/admin-console.scss"></style>
<style lang="scss" src="~/assets/scss/server-health.scss"></style>
