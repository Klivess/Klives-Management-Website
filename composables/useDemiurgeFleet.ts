import { computed, ref, watch, type Ref } from 'vue';
import { useAccess } from '~/composables/useAccess';
import { dmxGet, dmxPost, useDmxPoll, useDmxToasts } from '~/composables/useDemiurgeConsole';
import { useDmxMenu, type DmxMenuItem } from '~/composables/useDemiurgeMenu';
import type { OverviewSnapshot } from '~/composables/useDemiurgeOverview';
import { fleetVerdict, isRunnable, type DmCacheHalt, type DmCommand, type DmNeed, type DmNeedGate } from '~/scripts/demiurgeConsole';

/**
 * What Klives can do to the fleet from any page that shows all of it (the map and the list):
 * halt and unhalt, clear the cache guard, broadcast, decide approvals, pause and resume.
 * The dialogs these open are in components/Demiurge/FleetDialogs.vue.
 */
export function useDemiurgeFleet(data: Ref<OverviewSnapshot | null>, now: Ref<number>, refresh: () => Promise<unknown>) {
  const access = useAccess();
  const { toast } = useDmxToasts();
  const can = computed(() => ({
    manage: access.can('demiurge.lifecycle.manage'),
    fleet: access.can('demiurge.fleet.control'),
    message: access.can('demiurge.agents.message'),
    gates: access.can('demiurge.gates.resolve'),
    plan: access.can('demiurge.plan.edit'),
    details: access.can('demiurge.details.read'),
  }));

  const live = computed(() => data.value?.stewards.filter(p => p.status !== 'Archived') ?? []);
  const working = computed(() => live.value.filter(p => (p.workingAgents ?? 0) > 0).length);
  const haltedCount = computed(() => live.value.filter(p => p.halted).length);
  /** Stewards a halt-all would actually stop (the server skips halted, completed and shelved ones). */
  const haltable = computed(() => live.value.filter(p => !p.halted && p.status !== 'Completed').length);

  // ── cache halt (a separate latch from the manual fleet halt) ──
  const cacheHalt = ref<DmCacheHalt | null>(null);
  async function loadCacheHealth() {
    const r = await dmxGet<{ halt: DmCacheHalt }>('/demiurge/cache-health');
    if (r.ok) cacheHalt.value = r.body?.halt ?? null;
  }
  useDmxPoll(loadCacheHealth, 60_000);

  // ── approvals: fetched only for Stewards that have some, so they can be decided right here ──
  const gates = ref<Record<string, DmNeedGate[]>>({});
  const gateKey = computed(() => (data.value?.attention ?? []).filter(a => a.kind === 'approval').map(a => a.stewardID).sort().join(','));
  async function loadGates() {
    if (!can.value.details) return;
    const ids = gateKey.value ? gateKey.value.split(',') : [];
    const next: Record<string, DmNeedGate[]> = {};
    await Promise.all(ids.map(async id => {
      const r = await dmxGet<DmNeedGate[]>(`/demiurge/gates?stewardID=${encodeURIComponent(id)}`);
      if (r.ok && Array.isArray(r.body)) next[id] = [...r.body].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    }));
    gates.value = next;
  }
  watch(gateKey, loadGates);

  const needs = computed<DmNeed[]>(() => {
    const out: DmNeed[] = [];
    for (const a of data.value?.attention ?? []) {
      const steward = data.value?.stewards.find(p => p.stewardID === a.stewardID);
      if (a.kind === 'approval') {
        const pending = gates.value[a.stewardID] ?? [];
        if (pending.length) {
          out.push({ key: `${a.stewardID}:${pending[0].gateID}`, kind: 'approval', stewardID: a.stewardID, stewardName: a.name, label: a.label, since: pending[0].createdAt, gate: pending[0], more: pending.length - 1 });
          continue;
        }
      }
      out.push({ key: `${a.stewardID}:${a.kind}`, kind: a.kind, stewardID: a.stewardID, stewardName: a.name, label: a.label, since: a.kind === 'approval' ? null : steward?.currentWorkAt ?? null });
    }
    return out.sort((x, y) => (x.since ? Date.parse(x.since) : Infinity) - (y.since ? Date.parse(y.since) : Infinity));
  });
  const oldestNeed = computed(() => needs.value.find(n => n.since)?.since ?? null);
  const verdict = computed(() => fleetVerdict(data.value, cacheHalt.value, oldestNeed.value, now.value));

  // ── actions ──
  const busy = ref(false);
  const confirm = ref<'' | 'halt' | 'unhalt'>('');
  const broadcastOpen = ref(false);
  const broadcastText = ref('');
  const defaultsOpen = ref(false);

  function nameOf(id: string) { return data.value?.stewards.find(p => p.stewardID === id)?.name || 'the Steward'; }

  async function act(kind: 'pause' | 'resume' | 'unarchive', stewardID: string) {
    if (busy.value) return;
    busy.value = true;
    const verb = kind === 'pause' ? 'Paused' : kind === 'resume' ? 'Resumed' : 'Unshelved';
    const r = await dmxPost(`/demiurge/${kind}`, { stewardID });
    busy.value = false;
    if (!r.ok) { toast(r.error, 'fault', 6000); return; }
    toast(r.pending ? `${verb.replace(/ed$/, 'ing')} ${nameOf(stewardID)}: still settling, the board updates when it lands.` : `${verb} ${nameOf(stewardID)}.`, r.pending ? 'need' : 'work');
    await refresh();
  }

  async function fleet(kind: 'halt' | 'unhalt') {
    confirm.value = '';
    if (busy.value) return;
    busy.value = true;
    const r = await dmxPost(kind === 'halt' ? '/demiurge/halt-all' : '/demiurge/unhalt-all');
    busy.value = false;
    if (!r.ok) { toast(r.error, 'fault', 6000); return; }
    const n = kind === 'halt' ? r.body?.halted : r.body?.restored;
    if (r.pending) toast(`${kind === 'halt' ? 'Halting' : 'Unhalting'} the fleet: ${n ?? 0} done so far, the rest finish by themselves${r.body?.step ? ` (now: ${r.body.step})` : ''}.`, 'need', 8000);
    else toast(kind === 'halt' ? `Halted ${n ?? 0} ${n === 1 ? 'Steward' : 'Stewards'}.` : `Restored ${n ?? 0} ${n === 1 ? 'Steward' : 'Stewards'}.${r.body?.warning ? ` ${r.body.warning}` : ''}`, 'work', 6000);
    await refresh();
  }

  async function clearCacheHalt(unhalt: boolean) {
    if (busy.value) return;
    busy.value = true;
    const r = await dmxPost('/demiurge/cache-health/clear', { unhalt });
    busy.value = false;
    if (!r.ok) { toast(r.error, 'fault', 6000); return; }
    cacheHalt.value = r.body?.halt ?? cacheHalt.value;
    toast(r.pending ? 'Clearing the prompt-cache halt: still settling.' : unhalt ? `Halt cleared; ${r.body?.restored ?? 0} Steward(s) restored.` : 'Latch cleared. Stewards stay halted until you unhalt them.', r.pending ? 'need' : 'work', 6000);
    await Promise.all([refresh(), loadCacheHealth()]);
  }

  function openBroadcast() { broadcastText.value = ''; broadcastOpen.value = true; }
  async function sendBroadcast() {
    const text = broadcastText.value.trim();
    if (busy.value || !text) return;
    busy.value = true;
    const r = await dmxPost('/demiurge/broadcast', { text });
    busy.value = false;
    if (!r.ok) { toast(r.error, 'fault', 6000); return; }
    broadcastOpen.value = false;
    const b = r.body ?? {};
    toast(`Broadcast accepted by ${b.accepted ?? 0}: ${b.delivered ?? 0} delivered now, ${b.deferred ?? 0} on next wake${b.rejected ? `, ${b.rejected} refused` : ''}.`, b.rejected ? 'need' : 'work', 7000);
  }

  async function resolveGate(stewardID: string, gateID: string, decision: string, comment: string) {
    if (busy.value) return;
    busy.value = true;
    const r = await dmxPost('/demiurge/gates/resolve', { stewardID, gateID, decision, comment });
    busy.value = false;
    if (!r.ok) { toast(r.error, 'fault', 6000); return; }
    toast(decision === 'Discuss' ? `Opened a discussion with ${nameOf(stewardID)}'s Commander.` : `${decision === 'Approve' ? 'Approved' : 'Denied'} for ${nameOf(stewardID)}.`, decision === 'Deny' ? 'need' : 'work');
    await Promise.all([refresh(), loadGates()]);
  }

  const commands = computed<DmCommand[]>(() => {
    const list: DmCommand[] = [];
    if (can.value.fleet && live.value.length) {
      if (haltedCount.value) list.push({ id: 'unhalt-all', title: `Unhalt all (${haltedCount.value})`, group: 'Actions', icon: 'play', keywords: 'resume fleet restart', run: () => { confirm.value = 'unhalt'; } });
      if (haltable.value) list.push({ id: 'halt-all', title: 'Halt all Stewards', group: 'Actions', icon: 'pause', keywords: 'stop fleet pause', run: () => { confirm.value = 'halt'; } });
    }
    if (can.value.message && live.value.length) list.push({ id: 'broadcast', title: 'Broadcast to every Steward', group: 'Actions', icon: 'broadcast', keywords: 'message all tell', run: openBroadcast });
    if (can.value.fleet) list.push({ id: 'defaults', title: 'Steward defaults', group: 'Actions', icon: 'settings', keywords: 'system settings models', run: () => { defaultsOpen.value = true; } });
    return list;
  });
  // ── right-click menus ──
  const { openMenu, openPageMenu } = useDmxMenu();
  /** Everything Klives can do to one Steward. `here` leaves out the page he is already on. */
  function stewardMenu(e: MouseEvent, id: string, here: 'story' | '' = '', page = false) {
    const p = data.value?.stewards.find(x => x.stewardID === id);
    if (!p) return;
    const at = `/demiurge/${id}`, shelvedNow = p.status === 'Archived', items: DmxMenuItem[] = [];
    if (here !== 'story' && !shelvedNow) items.push({ label: 'Open its story', icon: 'eye', to: `/demiurge?steward=${id}` });
    items.push({ label: 'Open its workspace', icon: 'layers', to: at });
    if (here !== 'story') items.push({ label: 'Open in a new tab', icon: 'external', run: () => window.open(shelvedNow ? at : `/demiurge?steward=${id}`, '_blank', 'noopener') });
    if (can.value.message && !shelvedNow) items.push({ label: 'Message', icon: 'message', to: `${at}?tab=conversation`, gap: true });
    items.push({ label: 'Its plan', icon: 'plan', to: `${at}?tab=plan`, gap: !can.value.message || shelvedNow }, { label: 'Its screens', icon: 'monitor', to: `${at}?tab=computers` }, { label: 'Its files', icon: 'folder', to: `${at}?tab=files` });
    if (can.value.manage) {
      if (shelvedNow) items.push({ label: 'Take off the shelf', icon: 'unarchive', gap: true, disabled: busy.value, run: () => act('unarchive', id) });
      else if (isRunnable(p) && !p.halted) items.push({ label: 'Pause', icon: 'pause', gap: true, disabled: busy.value, run: () => act('pause', id) });
      else if (p.halted || ['Paused', 'BudgetPaused', 'Blocked'].includes(p.status)) items.push({ label: p.status === 'Blocked' ? 'Unblock' : 'Resume', icon: 'play', tone: 'go', gap: true, disabled: busy.value, run: () => act('resume', id) });
    }
    (page ? openPageMenu : openMenu)(e, p.name || 'Untitled', items);
  }
  /** The empty space of a fleet page: what he can do to all of them. */
  function fleetMenu(e: MouseEvent) {
    const items: DmxMenuItem[] = [];
    if (can.value.manage) items.push({ label: 'New Steward', icon: 'plus', to: '/demiurge/new' });
    if (can.value.message && live.value.length) items.push({ label: 'Message all', icon: 'broadcast', run: openBroadcast });
    if (can.value.fleet) {
      items.push({ label: 'Steward defaults', icon: 'settings', run: () => { defaultsOpen.value = true; } });
      if (haltedCount.value && !cacheHalt.value?.engaged) items.push({ label: `Unhalt all (${haltedCount.value})`, icon: 'play', tone: 'go', gap: true, run: () => { confirm.value = 'unhalt'; } });
      if (haltable.value && !cacheHalt.value?.engaged) items.push({ label: 'Halt all…', icon: 'pause', tone: 'stop', gap: !haltedCount.value, run: () => { confirm.value = 'halt'; } });
    }
    items.push({ label: 'Refresh now', icon: 'refresh', gap: true, run: refresh });
    openPageMenu(e, 'Whole fleet', items);
  }
  const shellStatus = computed(() => !data.value ? '' : `${working.value} working · ${live.value.length} live${data.value.attention.length ? ` · ${data.value.attention.length} need you` : ''}`);
  const shellTone = computed<'ok' | 'warn' | 'bad'>(() => cacheHalt.value?.engaged ? 'bad' : (data.value?.attention.length ?? 0) > 0 ? 'warn' : 'ok');

  return {
    can, live, working, haltedCount, haltable, cacheHalt, needs, oldestNeed, verdict, busy, confirm,
    broadcastOpen, broadcastText, defaultsOpen, commands, shellStatus, shellTone,
    act, fleet, clearCacheHalt, openBroadcast, sendBroadcast, resolveGate, stewardMenu, fleetMenu,
  };
}
