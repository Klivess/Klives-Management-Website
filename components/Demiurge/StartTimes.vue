<template>
  <section v-if="report" class="st" aria-label="Start-up times">
    <header class="dmx-card__head">
      <h2 class="dmx-card__title">Start-up times</h2>
      <span class="dmx-grow"></span>
      <div class="dmx-seg" role="group" aria-label="Period">
        <button v-for="d in periods" :key="d.days" type="button" class="dmx-seg__opt" :aria-pressed="days === d.days" @click="days = d.days; load()">{{ d.label }}</button>
      </div>
    </header>
    <div v-if="!rows.length" class="dmx-empty"><DemiurgeIcon name="clock" /><b>Nothing timed yet</b>Every start is timed from now on.</div>
    <ul v-else class="st-rows">
      <li v-for="r in rows" :key="r.kind + r.case" class="st-row">
        <span class="st-row__name">{{ r.label }}</span>
        <span class="st-row__time dmx-num" :title="r.count ? `One in 20 takes ${seconds(r.p95Ms)} or more` : undefined">{{ r.count ? seconds(r.medianMs) : '' }}</span>
        <div class="st-row__pic">
          <div v-if="r.count" class="st-bar" role="img" :style="{ width: `${Math.max(1, 100 * r.medianMs / longest)}%` }" :aria-label="[r.label, r.stages.map(s => `${s.name} ${seconds(s.meanMs)}`).join(', ')].filter(Boolean).join(': ')">
            <i v-for="(s, i) in r.stages" :key="s.name" :style="{ flexGrow: s.meanMs, opacity: shade(i) }" :title="`${s.name}: ${seconds(s.meanMs)} on average`"></i>
            <i v-if="!r.stages.length" :style="{ flexGrow: 1, opacity: shade(0) }"></i>
          </div>
          <p class="st-stages dmx-num"><span v-for="(s, i) in r.stages" :key="s.name"><i :style="{ opacity: shade(i) }"></i>{{ s.name }} {{ seconds(s.meanMs) }}</span></p>
        </div>
        <span class="st-row__count dmx-num"><template v-if="r.count">{{ r.count }} timed</template><template v-if="r.failed">{{ r.count ? ' · ' : '' }}{{ r.failed }} did not finish</template></span>
      </li>
    </ul>
    <details v-if="recent.length" class="st-recent">
      <summary>Latest {{ recent.length }}</summary>
      <ol>
        <li v-for="(t, i) in recent" :key="i" :data-failed="!t.ok || undefined">
          <span class="dmx-num st-recent__time">{{ seconds(t.totalMs) }}</span>
          <span>{{ label(t.kind, t.case) }}<template v-if="who(t)"> · {{ who(t) }}</template><template v-if="!t.ok"> · did not finish{{ t.error ? `: ${t.error}` : '' }}</template></span>
          <span class="dmx-dim dmx-num">{{ ageShort(t.startedAt, now) }} ago</span>
        </li>
      </ol>
    </details>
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
  'computer-start/created, screen not needed': 'New computer, no screen needed',
  'computer-start/woken, screen not needed': 'Sleeping computer woken, no screen needed',
  'computer-start/docker was down': 'Computer, after its host was down',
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

const longest = computed(() => Math.max(1, ...rows.value.map(r => r.medianMs)));
const shade = (i: number) => Math.max(0.18, 0.8 - i * 0.2);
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
/* One bar per kind of start, each as long as it usually takes, in a lighter shade per stage. */
.st-rows { display: flex; flex-direction: column; }
.st-row { display: grid; grid-template-columns: minmax(150px, 250px) 58px minmax(0, 1fr) auto; gap: 4px 16px; align-items: baseline; padding: 9px 0; font-size: 14px; }
.st-row__name { color: var(--dmx-ink-2); }
.st-row__time { text-align: right; font-weight: 600; }
.st-row__pic { min-width: 0; }
.st-row__count { font-size: 12.5px; color: var(--dmx-ink-3); white-space: nowrap; }
.st-bar { display: flex; gap: 2px; height: 3px; margin: 0 0 7px; transform: translateY(-3px); }
.st-bar i { flex: 1 1 0; min-width: 2px; border-radius: 1.5px; background: #cdd1e2; }
.st-stages { display: flex; flex-wrap: wrap; gap: 2px 14px; font-size: 12.5px; color: var(--dmx-ink-3); }
.st-stages span { display: inline-flex; align-items: center; gap: 6px; }
.st-stages i { width: 5px; height: 5px; border-radius: 50%; background: #cdd1e2; }
.st-recent { margin-top: 10px; font-size: 13.5px; }
.st-recent summary { cursor: pointer; width: max-content; color: var(--dmx-ink-3); }
.st-recent summary:hover { color: var(--dmx-ink); }
.st-recent ol { display: grid; gap: 7px; margin-top: 12px; }
.st-recent li { display: grid; grid-template-columns: 58px minmax(0, 1fr) auto; gap: 16px; color: var(--dmx-ink-2); }
.st-recent__time { text-align: right; font-weight: 600; }
.st-recent li[data-failed] .st-recent__time { color: #f08a99; }
@media (max-width: 860px) {
  .st-row { grid-template-columns: minmax(0, 1fr) auto; }
  .st-row__pic { grid-column: 1 / -1; order: 3; padding-top: 6px; }
  .st-row__count { grid-column: 1 / -1; order: 4; }
}
</style>
