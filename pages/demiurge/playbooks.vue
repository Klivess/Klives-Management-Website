<template>
  <DemiurgeShell @contextmenu="openPageMenu($event, 'Playbooks', pageMenu)">
    <section class="dmx-verdict" aria-label="Playbooks summary">
      <div class="dmx-verdict__text">
        <h1 class="dmx-verdict__headline">Playbooks</h1>
        <p class="dmx-verdict__sub">The way through each website that worked, shared by every agent.</p>
      </div>
      <div class="dmx-verdict__actions">
        <button class="dmx-btn dmx-btn--primary" aria-keyshortcuts="N" @click="edit(null)"><DemiurgeIcon name="plus" />New playbook</button>
      </div>
    </section>

    <div v-if="error" class="dmx-banner" data-tone="fault" role="alert">
      <DemiurgeIcon name="alert" /><div class="dmx-banner__body"><b>Playbooks could not load</b>{{ error }}</div>
      <div class="dmx-banner__actions"><button class="dmx-btn dmx-btn--sm" @click="load">Retry</button></div>
    </div>

    <DemiurgeFigures v-if="playbooks.length" :items="figures" label="Playbooks in short" />

    <section aria-label="Playbooks">
      <div class="dmx-board__tools">
        <div class="dmx-seg" role="group" aria-label="Verification">
          <button type="button" class="dmx-seg__opt" :aria-pressed="verifiedOnly === false" @click="verifiedOnly = false">All <span class="dmx-seg__count">{{ playbooks.length }}</span></button>
          <button type="button" class="dmx-seg__opt" :aria-pressed="verifiedOnly === true" @click="verifiedOnly = true">Verified <span class="dmx-seg__count">{{ verifiedCount }}</span></button>
        </div>
        <span class="dmx-grow"></span>
        <label class="dmx-find dmpbs__find"><DemiurgeIcon name="search" /><input ref="searchInput" v-model="query" type="search" placeholder="Find a site or a step…" aria-label="Search playbooks" /><span class="dmx-kbd">/</span></label>
      </div>

      <div v-if="loading" class="dmpbs"><div v-for="n in 6" :key="n" class="dmx-skel dmpbs__skel"></div></div>
      <div v-else-if="!playbooks.length" class="dmx-empty"><DemiurgeIcon name="book" /><b>No playbooks yet</b>The first time an agent gets through a website it saves the way here. You can write one too.</div>
      <div v-else-if="!visible.length" class="dmx-empty"><DemiurgeIcon name="search" /><b>No playbook matches</b></div>
      <div v-else class="dmpbs">
        <button v-for="p in visible" :key="p.domain" class="dmpb pb-item" type="button" :data-check="check(p)" @click="show(p)" @contextmenu="openMenu($event, p.domain, menuFor(p))">
          <DemiurgeFace :name="p.domain.replace(/^www\./, '')" :size="44" />
          <span class="dmpb__text">
            <span class="dmpb__top"><b>{{ p.domain }}</b><span class="dmpb__check"><span class="dmap-dot"></span>{{ checkWords(p) }}</span></span>
            <span class="dmpb__summary">{{ p.summary || 'No summary yet.' }}</span>
            <span v-if="p.steps.length" class="dmpb__path" role="img" :aria-label="countText(p.steps.length, 'step')"><i v-for="(step, i) in p.steps.slice(0, 24)" :key="i" :title="`${i + 1}. ${step}`"></i></span>
            <span class="dmpb__foot">
              <span>{{ countText(p.steps.length, 'step') }}</span>
              <span v-if="p.pitfalls.length">{{ countText(p.pitfalls.length, 'thing') }} to avoid</span>
              <span class="dmpb__by">{{ writtenBy(p) }}</span>
            </span>
          </span>
        </button>
      </div>
    </section>

    <Teleport to="body">
      <template v-if="drawerOpen">
        <div class="dmx-layer dmx-scrim" @click="drawerOpen = false"></div>
        <aside ref="sheet" class="dmx-layer dmx-sheet" role="dialog" aria-modal="true" tabindex="-1" :aria-label="current ? `${current.domain} playbook` : 'New playbook'" @keydown.esc="drawerOpen = false">
          <header class="dmx-sheet__head">
            <DemiurgeFace v-if="current" :name="current.domain.replace(/^www\./, '')" :size="40" />
            <div class="dmx-sheet__titles">
              <h2 class="dmx-sheet__title">{{ current ? current.domain : 'New playbook' }}</h2>
              <p class="dmx-sheet__sub">{{ current ? `${checkWords(current)}, written ${writtenBy(current)}` : 'Every agent can use it as soon as you save it.' }}</p>
            </div>
            <button class="dmx-iconbtn" aria-label="Close" @click="drawerOpen = false"><DemiurgeIcon name="x" /></button>
          </header>

          <div v-if="current && !editing" class="dmx-sheet__body dmpbv" :data-check="check(current)">
            <p v-if="current.summary" class="dmpbv__summary">{{ current.summary }}</p>
            <section v-if="current.steps.length" aria-label="What worked">
              <h3>What worked</h3>
              <ol class="dmpbv__path"><li v-for="(step, i) in current.steps" :key="i"><span class="dmpbv__dot"></span>{{ step }}</li></ol>
            </section>
            <section v-if="current.pitfalls.length" aria-label="To avoid">
              <h3>To avoid</h3>
              <ul class="dmpbv__avoid"><li v-for="(x, i) in current.pitfalls" :key="i"><DemiurgeIcon name="x" />{{ x }}</li></ul>
            </section>
            <section v-if="current.urls?.length" aria-label="Pages">
              <h3>Pages</h3>
              <ul class="dmpbv__urls"><li v-for="u in current.urls" :key="u.url"><a v-if="/^https?:/i.test(u.url)" :href="u.url" target="_blank" rel="noopener noreferrer">{{ u.label || 'Link' }}<DemiurgeIcon name="external" /></a><span v-else>{{ u.label }} {{ u.url }}</span></li></ul>
            </section>
            <p v-if="formError" class="dmx-note" data-tone="fault" role="alert">{{ formError }}</p>
          </div>
          <form v-else class="dmx-sheet__body dmx-pb-form" @submit.prevent="save" @keydown.ctrl.enter.prevent="save">
            <div class="dmx-field">
              <label for="pb-domain">Site</label>
              <input id="pb-domain" ref="domainInput" v-model="form.domain" class="dmx-input" placeholder="example.com" :readonly="!!current" required />
              <span class="dmx-hint">Also covers its subdomains, unless they have their own.</span>
            </div>
            <div class="dmx-field">
              <label for="pb-summary">Summary</label>
              <textarea id="pb-summary" v-model="form.summary" class="dmx-textarea" rows="3" placeholder="What this site is for, in a sentence." style="min-height: 70px"></textarea>
            </div>
            <div class="dmx-field">
              <label for="pb-steps">What worked — one step per line</label>
              <textarea id="pb-steps" v-model="form.steps" class="dmx-textarea" rows="7"></textarea>
            </div>
            <div class="dmx-field">
              <label for="pb-pitfalls">Pitfalls — one per line</label>
              <textarea id="pb-pitfalls" v-model="form.pitfalls" class="dmx-textarea" rows="4" style="min-height: 76px"></textarea>
            </div>
            <div class="dmx-field">
              <label for="pb-urls">Key URLs — one per line, as "label | https://…"</label>
              <textarea id="pb-urls" v-model="form.urls" class="dmx-textarea" rows="4" style="min-height: 76px"></textarea>
            </div>
            <label class="dmx-check"><input v-model="form.verified" type="checkbox" /> I just confirmed this works</label>
            <p v-if="formError" class="dmx-note" data-tone="fault" role="alert">{{ formError }}</p>
          </form>

          <footer class="dmx-sheet__foot">
            <button v-if="current" class="dmx-btn dmx-btn--ghost dmpbv__delete" :disabled="saving" @click="confirmDelete = true"><DemiurgeIcon name="trash" />Delete</button>
            <template v-if="editing">
              <button class="dmx-btn dmx-btn--ghost" @click="current ? editing = false : drawerOpen = false">Cancel</button>
              <button class="dmx-btn dmx-btn--primary" title="Ctrl + Enter" :disabled="saving || !form.domain.trim()" @click="save">{{ saving ? 'Saving…' : 'Save playbook' }}</button>
            </template>
            <template v-else-if="current">
              <button class="dmx-btn" :disabled="saving" title="You have just seen it work" @click="confirmWorks(current)"><DemiurgeIcon name="check" />Mark as working</button>
              <button class="dmx-btn dmx-btn--primary" @click="edit(current)"><DemiurgeIcon name="edit" />Edit</button>
            </template>
          </footer>
        </aside>
      </template>
    </Teleport>

    <DemiurgeDialog :open="confirmDelete" :title="`Delete the ${current?.domain} playbook?`" subtitle="Every agent stops seeing it. One writes a new one the next time it gets through that site." @close="confirmDelete = false">
      <template #foot>
        <button class="dmx-btn dmx-btn--ghost" @click="confirmDelete = false">Keep it</button>
        <button class="dmx-btn dmx-btn--danger" :disabled="saving" @click="remove"><DemiurgeIcon name="trash" />Delete for every Steward</button>
      </template>
    </DemiurgeDialog>
  </DemiurgeShell>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import DemiurgeShell from '~/components/Demiurge/Shell.vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgeDialog from '~/components/Demiurge/Dialog.vue';
