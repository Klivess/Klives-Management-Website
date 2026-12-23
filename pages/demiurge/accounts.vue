<template>
  <DemiurgeShell @contextmenu="openPageMenu($event, 'Accounts', pageMenu)">
    <section class="dmx-verdict" aria-label="Accounts summary">
      <div class="dmx-verdict__text">
        <h1 class="dmx-verdict__headline">Accounts</h1>
        <p class="dmx-verdict__sub">{{ summary }}</p>
      </div>
      <div class="dmx-verdict__actions">
        <button class="dmx-iconbtn" title="Refresh" aria-label="Refresh" :disabled="loading" @click="load"><DemiurgeIcon name="refresh" :class="{ 'dmx-spin': loading }" /></button>
      </div>
    </section>

    <div v-if="loadError" class="dmx-banner" data-tone="fault" role="alert"><DemiurgeIcon name="alert" /><div class="dmx-banner__body">{{ loadError }}</div></div>

    <section aria-label="Accounts">
      <div class="dmx-board__tools">
        <div class="dmx-seg" role="group" aria-label="Account status">
          <button v-for="s in STATUSES" :key="s" class="dmx-seg__opt" :aria-pressed="status === s" @click="status = s">{{ s }} <span class="dmx-seg__count">{{ s === 'All' ? accounts.length : countBy(s) }}</span></button>
        </div>
        <span class="dmx-grow"></span>
        <label class="dmx-find dmpbs__find"><DemiurgeIcon name="search" /><input v-model="search" type="search" placeholder="Service, login or Steward…" aria-label="Search accounts" /></label>
      </div>

      <div v-if="loading && !accounts.length" class="dmac"><div v-for="n in 5" :key="n" class="dmx-skel dmac__skel"></div></div>
      <div v-else-if="!accounts.length && !loadError" class="dmx-empty"><DemiurgeIcon name="key" /><b>No accounts yet</b>Agents keep each login here as they sign up somewhere.</div>
      <div v-else-if="!filtered.length" class="dmx-empty"><DemiurgeIcon name="search" /><b>No account matches</b></div>

      <div v-else class="dmac" data-testid="accounts-table">
        <section v-for="g in groups" :key="g.key" class="dmac__service" :aria-label="g.name">
          <header>
            <DemiurgeFace :name="g.name" :size="44" />
            <div class="dmac__name"><h2>{{ g.name }}</h2><p v-if="g.key.toLowerCase() !== g.name.toLowerCase()">{{ g.key }}</p></div>
          </header>

          <ul>
            <li v-for="a in g.accounts" :key="a.accountID" class="dmac__one" :data-status="a.status" :data-tone="TONES[a.status] ?? 'rest'" :data-account-id="a.accountID" @contextmenu="openMenu($event, `${nameOf(a)} · ${a.username}`, menuFor(a))">
              <div class="dmac__login">
                <b><span class="dmap-dot"></span><span class="dmx-truncate" :title="a.username">{{ a.username }}</span></b>
                <NuxtLink v-if="isKliveMail(a.email)" :to="`/klivemail?mailbox=${encodeURIComponent(a.email!)}`" title="Open its mailbox"><DemiurgeIcon name="mail" />{{ a.email }}</NuxtLink>
                <span v-else-if="a.email && a.email !== a.username">{{ a.email }}</span>
                <span v-if="a.description" class="dmac__words" :title="a.description">{{ a.description }}</span>
                <span v-if="a.notes" class="dmac__words" :title="a.notes">{{ a.notes }}</span>
              </div>

              <div class="dmac__secrets">
                <span v-if="!a.secrets?.length" class="dmx-faint">No secrets</span>
                <div v-for="s in a.secrets" :key="s.name" class="dmac__secret">
                  <span class="dmac__secretname">{{ s.name }}</span>
                  <code :data-revealed="revealed[key(a, s.name)] ? '' : undefined" :aria-label="`${s.name} for ${a.serviceKey}`">{{ revealed[key(a, s.name)] ?? '••••••••' }}</code>
                  <span class="dmac__tools">
                    <template v-if="canReveal">
                      <button class="dmx-iconbtn dmx-iconbtn--sm" :disabled="busyKey === key(a, s.name)" :aria-label="`${revealed[key(a, s.name)] ? 'Hide' : 'Reveal'} the ${s.name} for ${a.serviceKey}`" :title="revealed[key(a, s.name)] ? 'Hide' : 'Reveal for 30 seconds'" @click="toggleReveal(a, s.name)"><DemiurgeIcon :name="revealed[key(a, s.name)] ? 'eye-off' : 'eye'" /></button>
                      <button class="dmx-iconbtn dmx-iconbtn--sm" :disabled="busyKey === key(a, s.name)" :aria-label="`Copy the ${s.name} for ${a.serviceKey}`" title="Copy it" @click="copyValue(a, s.name)"><DemiurgeIcon :name="copied === `v:${key(a, s.name)}` ? 'check' : 'copy'" /></button>
                    </template>
                    <button class="dmx-iconbtn dmx-iconbtn--sm" :aria-label="`Copy the ${s.name} placeholder for ${a.serviceKey}`" :title="`Copy what agents type instead: ${s.placeholder}`" @click="copyMarked(s.placeholder, `p:${key(a, s.name)}`)"><DemiurgeIcon :name="copied === `p:${key(a, s.name)}` ? 'check' : 'bot'" /></button>
                  </span>
                </div>
              </div>

              <div class="dmac__owners">
                <span v-if="!a.owners?.length" class="dmx-faint">Nobody uses it yet</span>
                <template v-for="(o, i) in ownersOf(a)" :key="i">
                  <NuxtLink v-if="o.to" :to="o.to" :title="o.name"><DemiurgeFace :name="o.name" :size="24" /><span>{{ o.name }}</span></NuxtLink>
                  <span v-else :title="o.name"><DemiurgeFace :name="o.name" :size="24" /><span>{{ o.name }}</span></span>
                </template>
              </div>

              <div class="dmac__state">
                <select v-if="canManage" class="dmac__status" :value="a.status" :aria-label="`Status of ${a.serviceKey} account ${a.username}`" @change="setStatus(a, ($event.target as HTMLSelectElement).value)">
                  <option v-for="s in STATUSES.slice(1)" :key="s" :value="s">{{ s }}</option>
                </select>
                <span v-else class="dmac__status">{{ a.status }}</span>
                <span v-if="a.lastUsedAt" :title="new Date(a.lastUsedAt).toLocaleString()">used {{ ageWords(a.lastUsedAt, now) }} ago</span>
                <span :title="new Date(a.createdAt).toLocaleString()">made {{ ageWords(a.createdAt, now) }} ago</span>
              </div>

              <div v-if="canManage" class="dmac__manage">
                <button class="dmx-iconbtn dmx-iconbtn--sm" :aria-label="`Notes for ${a.serviceKey} ${a.username}`" title="Notes" @click="openNotes(a)"><DemiurgeIcon name="edit" /></button>
                <button class="dmx-iconbtn dmx-iconbtn--sm" :aria-label="`Delete ${a.serviceKey} ${a.username}`" title="Delete" @click="toDelete = a"><DemiurgeIcon name="trash" /></button>
              </div>
            </li>
          </ul>
        </section>
      </div>
      <footer class="dmx-card__foot">
        <span v-if="canReveal">Revealed secrets hide again after 30 seconds. Every reveal is logged with your profile.</span>
        <span v-else>Your profile can see which accounts exist, not their secrets.</span>
      </footer>
    </section>

    <DemiurgeDialog :open="!!notesFor" :title="`Notes on ${notesFor ? nameOf(notesFor) : ''}`" :subtitle="notesFor?.username" @close="notesFor = null">
      <textarea v-model="notesDraft" class="dmx-textarea" rows="6" aria-label="Notes" @keydown.ctrl.enter="saveNotes"></textarea>
      <template #foot>
        <button class="dmx-btn dmx-btn--ghost" @click="notesFor = null">Cancel</button>
        <button class="dmx-btn dmx-btn--primary" :disabled="saving" @click="saveNotes">Save notes</button>
      </template>
    </DemiurgeDialog>
    <DemiurgeDialog :open="!!toDelete" title="Delete this account record?" :subtitle="toDelete ? `${nameOf(toDelete)}, ${toDelete.username}. Its record and secrets go. The account on the site itself is not touched.` : ''" @close="toDelete = null">
      <template #foot>
        <button class="dmx-btn dmx-btn--ghost" @click="toDelete = null">Cancel</button>
        <button class="dmx-btn dmx-btn--danger" :disabled="saving" @click="confirmDelete"><DemiurgeIcon name="trash" />Delete</button>
      </template>
    </DemiurgeDialog>
  </DemiurgeShell>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useAccess } from '~/composables/useAccess';
