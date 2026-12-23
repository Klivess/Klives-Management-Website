<template>
  <DemiurgeShell>
    <section class="dmx-new" aria-label="New Steward">
      <div class="dmx-new__main">
        <header class="dmx-new__head">
          <h1>Start a Steward</h1>
          <p>{{ settings.planApprovalRequired ? 'It starts at once, but only prepares until you approve its plan.' : 'It starts working the moment you deploy it and writes its plan as it goes.' }}</p>
        </header>

        <div class="dmx-new__ask">
          <label for="np-name">Steward name</label>
          <input id="np-name" ref="nameInput" v-model.trim="form.name" class="dmx-name" placeholder="Print-on-demand storefront" maxlength="80" />
        </div>
        <div class="dmx-new__ask">
          <label for="np-goal">The goal</label>
          <textarea id="np-goal" v-model.trim="form.goal" class="dmx-goal" rows="4" placeholder="Build and run a profitable print-on-demand store, reinvest the profit, and tell me how it went every week."></textarea>
          <p class="dmx-dim">Say what done looks like. It gets this word for word.</p>
        </div>

        <div class="dmx-new__ask">
          <span>What it may spend on AI</span>
          <div class="dmx-picks" role="group" aria-label="Model budget presets">
            <button v-for="p in TOKEN_PRESETS" :key="p.v" type="button" :aria-pressed="form.tokenBudgetUsd === p.v" @click="form.tokenBudgetUsd = p.v"><b>{{ dmUsd(p.v) }}</b><span>{{ p.note }}</span></button>
          </div>
        </div>
        <div class="dmx-new__ask">
          <span>Real money, for ads and services</span>
          <div class="dmx-picks" role="group" aria-label="External budget presets">
            <button v-for="p in MONEY_PRESETS" :key="p.v" type="button" :aria-pressed="form.moneyBudgetUsd === p.v" @click="form.moneyBudgetUsd = p.v"><b>{{ p.v ? dmUsd(p.v) : 'None' }}</b><span>{{ p.note }}</span></button>
          </div>
        </div>

        <!-- Everything else keeps your defaults. It stays mounted while folded, so files go on uploading. -->
        <div class="dmx-new__more">
          <button type="button" class="dmx-new__fold" :aria-expanded="showMore" aria-controls="np-more" @click="showMore = !showMore">
            <DemiurgeIcon name="chevron-right" /><b>More choices</b><span class="dmx-dim">exact amounts, team size, computers, files, models</span>
          </button>
          <div v-show="showMore" id="np-more" class="dmx-new__rest">
            <div class="dmx-new__exact">
              <div class="dmx-field"><label for="np-token">Model budget (USD)</label><input id="np-token" v-model.number="form.tokenBudgetUsd" class="dmx-input dmx-num" type="number" min="0" step="0.5" /><small>You hear at 80%. It pauses at 100%.</small></div>
              <div class="dmx-field"><label for="np-money">Money budget (USD)</label><input id="np-money" v-model.number="form.moneyBudgetUsd" class="dmx-input dmx-num" type="number" min="0" step="1" /><small>0 means no real money at all.</small></div>
              <div class="dmx-field"><label for="np-auto">Spend without asking (USD)</label><input id="np-auto" v-model.number="form.moneyAutonomousThresholdUsd" class="dmx-input dmx-num" type="number" min="0" step="1" /><small>At a time. Anything above waits for you.</small></div>
              <div class="dmx-field"><label for="np-cap">Agent cap</label><input id="np-cap" v-model.number="form.subAgentCap" class="dmx-input dmx-num" type="number" min="1" max="50" step="1" /><small>How large its team may grow.</small></div>
            </div>

            <div>
              <template v-for="s in SWITCHES" :key="s.key">
                <button type="button" class="dmx-toggle" role="switch" :aria-checked="!!settings[s.key]" :aria-label="s.label" @click="settings[s.key] = !settings[s.key]">
                  <span class="dmx-toggle__copy"><b>{{ s.label }}</b><span>{{ s.help }}</span></span>
                  <span class="dmx-switch" :data-on="settings[s.key] || undefined" aria-hidden="true"></span>
                </button>
                <template v-if="s.key === 'containersEnabled' && settings.containersEnabled">
                  <div class="dmx-toggle dmx-set__field">
                    <span class="dmx-toggle__copy"><b>Browser sign-ins</b><span>Shared: one login serves every agent, and they take turns.</span></span>
                    <select v-model="settings.desktopAllocation" class="dmx-select" aria-label="Browser sign-ins">
                      <option value="PerAgentContainers">A browser each</option>
                      <option value="SharedDesktopWithInputLock">One shared browser</option>
                    </select>
                  </div>
                  <div class="dmx-toggle dmx-set__field">
                    <span class="dmx-toggle__copy"><b>Desktop image</b><span>What each new computer starts from.</span></span>
                    <input v-model.trim="settings.desktopImage" class="dmx-input dmx-mono dmx-set__image" aria-label="Desktop image" placeholder="omnipotent/demiurge-desktop:latest" />
                  </div>
                </template>
              </template>
            </div>

            <DemiurgeFileUploader
              ref="initialUploader"
              purpose="initial"
              title="Starting files"
              hint="Briefs, research, brand kits or whole folders. They are there before it first wakes."
              @state="onUploadState"
            />

            <div>
              <button type="button" class="dmx-set__route" :aria-expanded="showModels" @click="showModels = !showModels">
                <b>Models</b><span class="dmx-dim dmx-truncate" :title="settings.commanderRoutes?.[0]">{{ shortModel(settings.commanderRoutes?.[0]) || 'No model' }} leads</span><DemiurgeIcon name="chevron-down" />
              </button>
              <template v-if="showModels">
                <ModelRouteList
                  v-for="f in modelFields"
                  :key="f.key"
                  v-model="settings[f.key]"
                  v-model:parameters="settings.routeParameters[f.route]"
                  :label="f.label"
                  :placeholder="f.placeholder"
                  :show-parameters="!('parametersNote' in f)"
                  :parameters-note="'parametersNote' in f ? f.parametersNote : ''"
                />
              </template>
            </div>
          </div>
        </div>
      </div>

      <!-- ── how it will stand on the map ── -->
      <aside class="dmx-new__side" aria-label="Ready to deploy">
        <div class="dmx-new__map" aria-hidden="true">
          <svg viewBox="0 0 300 268">
            <path d="M150 50V98" />
            <circle v-for="(s, i) in seats" :key="i" :cx="s.x" :cy="s.y" :r="i ? 5.5 : 8" :data-first="!i || undefined" />
            <circle class="ring" cx="150" cy="158" r="58" />
          </svg>
          <span class="dmx-new__you">You</span>
          <DemiurgeFace v-if="form.name" class="dmx-new__face" :name="form.name" :size="98" />
          <DemiurgeFace v-else class="dmx-new__face" name="" :size="98"><DemiurgeIcon name="plus" /></DemiurgeFace>
        </div>
        <b class="dmx-new__name" :data-empty="!form.name || undefined">{{ form.name || 'Your new Steward' }}</b>
        <dl class="dmx-recap">
          <div><dt>AI</dt><dd>{{ dmUsd(form.tokenBudgetUsd || 0) }}</dd></div>
          <div><dt>Real money</dt><dd>{{ form.moneyBudgetUsd ? dmUsd(form.moneyBudgetUsd) : 'none' }}</dd></div>
          <div v-if="form.moneyBudgetUsd"><dt>Without asking</dt><dd>{{ form.moneyAutonomousThresholdUsd ? `up to ${dmUsd(form.moneyAutonomousThresholdUsd)} a time` : 'never' }}</dd></div>
          <div><dt>Team</dt><dd>up to {{ form.subAgentCap || 5 }}</dd></div>
          <div><dt>Computers</dt><dd>{{ settings.containersEnabled ? (settings.desktopAllocation === 'SharedDesktopWithInputLock' ? 'on · shared browser' : 'on · a browser each') : 'off' }}</dd></div>
          <div v-if="uploadState.selected"><dt>Files</dt><dd>{{ uploadState.ready && !uploadState.busy ? uploadState.selected : 'uploading…' }}</dd></div>
        </dl>
        <p v-if="error" class="dmx-note" data-tone="fault" role="alert">{{ error }}</p>
        <button class="dmx-btn dmx-btn--primary dmx-new__go" :disabled="!canDeploy || deploying" aria-keyshortcuts="Control+Enter" @click="deploy">
          <DemiurgeIcon name="rocket" />{{ deploying ? 'Deploying…' : uploadState.busy ? 'Waiting for files…' : 'Deploy Steward' }}
        </button>
        <p class="dmx-new__foot">
          <span class="dmx-dim">{{ missing || 'Ctrl + Enter deploys' }}</span>
          <button class="dmx-btn dmx-btn--ghost dmx-btn--sm" :disabled="deploying" @click="cancel">Cancel</button>
        </p>
      </aside>
    </section>
  </DemiurgeShell>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { useRouter } from 'vue-router';
