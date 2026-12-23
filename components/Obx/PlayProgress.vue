<template>
  <div class="obx-send" :data-state="phase" data-testid="obx-send">
    <div class="obx-send__top">
      <span class="obx-send__pct obx-num" data-testid="obx-send-percent">{{ percent }}%</span>
      <span class="obx-send__now">
        <b>{{ headline }}</b>
        <span class="obx-dim obx-num">{{ running ? `${bloxClock(elapsedMs)} so far` : `after ${bloxClock(elapsedMs)}` }}{{ left ? ` · ${left}` : '' }}</span>
      </span>
    </div>
    <div class="obx-meter obx-send__bar" role="progressbar" aria-label="Playtest progress" :aria-valuenow="percent" aria-valuemin="0" aria-valuemax="100" :data-busy="busy || undefined" :data-tone="tone">
      <span class="obx-meter__fill" :style="{ width: `${percent}%` }"></span>
    </div>

    <ol class="obx-send__steps" aria-label="Steps">
      <li v-for="s in steps" :key="s.id" class="obx-send__step" :data-state="s.state" :data-testid="`obx-send-${s.id}`">
        <span class="obx-send__mark"><ObxIcon :name="s.icon" :class="{ 'obx-spin': s.state === 'now' }" /></span>
        <span class="obx-send__text"><b>{{ s.label }}</b><small v-if="s.fact">{{ s.fact }}</small></span>
        <span class="obx-send__time obx-num">{{ s.time }}</span>
      </li>
    </ol>

    <p v-if="!reachable" class="obx-banner" data-tone="warn" role="status" style="margin: 0"><ObxIcon class="obx-banner__glyph" name="alert" /><span class="obx-banner__text"><span>The server is not answering. The playtest may still be on its way; asking again…</span></span></p>
    <p v-else-if="stalled" class="obx-banner" data-tone="warn" role="status" data-testid="obx-send-stalled" style="margin: 0"><ObxIcon class="obx-banner__glyph" name="clock" /><span class="obx-banner__text"><strong>Nothing has moved for {{ bloxClock(idleMs) }}</strong><span>{{ stalled }}</span></span></p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { bloxClock, type BloxPlaytestPhase } from '~/composables/useBloxPlaytest';
import { bloxBytes, type BloxPlaytestJob, type BloxPlaytestStage } from '~/composables/useOmniBlox';
import { obxCount } from '~/scripts/omniblox/console';

/** How far a playtest is on its way into Roblox: one bar, every step with its own numbers, and a word when it stops moving. */
const props = defineProps<{ phase: BloxPlaytestPhase; job: BloxPlaytestJob | null; elapsedMs: number; stageMs: number; idleMs: number; reachable: boolean }>();

const STEPS: { id: BloxPlaytestStage; label: string; now: string }[] = [
  { id: 'build', label: 'Build the place', now: 'Building the place' },
  { id: 'experience', label: 'Get its private experience', now: 'Getting its private experience' },
  { id: 'upload', label: 'Send it to Roblox', now: 'Sending it to Roblox' },
  { id: 'process', label: 'Roblox makes a version of it', now: 'Roblox is making a version of it' },
  { id: 'restart', label: 'Move running servers onto it', now: 'Moving running servers onto it' },
];
/** How long each step may sit still before it is worth a word, and the word. */
const STALLS: Record<BloxPlaytestStage, { after: number; text: string }> = {
  build: { after: 20_000, text: 'The server is busy, or stuck on this step. Cancel and try again if it stays like this.' },
  experience: { after: 45_000, text: 'It is still waiting for its turn. You can cancel, or leave it: it goes on by itself.' },
  upload: { after: 15_000, text: 'The connection to Roblox has stopped. After a minute without a byte it starts the upload again.' },
  process: { after: 45_000, text: 'Roblox has the file and has not answered yet. It gets 100 seconds, then the file is sent again.' },
  restart: { after: 30_000, text: 'Roblox has not answered yet. The build is already there.' },
};

