/*
 * Pure rules for the Demiurge map and Story: where each Steward sits, how milestones, dates and
 * progress read. No Vue and no fetches, so every rule is testable.
 */
import { fmtInt } from '~/scripts/adminConsole';
import { dmUsd, isUnlimited, plainNote, resultTone, resultValue, stewardState, type DmTone } from '~/scripts/demiurgeConsole';
import type { OverviewPoint, OverviewSnapshot, OverviewSteward } from '~/composables/useDemiurgeOverview';

export interface StoryProgress {
  name: string; value: number; target: number; format: string; unit: string | null;
  percent: number | null; observedAt: string | null; stale: boolean;
}
export interface StoryStone { title: string; status: string }
export interface StoryMadeItem {
  kind: 'milestone' | 'highlight' | 'file' | 'action'; title: string; detail: string; at: string; count: number;
  by: string | null; artifactID: string | null; filePath: string | null; mimeType: string | null;
}
export interface StoryMilestone {
  milestoneID: string; title: string; detail: string; status: string; owner: string | null; after: string[];
  obstacle: string | null; reachedAt: string | null; expectedAt: string | null; expectedBasis: string | null;
  target: string | null; overdue: boolean; artifactID: string | null;
}
export interface StoryView {
  stewardID: string; name: string; status: string; generatedAt: string;
  summary: string; summarySource: string; summaryAt: string | null;
  strategy: { title: string; why: string }[]; strategySource: string; strategyAt: string | null;
  progress: StoryProgress | null;
  now: { text: string; since: string | null; by: string | null; artifactID: string | null; pictureAt: string | null; next: string[] };
  milestones: StoryMilestone[]; expectedFinishAt: string | null;
  made: StoryMadeItem[]; madeTotal: number; waitingForKlives: string[]; warnings: string[];
}

// ───────────────────────────── layout ─────────────────────────────

/** How a Steward is drawn. y is the disc's centre from its top, r its ring, under the end of its text below that centre. */
export interface MapSize { key: 'l' | 'm' | 's' | 'xs'; w: number; h: number; row: number; y: number; r: number; under: number }
const SIZES: MapSize[] = [
  { key: 'l', w: 200, h: 210, row: 226, y: 58, r: 56, under: 146 },
  { key: 'm', w: 168, h: 178, row: 190, y: 46, r: 44, under: 126 },
  { key: 's', w: 128, h: 134, row: 144, y: 33, r: 31, under: 98 },
  { key: 'xs', w: 92, h: 100, row: 106, y: 24, r: 22, under: 74 },
];
const YOU_GAP = 64;

export interface MapPoint { x: number; y: number }
/**
 * roomy: one row above and one below, so every line from You has a clear run.
 * scale: how much larger than drawn here the whole map is shown, so it fills the window it has.
 */
export interface MapLayout { width: number; height: number; nodeW: number; size: MapSize; roomy: boolean; scale: number; you: MapPoint; points: MapPoint[] }
const MAX_SCALE = 1.75;

/**
 * Places n Stewards around You so the whole fleet is on one screen and fills it: as large as they can be
 * while the map stays within `tall`, smaller as the fleet grows. A point is the centre of a disc.
 */
export function mapLayout(n: number, width: number, tall = 700): MapLayout {
  const w = Math.max(280, width), phone = w < 620;
  // A phone is read by scrolling: its Stewards stay large for longer, and its map is only as tall as it must be.
  const grown = (outer: number[], size: MapSize, only: boolean): MapLayout | null => {
    // Only the smallest size may shrink further, so that the last row never falls off the screen.
    for (let k = phone ? 1 : MAX_SCALE; k > (size.key === 'xs' && !phone ? 0.84 : 0.99); k -= 0.05) {
      const limit = phone ? tall * 2 : tall / k;
      for (const rows of outer) {
        const map = place(n, w / k, size, rows, phone ? 0 : limit);
        if (map && (map.roomy || !only) && map.height <= limit) return { ...map, scale: k };
      }
    }
    return null;
  };
  for (const size of SIZES) {
    const roomy = grown([2], size, true);
    if (roomy) return roomy;
    if (n > 8 && size.key === 'l' && !phone) continue;
    const packed = grown([2, 4, 6, 3, 5, 7], size, false);
    if (packed) return packed;
  }
  for (let rows = 2; ; rows += 2) { const map = place(n, w, SIZES[SIZES.length - 1], rows); if (map) return map; }
}