import { RequestGETFromKliveAPI, RequestPOSTFromKliveAPI } from '~/scripts/APIInterface';
import { dmUsd } from '~/scripts/demiurgeConsole';
import DemiurgeFace from '~/components/Demiurge/Face.vue';
import DemiurgeFileUploader from '~/components/Demiurge/FileUploader.vue';
import ModelRouteList from '~/components/Demiurge/ModelRouteList.vue';
import DemiurgeShell from '~/components/Demiurge/Shell.vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';

definePageMeta({ layout: 'navbar' });
useHead({ title: 'Demiurge · New Steward' });

const router = useRouter();

// One-click starting points; the exact fields under More choices take any value.
const TOKEN_PRESETS = [
  { v: 5, note: 'a trial run' },
  { v: 10, note: 'a few days' },
  { v: 25, note: 'a few weeks' },
  { v: 100, note: 'a long campaign' },
];
const MONEY_PRESETS = [
  { v: 0, note: 'never spends' },
  { v: 20, note: 'small tests' },
  { v: 100, note: 'ads and tools' },
];

const form = reactive({
  name: '',
  goal: '',
  tokenBudgetUsd: 10,
  moneyBudgetUsd: 0,
  moneyAutonomousThresholdUsd: 0,
  subAgentCap: 5,
});

