<template>
  <div class="dmx-set">
    <p v-if="loading" class="dmx-dim"><DemiurgeIcon name="refresh" class="dmx-spin" /> Loading settings…</p>
    <template v-else>
      <div v-if="loadError" class="dmx-banner" data-tone="fault" role="alert">
        <div class="dmx-banner__body"><b>These settings could not be loaded</b>{{ loadError }} Saving now would start from blank values.</div>
        <div class="dmx-banner__actions"><button class="dmx-btn dmx-btn--sm" @click="load">Try again</button></div>
      </div>

      <div class="dmx-set__groups">
        <section v-for="g in groups" :key="g.title" :aria-label="g.title">
          <h3>{{ g.title }}</h3>
          <template v-for="s in g.switches" :key="s.key">
            <label class="dmx-toggle">
              <span class="dmx-toggle__copy"><b>{{ s.label }}</b><span>{{ s.help }}</span></span>
              <span class="dmx-switchbox"><input v-model="form[s.key]" type="checkbox" class="dmx-switchbox__input" :aria-label="s.label" :disabled="s.disabled" /><span class="dmx-switch" :data-on="(form[s.key] && !s.disabled) || undefined" aria-hidden="true"></span></span>
            </label>
            <div v-if="s.key === 'containersEnabled' && form.containersEnabled && !system" class="dmx-toggle dmx-set__field">
              <span class="dmx-toggle__copy"><b>Browser sign-ins</b><span>Shared: one login serves every agent, and they take turns.</span></span>
              <select v-model="form.desktopAllocation" class="dmx-select" aria-label="Browser sign-ins">
                <option value="PerAgentContainers">A browser each</option>
                <option value="SharedDesktopWithInputLock">One shared browser</option>
              </select>
            </div>
          </template>
          <div v-if="g.image" class="dmx-toggle dmx-set__field">
            <span class="dmx-toggle__copy"><b>Desktop image</b><span>What each new computer starts from.</span></span>
            <input v-model="form.desktopImage" class="dmx-input dmx-mono dmx-set__image" aria-label="Desktop image" placeholder="omnipotent/demiurge-desktop:latest" />
          </div>
        </section>

        <section class="dmx-set__sites" aria-label="Websites">
          <h3>Websites</h3>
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

      <!-- Nine lists of models: one line until you open it, then one line each. -->
      <section class="dmx-set__models" aria-label="Models">
        <button type="button" class="dmx-set__route" :aria-expanded="showModels" @click="showModels = !showModels">
          <b>Models</b>
          <span class="dmx-dim dmx-truncate">{{ modelSummary }}</span>
          <span v-if="invalidRoutes" class="dmx-chip" data-tone="fault">one is empty</span>
          <DemiurgeIcon name="chevron-down" />
        </button>
        <ul v-if="showModels">
          <li v-for="f in modelFields" :key="f.key">
            <button type="button" class="dmx-set__route" :aria-expanded="openRoutes.has(f.key)" @click="toggleRoute(f.key)">
              <span>{{ f.label }}</span>
              <span class="dmx-dim dmx-truncate" :title="form[f.key]?.join(', ')">{{ shortModel(form[f.key]?.[0]) || 'no model' }}<template v-if="(form[f.key]?.length ?? 0) > 1">, then {{ form[f.key].length - 1 }} more</template><template v-if="routeTuned(f)"> · fine-tuned</template></span>
              <span v-if="routeInvalid(f)" class="dmx-chip" data-tone="fault">needs a model</span>
              <DemiurgeIcon name="chevron-down" />
            </button>
            <ModelRouteList
              v-if="openRoutes.has(f.key)"
              v-model="form[f.key]"
              v-model:parameters="form.routeParameters[f.route]"
              :label="f.label"
              :placeholder="f.placeholder"
              :show-parameters="!f.parametersNote"
              :parameters-note="f.parametersNote ?? ''"
            />
          </li>
        </ul>
      </section>

      <div v-if="dirty || saving || saveError || justSaved" class="dmx-set__actions">
        <button class="dmx-btn dmx-btn--primary dmx-btn--sm" :disabled="saving || !dirty || invalidRoutes" @click="save">{{ saving ? 'Saving…' : (dirty ? 'Save changes' : 'Saved') }}</button>
        <button v-if="dirty" class="dmx-btn dmx-btn--ghost dmx-btn--sm" :disabled="saving" @click="reset">Undo</button>
        <span v-if="invalidRoutes" class="dmx-note" data-tone="fault">Every model line needs a name like provider/model.</span>
        <span v-if="saveError" class="dmx-note" data-tone="fault" role="alert">{{ saveError }}</span>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import ModelRouteList from '~/components/Demiurge/ModelRouteList.vue';
import { dmxGet, dmxPost } from '~/composables/useDemiurgeConsole';

const props = defineProps<{ stewardId?: string; system?: boolean }>();
const getUrl = () => props.system ? '/demiurge/system/settings' : `/demiurge/settings?stewardID=${encodeURIComponent(props.stewardId ?? '')}`;
const updateUrl = () => props.system ? '/demiurge/system/settings/update' : '/demiurge/settings/update';
const updateBody = (patch: Record<string, any>) => props.system ? patch : { stewardID: props.stewardId, ...patch };

