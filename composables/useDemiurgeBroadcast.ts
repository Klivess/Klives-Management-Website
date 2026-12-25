import { computed, onScopeDispose, ref, type Ref } from 'vue';
import { dmxGet, dmxPost, useDmxToasts } from '~/composables/useDemiurgeConsole';
import type { OverviewSteward } from '~/composables/useDemiurgeOverview';

export type DmBroadcastState = 'Waiting' | 'Sending' | 'Delivered' | 'Deferred' | 'Rejected';
export interface DmBroadcastRecipient { stewardID: string; name: string; state: DmBroadcastState; reason?: string | null }
export interface DmBroadcast {
  broadcastID: string; pending: boolean; total: number; done: number; delivered: number; deferred: number; rejected: number;
  recipients: DmBroadcastRecipient[];
}

const stewards = (n: number) => `${n} ${n === 1 ? 'Steward' : 'Stewards'}`;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** A broadcast from a server that answers only once everyone has been sent to, and names nobody. */
function fromReceipts(body: any, asked: DmBroadcast): DmBroadcast {
  const recipients = asked.recipients.map((r): DmBroadcastRecipient => {
    const receipt = (body?.receipts ?? []).find((x: any) => x.stewardID === r.stewardID);
    const state = receipt?.status === 'delivered' ? 'Delivered' : receipt && receipt.status !== 'rejected' ? 'Deferred' : 'Rejected';
    return { ...r, state, reason: receipt?.reason };
  });
  const count = (state: DmBroadcastState) => recipients.filter(r => r.state === state).length;
  return { ...asked, pending: false, done: recipients.length, delivered: count('Delivered'), deferred: count('Deferred'), rejected: count('Rejected'), recipients };
}

/**
 * One message to every Steward, and how far it has got. The server sends in the background, so the dialog can be
 * closed or the page changed while it does: what is being sent is shared by the pages, and a toast says how it ended.
 */
export function useDemiurgeBroadcast(live: Ref<OverviewSteward[]>) {
  const { toast } = useDmxToasts();
  const open = ref(false);
  const text = ref('');
  const run = useState<DmBroadcast | null>('dmx:broadcast', () => null);
  /** Why the page no longer knows how the broadcast is going. */
  const lost = useState<string>('dmx:broadcast-lost', () => '');
  let gone = false;
  onScopeDispose(() => { gone = true; open.value = false; });

  const summary = computed(() => {
    const r = run.value;
    if (!r) return '';
    if (r.pending) return `Sending to ${stewards(r.total)}`;
    if (lost.value) return 'Lost track of the broadcast';
    if (!r.total) return 'There is no Steward to send to';
    return r.rejected ? `Sent to ${r.total - r.rejected} of ${stewards(r.total)}` : r.total === 1 ? 'Sent to 1 Steward' : `Sent to all ${stewards(r.total)}`;
  });

  function show() {
    if (!run.value?.pending) { run.value = null; lost.value = ''; text.value = ''; }
    open.value = true;
  }

  async function send() {
    const message = text.value.trim();
    if (!message || run.value) return;
    const asked: DmBroadcast = {
      broadcastID: '', pending: true, total: 0, done: 0, delivered: 0, deferred: 0, rejected: 0,
      recipients: live.value.filter(p => p.status !== 'Completed').map(p => ({ stewardID: p.stewardID, name: p.name || 'Untitled', state: 'Waiting' })),
    };
    asked.total = asked.recipients.length;
    run.value = asked;
    const r = await dmxPost('/demiurge/broadcast', { text: message, background: true });
    if (!r.ok) {
      run.value = null;
      if (!gone) open.value = true; // his words are still in the field
      toast(r.error, 'fault', 6000);
      return;
    }
    run.value = r.body?.progress ?? fromReceipts(r.body, asked);
    await follow();
  }

  async function follow() {
    const started = Date.now();
    let misses = 0;
    while (run.value?.pending) {
      await wait(Date.now() - started < 6000 ? 250 : 1000);
      const r = await dmxGet<DmBroadcast>(`/demiurge/broadcast/progress?broadcastID=${encodeURIComponent(run.value.broadcastID)}`);
      if (r.ok && r.body) { run.value = r.body; misses = 0; continue; }
      if (r.status !== 404 && ++misses < 10) continue;
      lost.value = r.status === 404 ? 'The server restarted while this was being sent. Those not marked may not have it.' : 'The server stopped answering. It may still be sending to those not marked.';
      run.value = { ...run.value, pending: false };
    }
    finish();
  }

  function finish() {
    const r = run.value;
    if (!r) return;
    const all = !lost.value && r.delivered === r.total;
    // Open, the dialog itself says who reads it later or did not get it.
    if (open.value && !all) return;
    const parts = [r.deferred ? `${r.deferred} will read it on waking` : '', r.rejected ? `${r.rejected} did not get it` : ''].filter(Boolean);
    toast(lost.value || `${summary.value}${parts.length ? `: ${parts.join(', ')}` : ''}.`, lost.value || r.rejected ? 'need' : 'work', 7000);
    if (open.value) setTimeout(() => { if (run.value?.broadcastID === r.broadcastID) open.value = false; }, 1200);
  }

  return { open, text, run, lost, summary, show, send };
}