// `route` is the server-side RouteParameters key for the same route the `key` list configures.
const modelFields = [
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
] as const;
const SWITCHES = [
  { key: 'containersEnabled', label: 'Desktop computers', help: 'Real desktops with a mouse, a keyboard and a browser.' },
  { key: 'visionEnabled', label: 'Vision', help: 'Agents see the screen after each thing they do.' },
  { key: 'planApprovalRequired', label: 'Approve the plan first', help: 'It only prepares until you say yes to its plan.' },
];
const shortModel = (route: string | undefined) => String(route ?? '').trim().split('/').pop()!;

const settings = reactive<Record<string, any>>({
  visionEnabled: true,
  planApprovalRequired: false,
  containersEnabled: false,
  desktopImage: 'omnipotent/demiurge-desktop:latest',
  desktopAllocation: 'PerAgentContainers',
  commanderRoutes: [''], utilityRoutes: [''], councilRoutes: [''],
  tierTextRoutes: [''], tierTextImageRoutes: [''], tierTextImageVideoRoutes: [''], tierTextImageVideoAudioRoutes: [''],
  stimulusFreeRoutes: [''], stimulusFallbackRoutes: [''],
  // Per-route sampling parameters; every route gets a bag so v-model:parameters always has a target.
  routeParameters: Object.fromEntries(modelFields.map(f => [f.route, {} as Record<string, any>])),
});
const defaults = ref<Record<string, any>>({});

const showMore = ref(false);
const showModels = ref(false);
const deploying = ref(false);
const error = ref('');
const nameInput = ref<HTMLInputElement | null>(null);
const initialUploader = ref<InstanceType<typeof DemiurgeFileUploader> | null>(null);
const uploadState = ref({ sessionID: null as string | null, selected: 0, ready: true, busy: false });

const routesValid = computed(() => modelFields.every(f => Array.isArray(settings[f.key]) && settings[f.key].length > 0 && settings[f.key].every((r: string) => !!r.trim())));
const canDeploy = computed(() => !!form.name && !!form.goal && (form.tokenBudgetUsd || 0) > 0 && uploadState.value.ready && !uploadState.value.busy && routesValid.value);
/** What still stands between this and Deploy, in one line. */
const missing = computed(() => {
  const needs = [!form.name && 'a name', !form.goal && 'a goal', !((form.tokenBudgetUsd || 0) > 0) && 'an AI budget'].filter(Boolean) as string[];
  if (needs.length) return `Still needs ${needs.length > 1 ? `${needs.slice(0, -1).join(', ')} and ` : ''}${needs[needs.length - 1]}`;
  if (!routesValid.value) return 'A model line is empty, under More choices';
  return uploadState.value.ready ? '' : uploadState.value.busy ? 'Files are still uploading' : 'Some files did not upload';
});
/** The team it may grow to, as places around it: the Commander first, from the left round underneath. */
const seats = computed(() => {
  const n = Math.min(24, Math.max(1, Math.round(Number(form.subAgentCap)) || 5)), gap = Math.min(34, 290 / n);
  return Array.from({ length: n }, (_, i) => {
    const a = (90 + (i - (n - 1) / 2) * gap) * Math.PI / 180;
    return { x: 150 + 92 * Math.cos(a), y: 158 + 92 * Math.sin(a) };
  }).reverse();
});
function onUploadState(value: typeof uploadState.value) { uploadState.value = value; }