const loading = ref(true);
const loadError = ref('');
const saving = ref(false);
const original = ref<Record<string, any>>({});
const form = reactive<Record<string, any>>({});
const openRoutes = ref(new Set<string>());

// `route` is the server-side RouteParameters key for the same route the `key` list configures.
// `parametersNote`, when present, replaces the parameter panel: the route has no parameters of
// its own because its models ride another route's request.
type ModelField = {
  key: string; route: string; legacy: string; label: string; placeholder: string; parametersNote?: string;
};
const modelFields: ModelField[] = [
  { key: 'commanderRoutes', route: 'commander', legacy: 'commanderModel', label: 'Commander', placeholder: 'anthropic/claude-sonnet-4.5' },
  { key: 'utilityRoutes', route: 'utility', legacy: 'utilityModel', label: 'Reports', placeholder: 'openai/gpt-4.1-mini' },
  { key: 'councilRoutes', route: 'council', legacy: 'councilModel', label: 'Second opinions', placeholder: 'anthropic/claude-sonnet-4.5' },
  { key: 'tierTextRoutes', route: 'tierText', legacy: 'tierTextModel', label: 'Agents that read', placeholder: 'openai/gpt-4.1-mini' },
  { key: 'tierTextImageRoutes', route: 'tierTextImage', legacy: 'tierTextImageModel', label: 'Agents that see pictures', placeholder: 'openai/gpt-4.1' },
  { key: 'tierTextImageVideoRoutes', route: 'tierTextImageVideo', legacy: 'tierTextImageVideoModel', label: 'Agents that watch video', placeholder: 'anthropic/claude-sonnet-4.5' },
  { key: 'tierTextImageVideoAudioRoutes', route: 'tierTextImageVideoAudio', legacy: 'tierTextImageVideoAudioModel', label: 'Agents that hear', placeholder: 'google/gemini-2.5-pro' },
  { key: 'stimulusFreeRoutes', route: 'stimulusFree', legacy: 'stimulusFreeModel', label: 'Sorting what arrives', placeholder: 'openai/gpt-4.1-mini' },
  {
    key: 'stimulusFallbackRoutes', route: 'stimulusFallback', legacy: 'stimulusFallbackModel',
    label: 'Sorting, in reserve', placeholder: 'openai/gpt-4.1-mini',
    parametersNote: 'These stand in when “Sorting what arrives” fails, and share its fine-tuning.',
  },
];
for (const f of modelFields) form[f.key] = [''];
form.routeParameters = emptyRouteParameters();
form.visionEnabled = true;
form.containersEnabled = true;
form.liveActivityStreaming = true;
form.instantRepliesEnabled = true;
form.momentumEnabled = true;
form.planApprovalRequired = false;
form.desktopImage = 'omnipotent/demiurge-desktop:latest';
form.desktopAllocation = 'PerAgentContainers';
form.blockedDomainsText = '';
form.askFirstDomainsText = '';
form.allowHostShell = true;
form.allowWorkerHostShell = false;
form.allowOutboundEmail = true;
form.allowAccountCreation = true;
const EDITABLE = [...modelFields.map(f => f.key), 'routeParameters', 'visionEnabled', 'containersEnabled',
  'liveActivityStreaming', 'instantRepliesEnabled', 'momentumEnabled', 'planApprovalRequired', 'desktopImage', ...(props.system ? [] : ['desktopAllocation']),
  'blockedDomainsText', 'askFirstDomainsText', 'allowHostShell', 'allowWorkerHostShell', 'allowOutboundEmail', 'allowAccountCreation'];
// UI field → server setting name. Domain lists are edited as text and sent as arrays.
const SERVER_KEY: Record<string, string> = { blockedDomainsText: 'blockedDomains', askFirstDomainsText: 'askFirstDomains' };
const domainLines = (text: string) => String(text || '').split(/[\n,;\s]+/).map(x => x.trim()).filter(Boolean);
const saveError = ref('');
const justSaved = ref(false);
let savedTimer: ReturnType<typeof setTimeout> | null = null;
/** A server from before the setting does not send it: there the first switch covers workers as well. */
const workerHostShellKnown = ref(false);

// Every route gets a (possibly empty) bag so v-model:parameters always has a target. Empty bags are
// dropped again on save, which is exactly how the server clears a route back to model defaults.
function emptyRouteParameters(): Record<string, Record<string, any>> {
  return Object.fromEntries(modelFields.map(f => [f.route, {}]));
}
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const same = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);
function cleanRoutes(value: any, fallback = ''): string[] {
  const source = Array.isArray(value) ? value : [value ?? fallback];
  const seen = new Set<string>();
  return source.map(v => String(v ?? '').trim()).filter(v => {
    const key = v.toLowerCase();
    return !!v && !seen.has(key) && !!seen.add(key);
  });
}