import { dmxGet, dmxPost, useDmxToasts } from '~/composables/useDemiurgeConsole';
import { useDmxMenu, type DmxMenuItem } from '~/composables/useDemiurgeMenu';
import { ageWords, countText, type DmTone } from '~/scripts/demiurgeConsole';
import DemiurgeShell from '~/components/Demiurge/Shell.vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgeDialog from '~/components/Demiurge/Dialog.vue';
import DemiurgeFace from '~/components/Demiurge/Face.vue';

definePageMeta({ layout: 'navbar' });
useHead({ title: 'Accounts · Demiurge' });

interface AccountSecret { name: string; value: string; placeholder: string; updatedAt: string }
interface Account {
  accountID: string; serviceKey: string; serviceDisplay: string; username: string;
  email?: string; description?: string; notes?: string; status: string; createdBy?: string;
  owners: string[]; createdAt: string; updatedAt: string; lastUsedAt?: string; secrets: AccountSecret[];
}

const STATUSES = ['All', 'Active', 'Dead', 'Banned'] as const;
const REVEAL_MS = 30_000;
const TONES: Record<string, DmTone> = { Active: 'work', Banned: 'fault' };

// Viewing the registry and revealing its secrets are separate grants. The server refuses a reveal
// without accounts.secrets.reveal; the page doesn't offer one.
const access = useAccess();
const canReveal = computed(() => access.can('accounts.secrets.reveal'));
const canManage = computed(() => access.can('accounts.registry.manage'));
const { toast } = useDmxToasts();
const { openMenu, openPageMenu, copyText } = useDmxMenu();