import DemiurgeFace from '~/components/Demiurge/Face.vue';
import DemiurgeFigures from '~/components/Demiurge/Figures.vue';
import { dmGet, dmPost } from '~/composables/useDemiurgeUi';
import { useDmxToasts } from '~/composables/useDemiurgeConsole';
import { useDmxMenu, type DmxMenuItem } from '~/composables/useDemiurgeMenu';
import { ageWords, countText, isOld } from '~/scripts/demiurgeConsole';
import type { DmFigure } from '~/scripts/demiurgeMap';

definePageMeta({ layout: 'navbar' });
useHead({ title: 'Playbooks · Demiurge' });

interface Playbook {
  domain: string; summary: string; steps: string[]; pitfalls: string[];
  urls: { label: string; url: string }[]; updatedBy: string; updatedAt: string; verifiedAt: string | null; revisions: number;
}

const { toast } = useDmxToasts();
const { openMenu, openPageMenu, copyText } = useDmxMenu();
const playbooks = ref<Playbook[]>([]);
const loading = ref(true);
const error = ref('');
const query = ref('');
const verifiedOnly = ref(false);
const drawerOpen = ref(false);
const confirmDelete = ref(false);
/** The playbook in the sheet; none while a new one is written. */
const current = ref<Playbook | null>(null);
const editing = ref(false);
const stewardNames = ref<Record<string, string>>({});
const saving = ref(false);
const formError = ref('');
const now = ref(Date.now());
const searchInput = ref<HTMLInputElement | null>(null);
const domainInput = ref<HTMLInputElement | null>(null);
const sheet = ref<HTMLElement | null>(null);
const form = reactive({ domain: '', summary: '', steps: '', pitfalls: '', urls: '', verified: false });