/** The map with this many rows above and below, or null when they cannot hold everyone. */
function place(n: number, w: number, size: MapSize, outer: number, fill = 0): MapLayout | null {
  const nodeW = Math.min(size.w, Math.floor(w / 2));
  const cap = Math.max(2, Math.floor(w / (nodeW + 8)));
  const side = Math.max(0, Math.floor((w / 2 - YOU_GAP) / nodeW));
  const inMiddle = Math.max(0, n - cap * outer);
  if (inMiddle > side * 2) return null;
  let left = n - inMiddle;
  const counts: number[] = [];
  for (let i = 0; i < outer; i++) { const c = Math.ceil(left / (outer - i)); if (c) counts.push(c); left -= c; }
  const above = counts.filter((_, i) => i % 2 === 0), below = counts.filter((_, i) => i % 2 === 1);
  const roomy = !inMiddle && above.length < 2 && below.length < 2;
  const least = counts.length * size.row + (roomy ? 160 : Math.max(118, inMiddle ? size.row : 0)) + 24;
  const height = Math.max(590, least, Math.floor(fill)), spare = height - least;
  // Spare height goes round You and between the rows first, then round the edges.
  const middleH = roomy ? 160 + Math.min(150, spare * 0.55) : Math.max(118, inMiddle ? size.row : 0);
  const rowsH = counts.length * size.row + middleH;
  const spread = roomy ? 0 : Math.min(size.row * 0.4, spare / (counts.length + 1)), step = size.row + spread;
  const pad = (height - (rowsH + spread * (counts.length + 1))) / 2;
  const points: MapPoint[] = [];
  const row = (count: number, top: number, bow: number) => {
    for (let i = 0; i < count; i++) {
      const x = ((i + 0.5) / count) * w;
      // The middle of a row leans away from You, so its spoke has room and the rows read as a ring.
      const lean = count > 2 ? bow * (1 - Math.abs(x - w / 2) / (w / 2)) : 0;
      points.push({ x, y: top + size.y + lean });
    }
  };
  let top = pad;
  const bow = roomy ? Math.min(30, pad) : 0;
  for (const c of above) { row(c, top, -bow); top += step; }
  const you = { x: w / 2, y: top + middleH / 2 };
  for (let i = 0; i < inMiddle; i++) {
    const right = i % 2 === 1, k = Math.floor(i / 2), room = w / 2 - YOU_GAP;
    const slots = Math.ceil((inMiddle - (right ? 1 : 0)) / 2);
    const off = YOU_GAP + ((k + 0.5) / Math.max(1, slots)) * room;
    points.push({ x: w / 2 + (right ? off : -off), y: top + (middleH - size.h) / 2 + size.y });
  }
  top += middleH + spread;
  for (const c of below) { row(c, top, bow); top += step; }
  return { width: w, height, nodeW, size, roomy, scale: 1, you, points };
}

/** Which place each Steward takes: in order, except that in a crowd those that need Klives sit nearest You. */
export function seats(layout: MapLayout, asks: boolean[]): MapPoint[] {
  if (layout.roomy || !asks.some(Boolean)) return layout.points;
  const far = (p: MapPoint) => Math.hypot(p.x - layout.you.x, p.y - layout.you.y);
  const near = [...layout.points].sort((a, b) => far(a) - far(b)).slice(0, asks.filter(Boolean).length);
  const rest = layout.points.filter(p => !near.includes(p));
  return asks.map(a => (a ? near : rest).shift()!);
}

/** One arc per milestone around a disc of radius r, clockwise from the top, with a small gap between them. */
export function ringArcs(stones: StoryStone[], r = 54): { d: string; status: string }[] {
  const n = stones.length;
  if (n === 1) return [{ d: `M0 ${-r}A${r} ${r} 0 1 1 -0.01 ${-r}`, status: stones[0].status }];
  const step = (2 * Math.PI) / n, gap = Math.min(0.11, step * 0.3);
  const at = (a: number) => `${(Math.sin(a) * r).toFixed(2)} ${(-Math.cos(a) * r).toFixed(2)}`;
  return stones.map((s, i) => ({ d: `M${at(i * step + gap / 2)}A${r} ${r} 0 ${step - gap > Math.PI ? 1 : 0} 1 ${at((i + 1) * step - gap / 2)}`, status: s.status }));
}

