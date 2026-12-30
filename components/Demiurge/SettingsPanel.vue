<template>
  <div class="dmx-set">
    <p v-if="loading" class="dmx-dim"><DemiurgeIcon name="refresh" class="dmx-spin" /> Loading settings…</p>
    <template v-else>
      <div v-if="loadError" class="dmx-banner" data-tone="fault" role="alert">
        <div class="dmx-banner__body"><b>{{ owners.length ? 'Not every Steward could be read' : 'These settings could not be loaded' }}</b>{{ loadError }}{{ owners.length ? '' : ' Saving now would start from blank values.' }}</div>
        <div class="dmx-banner__actions"><button class="dmx-btn dmx-btn--sm" @click="load">Try again</button></div>
      </div>

      <p v-if="several && owners.length" class="dmx-dim dmx-set__many">What you change here is set for {{ people(owners.length) }}. Everything else stays as each one has it.</p>

      <div v-if="!several || owners.length" class="dmx-set__groups">
        <section v-for="g in groups" :key="g.title" :aria-label="g.title">
          <h3>{{ g.title }}</h3>
          <template v-for="s in g.switches" :key="s.key">
            <label class="dmx-toggle">
              <span class="dmx-toggle__copy"><b>{{ s.label }}</b><span>{{ s.help }}</span><span v-if="form[s.key] === null" class="dmx-set__differs" :title="whoHas(s.key)">On for {{ countOn(s.key) }} of {{ owners.length }}</span></span>
              <span class="dmx-switchbox"><input v-model="form[s.key]" type="checkbox" class="dmx-switchbox__input" :aria-label="s.label" :disabled="s.disabled" :indeterminate.prop="form[s.key] === null" /><span class="dmx-switch" :data-on="(form[s.key] && !s.disabled) || undefined" :data-differs="form[s.key] === null || undefined" aria-hidden="true"></span></span>
            </label>
            <div v-if="s.key === 'containersEnabled' && form.containersEnabled !== false && !system" class="dmx-toggle dmx-set__field">
              <span class="dmx-toggle__copy"><b>Browser sign-ins</b><span>Shared: one login serves every agent, and they take turns.</span></span>
              <select v-model="form.desktopAllocation" class="dmx-select" aria-label="Browser sign-ins">
                <option v-if="form.desktopAllocation === null" :value="null" disabled>Not the same</option>
                <option value="PerAgentContainers">A browser each</option>
                <option value="SharedDesktopWithInputLock">One shared browser</option>
              </select>
            </div>
          </template>
          <div v-if="g.contextLimit && contextLimitKnown" class="dmx-toggle dmx-set__field">
            <span class="dmx-toggle__copy"><b>Context limit</b><span>How long a conversation may get, in tokens, before the agent goes on in a fresh one.</span><span v-if="contextDiffers" class="dmx-set__differs">{{ contextDiffers }}</span><span v-if="contextCapped" data-testid="context-ceiling">{{ contextCapped }}</span></span>
            <input v-model.number="form.workSliceTokenBudget" type="number" :min="CONTEXT_MIN" :max="CONTEXT_MAX" step="1000" inputmode="numeric" class="dmx-input dmx-set__number" aria-label="Context limit" :placeholder="form.workSliceTokenBudget == null ? 'not the same' : undefined" :aria-invalid="!!contextProblem || undefined" />
          </div>
          <div v-if="g.image" class="dmx-toggle dmx-set__field">
            <span class="dmx-toggle__copy"><b>Desktop image</b><span>What each new computer starts from.</span></span>
            <input v-model="form.desktopImage" class="dmx-input dmx-mono dmx-set__image" aria-label="Desktop image" :placeholder="before.desktopImage === null ? 'not the same' : 'omnipotent/demiurge-desktop:latest'" />
          </div>
        </section>

        <section class="dmx-set__sites" aria-label="Websites">
          <h3>Websites</h3>
          <p v-if="ownSites" class="dmx-set__differs">{{ ownSites }}</p>
          <div class="dmx-field">
            <label for="dmx-set-blocked">Never use <span class="dmx-faint">· one per line, with everything under it</span></label>
            <textarea id="dmx-set-blocked" v-model="form.blockedDomainsText" class="dmx-textarea" rows="3" placeholder="facebook.com" aria-label="Blocked sites"></textarea>
          </div>
          <div class="dmx-field">
            <label for="dmx-set-ask">Ask me first <span class="dmx-faint">· a yes lasts 24 hours</span></label>
            <textarea id="dmx-set-ask" v-model="form.askFirstDomainsText" class="dmx-textarea" rows="3" placeholder="paypal.com" aria-label="Ask-first sites"></textarea>
          </div>
        </section>
      </div>

      <!-- Which router and model a Steward runs on is KliveLLM's routing, not a setting here. -->
      <section v-if="!several" class="dmx-set__models" aria-label="Models">
        <span class="dmx-toggle__copy"><b>Models</b><span>Every Steward runs on the router and model set for Demiurge in KliveLLM.</span></span>
        <NuxtLink to="/klivellm?tab=routing" class="dmx-btn dmx-btn--ghost dmx-btn--sm">Open KliveLLM routing<DemiurgeIcon name="arrow-right" /></NuxtLink>
      </section>

      <div v-if="dirty || saving || saveError || justSaved" class="dmx-set__actions">
        <button class="dmx-btn dmx-btn--primary dmx-btn--sm" :disabled="saving || !dirty || !!contextProblem" @click="save">{{ saveWords }}</button>
        <button v-if="dirty" class="dmx-btn dmx-btn--ghost dmx-btn--sm" :disabled="saving" @click="reset">Undo</button>
        <span v-if="contextProblem" class="dmx-note" data-tone="fault" role="alert">{{ contextProblem }}</span>
        <span v-if="saveError" class="dmx-note" data-tone="fault" role="alert">{{ saveError }}</span>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import { dmxGet, dmxPost, useDmxToasts } from '~/composables/useDemiurgeConsole';
