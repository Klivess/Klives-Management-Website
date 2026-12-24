<template>
  <article class="dmpc" :data-state="computer.state" :data-tone="state.tone" :data-container-id="computer.containerID" @contextmenu="openMenu($event, menuTitle, menu)">
    <div v-if="live" class="dmpc__screen">
      <button class="dmpc__watch" :aria-label="glance ? `Open the computer of ${label}` : `Take control of ${label}`" :title="glance ? undefined : 'Take control'" @click="$emit('control')">
        <DemiurgeLiveDesktop :container-id="computer.containerID" :label="label" :fps="compact ? 2 : 4" :still="!showLive" bare><DemiurgeIcon name="monitor" /></DemiurgeLiveDesktop>
      </button>
    </div>
    <div v-else class="dmpc__screen dmpc__screen--rest dw-sleeping">
      <DemiurgeLiveDesktop v-if="computer.state !== 'missing'" class="dmpc__before" :container-id="computer.containerID" still bare aria-hidden="true" />
      <svg v-if="computer.state === 'asleep'" class="dmx-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" /></svg>
      <DemiurgeIcon v-else name="monitor" />
      <p>{{ restingText }}</p>
      <button v-if="computer.state === 'asleep'" class="dmx-btn dmx-btn--sm" :aria-label="`Resume ${label}`" :disabled="busy || hostDown" @click="$emit('resume')">{{ busy ? 'Resuming…' : 'Resume' }}</button>
    </div>

    <div class="dmpc__text">
      <div class="dmpc__who">
        <b :title="label">{{ label }}</b>
        <NuxtLink v-if="stewardName" :to="`/demiurge/${computer.stewardID}?tab=computers`" class="dmx-truncate">{{ stewardName }}</NuxtLink>
      </div>
      <p class="dmpc__state"><span class="dmap-dot" :data-live="state.live || undefined"></span>{{ state.words }}</p>
      <button v-if="!glance" class="dmx-btn dmx-btn--ghost dmx-btn--sm dmpc__inside" :aria-label="`Look inside ${label}`" @click="$emit('inspect')">Look inside</button>
    </div>
    <div v-if="memory" class="dmx-meter dmpc__memory" :data-tone="memory.pct >= 90 ? 'need' : undefined" role="img" :aria-label="memory.words" :title="memory.words"><span class="dmx-meter__fill" :style="{ width: `${memory.pct}%` }"></span></div>
  </article>
</template>

<script lang="ts">
import type { DemiurgeComputer } from '~/composables/useDemiurgeUi';
import { ageWords } from '~/scripts/demiurgeConsole';

/** Whose computer it is, in words. `agents` is the Steward's roster once it is known. */
export function computerName(c: DemiurgeComputer, agents?: { agentID: string; role?: string }[] | null): string {
  if (!c.agentID || c.agentID === 'shared') return 'Shared desktop';
  if (c.agentID === 'commander') return 'Commander';
  const role = agents?.find(a => a.agentID === c.agentID)?.role?.trim();
  return role ? role.charAt(0).toUpperCase() + role.slice(1) : agents ? 'Former worker' : 'Worker';
}
export const isAwake = (c: DemiurgeComputer) => c.state === 'running' || c.state === 'degraded';
/** Needs a look of its own. One that only does not answer because its host is down does not. */
export const isBroken = (c: DemiurgeComputer, hostDown = false) =>
  c.state === 'missing' || c.state === 'degraded' || (c.state === 'unreachable' && !hostDown);

/** One line on what a computer is doing. Amber is for the ones that need a look. */
export function computerState(c: DemiurgeComputer, now: number, hostDown = false): { words: string; tone: 'work' | 'need' | 'rest'; live: boolean } {
  const used = c.lastUsedAt ? ` · used ${ageWords(c.lastUsedAt, now)} ago` : '';
  if (c.state === 'missing') return { words: 'Gone from the host', tone: 'need', live: false };
  if (c.state === 'unreachable') return hostDown ? { words: 'Waiting for its host', tone: 'rest', live: false } : { words: 'Not answering', tone: 'need', live: false };
  if (c.state === 'degraded') return { words: 'Partly working', tone: 'need', live: false };
  if (c.state === 'asleep') return { words: `Asleep${used}`, tone: 'rest', live: false };
  if (c.actionInFlight) return { words: 'Working now', tone: 'work', live: true };
  if (c.controlledBy) return { words: /^klives$/i.test(c.controlledBy) ? 'You are in control' : 'Working now', tone: 'work', live: true };
  return { words: `On${used}`, tone: 'work', live: false };
}