/** A curve from You to a Steward: it ends just under the text of one above, on the ring of one below or beside. */
export function spoke(you: MapPoint, p: MapPoint, size: MapSize): { d: string; x1: number; y1: number; x2: number; y2: number } {
  const dy = p.y - you.y, above = dy < -(size.under + 50), below = dy > 54 + size.r, ring = size.r + 6;
  const x2 = above || below ? p.x : p.x + (p.x < you.x ? ring : -ring), y2 = above ? p.y + size.under : below ? p.y - ring : p.y;
  const dx = x2 - you.x, rise = y2 - you.y, len = Math.hypot(dx, rise) || 1;
  const x1 = you.x + (dx / len) * 54, y1 = you.y + (rise / len) * 54, bend = above || below ? (y2 - y1) * 0.75 : 0;
  const f = (n: number) => n.toFixed(1);
  return { d: `M${f(x1)} ${f(y1)}Q${f(x2)} ${f(y2 - bend)} ${f(x2)} ${f(y2)}`, x1, y1, x2, y2 };
}

// ───────────────────────────── words ─────────────────────────────

function amount(value: number, format: string): string {
  if (format === 'Currency') return dmUsd(value);
  if (Math.abs(value) >= 1_000_000) return `${+(value / 1_000_000).toFixed(1)}M`;
  const text = Number.isInteger(value) ? fmtInt(value) : value.toLocaleString(undefined, { maximumFractionDigits: 1 });
  return format === 'Percent' ? `${text}%` : text;
}

/** "37 of 50 listings live" */
export function progressText(p: StoryProgress | null | undefined): string {
  if (!p) return '';
  return `${amount(p.value, p.format)} of ${amount(p.target, p.format)} ${p.name.toLowerCase() === p.name.toUpperCase() ? p.name : lowerFirst(p.name)}`;
}
function lowerFirst(text: string) { return /^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text; }

export const doneCount = (stones: StoryStone[]) => stones.filter(s => s.status === 'Done').length;

/** Share of the road travelled, 0–100. */
export function roadPercent(stones: StoryStone[]): number {
  return stones.length ? (100 * doneCount(stones)) / stones.length : 0;
}

/** The same in a word or two, for the smaller Stewards of a large fleet. */
export function mapBrief(p: OverviewSteward, asks = false): string {
  if (asks) return 'Needs you';
  if (p.progress) return `${amount(p.progress.value, p.progress.format)} of ${amount(p.progress.target, p.progress.format)}`;
  const stones = p.milestones ?? [];
  return stones.length ? `${doneCount(stones)} of ${stones.length} done` : stewardState(p).label;
}

/** The line under a Steward's name on the map: what it needs, else its count, else its result, else its milestones. */
export function mapLine(p: OverviewSteward, asks = false): string {
  if (asks) return plainNote(p.blocker) || ((p.pendingApprovals ?? 0) > 0 ? 'Waiting for your decision' : stewardState(p).label);
  if (p.progress) return progressText(p.progress);
  if (p.result && p.result.value != null && p.result.selection !== 'fallback') return `${resultValue(p.result)} ${lowerFirst(p.result.name)}`;
  const stones = p.milestones ?? [];
  if (stones.length) return `${doneCount(stones)} of ${stones.length} milestones done`;
  return p.status === 'Planning' ? 'Writing its plan' : stewardState(p).label;
}

export const STONE_TONES: Record<string, DmTone> = { Done: 'work', InProgress: 'info', Pending: 'rest' };
export const STONE_WORDS: Record<string, string> = { Done: 'Done', InProgress: 'In progress', Pending: 'Later' };

/** "14 Nov", "Today", and the year only when the day alone could be misread. */
export function shortDate(iso: string | null | undefined, now: number): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(+d)) return '';
  const today = new Date(now), days = Math.round((+new Date(d.getFullYear(), d.getMonth(), d.getDate()) - +new Date(today.getFullYear(), today.getMonth(), today.getDate())) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === -1) return 'Yesterday';
  if (days === 1) return 'Tomorrow';
  return `${d.getDate()} ${d.toLocaleString('en-GB', { month: 'short' }).slice(0, 3)}${Math.abs(days) < 300 ? '' : ` ${d.getFullYear()}`}`;
}

/** What stands under a milestone. Only a date the plan itself states appears without "About". */
export function milestoneDate(m: StoryMilestone, now: number): string {
  if (m.status === 'Done') return shortDate(m.reachedAt, now) || 'Done';
  const date = shortDate(m.expectedAt, now);
  if (date) return m.expectedBasis === 'target' ? date : `About ${/^(Today|Tomorrow)$/.test(date) ? date.toLowerCase() : date}`;
  if (m.overdue) return 'Late';
  return m.status === 'InProgress' ? 'In progress' : 'No date yet';
}