import { changed, settingsPatch, settingValues, sharedValues, siteLines, SITE_LISTS, type SettingsOwner, type SettingValues } from '~/scripts/demiurgeSettings';

/** The settings of one Steward, of several at once, or the defaults of new ones (`system`). */
const props = defineProps<{ stewardId?: string; stewards?: { stewardID: string; name: string }[]; system?: boolean }>();
const several = computed(() => !!props.stewards);
const { toast } = useDmxToasts();
const people = (n: number) => n === 1 ? '1 Steward' : n === 2 ? 'both Stewards' : `all ${n} Stewards`;

const loading = ref(true);
const loadError = ref('');
const saving = ref(false);
const savedCount = ref(0);
/** Whose settings the form stands for: one, or each of those he selected that could be read. */
const owners = ref<SettingsOwner[]>([]);
const blank: SettingValues = {
  visionEnabled: true, containersEnabled: true, liveActivityStreaming: true, instantRepliesEnabled: true, momentumEnabled: true, planApprovalRequired: false,
  desktopImage: 'omnipotent/demiurge-desktop:latest', desktopAllocation: 'PerAgentContainers', blockedDomainsText: '', askFirstDomainsText: '',
  allowHostShell: true, allowWorkerHostShell: false, allowOutboundEmail: true, allowAccountCreation: true, workSliceTokenBudget: 1_000_000,
};
const form = reactive<SettingValues>({ ...blank });
const before = ref<SettingValues>({ ...blank });
const EDITABLE = Object.keys(blank).filter(k => !(props.system && k === 'desktopAllocation'));
const saveError = ref('');
const justSaved = ref(false);
let savedTimer: ReturnType<typeof setTimeout> | null = null;
/** A server from before the setting does not send it: there the first switch covers workers as well. */
const workerHostShellKnown = computed(() => owners.value.length > 0 && owners.value.every(o => typeof o.values.allowWorkerHostShell === 'boolean'));

// What the server accepts. The model's own size caps the limit further, and the server says where.
const CONTEXT_MIN = 16_000, CONTEXT_MAX = 2_000_000;
const tokens = (n: number) => n.toLocaleString('en-GB');
const contextLimitKnown = computed(() => owners.value.length > 0 && owners.value.every(o => typeof o.values.workSliceTokenBudget === 'number'));
const contextProblem = computed(() => {
  const n = form.workSliceTokenBudget;
  return !contextLimitKnown.value || !changed(n, before.value.workSliceTokenBudget) || (Number.isInteger(n) && n >= CONTEXT_MIN && n <= CONTEXT_MAX) ? ''
    : `The context limit has to be a whole number from ${tokens(CONTEXT_MIN)} to ${tokens(CONTEXT_MAX)}.`;
});
const contextDiffers = computed(() => {
  if (!contextLimitKnown.value || (form.workSliceTokenBudget !== null && form.workSliceTokenBudget !== '') || before.value.workSliceTokenBudget !== null) return '';
  const all = owners.value.map(o => o.values.workSliceTokenBudget as number);
  return `From ${tokens(Math.min(...all))} to ${tokens(Math.max(...all))} now.`;
});
const contextCapped = computed(() => {
  const limit = form.workSliceTokenBudget;
  const ceilings = owners.value.map(o => o.values.contextLimitCeiling).filter((n): n is number => typeof n === 'number');
  if (!ceilings.length || contextProblem.value || typeof limit !== 'number') return '';
  const least = Math.min(...ceilings);
  if (limit <= least) return '';
  if (!several.value) return `Its model takes no more than ${tokens(least)} now, so that is what counts.`;
  return ceilings.length === owners.value.length && Math.max(...ceilings) === least
    ? `Their models take no more than ${tokens(least)} now, so that is what counts.` : `Some of their models take less than that, the smallest ${tokens(least)}. There that is what counts.`;
});