const accounts = ref<Account[]>([]);
const loading = ref(true);
const loadError = ref('');
const search = ref('');
const status = ref<(typeof STATUSES)[number]>('All');
const now = ref(Date.now());
const stewardNames = ref<Record<string, string>>({});

const countBy = (s: string) => accounts.value.filter(a => a.status === s).length;
const summary = computed(() => {
  if (!accounts.value.length) return '';
  const services = new Set(accounts.value.map(a => a.serviceKey)).size, banned = countBy('Banned'), dead = countBy('Dead');
  return `${countText(accounts.value.length, 'login')} on ${countText(services, 'service')}${banned ? `, ${banned} banned` : ''}${dead ? `, ${dead} dead` : ''}. Agents sign in without ever seeing a secret.`;
});
const nameOf = (a: Account) => a.serviceDisplay || a.serviceKey;
const filtered = computed(() => {
  const q = search.value.trim().toLowerCase();
  return accounts.value
    .filter(a => (status.value === 'All' || a.status === status.value)
      && (!q || [a.serviceKey, a.serviceDisplay, a.username, a.email, a.description, a.notes, ...ownersOf(a).map(o => o.name)]
        .some(v => (v || '').toLowerCase().includes(q))))
    .sort((a, b) => Number(a.status !== 'Active') - Number(b.status !== 'Active') || nameOf(a).localeCompare(nameOf(b)));
});
/** One face per service, in the order its first account comes: services still in use before dead ones. */
const groups = computed(() => {
  const by = new Map<string, { key: string; name: string; accounts: Account[] }>();
  for (const a of filtered.value) {
    const g = by.get(a.serviceKey);
    if (g) g.accounts.push(a); else by.set(a.serviceKey, { key: a.serviceKey, name: nameOf(a), accounts: [a] });
  }
  return [...by.values()];
});
/** Who uses it, by name. An owner is stored as an id, and only a profile that may see Demiurge gets the names. */
function ownersOf(a: Account): { name: string; to?: string }[] {
  return (a.owners ?? []).map(o => o.startsWith('steward:') ? { name: stewardNames.value[o.slice(8)] ?? 'A Steward', to: `/demiurge/${o.slice(8)}` }
    : o === 'KliveAgent' ? { name: o, to: '/kliveagent' } : { name: o });
}