const verifiedCount = computed(() => playbooks.value.filter(p => !!p.verifiedAt).length);
const stale = computed(() => playbooks.value.filter(p => check(p) === 'old').length);
const figures = computed<DmFigure[]>(() => {
  const n = playbooks.value.length, steps = playbooks.value.reduce((sum, p) => sum + p.steps.length, 0), avoid = playbooks.value.reduce((sum, p) => sum + p.pitfalls.length, 0);
  return [
    { label: 'Sites', value: String(n), sub: `${steps} steps in all` },
    { label: 'Verified', value: String(verifiedCount.value), share: n ? 100 * verifiedCount.value / n : 0, sub: 'seen to work' },
    { label: 'Not checked lately', value: String(stale.value), sub: 'over 30 days' },
    { label: 'Things to avoid', value: String(avoid), sub: 'learned the hard way' },
  ];
});

/** Whether the way through is known to work: seen lately, seen long ago, or never confirmed. */
function check(p: Playbook): 'now' | 'old' | 'none' { return !p.verifiedAt ? 'none' : isOld(p.verifiedAt, now.value, 24 * 30) ? 'old' : 'now'; }
function checkWords(p: Playbook) { return p.verifiedAt ? `Verified ${ageWords(p.verifiedAt, now.value)} ago` : 'Unverified'; }
/** "by Etsy storefront, 3 hours ago". An agent signs with its Steward's id, which nobody should have to read. */
function writtenBy(p: Playbook) {
  const steward = /^(?:steward|project):([^/]+)/i.exec(p.updatedBy || '');
  const who = steward ? stewardNames.value[steward[1]] ?? 'a Steward' : /^klives$/i.test(p.updatedBy || '') ? 'you' : p.updatedBy || 'an agent';
  return `by ${who}, ${ageWords(p.updatedAt, now.value)} ago`;
}

const visible = computed(() => {
  const q = query.value.trim().toLowerCase();
  return playbooks.value
    .filter(p => !verifiedOnly.value || !!p.verifiedAt)
    .filter(p => !q || [p.domain, p.summary, ...p.steps, ...p.pitfalls].some(x => (x || '').toLowerCase().includes(q)))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.domain.localeCompare(b.domain));
});

async function load() {
  const list = await dmGet<Playbook[]>('/demiurge/playbooks');
  if (Array.isArray(list)) { playbooks.value = list; error.value = ''; }
  else if (!playbooks.value.length) error.value = 'The Demiurge API did not return the playbook list.';
  loading.value = false;
  now.value = Date.now();
}
async function loadStewardNames() {
  const list = await dmGet<{ stewardID: string; name: string }[]>('/demiurge/list');
  if (Array.isArray(list)) stewardNames.value = Object.fromEntries(list.map(p => [p.stewardID, p.name]));
}

