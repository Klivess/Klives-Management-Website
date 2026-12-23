<template>
  <section v-if="report" class="dmx-card" aria-label="Start-up times">
    <header class="dmx-card__head">
      <span class="dmx-card__title"><DemiurgeIcon name="clock" />Start-up times</span>
      <span class="dmx-grow"></span>
      <div class="dmx-seg" role="group" aria-label="Period">
        <button v-for="d in periods" :key="d.days" type="button" class="dmx-seg__opt" :aria-pressed="days === d.days" @click="days = d.days; load()">{{ d.label }}</button>
      </div>
    </header>
    <div v-if="!rows.length" class="dmx-empty"><DemiurgeIcon name="clock" /><b>Nothing timed in this period</b>Every computer, browser and agent start is timed from now on, and so is every reply.</div>
    <ul v-else class="st-rows">
      <li v-for="r in rows" :key="r.kind + r.case" class="st-row">
        <div class="st-row__head">
          <b>{{ r.label }}</b>
          <span v-if="r.count" class="dmx-num st-row__time">{{ seconds(r.medianMs) }}</span>
          <span class="dmx-dim dmx-num">
            <template v-if="r.count">usually · 1 in 20 takes {{ seconds(r.p95Ms) }} or more · {{ r.count }} timed</template><template v-if="r.failed">{{ r.count ? ' · ' : '' }}{{ r.failed }} did not finish</template>
          </span>
        </div>
        <template v-if="r.stages.length">
          <div class="st-bar" role="img" :aria-label="`${r.label}: ${r.stages.map(s => `${s.name} ${seconds(s.meanMs)}`).join(', ')}`">
            <i v-for="(s, i) in r.stages" :key="s.name" :style="{ flexGrow: s.meanMs, opacity: shade(i) }" :title="`${s.name}: ${seconds(s.meanMs)} on average`"></i>
          </div>
          <div class="st-stages dmx-num">
            <span v-for="(s, i) in r.stages" :key="s.name"><i :style="{ opacity: shade(i) }"></i>{{ s.name }} {{ seconds(s.meanMs) }}</span>
          </div>
        </template>
      </li>
    </ul>
    <details v-if="recent.length" class="st-recent">
      <summary>Latest {{ recent.length }}</summary>
      <ol>
        <li v-for="(t, i) in recent" :key="i">
          <span class="dmx-num st-row__time" :data-failed="!t.ok || undefined">{{ seconds(t.totalMs) }}</span>
          <span>{{ label(t.kind, t.case) }}<template v-if="who(t)"> · {{ who(t) }}</template><template v-if="!t.ok"> · did not finish{{ t.error ? `: ${t.error}` : '' }}</template></span>
          <span class="dmx-dim dmx-num">{{ ageShort(t.startedAt, now) }} ago</span>
        </li>
      </ol>
    </details>
    <footer class="dmx-card__foot"><span>Bars show the average time per stage.</span></footer>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import { dmGet } from '~/composables/useDemiurgeUi';
import { useDmxPoll } from '~/composables/useDemiurgeConsole';
import { ageShort } from '~/scripts/demiurgeConsole';

interface Stage { name: string; meanMs: number; medianMs: number; p95Ms: number }
interface Summary { kind: string; case: string; count: number; failed: number; medianMs: number; p95Ms: number; maxMs: number; stages: Stage[] }
interface Timing { kind: string; case: string; stewardName?: string | null; agentID?: string | null; agentName?: string | null; startedAt: string; totalMs: number; ok: boolean; error?: string }

const periods = [{ days: 1, label: 'Day' }, { days: 7, label: 'Week' }, { days: 30, label: 'Month' }];
const days = ref(7);
const now = ref(Date.now());
// Stays null on a server that does not time starts yet, and the panel stays away.
const report = ref<{ summary: Summary[]; recent: Timing[] } | null>(null);

const labels: Record<string, string> = {
  'computer-start/created': 'New computer',
  'computer-start/woken': 'Sleeping computer woken',
  'computer-start/created, screen not needed': 'New computer, for a command or page tool',
  'computer-start/woken, screen not needed': 'Sleeping computer woken, for a command or page tool',
  'computer-start/docker was down': 'Computer, after starting Docker',
  'computer-start/already running': 'Computer already running, checked',
  'computer-start/not started': 'Computer that did not start',
  'browser-start/opened': 'Browser opened',
  'agent-start/Commander, for Klives': 'Commander started, for you',
  'agent-start/Commander, by itself': 'Commander started, by itself',
  'agent-start/worker': 'Worker started',
  'agent-start/worker, urgent': 'Worker started, urgent',
  'reply/instant reply': 'Instant reply to you',
  "reply/Commander's own answer": "Commander's own answer to you",
};
const order = Object.keys(labels);
const label = (kind: string, c: string) => labels[`${kind}/${c}`] ?? c;
const rank = (s: Summary) => { const i = order.indexOf(`${s.kind}/${s.case}`); return i < 0 ? order.length : i; };
const rows = computed(() => (report.value?.summary ?? [])
  .map(s => ({ ...s, label: label(s.kind, s.case), stages: s.stages.filter(x => x.meanMs >= 50) }))
  .sort((a, b) => rank(a) - rank(b)));
const recent = computed(() => (report.value?.recent ?? []).slice(0, 20));

const shade = (i: number) => Math.max(0.2, 1 - i * 0.2);
const seconds = (ms: number) => ms >= 120_000 ? `${Math.round(ms / 60_000)} min` : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
function who(t: Timing) {
  const agent = t.agentName || (t.agentID ? 'a former worker' : '');
  return [t.stewardName, agent].filter(Boolean).join(' · ');
}

async function load() {
  const asked = days.value;
  const got = await dmGet<{ summary: Summary[]; recent: Timing[] }>(`/demiurge/timings?days=${asked}`);
  if (got && Array.isArray(got.summary) && asked === days.value) report.value = got;
  now.value = Date.now();
}
useDmxPoll(load, 30_000);
</script>

<style scoped>
.st-rows { list-style: none; margin: 0; padding: 4px 16px 12px; }
.st-row { padding: 12px 0; }
.st-row + .st-row { border-top: 1px solid var(--dmx-line); }
.st-row__head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; font-size: 13px; }
.st-row__time { font-weight: 650; }
.st-row__time[data-failed] { color: var(--dmx-fault); }
.st-bar { display: flex; gap: 2px; height: 8px; margin: 8px 0 6px; border-radius: 4px; overflow: hidden; }
.st-bar i { flex: 1 1 0; min-width: 2px; background: var(--dmx-accent); }
.st-stages { display: flex; flex-wrap: wrap; gap: 2px 14px; font-size: 12px; color: var(--dmx-ink-2); }
.st-stages span { display: inline-flex; align-items: center; gap: 6px; }
.st-stages i { width: 8px; height: 8px; border-radius: 2px; background: var(--dmx-accent); }
.st-recent { padding: 0 16px 12px; font-size: 12.5px; }
.st-recent summary { cursor: pointer; color: var(--dmx-ink-2); }
.st-recent ol { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 6px; }
.st-recent li { display: grid; grid-template-columns: 56px minmax(0, 1fr) auto; gap: 10px; }
</style>