const dirty = computed(() => EDITABLE.some(k => changed(form[k], before.value[k])));
const saveWords = computed(() => {
  if (saving.value) return several.value && owners.value.length > 1 ? `Saving, ${savedCount.value} of ${owners.value.length}…` : 'Saving…';
  if (!dirty.value) return 'Saved';
  return several.value ? `Save for ${people(owners.value.length)}` : 'Save changes';
});

// ── where the selected Stewards differ ──
const countOn = (key: string) => owners.value.filter(o => o.values[key]).length;
const namesOf = (list: SettingsOwner[]) => list.map(o => o.name).join(', ');
const whoHas = (key: string) => `On: ${namesOf(owners.value.filter(o => o.values[key]))}\nOff: ${namesOf(owners.value.filter(o => !o.values[key]))}`;
const ownSites = computed(() => {
  if (!several.value) return '';
  const more = owners.value.filter(o => Object.keys(SITE_LISTS).some(k => siteLines(o.values[k]).length > siteLines(before.value[k]).length)).length;
  return more ? `Shown are the sites ${owners.value.length === 2 ? 'both' : `all ${owners.value.length}`} have. ${more === 1 ? '1 has' : `${more} have`} more of their own, and those stay.` : '';
});

// ── the switches, in groups; the server's own names are the keys ──
interface Switch { key: string; label: string; help: string; disabled?: boolean }
interface Group { title: string; switches: Switch[]; image?: boolean; contextLimit?: boolean }
const groups = computed<Group[]>(() => [
  { title: 'How it works', contextLimit: true, switches: [
    { key: 'momentumEnabled', label: 'Keep working between wakes', help: 'It goes straight on while there is work to do.' },
    { key: 'instantRepliesEnabled', label: 'Instant chat replies', help: 'You get an answer in seconds, before it acts on it.' },
    { key: 'liveActivityStreaming', label: 'Live activity', help: 'See what it is writing as it writes.' },
    { key: 'planApprovalRequired', label: 'Approve plans first', help: 'It only prepares until you say yes to its plan.' },
  ] },
  { title: 'Its computers', image: true, switches: [
    { key: 'containersEnabled', label: 'Desktop computers', help: 'Real desktops with a mouse, a keyboard and a browser.' },
    { key: 'visionEnabled', label: 'Vision', help: 'Agents see the screen after each thing they do.' },
  ] },
  { title: 'What it may do', switches: [
    { key: 'allowOutboundEmail', label: 'Send email', help: 'Off: it writes drafts for you to send.' },
    { key: 'allowAccountCreation', label: 'Create new accounts', help: 'Off: it uses the accounts there are, or asks you.' },
    // On an older server this one switch covers the workers as well, so it says so.
    { key: 'allowHostShell', label: 'Host shell and scripts', help: workerHostShellKnown.value
      ? 'Commands on your server, for the Commander. Workers use their own computers.'
      : 'Commands on your server. Off: agents stay on their own computers.' },
    ...(workerHostShellKnown.value ? [{ key: 'allowWorkerHostShell', label: 'Host shell for workers too', help: 'Best left off: they read web pages and mail that could mislead them.', disabled: form.allowHostShell === false }] : []),
  ] },
]);

/** Shows what the server has. What he changed since `sent` went out is still his, and still to be saved. */
function show(sent?: SettingValues) {
  const later = sent ? EDITABLE.filter(k => changed(form[k], sent[k])).map(k => [k, form[k]] as const) : [];
  before.value = { ...blank, ...sharedValues(owners.value) };
  for (const k of EDITABLE) form[k] = before.value[k] === undefined ? blank[k] : before.value[k];
  for (const k of EDITABLE) before.value[k] = form[k];
  for (const [k, value] of later) form[k] = value;
}

