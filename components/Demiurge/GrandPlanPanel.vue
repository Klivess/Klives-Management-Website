<template>
  <div class="dplan">
    <div v-if="!versions.length" class="dmx-empty">
      <DemiurgeIcon name="target" />
      <b>No Grand Plan yet</b>
      <span>The Commander is still researching and drafting. The plan appears here as soon as it is written.</span>
    </div>

    <template v-else>
      <div class="dplan__bar">
        <div v-if="versions.length > 1" class="dmx-seg dplan__versions" role="group" aria-label="Grand Plan versions">
          <button v-for="v in versions" :key="v.version" type="button" class="dmx-seg__opt" :aria-pressed="shownVersion === v.version"
            :title="versionWords(v)" @click="shownVersion = v.version">Version {{ v.version }}</button>
        </div>
        <span v-if="shown" class="dplan__state" :data-tone="shown.status === 'PendingApproval' ? 'need' : undefined">{{ versionWords(shown) }}</span>
      </div>

      <template v-if="shown">
        <p v-if="content?.mission" class="dstory__sum dplan__mission">{{ content.mission }}</p>
        <p v-if="shown.changeNote" class="dplan__note"><b>What changed</b> {{ shown.changeNote }}</p>
        <p v-if="shown.klivesComment" class="dplan__note"><b>You said</b> {{ shown.klivesComment }}</p>

        <!-- Structured plan -->
        <template v-if="content">
          <section v-if="milestones.length" class="dplan__road" aria-label="Milestones">
            <div ref="road" class="dstory__road" role="group" aria-label="Milestones">
              <div class="dstory__track" :style="{ '--n': milestones.length, '--reach': reach }">
                <button v-for="(m, i) in milestones" :key="m.id ?? i" type="button" class="dstone" :data-status="stoneStatus(m)" :aria-pressed="i === selected" :title="m.title"
                  @click="picked = i" @contextmenu="stoneMenu($event, m, i)">
                  <span class="dstone__title">{{ m.title }}</span>
                  <span class="dstone__dot"></span>
                  <span class="dstone__date">{{ underStone(m) }}</span>
                </button>
              </div>
            </div>

            <div v-if="stone" class="dplan__stone" :data-status="stoneStatus(stone)" aria-live="polite">
              <DemiurgePicture v-if="proofPicture(stone)" class="dplan__pic" :steward-id="stewardId" :artifact-id="proofPicture(stone)" :alt="stone.title" />
              <div class="dplan__about">
                <span>{{ STONE_LABEL[stoneStatus(stone)] }}{{ stoneStatus(stone) === 'Done' && shortDate(stone.updatedAt, now) ? `, ${shortDate(stone.updatedAt, now)}` : '' }}</span>
                <h3>{{ stone.title }}</h3>
                <p v-if="stone.detail">{{ stone.detail }}</p>
                <p v-if="stone.blockReason" class="dplan__block">{{ stone.blockReason }}</p>
              </div>
              <dl v-if="facts.length"><div v-for="f in facts" :key="f.label"><dt>{{ f.label }}</dt><dd>{{ f.value }}</dd></div></dl>
            </div>
          </section>

          <p v-if="milestones.length || criteria.length" class="dplan__count">
            <template v-if="milestones.length"><b class="dmx-num">{{ doneCount }}</b> of {{ milestones.length }} milestones reached</template><template v-if="milestones.length && criteria.length">, </template><template v-if="criteria.length"><b class="dmx-num">{{ metCount }}</b> of {{ criteria.length }} success criteria met</template><span class="dmx-num">{{ progressPct }}% of the plan</span>
          </p>

          <div class="dplan__cols">
            <section v-if="criteria.length" aria-label="Success criteria">
              <h3>What counts as success</h3>
              <ul class="dplan__ticks">
                <li v-for="c in criteria" :key="c.id" :data-met="c.met || undefined" @contextmenu="textMenu($event, c.text, [])">
                  <DemiurgeIcon :name="c.met ? 'check' : 'dot'" /><span>{{ c.text }}<span class="dplan__sr">{{ c.met ? ' (met)' : ' (not yet)' }}</span></span>
                </li>
              </ul>
            </section>

            <section v-if="risks.length" aria-label="Risks">
              <h3>What could go wrong</h3>
              <ul class="dplan__risks">
                <li v-for="r in risks" :key="r.id" :data-settled="settled(r) || undefined" @contextmenu="textMenu($event, r.description, [r.mitigation])">
                  <span class="dlevel" role="img" :data-level="riskLevel(r.severity)" :aria-label="RISK_WORDS[riskLevel(r.severity)]" :title="RISK_WORDS[riskLevel(r.severity)]"><i></i><i></i><i></i></span>
                  <div><span>{{ r.description }}</span><small v-if="r.mitigation || settled(r)">{{ [settled(r), r.mitigation].filter(Boolean).join('. ') }}</small></div>
                </li>
              </ul>
            </section>

            <section v-if="workstreams.length" aria-label="Workstreams">
              <h3>Strands of work</h3>
              <ul class="dplan__strands">
                <li v-for="w in workstreams" :key="w.id" @contextmenu="textMenu($event, w.name, [w.description])"><b>{{ w.name }}</b><small v-if="w.description">{{ w.description }}</small></li>
              </ul>
            </section>
          </div>

          <section v-if="content.budgetPlan" class="dplan__money" aria-label="Budget plan">
            <h3>How the budget is spent</h3>
            <div class="dm-prose dplan__prose" v-html="renderMarkdown(content.budgetPlan)"></div>
          </section>
        </template>

        <!-- Older versions were markdown only: rendered, not raw. -->
        <div v-else-if="shown.markdown" class="dm-prose dplan__prose" v-html="renderMarkdown(shown.markdown)"></div>
      </template>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgePicture from '~/components/Demiurge/Picture.vue';
