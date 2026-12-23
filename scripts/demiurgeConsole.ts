/*
 * Pure rules for the Demiurge console: what a Steward's state is called and coloured, the one-line
 * verdict on the fleet, filters, sorting, formatting and the command palette's scoring. No Vue and
 * no fetches, so every rule is testable and the pages stay about layout.
 */
import { commandScore, fmtInt } from '~/scripts/adminConsole';
import type { OverviewPoint, OverviewSteward, OverviewResult, OverviewSnapshot } from '~/composables/useDemiurgeOverview';

export type DmTone = 'work' | 'need' | 'fault' | 'plan' | 'info' | 'rest' | 'accent';

export interface DmState { key: string; label: string; tone: DmTone; live: boolean; icon: string }

/** What one Steward is doing, as one word and one of the four colours. */
export function stewardState(p: Pick<OverviewSteward, 'status' | 'halted' | 'workingAgents' | 'executionDisposition'>): DmState {
  if (p.status === 'Archived') return { key: 'shelved', label: 'Shelved', tone: 'rest', live: false, icon: 'archive' };
  if (p.status === 'Completed') return { key: 'done', label: 'Completed', tone: 'info', live: false, icon: 'check-circle' };
  if (p.status === 'Blocked') return { key: 'blocked', label: 'Blocked', tone: 'fault', live: false, icon: 'octagon-x' };
  if (p.status === 'BudgetPaused') return { key: 'budget', label: 'Out of budget', tone: 'fault', live: false, icon: 'coins' };
  if ((p.workingAgents ?? 0) > 0) return { key: 'working', label: 'Working', tone: 'work', live: true, icon: 'zap' };
  if (p.halted) return { key: 'halted', label: 'Halted', tone: 'rest', live: false, icon: 'pause' };
  if (p.executionDisposition === 'Pausing') return { key: 'pausing', label: 'Pausing', tone: 'rest', live: false, icon: 'pause' };
  if (p.status === 'Paused') return { key: 'paused', label: 'Paused', tone: 'rest', live: false, icon: 'pause' };
  if (p.status === 'Planning') return { key: 'planning', label: 'Planning', tone: 'plan', live: false, icon: 'plan' };
  if (p.executionDisposition === 'Waiting') return { key: 'waiting', label: 'Waiting', tone: 'info', live: false, icon: 'hourglass' };
  return { key: 'ready', label: 'Between wakes', tone: 'info', live: false, icon: 'clock' };
}

/** A pending approval, as /demiurge/gates lists it. */
export interface DmNeedGate { gateID: string; kind: string; title: string; description: string; rationale?: string; createdAt: string }
/** One thing waiting on Klives: an approval (with its gate when loaded), a block or a budget pause. */
export interface DmNeed { key: string; kind: string; stewardID: string; stewardName: string; label: string; since: string | null; gate?: DmNeedGate; more?: number }

export function needsYou(p: Pick<OverviewSteward, 'pendingApprovals' | 'blocker' | 'status'>): boolean {
  return (p.pendingApprovals ?? 0) > 0 || !!p.blocker || p.status === 'Blocked' || p.status === 'BudgetPaused';
}

export function isRunnable(p: Pick<OverviewSteward, 'status'>): boolean {
  return p.status === 'Active' || p.status === 'Planning';
}

// ───────────────────────────── fleet verdict ─────────────────────────────

export interface DmCacheHalt { engaged: boolean; engagedAt: string | null; reason: string; haltedStewardIDs: string[] | null }
export interface DmVerdict { tone: DmTone; icon: string; headline: string; sub: string }

