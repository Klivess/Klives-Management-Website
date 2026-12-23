<template>
  <div class="dmx-hk">
    <p v-if="loading" class="dmx-dim"><DemiurgeIcon name="refresh" class="dmx-spin" /> Loading what wakes it…</p>
    <div v-else-if="loadError" class="dmx-banner" data-tone="fault" role="alert">
      <div class="dmx-banner__body">{{ loadError }}</div>
      <div class="dmx-banner__actions"><button class="dmx-btn dmx-btn--sm" @click="load">Try again</button></div>
    </div>
    <template v-else>
      <p v-if="!hooks.length" class="dmx-dim">Nothing extra yet. The Commander still wakes by itself every so often.</p>
      <ul v-else class="dmx-hk__list">
        <li v-for="h in hooks" :key="h.hookID" :data-off="!h.enabled || undefined" @contextmenu="openMenu($event, sentence(h), triggerMenu(h))">
          <DemiurgeIcon :name="kindOf(h.sourceKind).icon" />
          <div class="dmx-hk__body">
            <p>{{ sentence(h) }}</p>
            <p class="dmx-hk__sub">Wakes {{ who(h.destinationAgentID) }}<template v-if="h.recognitionCriterion">, only if: {{ h.recognitionCriterion }}</template><span v-if="h.enabled && h.armState === 'Error' && h.armDetail" class="dmx-hk__err"> · {{ h.armDetail }}</span></p>
          </div>
          <span class="dmx-chip" :class="{ 'dmx-chip--quiet': !h.enabled }" :data-tone="stateOf(h).tone"><span v-if="stateOf(h).tone" class="dmx-chip__dot"></span>{{ stateOf(h).label }}</span>
          <template v-if="confirmID === h.hookID">
            <button class="dmx-btn dmx-btn--danger dmx-btn--xs" :disabled="removing" @click="remove(h.hookID)">{{ removing ? 'Deleting…' : 'Delete' }}</button>
            <button class="dmx-btn dmx-btn--ghost dmx-btn--xs" @click="confirmID = null">Keep</button>
          </template>
          <button v-else class="dmx-iconbtn dmx-iconbtn--sm" title="Delete this trigger" aria-label="Delete this trigger" @click="confirmID = h.hookID"><DemiurgeIcon name="trash" /></button>
        </li>
      </ul>
    </template>
    <p v-if="listError" class="dmx-note" data-tone="fault" role="alert">{{ listError }}</p>

    <button v-if="!showForm" class="dmx-btn dmx-btn--sm dmx-hk__add" @click="showForm = true; formError = ''"><DemiurgeIcon name="plus" />New trigger</button>
    <form v-else class="dmx-hk__form" @submit.prevent="create">
      <div class="dmx-hk__kinds" role="group" aria-label="What should wake it?">
        <button v-for="k in KINDS" :key="k.id" type="button" :aria-pressed="draft.sourceKind === k.id" @click="pick(k.id)"><DemiurgeIcon :name="k.icon" />{{ k.label }}</button>
      </div>
      <p class="dmx-dim">{{ kind.help }}</p>
      <div v-if="kind.fields.length" class="dmx-hk__fields">
        <div v-for="f in kind.fields" :key="f.key" class="dmx-field">
          <label :for="`dmx-hk-${f.key}`">{{ f.label }}</label>
          <input :id="`dmx-hk-${f.key}`" class="dmx-input" :class="{ 'dmx-num': f.per }" :type="f.per ? 'number' : 'text'" :min="f.per ? 0 : undefined" step="any" :placeholder="f.placeholder" :disabled="!!specError" :value="fieldValue(f)" @input="setField(f, ($event.target as HTMLInputElement).value)" />
        </div>
      </div>
      <div class="dmx-field">
        <label for="dmx-hk-crit">Only if <span class="dmx-faint">· leave empty for every time</span></label>
        <textarea id="dmx-hk-crit" v-model="draft.criterion" class="dmx-textarea" rows="2" placeholder="a supplier replied with a price"></textarea>
      </div>
      <button type="button" class="dmx-btn dmx-btn--ghost dmx-btn--sm dmx-hk__add" :aria-expanded="showSpec" @click="showSpec = !showSpec"><DemiurgeIcon :name="showSpec ? 'chevron-down' : 'chevron-right'" />Exact settings</button>
      <div v-if="showSpec" class="dmx-field">
        <label for="dmx-hk-spec">Source spec <span class="dmx-faint">· the same settings, written as JSON</span></label>
        <input id="dmx-hk-spec" v-model="draft.sourceSpec" class="dmx-input dmx-mono" :placeholder="kind.hint" :aria-invalid="!!specError || undefined" />
      </div>
      <p v-if="specError" class="dmx-note" data-tone="fault">{{ specError }}</p>
      <p v-if="formError" class="dmx-note" data-tone="fault" role="alert">{{ formError }}</p>
      <div class="dmx-hk__foot">
        <button type="submit" class="dmx-btn dmx-btn--primary dmx-btn--sm" :disabled="creating || !!specError">{{ creating ? 'Creating…' : 'Create trigger' }}</button>
        <button type="button" class="dmx-btn dmx-btn--ghost dmx-btn--sm" @click="showForm = false">Cancel</button>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import { dmxGet, dmxPost } from '~/composables/useDemiurgeConsole';