/** The small line under that date, saying what kind of date it is. */
export function milestoneDateNote(m: StoryMilestone): string {
  if (m.status === 'Done') return m.reachedAt ? 'reached' : 'day not recorded';
  if (!m.expectedAt) return m.target ? `the plan says: ${m.target}` : '';
  return m.expectedBasis === 'pace' ? 'expected, from its pace so far' : m.expectedBasis === 'target' ? 'the plan’s date' : 'expected';
}

/** One plain sentence about a milestone, for the panel beside the road. */
export function milestoneSentence(m: StoryMilestone): string {
  if (m.after.length) return `Follows ${joinWords(m.after)}.`;
  return m.detail && m.detail.trim() !== m.title.trim() ? '' : 'Does not wait for anything else.';
}
export function joinWords(words: string[]): string {
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** Index of the milestone being worked on, else the first one not done, else the last. */
export function currentStone(stones: { status: string }[]): number {
  const active = stones.findIndex(s => s.status === 'InProgress');
  if (active >= 0) return active;
  const next = stones.findIndex(s => s.status !== 'Done');
  return next >= 0 ? next : stones.length - 1;
}

/** Icon for something made that has no picture. */
export function madeIcon(m: StoryMadeItem): string {
  if (m.kind === 'milestone') return 'check';
  if (m.kind === 'file') return 'folder';
  if (m.kind === 'action') return /mail/i.test(m.title) ? 'mail' : /account|api/i.test(m.title) ? 'key' : /bought|purchase/i.test(m.title) ? 'coins' : 'external';
  return 'sparkles';
}

/** Things with a picture lead, each group newest first, so the gallery shows work rather than icons. */
export function galleryOrder(items: StoryMadeItem[]): StoryMadeItem[] {
  return [...items].sort((a, b) => Number(hasPicture(b)) - Number(hasPicture(a)));
}
/** SVG is left out: it can carry script and is not a photo of the work. */
export function isImageFile(m: Pick<StoryMadeItem, 'filePath' | 'mimeType'>): boolean {
  // A showcased file arrives without a type, so its extension decides.
  return !!m.filePath && (m.mimeType ? /^image\/(png|jpe?g|webp|gif)$/i.test(m.mimeType) : /\.(png|jpe?g|webp|gif)$/i.test(m.filePath));
}
export const hasPicture = (m: StoryMadeItem) => !!m.artifactID || isImageFile(m);
export const artifactPath = (stewardID: string, artifactID: string) => `/demiurge/artifacts/get?${new URLSearchParams({ stewardID, artifactID })}`;

/** The latest screen as something that can be enlarged and saved like anything else it made. */
export function latestScreen(story: StoryView | null): StoryMadeItem | null {
  return story?.now.artifactID ? {
    kind: 'highlight', title: 'Latest screen', detail: story.now.text, at: story.now.pictureAt ?? story.generatedAt, count: 1,
    by: story.now.by, artifactID: story.now.artifactID, filePath: null, mimeType: null,
  } : null;
}

/** A steady colour and letter for a Steward that has no picture yet. */
export function face(name: string): { letter: string; hue: number } {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return { letter: (name.trim()[0] ?? '?').toUpperCase(), hue: [252, 200, 168, 32, 330, 216][h % 6] };
}

// ───────────────────────────── figures ─────────────────────────────

/** One short figure: a number, its trend (or a share of 100), and a few words. */
export interface DmFigure {
  label: string; value: string; sub: string; title?: string; change?: string; good?: 'yes' | 'no';
  trend?: number[]; bars?: boolean; share?: number | null; low?: boolean;
}
const RANGE_WORDS: Record<string, string> = { '1h': 'last hour', '24h': 'last 24 hours', '7d': 'last 7 days' };
export const rangeWords = (key: string) => RANGE_WORDS[key] ?? 'this period';
const turns = (s: OverviewPoint) => (s.completed ?? 0) + (s.failed ?? 0) + (s.deferred ?? 0) + (s.cancelled ?? 0);
const spent = (s: OverviewPoint) => (s.spendUsd ?? 0) + (s.moneySpendUsd ?? 0);

export function fleetFigures(data: OverviewSnapshot): DmFigure[] {
  const live = data.stewards.filter(p => p.status !== 'Archived'), series = data.series ?? [], when = rangeWords(data.range.key);
  const stones = live.flatMap(p => p.milestones ?? []);
  const wait = !!data.historicalLoading, rate = data.execution.productiveRate;
  return [
    { label: 'Steps finished', value: wait ? '…' : fmtInt(data.completedSteps), sub: when, trend: series.map(s => s.completedSteps ?? 0), bars: true },
    { label: 'Agent turns', value: wait ? '…' : fmtInt(series.reduce((n, s) => n + turns(s), 0)), sub: rate == null ? when : `${Math.round(rate)}% moved work on`, trend: series.map(turns) },
    ...(stones.length ? [{ label: 'Milestones', value: `${doneCount(stones)} of ${stones.length}`, sub: 'across every Steward', share: roadPercent(stones) }] : []),
    { label: 'Spent', value: wait ? '…' : dmUsd(data.modelSpendUsd + data.externalSpendUsd), sub: data.externalSpendUsd > 0 ? `${dmUsd(data.modelSpendUsd)} models, ${dmUsd(data.externalSpendUsd)} other` : 'all on models', trend: series.map(spent) },
  ];
}

export function stewardFigures(p: OverviewSteward, rangeKey: string, now: number): DmFigure[] {
  const out: DmFigure[] = [], when = rangeWords(rangeKey), wait = p.historicalReady === false;
  const r = p.result;
  if (r && r.value != null && r.selection !== 'fallback') {
    const good = resultTone(r);
    out.push({ label: r.name, value: resultValue(r), change: r.delta ? `${r.delta > 0 ? '+' : ''}${amount(r.delta, r.format)}` : undefined, good: good === 'work' ? 'yes' : good === 'fault' ? 'no' : undefined,
      sub: r.stale ? 'not updated lately' : when, trend: (r.history ?? []).map(h => h.value), title: r.rationale || undefined });
  }
  out.push({ label: 'Spent', value: wait ? '…' : dmUsd((p.rangeSpendUsd ?? 0) + (p.rangeMoneySpendUsd ?? 0)), sub: `${dmUsd((p.tokenSpendUsd ?? 0) + (p.moneySpendUsd ?? 0))} in all`, trend: (p.series ?? []).map(spent) });
  if (isUnlimited(p.tokenBudgetUsd)) out.push({ label: 'Budget left', value: 'No limit', sub: '' });
  else if (p.tokenBudgetUsd > 0) {
    const left = Math.max(0, p.tokenBudgetUsd - p.tokenSpendUsd), share = (100 * left) / p.tokenBudgetUsd, days = p.budgetDaysRemaining;
    out.push({ label: 'Budget left', value: dmUsd(left), sub: days != null ? `lasts about ${Math.max(0, Math.round(days))} ${Math.round(days) === 1 ? 'day' : 'days'}` : `of ${dmUsd(p.tokenBudgetUsd)}`, share, low: share < 15 });
  }
  out.push({ label: 'Steps finished', value: wait ? '…' : fmtInt(p.completedSteps ?? 0), sub: when, trend: (p.series ?? []).map(s => s.completedSteps ?? 0), bars: true });
  const stones = p.milestones ?? [];
  if (stones.length) out.push({ label: 'Milestones', value: `${doneCount(stones)} of ${stones.length}`, sub: p.expectedFinishAt ? `done about ${shortDate(p.expectedFinishAt, now)}` : 'no finish date yet', share: roadPercent(stones) });
  return out;
}

/** "$2.70 · 2 agents": the small print under a Steward on the map. */
export function mapSmall(p: OverviewSteward): string {
  const parts = p.historicalReady === false ? [] : [dmUsd((p.rangeSpendUsd ?? 0) + (p.rangeMoneySpendUsd ?? 0))];
  if (p.workingAgents) parts.push(`${p.workingAgents} ${p.workingAgents === 1 ? 'agent' : 'agents'}`);
  return parts.join(' · ');
}
export const turnTrend = (p: OverviewSteward) => (p.series ?? []).map(turns);

const AGENT_ORDER = ['working', 'waiting', 'sleeping', 'done', 'stopped'];
/** The team, busiest first, each with what it is doing in a word or two. */
export function teamRows(p: OverviewSteward | null, now: number): { name: string; state: string; words: string }[] {
  return [...(p?.agents ?? [])].sort((a, b) => AGENT_ORDER.indexOf(a.state) - AGENT_ORDER.indexOf(b.state)).map(a => {
    const mins = a.nextWakeAt ? Math.round((Date.parse(a.nextWakeAt) - now) / 60_000) : null;
    const next = mins == null ? '' : mins < 1 ? ', back any moment' : mins < 90 ? `, back in ${mins}m` : `, back in ${Math.round(mins / 60)}h`;
    return { name: a.name, state: a.state, words: a.state === 'sleeping' ? `Resting${next}` : ({ working: 'Working', waiting: 'Waiting its turn', done: 'Finished', stopped: 'Stopped' } as Record<string, string>)[a.state] ?? a.state };
  });
}