async function load() {
  loading.value = true;
  loadError.value = '';
  const r = await dmxGet<Account[]>('/accounts/list');
  if (r.ok && Array.isArray(r.body)) accounts.value = r.body;
  else loadError.value = r.status === 403 ? 'Your profile cannot view the account registry.' : `Couldn't load accounts (HTTP ${r.status || 'network'}).`;
  loading.value = false;
  now.value = Date.now();
}
async function loadStewardNames() {
  if (!access.can('demiurge.overview.view')) return; // owners stay "A Steward" for profiles without Demiurge
  const r = await dmxGet<{ stewardID: string; name: string }[]>('/demiurge/list');
  if (r.ok && Array.isArray(r.body)) stewardNames.value = Object.fromEntries(r.body.map(p => [p.stewardID, p.name]));
}

function isKliveMail(email?: string) { return !!email && email.toLowerCase().endsWith('@klive.dev'); }

// ── secrets: one at a time, hidden again after REVEAL_MS ──
const revealed = reactive<Record<string, string>>({});
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const busyKey = ref('');
const copied = ref('');
const key = (a: Account, name: string) => `${a.accountID}/${name}`;

async function fetchSecret(a: Account, name: string): Promise<string | null> {
  busyKey.value = key(a, name);
  const r = await dmxGet<{ value: string }>(`/accounts/secret?accountID=${encodeURIComponent(a.accountID)}&name=${encodeURIComponent(name)}`);
  busyKey.value = '';
  if (r.ok && typeof r.body?.value === 'string') return r.body.value;
  toast(r.status === 403 ? "Your profile can't reveal account secrets." : r.status === 404 ? 'That secret no longer exists.' : `Couldn't read the secret (HTTP ${r.status || 'network'}).`, 'fault', 6000);
  return null;
}
function hide(k: string) { delete revealed[k]; clearTimeout(timers.get(k)); timers.delete(k); }
async function toggleReveal(a: Account, name: string) {
  const k = key(a, name);
  if (revealed[k] !== undefined) { hide(k); return; }
  const value = await fetchSecret(a, name);
  if (value == null) return;
  revealed[k] = value;
  clearTimeout(timers.get(k));
  timers.set(k, setTimeout(() => hide(k), REVEAL_MS));
}
async function copyMarked(text: string, mark: string) {
  try {
    await navigator.clipboard.writeText(text);
    copied.value = mark;
    setTimeout(() => { if (copied.value === mark) copied.value = ''; }, 1400);
  } catch { toast('The browser blocked the clipboard.', 'need'); }
}
async function copyValue(a: Account, name: string) {
  const k = key(a, name);
  const value = revealed[k] ?? await fetchSecret(a, name);
  if (value != null) await copyMarked(value, `v:${k}`);
}