/** One sentence on the whole fleet, the thing to read before anything else on the page. */
export function fleetVerdict(snapshot: OverviewSnapshot | null, cacheHalt: DmCacheHalt | null, oldestNeedAt: string | null, now: number): DmVerdict {
  if (!snapshot) return { tone: 'rest', icon: 'clock', headline: 'Reading the fleet…', sub: 'Live Steward state arrives in a moment.' };
  const live = snapshot.stewards.filter(p => p.status !== 'Archived');
  const needs = snapshot.attention?.length ?? 0;
  const needText = needs
    ? ` · ${needs} ${needs === 1 ? 'thing needs' : 'things need'} you${oldestNeedAt ? `, the oldest for ${ageWords(oldestNeedAt, now)}` : ''}`
    : '';

  if (cacheHalt?.engaged) {
    return {
      tone: 'fault', icon: 'octagon-x',
      headline: 'The prompt-cache guard has stopped the fleet',
      sub: `${cacheHalt.engagedAt ? `Since ${ageWords(cacheHalt.engagedAt, now)} ago. ` : ''}${cacheHalt.reason || 'No agent sends a model request until it is cleared.'}`,
    };
  }
  if (!live.length) {
    return { tone: 'rest', icon: 'rocket', headline: 'No Stewards are running', sub: 'Start one, or bring one back from the shelf.' };
  }
  const halted = live.filter(p => p.halted).length;
  const working = live.filter(p => (p.workingAgents ?? 0) > 0);
  const agents = working.reduce((n, p) => n + (p.workingAgents ?? 0), 0);
  if (working.length) {
    return {
      tone: 'work', icon: 'zap',
      headline: `${working.length} of ${live.length} ${plural(live.length, 'Steward')} working`,
      sub: `${agents} ${plural(agents, 'agent')} at work${halted ? ` · ${halted} halted` : ''}${needText}`,
    };
  }
  if (halted === live.length) {
    return {
      tone: needs ? 'need' : 'rest', icon: 'pause',
      headline: `Fleet halted · all ${live.length} ${plural(live.length, 'Steward')} stopped`,
      sub: `Nothing runs until you unhalt${needText}`,
    };
  }
  if (needs) {
    return { tone: 'need', icon: 'inbox', headline: `Nothing running · ${needs} ${needs === 1 ? 'thing needs' : 'things need'} you`, sub: oldestNeedAt ? `The oldest has waited ${ageWords(oldestNeedAt, now)}.` : 'Approvals, blocks and budget pauses.' };
  }
  const paused = live.filter(p => p.status === 'Paused' || p.status === 'BudgetPaused').length;
  return {
    tone: 'info', icon: 'clock',
    headline: 'All quiet · Stewards are between wakes',
    sub: `${live.length - paused} ready${paused ? ` · ${paused} paused` : ''}${halted ? ` · ${halted} halted` : ''}`,
  };
}

// ───────────────────────────── filters + sorting ─────────────────────────────

export type DmFilter = 'all' | 'working' | 'needs' | 'paused' | 'shelved';
export const DM_FILTERS: { id: DmFilter; label: string; tone?: DmTone }[] = [
  { id: 'all', label: 'All' },
  { id: 'working', label: 'Working', tone: 'work' },
  { id: 'needs', label: 'Needs you', tone: 'need' },
  { id: 'paused', label: 'Stopped' },
  { id: 'shelved', label: 'Shelved' },
];

export function matchesFilter(p: OverviewSteward, filter: DmFilter): boolean {
  if (filter === 'shelved') return p.status === 'Archived';
  if (p.status === 'Archived') return false;
  if (filter === 'working') return (p.workingAgents ?? 0) > 0;
  if (filter === 'needs') return needsYou(p);
  if (filter === 'paused') return p.halted || ['Paused', 'BudgetPaused', 'Blocked', 'Completed'].includes(p.status);
  return true;
}

export function filterCounts(stewards: OverviewSteward[]): Record<DmFilter, number> {
  const out = { all: 0, working: 0, needs: 0, paused: 0, shelved: 0 } as Record<DmFilter, number>;
  for (const p of stewards) for (const f of DM_FILTERS) if (matchesFilter(p, f.id)) out[f.id]++;
  return out;
}

export function matchesSearch(p: OverviewSteward, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [p.name, p.currentWork, p.result?.name, p.stewardID].some(v => (v ?? '').toLowerCase().includes(q));
}

export type DmSort = 'attention' | 'activity' | 'spend' | 'name';

/** Rank used by the default sort: what needs you, then what is working, then what can run. */
function urgency(p: OverviewSteward): number {
  if (needsYou(p)) return 0;
  if ((p.workingAgents ?? 0) > 0) return 1;
  if (isRunnable(p) && !p.halted) return 2;
  return 3;
}