import { useDmxMenu, type DmxMenuItem } from '~/composables/useDemiurgeMenu';
import type { DmTone } from '~/scripts/demiurgeConsole';

const props = defineProps<{ stewardId: string }>();
const { openMenu, copyText } = useDmxMenu();

/** One plain question about a kind of trigger. `per` marks a number, and how many of the server's units one of ours is. */
interface Field { key: string; label: string; placeholder: string; per?: number }
interface Kind { id: string; label: string; icon: string; help: string; hint: string; fields: Field[] }
const KINDS: Kind[] = [
  { id: 'timer', label: 'Time', icon: 'clock', hint: '{"intervalSeconds": 3600}', help: 'Wakes it again and again, at a fixed distance.', fields: [{ key: 'intervalSeconds', label: 'Every how many minutes', placeholder: '60', per: 60 }] },
  { id: 'email', label: 'Mail', icon: 'mail', hint: '{"to": "orders@klive.dev", "from": "", "subjectContains": ""}', help: 'Wakes it when mail arrives.', fields: [{ key: 'to', label: 'Sent to', placeholder: 'any address' }, { key: 'from', label: 'From', placeholder: 'anyone' }, { key: 'subjectContains', label: 'Subject contains', placeholder: 'anything' }] },
  { id: 'discord', label: 'Discord', icon: 'message', hint: '{"channelId": "", "authorId": "", "contains": ""}', help: 'Wakes it when a Discord message arrives.', fields: [{ key: 'channelId', label: 'Channel number', placeholder: 'any channel' }, { key: 'authorId', label: 'Author number', placeholder: 'anyone' }, { key: 'contains', label: 'Contains', placeholder: 'anything' }] },
  { id: 'file-watch', label: 'Files', icon: 'folder', hint: '{"path": "/project/inbox"}', help: 'Wakes it when files in a folder change.', fields: [{ key: 'path', label: 'Folder or file', placeholder: '/project/inbox' }] },
  { id: 'screen-diff', label: 'Screen', icon: 'monitor', hint: '{"intervalSeconds": 5, "threshold": 0.05}', help: 'Wakes it when its computer’s screen changes.', fields: [{ key: 'intervalSeconds', label: 'Look every how many seconds', placeholder: '5', per: 1 }, { key: 'threshold', label: 'Percent that must change', placeholder: '5', per: 0.01 }] },
  { id: 'webhook', label: 'Web call', icon: 'broadcast', hint: '{}', help: 'Wakes it when another service calls its web address.', fields: [] },
  { id: 'process-exit', label: 'Program closes', icon: 'stop', hint: '{"processName": "chrome", "pollSeconds": 10}', help: 'Wakes it when a program stops.', fields: [{ key: 'processName', label: 'Program', placeholder: 'chrome' }, { key: 'pollSeconds', label: 'Look every how many seconds', placeholder: '10', per: 1 }] },
  { id: 'script', label: 'Own script', icon: 'sparkles', hint: '{"script": "await Emit(...);", "pollSeconds": 30}', help: 'A script decides when to wake it.', fields: [{ key: 'script', label: 'Script', placeholder: 'await Emit(...);' }, { key: 'pollSeconds', label: 'Run every how many seconds', placeholder: '30', per: 1 }] },
];
const OTHER: Kind = { id: '', label: 'Other', icon: 'zap', help: '', hint: '{}', fields: [] };
const kindOf = (id: string) => KINDS.find(k => k.id === id) ?? OTHER;