/** Memory in use, as a share and in words. */
export function computerMemory(m: { usedMB?: number | null; limitMB?: number | null } | null | undefined): { pct: number; used: string; limit: string; words: string } | null {
  if (!m || m.usedMB == null || !m.limitMB) return null;
  const used = megabytes(m.usedMB), limit = megabytes(m.limitMB);
  return { pct: Math.min(100, Math.round(100 * m.usedMB / m.limitMB)), used, limit, words: `Memory: ${used} of ${limit}` };
}
export function megabytes(mb: number): string { return mb >= 1000 ? `${(mb / 1024).toFixed(1).replace(/\.0$/, '')} GB` : `${Math.round(mb)} MB`; }
</script>

<script setup lang="ts">
import { computed, ref } from 'vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgeLiveDesktop from '~/components/Demiurge/LiveDesktop.vue';
import { DM_REPAIRS } from '~/composables/useDemiurgeUi';
import { useDmxPoll } from '~/composables/useDemiurgeConsole';
import { useDmxMenu, type DmxMenuItem } from '~/composables/useDemiurgeMenu';

const props = defineProps<{
  computer: DemiurgeComputer;
  label: string;
  /** Named on the page of every Steward's computers; inside one Steward it goes without saying. */
  stewardName?: string;
  /** Watch it live. Off, the card shows its last picture and a new one a minute. */
  showLive?: boolean;
  compact?: boolean;
  busy?: boolean;
  hostDown?: boolean;
}>();
const emit = defineEmits<{ control: []; inspect: []; resume: []; repair: [action: string] }>();

const now = ref(Date.now());
useDmxPoll(() => { now.value = Date.now(); }, 30_000);

const { openMenu } = useDmxMenu();
// The Overview shows a small card whose every action opens the Computers tab.
const glance = computed(() => !!props.compact && !props.stewardName);
const live = computed(() => isAwake(props.computer));
const state = computed(() => computerState(props.computer, now.value, props.hostDown));
const memory = computed(() => live.value ? computerMemory(props.computer.daemon?.memory) : null);
const restingText = computed(() => props.hostDown ? 'Waiting for the computer host to come back.'
  : props.computer.state === 'missing' ? 'This computer is no longer on the host.'
  : props.computer.state === 'asleep' ? 'Asleep. Its apps and files are kept.'
  : 'Not answering. Look inside, or restart it.');

const REPAIR_ICONS: Record<string, string> = { 'restart-browser': 'refresh', 'restart-components': 'monitor', 'restart-computer': 'zap', 'refresh-helpers': 'settings' };
const menuTitle = computed(() => [props.label, props.stewardName].filter(Boolean).join(' · '));
const menu = computed<DmxMenuItem[]>(() => {
  if (glance.value) return [{ label: 'Open its computers', icon: 'monitor', run: () => emit('control') }];
  const off = !!props.busy || !!props.hostDown;
  return [
    ...(live.value ? [{ label: 'Take control', icon: 'monitor', run: () => emit('control') }] : []),
    ...(props.computer.state === 'asleep' ? [{ label: 'Resume', icon: 'play', tone: 'go' as const, disabled: off, run: () => emit('resume') }] : []),
    { label: 'Look inside', icon: 'gauge', run: () => emit('inspect') },
    ...(props.computer.state !== 'missing' ? DM_REPAIRS.map((r, i) => ({ label: r.label, icon: REPAIR_ICONS[r.action] ?? 'refresh', gap: !i, disabled: off, run: () => emit('repair', r.action) })) : []),
    ...(props.stewardName ? [{ label: `Open ${props.stewardName}`, icon: 'arrow-right', gap: true, to: `/demiurge/${props.computer.stewardID}` }] : []),
  ];
});
</script>