export function sortStewards(stewards: OverviewSteward[], sort: DmSort): OverviewSteward[] {
  const byName = (a: OverviewSteward, b: OverviewSteward) => (a.name || '').localeCompare(b.name || '') || a.stewardID.localeCompare(b.stewardID);
  const at = (p: OverviewSteward) => (p.currentWorkAt ? Date.parse(p.currentWorkAt) || 0 : 0);
  return [...stewards].sort((a, b) => {
    if (sort === 'name') return byName(a, b);
    if (sort === 'spend') return (spendInRange(b) - spendInRange(a)) || byName(a, b);
    if (sort === 'activity') return (at(b) - at(a)) || byName(a, b);
    return (urgency(a) - urgency(b)) || (at(b) - at(a)) || byName(a, b);
  });
}

export function spendInRange(p: OverviewSteward): number {
  return (p.rangeSpendUsd ?? 0) + (p.rangeMoneySpendUsd ?? 0);
}

// ───────────────────────────── formatting ─────────────────────────────

export function plural(n: number, word: string): string {
  return n === 1 ? word : `${word}s`;
}

/** $0.42 · $12.50 · $204 · $1.2k: as precise as the number deserves, no wider than a column. */
export function dmUsd(value: number | null | undefined): string {
  const n = Number(value) || 0;
  const abs = Math.abs(n);
  if (abs >= 10_000) return `${n < 0 ? '-' : ''}$${(abs / 1000).toFixed(0)}k`;
  if (abs >= 1_000) return `${n < 0 ? '-' : ''}$${(abs / 1000).toFixed(1)}k`;
  if (abs >= 100) return `${n < 0 ? '-' : ''}$${abs.toFixed(0)}`;
  return `${n < 0 ? '-' : ''}$${abs.toFixed(2)}`;
}

/** A budget of 9,999 or more is the "no limit" convention the create form and agents use. */
export function isUnlimited(budget: number | null | undefined): boolean {
  return (Number(budget) || 0) >= 9_999;
}

export function budgetPct(spent: number, budget: number): number | null {
  if (!(budget > 0) || isUnlimited(budget)) return null;
  return Math.max(0, Math.min(100, (100 * spent) / budget));
}

export function resultValue(r: OverviewResult | null | undefined): string {
  if (!r || r.value == null) return '—';
  const v = r.format === 'Currency' ? dmUsd(r.value) : Number(r.value).toLocaleString(undefined, { maximumFractionDigits: 2 });
  return v + (r.format === 'Percent' ? '%' : r.unit && r.format !== 'Currency' ? ` ${r.unit}` : '');
}

export function resultTone(r: OverviewResult | null | undefined): DmTone {
  if (!r || r.stale || r.validity !== 'Valid' || r.delta == null || r.delta === 0 || r.direction === 'neutral') return 'rest';
  return (r.delta > 0) === (r.direction === 'higher') ? 'work' : 'fault';
}