async function show(p: Playbook) {
  current.value = p;
  editing.value = false;
  formError.value = '';
  drawerOpen.value = true;
  await nextTick();
  sheet.value?.focus({ preventScroll: true });
}

async function edit(p: Playbook | null) {
  current.value = p;
  editing.value = true;
  formError.value = '';
  form.domain = p?.domain ?? '';
  form.summary = p?.summary ?? '';
  form.steps = (p?.steps ?? []).join('\n');
  form.pitfalls = (p?.pitfalls ?? []).join('\n');
  form.urls = (p?.urls ?? []).map(u => `${u.label} | ${u.url}`).join('\n');
  form.verified = false;
  drawerOpen.value = true;
  await nextTick();
  if (p) sheet.value?.focus({ preventScroll: true }); else domainInput.value?.focus();
}

function menuFor(p: Playbook): DmxMenuItem[] {
  return [
    { label: 'Open', icon: 'book', run: () => show(p) },
    { label: 'Edit', icon: 'edit', run: () => edit(p) },
    { label: 'Mark as working', icon: 'check', run: () => confirmWorks(p) },
    { label: `Go to ${p.domain}`, icon: 'external', gap: true, run: () => window.open(`https://${p.domain}`, '_blank', 'noopener,noreferrer') },
    { label: 'Copy the steps', icon: 'copy', disabled: !p.steps.length, run: () => copyText(p.steps.map((x, i) => `${i + 1}. ${x}`).join('\n')) },
    { label: 'Delete…', icon: 'trash', gap: true, tone: 'stop', run: () => { current.value = p; confirmDelete.value = true; } },
  ];
}
const pageMenu = computed<DmxMenuItem[]>(() => [
  { label: 'New playbook', icon: 'plus', run: () => edit(null) },
  { label: 'Refresh', icon: 'refresh', run: load },
  { label: verifiedOnly.value ? 'Show all' : 'Show only verified', icon: 'check', gap: true, run: () => { verifiedOnly.value = !verifiedOnly.value; } },
]);

const lines = (text: string) => text.split('\n').map(x => x.trim()).filter(Boolean);

async function save() {
  if (saving.value || !form.domain.trim()) return;
  saving.value = true;
  formError.value = '';
  try {
    const urls = lines(form.urls).map(line => {
      const [label, ...rest] = line.split('|');
      const url = (rest.length ? rest.join('|') : label).trim();
      return { label: rest.length ? label.trim() : 'link', url };
    });
    await dmPost('/demiurge/playbooks/save', {
      domain: form.domain.trim(), summary: form.summary.trim(), steps: lines(form.steps),
      pitfalls: lines(form.pitfalls), urls, verified: form.verified,
    });
    drawerOpen.value = false;
    toast(`Saved the ${form.domain.trim()} playbook for every Steward.`, 'work');
    await load();
  } catch (e: any) { formError.value = e?.message || 'Save failed.'; }
  finally { saving.value = false; }
}

/** Confirms it without touching what it says: the server keeps every field that is not sent. */
async function confirmWorks(p: Playbook) {
  if (saving.value) return;
  saving.value = true;
  try {
    await dmPost('/demiurge/playbooks/save', { domain: p.domain, verified: true });
    drawerOpen.value = false;
    toast(`Marked ${p.domain} as working.`, 'work');
    await load();
  } catch (e: any) { toast(e?.message || 'Save failed.', 'fault', 6000); }
  finally { saving.value = false; }
}

async function remove() {
  if (!current.value) return;
  const domain = current.value.domain;
  saving.value = true;
  try {
    await dmPost('/demiurge/playbooks/delete', { domain });
    confirmDelete.value = false;
    drawerOpen.value = false;
    toast(`Deleted the ${domain} playbook.`, 'work');
    await load();
  } catch (e: any) { confirmDelete.value = false; toast(e?.message || 'Delete failed.', 'fault', 6000); }
  finally { saving.value = false; }
}

function onKey(e: KeyboardEvent) {
  const target = e.target as HTMLElement | null;
  if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
  if (e.ctrlKey || e.metaKey || e.altKey || drawerOpen.value || confirmDelete.value) return;
  if (document.querySelector('.dmx-layer.dmx-palette')) return;
  if (e.key === '/') { e.preventDefault(); searchInput.value?.focus(); }
  else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); edit(null); }
}
onMounted(() => { load(); loadStewardNames(); window.addEventListener('keydown', onKey); });
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>