// ── management ──
const saving = ref(false);
const notesFor = ref<Account | null>(null);
const notesDraft = ref('');
const toDelete = ref<Account | null>(null);
function openNotes(a: Account) { notesFor.value = a; notesDraft.value = a.notes || ''; }
async function setStatus(a: Account, next: string) {
  const r = await dmxPost('/accounts/update', { accountID: a.accountID, status: next });
  if (r.ok) { a.status = next; toast(`${nameOf(a)} · ${a.username} marked ${next.toLowerCase()}.`, 'work'); }
  else toast(r.error, 'fault', 6000);
}
async function saveNotes() {
  const a = notesFor.value;
  if (!a || saving.value) return;
  saving.value = true;
  const r = await dmxPost('/accounts/update', { accountID: a.accountID, notes: notesDraft.value });
  saving.value = false;
  if (!r.ok) { toast(r.error, 'fault', 6000); return; }
  a.notes = notesDraft.value;
  notesFor.value = null;
}
async function confirmDelete() {
  const a = toDelete.value;
  if (!a || saving.value) return;
  saving.value = true;
  const r = await dmxPost('/accounts/delete', { accountID: a.accountID });
  saving.value = false;
  if (!r.ok) { toast(r.error, 'fault', 6000); return; }
  accounts.value = accounts.value.filter(x => x.accountID !== a.accountID);
  toDelete.value = null;
  toast(`Deleted ${nameOf(a)} · ${a.username}.`, 'work');
}

// ── right-click ──
/** The same actions as the buttons, under the same permissions. A label names a secret, never its value. */
function menuFor(a: Account): DmxMenuItem[] {
  const items: DmxMenuItem[] = [];
  for (const s of a.secrets ?? []) {
    const k = key(a, s.name), gap = items.length > 0;
    if (canReveal.value) items.push(
      { label: `${revealed[k] !== undefined ? 'Hide' : 'Reveal'} the ${s.name}`, icon: revealed[k] !== undefined ? 'eye-off' : 'eye', gap, disabled: busyKey.value === k, run: () => toggleReveal(a, s.name) },
      { label: `Copy the ${s.name}`, icon: 'copy', disabled: busyKey.value === k, run: async () => { await copyValue(a, s.name); if (copied.value === `v:${k}`) toast('Copied.', 'work'); } });
    items.push({ label: `Copy the ${s.name} placeholder`, icon: 'bot', gap: gap && !canReveal.value, run: () => copyText(s.placeholder) });
  }
  items.push({ label: 'Copy the login', icon: 'copy', gap: true, run: () => copyText(a.username) });
  if (a.email && a.email !== a.username) items.push({ label: 'Copy the email', icon: 'copy', run: () => copyText(a.email!) });
  if (isKliveMail(a.email)) items.push({ label: 'Open its mailbox', icon: 'mail', to: `/klivemail?mailbox=${encodeURIComponent(a.email!)}` });
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(a.serviceKey)) items.push({ label: `Go to ${a.serviceKey}`, icon: 'external', run: () => window.open(`https://${a.serviceKey}`, '_blank', 'noopener,noreferrer') });
  ownersOf(a).filter(o => o.to).slice(0, 4).forEach((o, i) => items.push({ label: `Open ${o.name}`, icon: 'arrow-right', gap: !i, to: o.to }));
  if (canManage.value) {
    items.push({ label: 'Notes', icon: 'edit', gap: true, run: () => openNotes(a) });
    for (const s of STATUSES.slice(1)) if (s !== a.status) items.push({ label: `Mark as ${s.toLowerCase()}`, icon: 'dot', run: () => setStatus(a, s) });
    items.push({ label: 'Delete…', icon: 'trash', gap: true, tone: 'stop', run: () => { toDelete.value = a; } });
  }
  return items;
}
const pageMenu = computed<DmxMenuItem[]>(() => [
  { label: 'Refresh', icon: 'refresh', run: load },
  ...STATUSES.map((s, i) => ({ label: s === 'All' ? 'Show all' : `Show only ${s.toLowerCase()}`, icon: s === status.value ? 'check' : 'dot', gap: !i, run: () => { status.value = s; } })),
]);

onMounted(() => { load(); loadStewardNames(); });
onBeforeUnmount(() => { for (const t of timers.values()) clearTimeout(t); });
</script>