// Prefill model routing + behaviour from the system defaults so the page shows the
// inherited values Klives can override, rather than empty boxes.
async function loadDefaults() {
  try {
    const res = await RequestGETFromKliveAPI('/demiurge/system/settings', false, false);
    if (!res.ok) return;
    const d = await res.json();
    defaults.value = { ...d, planApprovalRequired: d.planApprovalRequired ?? false };
    settings.planApprovalRequired = defaults.value.planApprovalRequired;
    for (const f of modelFields) settings[f.key] = cleanRoutes(d[f.key] ?? [d[f.legacy] ?? f.placeholder]);
    settings.routeParameters = Object.fromEntries(
      modelFields.map(f => [f.route, { ...((d.routeParameters ?? {})[f.route] ?? {}) }]));
    settings.visionEnabled = d.visionEnabled ?? true;
    settings.containersEnabled = d.containersEnabled ?? false;
    settings.desktopImage = d.desktopImage ?? 'omnipotent/demiurge-desktop:latest';
  } catch { /* fall back to placeholders */ }
}

// Only send settings that differ from the inherited defaults — an unchanged Steward
// simply inherits, keeping the create payload minimal and future-proof.
function cleanRoutes(value: any): string[] {
  const seen = new Set<string>();
  return (Array.isArray(value) ? value : [value]).map(v => String(v ?? '').trim()).filter(v => {
    const key = v.toLowerCase();
    return !!v && !seen.has(key) && !!seen.add(key);
  });
}

// Routes with no pinned parameters are dropped rather than sent as empty objects, so the payload
// carries only what Klives actually configured (and matches what the server stores back).
function prunedRouteParameters(source: Record<string, any>): Record<string, any> {
  return Object.fromEntries(Object.entries(source ?? {})
    .filter(([, values]) => values && Object.keys(values).length > 0));
}

function changedSettings(): Record<string, any> {
  const patch: Record<string, any> = {};
  const keys = [...modelFields.map(f => f.key), 'routeParameters', 'visionEnabled', 'planApprovalRequired', 'containersEnabled', 'desktopImage', 'desktopAllocation'];
  for (const k of keys) {
    const cur = k === 'routeParameters' ? prunedRouteParameters(settings[k]) : settings[k];
    const base = k === 'routeParameters' ? prunedRouteParameters(defaults.value[k]) : defaults.value[k];
    if (k === 'routeParameters' && Object.keys(cur).length === 0 && Object.keys(base).length === 0) continue;
    if (base === undefined || JSON.stringify(cur) !== JSON.stringify(base)) {
      if (k.endsWith('Routes')) patch[k] = cleanRoutes(cur);
      else if (cur !== '' && cur !== undefined && cur !== null) patch[k] = cur;
    }
  }
  return patch;
}

async function deploy() {
  error.value = '';
  if (deploying.value) return;
  if (!canDeploy.value) { error.value = 'A name, a goal and a model budget above $0 are needed.'; return; }
  deploying.value = true;
  try {
    const payload: Record<string, any> = {
      name: form.name,
      goal: form.goal,
      tokenBudgetUsd: Number(form.tokenBudgetUsd) || 0,
      moneyBudgetUsd: Number(form.moneyBudgetUsd) || 0,
      moneyAutonomousThresholdUsd: Number(form.moneyAutonomousThresholdUsd) || 0,
      subAgentCap: Number(form.subAgentCap) || 5,
    };
    const patch = changedSettings();
    if (Object.keys(patch).length) payload.settings = patch;
    if (uploadState.value.sessionID) payload.initialUploadSessionID = uploadState.value.sessionID;

    const res = await RequestPOSTFromKliveAPI('/demiurge/create', JSON.stringify(payload), false, true);
    if (!res.ok) {
      error.value = `Create failed (HTTP ${res.status}). ${await res.text().catch(() => '')}`.trim();
      return;
    }
    const created = await res.json();
    if (created?.stewardID) router.push(`/demiurge/${created.stewardID}`);
    else router.push('/demiurge');
  } catch (e: any) {
    error.value = e?.message ?? String(e);
  } finally {
    deploying.value = false;
  }
}

async function cancel() {
  if (uploadState.value.sessionID) await initialUploader.value?.clear();
  router.push('/demiurge');
}

function onKey(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); deploy(); }
}
onMounted(async () => {
  loadDefaults();
  window.addEventListener('keydown', onKey);
  await nextTick();
  nameInput.value?.focus();
});
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>
