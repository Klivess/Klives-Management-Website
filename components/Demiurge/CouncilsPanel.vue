<template>
  <div class="dopin">
    <ul class="dopin__list">
      <li v-for="c in councils" :key="c.councilID" class="dopin__item" :data-open="expandedId === c.councilID || undefined">
        <button class="dopin__head" type="button" :aria-expanded="expandedId === c.councilID" @click="toggle(c.councilID)" @contextmenu="councilMenu($event, c)">
          <span class="dopin__faces" :title="seatWords(c)"><DemiurgeFace v-for="r in (c.roles || []).slice(0, 5)" :key="r" :name="nice(r)" :size="30" /></span>
          <span class="dopin__main">
            <b>{{ c.topic }}</b>
            <span v-if="stateWords(c)" class="dopin__state" :data-tone="stateTone(c)">{{ stateWords(c) }}</span>
            <span v-else-if="expandedId !== c.councilID" class="dopin__line">{{ plainLine(c.verdictExcerpt) }}</span>
          </span>
          <span class="dopin__when"><span v-if="c.urgency && c.urgency.toLowerCase() !== 'routine'">{{ nice(c.urgency) }}</span>{{ shortDate(c.createdAt, now) }}</span>
          <DemiurgeIcon name="chevron-down" class="dopin__caret" />
        </button>

        <div v-if="expandedId === c.councilID" class="dopin__body">
          <p v-if="loadingDetail" class="dmx-dim"><DemiurgeIcon name="refresh" class="dmx-spin" /> Loading what was said…</p>
          <template v-else-if="detail">
            <div v-if="detail.error" class="dmx-banner" data-tone="fault" role="alert"><DemiurgeIcon name="alert" /><div class="dmx-banner__body">{{ detail.error }}</div></div>
            <section v-if="detail.verdictText" class="dopin__verdict" aria-label="The verdict"><p>{{ detail.verdictText }}</p></section>
            <!-- Each seat speaks twice: its own view first, then its answer to the others. -->
            <section v-if="seats.length" class="dopin__seats" aria-label="What each one said">
              <article v-for="s in seats" :key="s.role">
                <header><DemiurgeFace :name="nice(s.role)" :size="34" /><b>{{ nice(s.role) }}</b></header>
                <div class="dopin__said" :data-full="full.has(s.role) || undefined">
                  <p v-if="s.first">{{ s.first }}</p>
                  <template v-if="s.then"><h4>After hearing the others</h4><p>{{ s.then }}</p></template>
                </div>
                <button v-if="s.long" class="dmx-btn dmx-btn--ghost dmx-btn--xs" @click="toggleFull(s.role)">{{ full.has(s.role) ? 'Show less' : 'Read it all' }}</button>
              </article>
            </section>
            <p class="dopin__foot">{{ [c.purpose ? nice(c.purpose) : '', `${cost(c.totalCostUsd)} to ask`, fmtDate(c.createdAt)].filter(Boolean).join(' · ') }}</p>
          </template>
        </div>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import DemiurgeFace from '~/components/Demiurge/Face.vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import { dmxGet } from '~/composables/useDemiurgeConsole';
import { useDmxMenu } from '~/composables/useDemiurgeMenu';
import { dmUsd, type DmTone } from '~/scripts/demiurgeConsole';
import { shortDate } from '~/scripts/demiurgeMap';

const props = defineProps<{ stewardId: string; councils: any[] }>();

const now = Date.now();
const expandedId = ref<string | null>(null);
const detail = ref<any>(null);
const loadingDetail = ref(false);
const full = ref(new Set<string>());

const nice = (s: string) => { const t = (s || '').replace(/[-_]+/g, ' ').trim(); return t ? t[0].toUpperCase() + t.slice(1) : ''; };
const seatWords = (c: any) => [...(c.roles || []).map(nice), 'and a chair who decides'].join(', ');
/** The first line worth reading of a verdict, without its markdown. */
const plainLine = (text: string | null | undefined) => (text || '').split('\n').map(l => l.replace(/[#*_`>]+/g, '').trim()).find(l => l.length > 12) ?? '';

const seats = computed(() => {
  const by = new Map<string, { role: string; first: string; then: string; long: boolean }>();
  for (const st of detail.value?.statements ?? []) {
    const seat = by.get(st.role) ?? { role: st.role, first: '', then: '', long: false };
    if (st.round === 1) seat.first = st.text; else seat.then = [seat.then, st.text].filter(Boolean).join('\n\n');
    seat.long = seat.first.length + seat.then.length > 420;
    by.set(st.role, seat);
  }
  return [...by.values()];
});
function toggleFull(role: string) { const s = new Set(full.value); s.has(role) ? s.delete(role) : s.add(role); full.value = s; }

async function toggle(id: string) {
  if (expandedId.value === id) { expandedId.value = null; detail.value = null; return; }
  expandedId.value = id;
  detail.value = null;
  full.value = new Set();
  loadingDetail.value = true;
  const r = await dmxGet<any>(`/demiurge/councils/get?stewardID=${encodeURIComponent(props.stewardId)}&councilID=${encodeURIComponent(id)}`);
  if (expandedId.value !== id) return;
  loadingDetail.value = false;
  detail.value = r.ok ? r.body : { error: `What was said did not load (${r.status ? `HTTP ${r.status}` : 'network error'}).` };
}

// A finished one shows its verdict instead of a state.
function stateWords(c: any) {
  const s = (c.status || '').toLowerCase();
  return s === 'completed' ? '' : s === 'running' ? 'Talking it over now' : s === 'failed' ? 'Did not finish' : s === 'cancelled' ? 'Called off' : nice(c.status);
}
function stateTone(c: any): DmTone { const s = (c.status || '').toLowerCase(); return s === 'running' ? 'work' : s === 'failed' ? 'fault' : 'rest'; }
// These cost cents; two decimals would show most of them as $0.00.
function cost(v: number | null | undefined) { const n = Number(v) || 0; return n < 1 ? `$${n.toFixed(3)}` : dmUsd(n); }
function fmtDate(iso: string): string {
  return iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
}

const { openMenu, copyText } = useDmxMenu();
function councilMenu(e: MouseEvent, c: any) {
  const isOpen = expandedId.value === c.councilID;
  openMenu(e, c.topic, [
    { label: isOpen ? 'Close it' : 'Read what was said', icon: isOpen ? 'x' : 'eye', run: () => toggle(c.councilID) },
    { label: 'Copy the question and verdict', icon: 'copy', gap: true, run: () => copyText([c.topic, (isOpen && detail.value?.verdictText) || c.verdictExcerpt].filter(Boolean).join('\n\n')) },
  ]);
}
</script>