import { useDmxMenu } from '~/composables/useDemiurgeMenu';
import { renderMarkdown } from '~/scripts/agentMarkdown';
import { currentStone, joinWords, shortDate } from '~/scripts/demiurgeMap';

const props = defineProps<{ stewardId: string; grandPlan: any }>();

const now = Date.now();
const versions = computed<any[]>(() => props.grandPlan?.versions ?? []);
const shownVersion = ref<number | null>(null);

// Default to the current approved version, else the newest.
watch(versions, (vs) => {
  if (shownVersion.value != null && vs.some(v => v.version === shownVersion.value)) return;
  const approved = props.grandPlan?.current?.version;
  shownVersion.value = approved ?? (vs[0]?.version ?? null);
}, { immediate: true });

const shown = computed(() => versions.value.find(v => v.version === shownVersion.value) ?? null);
const content = computed<any | null>(() => shown.value?.content ?? null);
const milestones = computed<any[]>(() => content.value?.milestones ?? []);
const criteria = computed<any[]>(() => content.value?.successCriteria ?? []);
const risks = computed<any[]>(() => content.value?.risks ?? []);
const workstreams = computed<any[]>(() => content.value?.workstreams ?? []);

// ── the road ──
const STONE_LABEL: Record<string, string> = { Done: 'Reached', InProgress: 'Being worked on now', Blocked: 'Blocked', Pending: 'Still to come' };
/** "in-progress", "InProgress" and "inprogress" all mean the same stone. */
function stoneStatus(m: any): 'Done' | 'InProgress' | 'Blocked' | 'Pending' {
  const s = (m?.status || '').toLowerCase().replace(/[^a-z]/g, '');
  return s === 'done' ? 'Done' : s === 'inprogress' ? 'InProgress' : s === 'blocked' ? 'Blocked' : 'Pending';
}
function underStone(m: any) {
  const s = stoneStatus(m);
  return s === 'Done' ? shortDate(m.updatedAt, now) || 'Reached' : s === 'Blocked' ? 'Blocked' : m.target || (s === 'InProgress' ? 'Now' : 'No date yet');
}
const picked = ref<number | null>(null);
const at = computed(() => currentStone(milestones.value.map(m => ({ status: stoneStatus(m) }))));
const selected = computed(() => picked.value != null && picked.value < milestones.value.length ? picked.value : at.value);
const stone = computed(() => milestones.value[selected.value] ?? null);
const reach = computed(() => {
  const n = milestones.value.length;
  return !n ? 0 : doneCount.value === n ? 1 : (at.value + 0.5) / n;
});
const facts = computed(() => {
  const m = stone.value;
  if (!m) return [];
  const before = (m.dependsOn ?? []).map((id: string) => milestones.value.find(x => x.id === id)?.title).filter(Boolean);
  return [
    { label: 'When', value: m.target },
    { label: 'Comes after', value: joinWords(before) },
    { label: 'Proof', value: m.evidence?.[m.evidence.length - 1]?.summary },
  ].filter(f => f.value) as { label: string; value: string }[];
});
const proofPicture = (m: any): string | null => [...(m?.evidence ?? [])].reverse().flatMap((e: any) => e.artifactIDs ?? [])[0] ?? null;