const hooks = ref<any[]>([]);
const loading = ref(true);
const loadError = ref('');
const listError = ref('');
const showForm = ref(false);
const showSpec = ref(false);
const creating = ref(false);
const formError = ref('');
const confirmID = ref<string | null>(null);
const removing = ref(false);
const draft = reactive({ sourceKind: 'timer', criterion: '', sourceSpec: '' });
const kind = computed(() => kindOf(draft.sourceKind));

/** The settings a trigger was saved with. One that does not parse reads as having none. */
function specOf(h: any): Record<string, any> {
  try { const v = JSON.parse(h.sourceSpecJson || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
function everyWords(seconds: number): string {
  const [size, unit] = ([[604800, 'week'], [86400, 'day'], [3600, 'hour'], [60, 'minute']] as const).find(([s]) => seconds % s === 0) ?? [1, 'second'];
  return seconds === size ? `Every ${unit}` : `Every ${(seconds / size).toLocaleString('en-US')} ${unit}s`;
}
/** What the trigger does, in one sentence. */
function sentence(h: any): string {
  const s = specOf(h), quoted = (v: unknown) => (v ? ` with “${v}”` : '');
  switch (h.sourceKind) {
    case 'timer': {
      const seconds = Number(s.intervalSeconds) || 3600, first = Date.parse(s.firstRunUtc ?? '');
      const at = seconds % 86400 === 0 && !Number.isNaN(first) ? ` at ${new Date(first).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : '';
      return everyWords(seconds) + at;
    }
    case 'email': return `When mail arrives${s.to || s.mailbox ? ` at ${s.to || s.mailbox}` : ''}${s.from ? ` from ${s.from}` : ''}${s.subjectContains ? `${quoted(s.subjectContains)} in the subject` : quoted(s.bodyContains)}`;
    case 'discord': return `When a Discord message arrives${s.channelId ? ' in one channel' : ''}${s.authorId ? ' from one person' : ''}${quoted(s.contains)}`;
    case 'file-watch': return `When files change in ${String(s.path || 'its folder').replace(/^\/project\/?/, '') || 'its folder'}`;
    case 'screen-diff': return 'When its screen changes';
    case 'webhook': return 'When another service calls it';
    case 'process-exit': return `When ${s.processName || 'a program'} closes`;
    case 'script': return 'When its own script says so';
    default: return 'When something else happens';
  }
}
function stateOf(h: any): { label: string; tone?: DmTone } {
  if (!h.enabled) return { label: 'off' };
  return ({ Armed: { label: 'on', tone: 'work' }, Passive: { label: 'on', tone: 'work' }, Error: { label: 'not working', tone: 'fault' } } as Record<string, { label: string; tone: DmTone }>)[h.armState] ?? { label: 'starting' };
}

// A trigger names an agent by its id. The names are fetched only when one wakes somebody else than the Commander.
const names = ref<Record<string, string>>({});
const who = (id: string) => (!id || id === 'commander' ? 'the Commander' : names.value[id] ?? 'one of its agents');
async function loadNames() {
  if (!hooks.value.some(h => h.destinationAgentID && h.destinationAgentID !== 'commander')) return;
  const r = await dmxGet<any[]>(`/demiurge/agents?stewardID=${encodeURIComponent(props.stewardId)}`);
  if (r.ok && Array.isArray(r.body)) names.value = Object.fromEntries(r.body.map(a => [a.agentID, a.isCommander ? 'the Commander' : a.name || a.role || 'one of its agents']));
}

function triggerMenu(h: any): DmxMenuItem[] {
  return [
    { label: 'Copy as text', icon: 'copy', run: () => copyText(`${sentence(h)}${h.recognitionCriterion ? `, only if: ${h.recognitionCriterion}` : ''}`) },
    { label: 'Copy its exact settings', icon: 'settings', run: () => copyText(h.sourceSpecJson || '{}') },
    { label: 'Make one like it', icon: 'plus', gap: true, run: () => copyInto(h) },
    { label: 'Delete', icon: 'trash', tone: 'stop', gap: true, run: () => { confirmID.value = h.hookID; } },
  ];
}
function copyInto(h: any) {
  draft.sourceKind = kindOf(h.sourceKind).id || 'timer';
  draft.criterion = h.recognitionCriterion ?? '';
  draft.sourceSpec = h.sourceSpecJson && h.sourceSpecJson !== '{}' ? h.sourceSpecJson : '';
  formError.value = '';
  showForm.value = true;
}

// ── a new one ── The JSON the server takes is the only copy of the settings; the plain fields read and write it.
// A spec that does not parse used to be replaced with {} without a word: a timer with no interval.
const specError = computed(() => {
  const raw = draft.sourceSpec.trim();
  if (!raw) return '';
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? '' : 'The exact settings must be a JSON object, like the example.';
  } catch { return 'The exact settings are not valid JSON. Check the quotes and braces against the example.'; }
});
function pick(id: string) { draft.sourceKind = id; draft.sourceSpec = ''; }
const draftSpec = () => specOf({ sourceSpecJson: draft.sourceSpec });
function fieldValue(f: Field): string {
  const v = draftSpec()[f.key];
  return v == null ? '' : f.per ? String(Number((Number(v) / f.per).toFixed(4))) : String(v);
}
function setField(f: Field, value: string) {
  const spec = draftSpec();
  if (value === '') delete spec[f.key];
  else spec[f.key] = f.per ? Number((Number(value) * f.per).toFixed(4)) : value;
  draft.sourceSpec = Object.keys(spec).length ? JSON.stringify(spec) : '';
}

async function load() {
  loading.value = true;
  loadError.value = '';
  const r = await dmxGet<any[]>(`/demiurge/hooks?stewardID=${encodeURIComponent(props.stewardId)}`);
  loading.value = false;
  if (r.ok && Array.isArray(r.body)) { hooks.value = r.body; loadNames(); }
  else loadError.value = `Could not load what wakes it (${r.status ? `HTTP ${r.status}` : 'the server did not answer'}).`;
}

async function create() {
  if (creating.value || specError.value) return;
  creating.value = true;
  formError.value = '';
  const spec = draft.sourceSpec.trim() ? JSON.parse(draft.sourceSpec) : {};
  const r = await dmxPost('/demiurge/hooks/create', {
    stewardID: props.stewardId,
    sourceKind: draft.sourceKind,
    recognitionCriterion: draft.criterion,
    sourceSpecJson: JSON.stringify(spec),
  });
  creating.value = false;
  if (!r.ok) { formError.value = r.error; return; }
  showForm.value = false;
  draft.criterion = ''; draft.sourceSpec = '';
  await load();
}

async function remove(hookID: string) {
  if (removing.value) return;
  removing.value = true;
  listError.value = '';
  const r = await dmxPost(`/demiurge/hooks/delete?stewardID=${encodeURIComponent(props.stewardId)}&hookID=${encodeURIComponent(hookID)}`, null);
  removing.value = false;
  confirmID.value = null;
  if (!r.ok) { listError.value = r.error; return; }
  await load();
}

onMounted(load);
</script>