const dirty = computed(() => EDITABLE.some(k => !same(form[k], original.value[k])));
const routeInvalid = (f: ModelField) => !Array.isArray(form[f.key]) || form[f.key].length === 0 || form[f.key].some((r: string) => !r.trim());
const routeTuned = (f: ModelField) => Object.keys(form.routeParameters?.[f.route] ?? {}).length > 0;
const invalidRoutes = computed(() => modelFields.some(routeInvalid));

/** The model's own name: the part after the maker. */
const shortModel = (route: string | undefined) => String(route ?? '').trim().split('/').pop()!;
const showModels = ref(false);
const modelSummary = computed(() => {
  const used = new Set(modelFields.flatMap(f => (form[f.key] ?? []).map((r: string) => r.trim().toLowerCase()).filter(Boolean)));
  return `${shortModel(form.commanderRoutes?.[0]) || 'No model'} leads · ${used.size} ${used.size === 1 ? 'model' : 'models'} in use`;
});

// ── the switches, in groups; the server's own names are the keys ──
interface Switch { key: string; label: string; help: string; disabled?: boolean }
interface Group { title: string; switches: Switch[]; image?: boolean }
const groups = computed<Group[]>(() => [
  { title: 'How it works', switches: [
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
    ...(workerHostShellKnown.value ? [{ key: 'allowWorkerHostShell', label: 'Host shell for workers too', help: 'Best left off: they read web pages and mail that could mislead them.', disabled: !form.allowHostShell }] : []),
  ] },
]);
function toggleRoute(key: string) {
  const next = new Set(openRoutes.value);
  if (next.has(key)) next.delete(key); else next.add(key);
  openRoutes.value = next;
}

function applySettings(s: Record<string, any>, desktopAllocation?: string) {
  for (const f of modelFields) form[f.key] = cleanRoutes(s[f.key], s[f.legacy]);
  const saved = s.routeParameters ?? {};
  form.routeParameters = Object.fromEntries(
    modelFields.map(f => [f.route, { ...(saved[f.route] ?? {}) }]));
  for (const k of ['visionEnabled', 'containersEnabled', 'liveActivityStreaming', 'desktopImage']) form[k] = s[k];
  for (const k of ['instantRepliesEnabled', 'momentumEnabled']) form[k] = s[k] ?? true;
  form.planApprovalRequired = s.planApprovalRequired ?? false;
  form.blockedDomainsText = (s.blockedDomains ?? []).join('\n');
  form.askFirstDomainsText = (s.askFirstDomains ?? []).join('\n');
  for (const k of ['allowHostShell', 'allowOutboundEmail', 'allowAccountCreation']) form[k] = s[k] ?? true;
  workerHostShellKnown.value = typeof s.allowWorkerHostShell === 'boolean';
  form.allowWorkerHostShell = s.allowWorkerHostShell ?? false;
  if (!props.system) form.desktopAllocation = desktopAllocation ?? form.desktopAllocation ?? 'PerAgentContainers';
}

async function load() {
  loading.value = true;
  loadError.value = '';
  const [res, stewardRes] = await Promise.all([
    dmxGet<Record<string, any>>(getUrl()),
    props.system ? Promise.resolve(null) : dmxGet<any>(`/demiurge/get?stewardID=${encodeURIComponent(props.stewardId ?? '')}`),
  ]);
  if (res.ok && res.body) {
    applySettings(res.body, stewardRes?.ok ? stewardRes.body?.desktopAllocation : undefined);
    original.value = clone(form);
  } else {
    loadError.value = res.status ? `The server answered HTTP ${res.status}.` : 'The server did not answer.';
  }
  loading.value = false;
}

function reset() { for (const k of EDITABLE) form[k] = clone(original.value[k]); }

async function save() {
  if (invalidRoutes.value || saving.value) return;
  saving.value = true;
  justSaved.value = false;
  saveError.value = '';
  const patch: Record<string, any> = {};
  for (const k of EDITABLE) if (!same(form[k], original.value[k]))
    patch[SERVER_KEY[k] ?? k] = SERVER_KEY[k] ? domainLines(form[k])
      : k.endsWith('Routes') ? cleanRoutes(form[k])
      // Routes with nothing pinned are sent as absent rather than empty, which is how the server
      // clears a route back to its models' own defaults.
      : k === 'routeParameters' ? Object.fromEntries(Object.entries(form[k])
          .filter(([, values]: [string, any]) => values && Object.keys(values).length > 0))
      : form[k];
  const r = await dmxPost<any>(updateUrl(), updateBody(patch));
  saving.value = false;
  if (!r.ok) { saveError.value = r.error; return; }
  if (r.body?.settings) applySettings(r.body.settings, r.body.desktopAllocation);
  original.value = clone(form);
  justSaved.value = true;
  if (savedTimer) clearTimeout(savedTimer);
  savedTimer = setTimeout(() => { justSaved.value = false; }, 6000);
  if (Array.isArray(r.body?.unknown) && r.body.unknown.length)
    saveError.value = `This server does not know: ${r.body.unknown.join(', ')}. Update Omnipotent to use them.`;
}

onMounted(load);
onBeforeUnmount(() => { if (savedTimer) clearTimeout(savedTimer); });
</script>