// A long road scrolls sideways inside itself; it opens at the milestone being worked on.
const road = ref<HTMLElement | null>(null);
watch(shownVersion, async () => {
  picked.value = null;
  await nextTick();
  const el = road.value;
  if (el && el.scrollWidth > el.clientWidth) el.scrollLeft = ((at.value + 0.5) / milestones.value.length) * el.scrollWidth - el.clientWidth / 2;
}, { immediate: true });

const doneCount = computed(() => milestones.value.filter(m => stoneStatus(m) === 'Done').length);
const metCount = computed(() => criteria.value.filter(c => c.met).length);
const progressPct = computed(() => {
  const total = milestones.value.length + criteria.value.length;
  return total ? Math.round(((doneCount.value + metCount.value) / total) * 100) : 0;
});

const RISK_WORDS = ['A risk', 'Low risk', 'Medium risk', 'High risk'];
function riskLevel(severity: string): number {
  const s = (severity || '').toLowerCase();
  return s === 'high' || s === 'critical' ? 3 : s === 'medium' ? 2 : s === 'low' ? 1 : 0;
}
const settled = (r: any) => ({ mitigated: 'Dealt with', accepted: 'Accepted' } as Record<string, string>)[(r.status || '').toLowerCase()] ?? '';

/** "In use since 14 Nov", "Waiting for your approval". */
function versionWords(v: any): string {
  const when = shortDate(v.resolvedAt || v.submittedAt, now), sent = shortDate(v.submittedAt, now);
  if (v.status === 'PendingApproval') return `Waiting for your approval${sent ? `, written ${sent}` : ''}`;
  if (v.status === 'Rejected') return `Turned down${when ? `, ${when}` : ''}`;
  if (v.status === 'Superseded') return `Replaced by a later version${sent ? `, written ${sent}` : ''}`;
  return `${v.version === props.grandPlan?.current?.version || versions.value.length === 1 ? 'In use' : 'Approved'}${when ? ` since ${when}` : ''}`;
}

// ── right-click menus ──
const { openMenu, copyText, pictureItems } = useDmxMenu();
const textMenu = (e: MouseEvent, title: string, more: (string | null | undefined)[]) =>
  openMenu(e, title, [{ label: 'Copy text', icon: 'copy', run: () => copyText([title, ...more].filter(Boolean).join('\n')) }]);
function stoneMenu(e: MouseEvent, m: any, index: number) {
  const picture = proofPicture(m);
  openMenu(e, m.title, [
    { label: 'Show details', icon: 'eye', run: () => { picked.value = index; } },
    ...(picture ? pictureItems(`/demiurge/artifacts/get?${new URLSearchParams({ stewardID: props.stewardId, artifactID: picture })}`, m.title) : []),
    { label: 'Copy text', icon: 'copy', gap: !picture, run: () => copyText([m.title, m.detail].filter(Boolean).join('\n')) },
  ]);
}
</script>