const running = computed(() => props.phase === 'starting' || props.phase === 'running');
const stage = computed<BloxPlaytestStage>(() => props.job?.stage ?? 'build');
const at = computed(() => STEPS.findIndex(s => s.id === stage.value));
const percent = computed(() => (props.phase === 'done' ? 100 : props.job?.percent ?? 0));
const tone = computed(() => (props.phase === 'failed' ? 'crit' : props.phase === 'cancelled' ? 'neutral' : props.phase === 'done' ? 'ok' : 'brick'));
/** A step without a count of its own: the bar moves, but claims nothing. */
const busy = computed(() => running.value && !(stage.value === 'upload' && props.job?.upload?.sent) && !(stage.value === 'build' && props.job?.objects));
const headline = computed(() => {
  if (props.phase === 'starting') return 'Asking the server';
  if (props.phase === 'done') return props.job?.result?.reused ? 'Already in Roblox' : 'It is in Roblox';
  if (props.phase === 'failed') return 'It stopped here';
  if (props.phase === 'cancelled') return 'Cancelled';
  return STEPS[at.value]!.now;
});
const left = computed(() => {
  const u = props.job?.upload;
  if (!running.value || stage.value !== 'upload' || !u?.bytesPerSecond || stalled.value) return ''; // a stopped upload has no time left to tell
  return `about ${bloxClock(Math.max(1, (u.total - u.sent) / u.bytesPerSecond) * 1000)} of sending left`;
});
const stalled = computed(() => {
  if (props.phase === 'starting') return props.idleMs > 8000 ? 'The server has not answered the click yet. It may be starting up or very busy.' : '';
  return running.value && props.idleMs > STALLS[stage.value].after ? STALLS[stage.value].text : '';
});

function fact(id: BloxPlaytestStage, state: string): string {
  const job = props.job;
  if (state === 'skipped') return 'Not needed: this build is there already';
  if (!job || state === 'todo') return '';
  if (state === 'now' && job.detail) return job.detail;
  if (id === 'build') {
    const o = job.objects;
    if (!o) return state === 'now' ? 'Checking the scripts and the terrain' : '';
    return state === 'done' ? `${obxCount(o.total)} objects placed` : `${obxCount(o.done)} of ${obxCount(o.total)} objects placed`;
  }
  if (id === 'upload' && job.upload) {
    const u = job.upload;
    const again = u.attempt > 1 ? `Try ${u.attempt} of ${u.maxAttempts}${u.problem && state === 'now' ? ` (${u.problem})` : ''}: ` : '';
    if (state === 'done') return `${again}${bloxBytes(u.total)} sent`;
    return `${again}${bloxBytes(u.sent)} of ${bloxBytes(u.total)}${u.bytesPerSecond && !stalled.value ? ` · ${bloxBytes(u.bytesPerSecond)}/s` : ''}`;
  }
  if (id === 'process' && state === 'now') return 'A big place can take it a minute';
  return '';
}

const steps = computed(() => STEPS.map((s, i) => {
  const entered = props.job?.stages.filter(x => x.stage === s.id) ?? [];
  const state = props.phase === 'done' ? (entered.length || !props.job ? 'done' : 'skipped')
    : i < at.value ? 'done'
      : i > at.value ? 'todo'
        : props.phase === 'failed' ? 'failed' : props.phase === 'cancelled' ? 'stopped' : 'now';
  const spent = state === 'now' ? props.stageMs : entered.reduce((sum, x) => sum + x.ms, 0);
  return {
    id: s.id,
    label: s.label,
    state,
    icon: state === 'done' ? 'check' : state === 'failed' ? 'x' : state === 'now' ? 'refresh' : state === 'stopped' ? 'pause' : 'dot',
    fact: fact(s.id, state),
    time: state === 'todo' || state === 'skipped' || !props.job ? '' : spent < 1000 ? '<1 s' : bloxClock(spent),
  };
}));
</script>