/** Calls <paramref name="work"/> for each, a few at a time: the server reads and writes one file for each. */
async function each<T>(list: T[], work: (item: T) => Promise<void>) {
  const left = [...list];
  await Promise.all(Array.from({ length: Math.min(4, left.length) }, async () => { for (let next = left.shift(); next; next = left.shift()) await work(next); }));
}

async function read(stewardID: string, name: string): Promise<SettingsOwner | { problem: string }> {
  const res = await dmxGet<Record<string, any>>(props.system ? '/demiurge/system/settings' : `/demiurge/settings?stewardID=${encodeURIComponent(stewardID)}`);
  if (!res.ok || !res.body) return { problem: res.status ? `The server answered HTTP ${res.status}.` : 'The server did not answer.' };
  let allocation = res.body.desktopAllocation;
  if (!props.system && !allocation) allocation = (await dmxGet<any>(`/demiurge/get?stewardID=${encodeURIComponent(stewardID)}`)).body?.desktopAllocation; // an older server
  return { stewardID, name, values: settingValues(res.body, allocation) };
}

async function load() {
  loading.value = true;
  loadError.value = '';
  const wanted = props.stewards ?? [{ stewardID: props.stewardId ?? '', name: '' }];
  const got = new Map<string, SettingsOwner>(), missing: string[] = [];
  let problem = '';
  await each([...wanted], async w => {
    const one = await read(w.stewardID, w.name);
    if ('problem' in one) { problem = one.problem; missing.push(w.name); } else got.set(w.stewardID, one);
  });
  owners.value = wanted.map(w => got.get(w.stewardID)).filter((o): o is SettingsOwner => !!o);
  if (problem) loadError.value = several.value && got.size ? `Left out: ${missing.join(', ')}. ${problem}` : problem;
  show();
  loading.value = false;
}

function reset() { for (const k of EDITABLE) form[k] = before.value[k]; }

async function save() {
  if (saving.value) return;
  saving.value = true;
  savedCount.value = 0;
  justSaved.value = false;
  saveError.value = '';
  const wanted = { ...form }, was = before.value;
  const failed: string[] = [], unknown = new Set<string>();
  const fail = (owner: SettingsOwner, problem: string) => { failed.push(several.value ? `${owner.name}: ${problem}` : problem); };
  const sites = Object.keys(SITE_LISTS).some(k => changed(wanted[k], was[k]));
  await each(owners.value.length ? [...owners.value] : [{ stewardID: props.stewardId ?? '', name: '', values: { ...blank } }], async owner => {
    if (sites) { // a list goes out whole, so it is built on the one this Steward has now
      const now = await read(owner.stewardID, owner.name);
      if ('problem' in now) { fail(owner, now.problem); return; }
      owner.values = now.values;
    }
    const patch = settingsPatch(owner, wanted, was, EDITABLE);
    const r = await dmxPost<any>(props.system ? '/demiurge/system/settings/update' : '/demiurge/settings/update', props.system ? patch : { stewardID: owner.stewardID, ...patch });
    if (!r.ok) { fail(owner, r.error); return; }
    savedCount.value++;
    for (const key of r.body?.unknown ?? []) unknown.add(key);
    if (r.body?.settings) owner.values = settingValues(r.body.settings, r.body.desktopAllocation ?? owner.values.desktopAllocation);
  });
  saving.value = false;
  // Nothing is forgotten when one failed: saving again sends the same to all of them, which changes nothing where it is already so.
  if (failed.length) {
    saveError.value = several.value && owners.value.length > 1 ? `Saved for ${savedCount.value} of ${owners.value.length}. Not for ${failed.join(' ')}` : failed[0];
    if (closed) toast(`Settings not saved. ${saveError.value}`, 'fault', 15000);
    return;
  }
  if (closed) { toast(several.value ? `Settings saved for ${people(owners.value.length)}.` : 'Settings saved.', 'work'); return; }
  if (owners.value.length) show(wanted); else await load();
  justSaved.value = true;
  if (savedTimer) clearTimeout(savedTimer);
  savedTimer = setTimeout(() => { justSaved.value = false; }, 6000);
  if (unknown.size) saveError.value = `This server does not know: ${[...unknown].join(', ')}. Update Omnipotent to use them.`;
}

onMounted(load);
/** Closed while it was still saving: the rest goes out all the same, and how it went is told elsewhere on the page. */
let closed = false;
onBeforeUnmount(() => { closed = true; if (savedTimer) clearTimeout(savedTimer); });
defineExpose({ unsaved: computed(() => dirty.value && !saving.value) });
</script>