/** "4m", "3h", "23d": the age of a moment, for tight places. */
export function ageShort(iso: string | null | undefined, now: number): string {
  if (!iso) return '—';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '—';
  const minutes = Math.max(0, Math.round((now - t) / 60_000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / 1440)}d`;
}

/** "4 minutes", "3 hours", "23 days": the same, in a sentence. */
export function ageWords(iso: string | null | undefined, now: number): string {
  if (!iso) return 'an unknown time';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return 'an unknown time';
  const minutes = Math.max(0, Math.round((now - t) / 60_000));
  if (minutes < 1) return 'moments';
  if (minutes < 60) return `${minutes} ${plural(minutes, 'minute')}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} ${plural(hours, 'hour')}`;
  const days = Math.floor(hours / 24);
  return `${days} ${plural(days, 'day')}`;
}

export function isOld(iso: string | null | undefined, now: number, hours = 24): boolean {
  if (!iso) return false;
  const t = Date.parse(iso);
  return !Number.isNaN(t) && now - t > hours * 3_600_000;
}

// ───────────────────────────── charts ─────────────────────────────

export interface DmBin { completed: number; failed: number; deferred: number; cancelled: number; total: number; date: string }

/** Wake outcomes folded into at most <paramref name="maxBins"/> bins, oldest first. */
export function outcomeBins(series: OverviewPoint[] | null | undefined, maxBins = 24): DmBin[] {
  const points = series ?? [];
  if (!points.length) return [];
  const size = Math.max(1, Math.ceil(points.length / maxBins));
  const bins: DmBin[] = [];
  for (let i = 0; i < points.length; i += size) {
    const slice = points.slice(i, i + size);
    const bin = slice.reduce((b, p) => ({
      completed: b.completed + (p.completed ?? 0), failed: b.failed + (p.failed ?? 0),
      deferred: b.deferred + (p.deferred ?? 0), cancelled: b.cancelled + (p.cancelled ?? 0), total: 0, date: b.date,
    }), { completed: 0, failed: 0, deferred: 0, cancelled: 0, total: 0, date: slice[0].date });
    bin.total = bin.completed + bin.failed + bin.deferred + bin.cancelled;
    bins.push(bin);
  }
  return bins;
}

export function outcomeTotals(series: OverviewPoint[] | null | undefined) {
  return (series ?? []).reduce((t, p) => ({
    completed: t.completed + (p.completed ?? 0), failed: t.failed + (p.failed ?? 0),
    deferred: t.deferred + (p.deferred ?? 0), cancelled: t.cancelled + (p.cancelled ?? 0),
  }), { completed: 0, failed: 0, deferred: 0, cancelled: 0 });
}

/**
 * A numeric observable's history as plain numbers, oldest first. Observable samples carry `numericValue`
 * (ObservableSample on the server), unlike the overview's result history, which carries `value`.
 */
export function observableSeries(o: { type?: string; history?: { numericValue?: number | null }[] | null } | null | undefined): number[] {
  if (!o || o.type !== 'Numeric') return [];
  return (o.history ?? []).filter(s => typeof s.numericValue === 'number' && Number.isFinite(s.numericValue)).map(s => s.numericValue as number);
}

/** SVG paths for a sparkline in a w×h box: the line, and the area under it. */
export function sparkPaths(values: number[], w = 100, h = 28, pad = 2): { line: string; area: string } | null {
  const pts = values.filter(v => Number.isFinite(v));
  if (pts.length < 2) return null;
  const min = Math.min(...pts), max = Math.max(...pts);
  const span = max - min || 1;
  const step = (w - pad * 2) / (pts.length - 1);
  const xy = pts.map((v, i) => [pad + i * step, h - pad - ((v - min) / span) * (h - pad * 2)] as const);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const area = `${line} L${xy[xy.length - 1][0].toFixed(1)} ${h} L${xy[0][0].toFixed(1)} ${h} Z`;
  return { line, area };
}

// ───────────────────────────── palette ─────────────────────────────

export interface DmCommand {
  id: string;
  title: string;
  group: 'Stewards' | 'Actions' | 'Go to';
  icon: string;
  hint?: string;
  keywords?: string;
  run: () => void;
}

export function rankCommands(query: string, commands: DmCommand[], limit = 40): DmCommand[] {
  if (!query.trim()) return commands.slice(0, limit);
  return commands
    // The admin scorer ranks its 'Services' group lower; Stewards are what this palette is for, so
    // they are scored as that group and actions/places keep the bonus.
    .map(command => ({ command, score: commandScore(query, { title: command.title, keywords: command.keywords, group: command.group === 'Stewards' ? 'Services' : 'Actions' }) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(x => x.command);
}

export function countText(n: number, word: string): string {
  return `${fmtInt(n)} ${plural(n, word)}`;
}

// ───────────────────────────── messages ─────────────────────────────

const QUESTION = /^(is|are|was|were|do|does|did|has|have|had|what|what's|whats|why|when|where|who|who's|whose|which|how|how's)\b/i;
const REQUEST = /^(how|what) about\b|^(why|do) (don't|not)\b|^what if\b/i;
/**
 * What a message to the Commander is sent as. He never has to choose: the server keeps anything he asks for
 * until it is done, and turns a standing instruction into a rule by itself. Only a plain question is marked
 * here, so it is answered and then let go.
 */
export function messageBody(stewardID: string, text: string): { stewardID: string; text: string; kind?: 'steering' } {
  const asked = text.trim().endsWith('?') && QUESTION.test(text.trim()) && !REQUEST.test(text.trim());
  return asked ? { stewardID, text, kind: 'steering' } : { stewardID, text };
}

// ───────────────────────────── an agent's working notes ─────────────────────────────

const DAY = 86_400_000;
const CODE = /\d{6,}|(?=[0-9a-f]*\d)[0-9a-f]{8,}|\d{4}-\d\d-\d\d|\d\d:\d\d|https?:|[/\\_=]/i;
/** A full stop after one of these does not end a sentence: "approx. 40", "e.g. mugs". */
const SHORT = /(?:^|[\s(])(?:approx|vs|no|ca|incl|max|min|est|etc|\w|[\w.]+\.\w)$/i;

/**
 * One short thought from a note an agent wrote for itself: without its ids, times and asides, and
 * ending where a thought ends rather than in the middle of a word. The Plan tab keeps the whole note.
 */
export function plainNote(note: string | null | undefined, max = 120): string {
  let t = (note ?? '').replace(/\s+/g, ' ').trim();
  const cut = /(…|\.\.\.)$/.test(t);
  t = t.replace(/\s*\([^()]*\)/g, aside => (aside.length > 40 || CODE.test(aside) ? '' : aside)).replace(/\s*\([^()]*$/, '')
    .replace(/https?:\/\/\S+/g, '').replace(/\b(?=[0-9a-f]*\d)[0-9a-f]{8,}\b/gi, '').replace(/\s+([.,;:!?])/g, '$1').replace(/\s+/g, ' ').trim();
  const stop = [...t.matchAll(/[.!?](?=\s)/g)].find(m => m.index! >= 8 && !SHORT.test(t.slice(0, m.index!)));
  if (stop) t = t.slice(0, stop.index!);
  if (t.length > max || (cut && /(…|\.\.\.)$/.test(t))) {
    const room = t.slice(0, max + 1), ends = [...room.matchAll(/[:;](?=\s)|\s[—–→|](?=\s)/g)].map(m => m.index!).filter(i => i >= 24);
    const end = ends.at(-1) ?? room.lastIndexOf(' ');
    t = end > 0 ? t.slice(0, end) : room;
  }
  return t.replace(/[\s.,;:—–→|…-]+$/, '');
}

const HELD = /^(blocked|waiting|stuck|held up|on hold)\b\s*(on|by|for|:|—|-)?\s*/i;
/** What a note says it is held up by, or nothing. */
export function heldUpBy(note: string | null | undefined): string {
  const text = (note ?? '').trim();
  return HELD.test(text) ? plainNote(text.replace(HELD, '')) : '';
}
/** When a note was true: when it was last written, or the day it names when it says it is held up. */
export function noteAt(note: string | null | undefined, writtenAt: string | null | undefined, now: number): number | null {
  const written = writtenAt ? Date.parse(writtenAt) : NaN;
  const named = heldUpBy(note) ? [...(note ?? '').matchAll(/\d{4}-\d\d-\d\d/g)].map(m => Date.parse(m[0])).filter(d => d <= now) : [];
  const at = Math.min(...[written, ...(named.length ? [Math.max(...named)] : [])].filter(Number.isFinite));
  return Number.isFinite(at) ? at : null;
}
/** A note nobody has touched for a day is history, not what is happening now. */
export const isOldNote = (note: string | null | undefined, writtenAt: string | null | undefined, now: number) => now - (noteAt(note, writtenAt, now) ?? now) > DAY;

/** What a Steward is doing, for a list row: its blocker, else its note, unless that says it was held up long ago. */
export function workWords(p: OverviewSteward, now: number): string {
  if (p.blocker) return plainNote(p.blocker);
  const held = heldUpBy(p.currentWork);
  if (!held) return plainNote(p.currentWork) || 'Nothing yet';
  if (!isOldNote(p.currentWork, p.currentWorkAt, now)) return `Held up: ${held}`;
  return `Nothing new since ${new Date(noteAt(p.currentWork, p.currentWorkAt, now)!).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`;
}
