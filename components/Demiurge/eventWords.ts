// Plain words for every kind of event, and the family it belongs to. The Timeline draws and filters by family.
export type EventFamily = 'talk' | 'need' | 'trouble' | 'plan' | 'team' | 'made' | 'start' | 'tool' | 'think' | 'other';

/** In the order the filter shows them. `tall` is the height of a mark, so what matters stands out without colour. */
export const EVENT_FAMILIES: Record<EventFamily, { label: string; ink: string; tall: number }> = {
  need: { label: 'Needs you', ink: '#f3b54a', tall: 26 },
  trouble: { label: 'Trouble', ink: '#f08a99', tall: 24 },
  talk: { label: 'Messages', ink: '#eceef6', tall: 20 },
  plan: { label: 'Plan', ink: '#a99dff', tall: 20 },
  team: { label: 'Team', ink: '#8fb0d9', tall: 18 },
  made: { label: 'Made and spent', ink: '#8fd3e8', tall: 16 },
  start: { label: 'Starts and stops', ink: '#5fae8c', tall: 12 },
  tool: { label: 'Tools', ink: '#7e86a6', tall: 10 },
  think: { label: 'Thinking', ink: '#565b70', tall: 8 },
  other: { label: 'Other', ink: '#6b7086', tall: 8 },
};

const KINDS: Record<string, [string, EventFamily]> = {
  'klives-message': ['Your message', 'talk'],
  'commander-message': ['Message from the Commander', 'talk'],
  'agent-message': ['Message between agents', 'talk'],

  'approval-requested': ['Asked for your approval', 'need'],
  'human-assistance-requested': ['Asked for your help', 'need'],
  'approval-resolved': ['Approval answered', 'need'],

  'wake-failed': ['A turn failed', 'trouble'],
  'budget-warning': ['Budget running low', 'trouble'],
  'budget-paused': ['Stopped by its budget', 'trouble'],
  'watchdog-escalation': ['Stuck', 'trouble'],
  'watchdog-reminder': ['Reminded to carry on', 'trouble'],
  'watchdog-recovery': ['Recovered from a stall', 'trouble'],
  'steward-blocked': ['Steward blocked', 'trouble'],
  'steward-unblocked': ['Steward unblocked', 'trouble'],
  'cache-halt': ['All Stewards stopped to save money', 'trouble'],
  'cache-halt-cleared': ['Stewards allowed to run again', 'trouble'],

  'grand-plan-submitted': ['Plan proposed', 'plan'],
  'grand-plan-approved': ['Plan approved', 'plan'],
  'grand-plan-revision-requested': ['Changes to the plan asked for', 'plan'],
  'grand-plan-amended': ['Plan changed', 'plan'],
  'grand-plan-progress': ['Progress on the plan', 'plan'],
  'checkpoint-changed': ['Steps changed', 'plan'],
  'council-convened': ['Second opinion asked for', 'plan'],
  'council-statement': ['Second opinion: one view', 'plan'],
  'council-verdict': ['Second opinion: the verdict', 'plan'],

  'agent-spawned': ['Agent joined', 'team'],
  'agent-retired': ['Agent retired', 'team'],
  'agent-handover': ['Work left without an owner', 'team'],
  'agent-handover-resolved': ['Left work picked up', 'team'],
  'agent-cap-changed': ['Team size changed', 'team'],
  'directive-created': ['Instruction given', 'team'],
  'directive-delivered': ['Instruction delivered', 'team'],
  'directive-acknowledged': ['Instruction accepted', 'team'],
  'directive-completed': ['Instruction carried out', 'team'],
  'directive-revoked': ['Instruction withdrawn', 'team'],

  'artifact-added': ['Something made', 'made'],
  'steward-file-changed': ['File changed', 'made'],
  'observable-changed': ['Live value changed', 'made'],
  'money-spent': ['Money spent', 'made'],
  'account-changed': ['Account changed', 'made'],

  'commander-wake': ['Commander started', 'start'],
  'agent-wake': ['Agent started', 'start'],
  'wake-completed': ['Turn finished', 'start'],
  'wake-cancelled': ['Turn cancelled', 'start'],
  'wake-deferred': ['Start put off', 'start'],
  'wake-retry': ['Trying again', 'start'],
  'wake-waiting': ['Waiting its turn', 'start'],
  'wake-diagnostic': ['Start-up note', 'start'],
  'stimulus': ['Woken by a trigger', 'start'],
  'hook-changed': ['Trigger changed', 'start'],

  'tool-call': ['Tool used', 'tool'],
  'tool-result': ['Tool answered', 'tool'],
  'external-action': ['Acted outside', 'tool'],
  'desktop-changed': ['Computer changed', 'tool'],

  'commander-thought': ['Commander thinking', 'think'],
  'agent-thought': ['Agent thinking', 'think'],
  'digest-rebuilt': ['Summary rewritten', 'think'],

  'status': ['Status', 'other'],
};

const sentence = (s: string) => { const t = (s || '').replace(/[-_]+/g, ' ').trim(); return t ? t[0].toUpperCase() + t.slice(1) : ''; };

/** "tool-call" → "Tool used". A kind this list does not know is only tidied up. */
export const eventWord = (type: string) => KINDS[type]?.[0] ?? (sentence(type) || 'Event');
export const eventFamily = (type: string): EventFamily => KINDS[type]?.[1] ?? 'other';
/** "browser_click" → "Browser click". */
export const toolWord = (name: string | null | undefined) => sentence((name || '').split('.').pop() || '');

/** Who an event came from, by name. An agent that has left the team is only "An agent". */
export function eventWho(ev: any, labels: Record<string, string> = {}): string {
  if (ev?.author === 'klives') return 'You';
  if (ev?.author === 'commander' || ev?.agentID === 'commander') return 'Commander';
  if (ev?.agentID) return ev.agentName || sentence(labels[ev.agentID] ?? '') || 'An agent';
  return ev?.author === 'stimulus' ? 'A trigger' : 'Demiurge';
}
