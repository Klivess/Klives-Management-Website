/**
 * Server health: the shapes the server sends (HealthModels.cs, as camelCase JSON) and every rule for
 * turning them into what the page says and draws. No Vue and no requests in here. State and polling
 * live in composables/useServerHealth.ts.
 *
 * Two rules run through all of it. A figure the server did not give is "Not known", never zero. And
 * a share of the processor is always of the whole machine, so the parts of the bar add up to it.
 */
import { fmtDuration, fmtInt, isNum, type Tone } from '~/scripts/adminConsole';

// ───────────────────────────── payloads ─────────────────────────────

export type HealthTone = 'ok' | 'warn' | 'crit' | 'unknown';
export type ConsumerKind = 'service' | 'runtime' | 'program' | 'system';

export interface ConsumerActivity { name: string; cpu5mPct: number; alloc5mMBPerSec: number }

export interface Consumer {
  key: string;
  kind: ConsumerKind | string;
  name: string;
  about?: string | null;
  cpuPct: number;
  cpu5mPct: number;
  memoryMB?: number | null;
  /** What it has asked Windows for, wherever that is now: in memory or in the page file. */
  claimedMB?: number | null;
  allocMBPerSec?: number | null;
  alloc5mMBPerSec?: number | null;
  ioMBPerSec?: number | null;
  exceptionsPerMin?: number | null;
  processes: number;
  threads: number;
  /** It was busy within the last five minutes, but has ended since or does next to nothing now. */
  gone?: boolean;
  startedByOmnipotent: boolean;
  activities: ConsumerActivity[];
}

export interface MachineInfo {
  name: string;
  os: string;
  processor: string;
  cores: number;
  logicalProcessors: number;
  memoryTotalMB: number;
  bootedMs: number;
  omnipotentStartedMs: number;
}

export interface CpuNow {
  pct: number;
  avg5mPct: number;
  kernelPct: number;
  interruptPct: number;
  omnipotentPct: number;
  corePct: number[];
  waitingThreads?: number | null;
  speedLimitPct?: number | null;
  maxMHz?: number | null;
}

/** Null is what Windows did not say. */
export interface MemoryNow {
  totalMB: number | null;
  availableMB: number | null;
  usedPct: number | null;
  /** What programs have claimed, in memory or in the page file. */
  commitMB: number | null;
  /** What Windows can hand out with the page file as it is now, and once that has grown as far as it may. */
  commitLimitMB: number | null;
  commitCeilingMB?: number | null;
  cacheMB: number | null;
  kernelMB: number | null;
  hardFaultsPerSec: number | null;
  omnipotentMB: number | null;
}

export interface DiskNow {
  index: number;
  name: string;
  drives: string[];
  busyPct: number;
  /** These three over five minutes. Null until there are four of them. */
  busy5mPct?: number | null;
  wait5mMs?: number | null;
  moved5mMBPerSec?: number | null;
  readMBPerSec: number;
  writeMBPerSec: number;
  readLatencyMs?: number | null;
  writeLatencyMs?: number | null;
  requestsPerSec: number;
  queue: number;
}

export interface AdapterNow { name: string; description: string; speedMbps: number; inMBPerSec: number; outMBPerSec: number; errors: number }
export interface NetworkNow { inMBPerSec: number; outMBPerSec: number; resentPct?: number | null; connections?: number | null; adapters: AdapterNow[] }

export interface GcReason { reason: string; count: number; full: number }
export interface RuntimeNow {
  privateMB: number;
  workingSetMB: number;
  heapMB: number;
  heapFreeMB: number;
  largeObjectsMB: number;
  allocMBPerSec: number;
  /** Over five minutes, whoever allocated it. */
  alloc5mMBPerSec?: number | null;
  gcPausePct: number;
  gcPauseLongestMs: number;
  fullGcPerMin: number;
  gcReasons: GcReason[];
  threads?: number | null;
  poolThreads?: number | null;
  poolWaiting?: number | null;
  handles?: number | null;
  lockWaitsPerSec: number;
  exceptionsPerSec: number;
}

export interface MonitorCost { cpuPct: number; switchesPerSec: number; accountedPct: number }
export interface HealthVerdict { tone: HealthTone | string; title: string; detail?: string | null }

export interface VolumeNow {
  drive: string;
  label?: string | null;
  totalGB: number;
  freeGB: number;
  usedPct: number;
  growthGBPerDay?: number | null;
  fullInDays?: number | null;
}

export interface IncidentCause { key: string; name: string; kind: string; pct: number; activity?: string | null }
export interface Incident {
  id: number;
  kind: string;
  subject: string;
  severity: 'warn' | 'crit' | string;
  title: string;
  detail: string;
  advice?: string | null;
  startedMs: number;
  endedMs?: number | null;
  peak?: number | null;
  unit?: string | null;
  causes: IncidentCause[];
  notified: boolean;
}

export interface HealthNow {
  atMs: number;
  stepSeconds: number;
  machine: MachineInfo;
  verdict: HealthVerdict;
  cpu: CpuNow;
  memory: MemoryNow;
  disks: DiskNow[];
  volumes: VolumeNow[];
  network: NetworkNow;
  runtime: RuntimeNow;
  temperatureC?: number | null;
  consumers: Consumer[];
  open: Incident[];
  /** Over, but recent enough for the verdict to speak of them. */
  lately?: Incident[];
  monitor: MonitorCost;
}

export interface PhysicalDisk {
  index: number;
  name: string;
  type?: string | null;
  sizeGB: number;
  drives: string[];
  health: HealthTone | string;
  healthDetail?: string | null;
  temperatureC?: number | null;
  /** The disk's own alarm about its heat. */
  saysTooHot?: boolean;
  /** Where the disk itself says it gets too hot. */
  warnAtC?: number | null;
  wearPct?: number | null;
  powerOnHours?: number | null;
  readErrors?: number | null;
  writeErrors?: number | null;
}
export interface MemoryModule { slot: string; sizeGB: number | null; speedMHz?: number | null; maker?: string | null }
export interface TemperatureReading { name: string; celsius: number; isDisk?: boolean }
/** `about`: the disk or part, by name. `backMs`: for one that took the server down, when it was up again. */
export interface MachineEvent { atMs: number; kind: string; severity: string; title: string; detail?: string | null; about?: string | null; backMs?: number | null; count: number }

export interface HardwareReport {
  atMs: number;
  disks: PhysicalDisk[];
  memory: MemoryModule[];
  temperatures: TemperatureReading[];
  events: MachineEvent[];
  /** How far back Windows' log could be read. Null when it would not open. */
  eventsFromMs?: number | null;
  restartPending: boolean;
  restartReasons: string[];
  lastWindowsUpdateMs?: number | null;
  lastWindowsUpdate?: string | null;
  model?: string | null;
  bios?: string | null;
  powerPlan?: string | null;
  onBattery?: boolean | null;
  notKnown: string[];
}

export interface VolumeHistory { now: VolumeNow; t: number[]; freeGB: number[] }
export interface FolderSize { name: string; sizeGB: number; files: number; weekChangeGB?: number | null }
export interface StorageReport {
  volumes: VolumeHistory[];
  folders: FolderSize[];
  foldersAtMs?: number | null;
  foldersScanSeconds?: number | null;
  foldersSkipped: number;
}

/** `sinceMs`: when watching began. */
export interface IncidentReport { incidents: Incident[]; sinceMs?: number | null }

export type Nullable = number | null;
export interface UsageSeries { key: string; name: string; kind: string; cpuPct: Nullable[] }
export interface UsageTotal {
  key: string;
  name: string;
  kind: string;
  cpuPct: number;
  peakCpuPct: number;
  memoryMB?: number | null;
  peakMemoryMB?: number | null;
  allocMBPerSec?: number | null;
  ioMBPerSec?: number | null;
}
export interface UsageHistory { stepSeconds: number; t: number[]; series: UsageSeries[]; totals: UsageTotal[] }
export interface HistoryReport {
  range: string;
  fromMs: number;
  toMs: number;
  stepSeconds: number;
  t: number[];
  avg: Record<string, Nullable[]>;
  peak: Record<string, Nullable[]>;
  usage: UsageHistory;
  starts: number[];
  incidents: Incident[];
  /** Before this only the most serious and the longest are among them. Null when none was left out. */
  incidentsFromMs?: number | null;
  /** What went wrong before the last start could not be read, so some may be missing. */
  incidentsUnread?: boolean;
}

export type HistoryRange = '1h' | '6h' | '24h' | '7d' | '30d' | '1y';
export const HISTORY_RANGES: { value: HistoryRange; label: string; words: string }[] = [
  { value: '1h', label: '1h', words: 'the last hour' },
  { value: '6h', label: '6h', words: 'the last 6 hours' },
  { value: '24h', label: '24h', words: 'the last 24 hours' },
  { value: '7d', label: '7d', words: 'the last 7 days' },
  { value: '30d', label: '30d', words: 'the last 30 days' },
  { value: '1y', label: '1y', words: 'the last year' },
];
export const rangeWords = (range: string) => HISTORY_RANGES.find(option => option.value === range)?.words ?? 'this time';

// ───────────────────────────── wording ─────────────────────────────

export const NOT_KNOWN = 'Not known';

/** 100% · 41% · 4.1% · 0.3% · under 0.1%. */
export function pctText(value: unknown): string {
  if (!isNum(value)) return NOT_KNOWN;
  if (value <= 0) return '0%';
  if (value < 0.1) return 'under 0.1%';
  if (value >= 9.95) return `${Math.round(value)}%`;
  return `${value.toFixed(1).replace(/\.0$/, '')}%`;
}

export function sizeText(megabytes: unknown): string {
  if (!isNum(megabytes)) return NOT_KNOWN;
  if (megabytes >= 1024) return `${(megabytes / 1024).toFixed(1)} GB`;
  if (megabytes > 0 && megabytes < 1) return 'under 1 MB';
  return `${Math.round(megabytes)} MB`;
}

export function rateText(megabytesPerSecond: unknown): string {
  if (!isNum(megabytesPerSecond)) return NOT_KNOWN;
  if (megabytesPerSecond <= 0) return '0 MB/s';
  if (megabytesPerSecond < 0.1) return 'under 0.1 MB/s';
  if (megabytesPerSecond >= 1024) return `${(megabytesPerSecond / 1024).toFixed(1)} GB/s`;
  return `${megabytesPerSecond >= 9.95 ? Math.round(megabytesPerSecond) : megabytesPerSecond.toFixed(1)} MB/s`;
}

export function gbText(gigabytes: unknown): string {
  if (!isNum(gigabytes)) return NOT_KNOWN;
  if (gigabytes === 0) return '0 GB';
  if (gigabytes >= 1000) return `${(gigabytes / 1024).toFixed(2)} TB`;
  if (gigabytes >= 99.95) return `${Math.round(gigabytes)} GB`;
  if (gigabytes > 0 && gigabytes < 0.1) return `${Math.max(1, Math.round(gigabytes * 1024))} MB`;
  return `${gigabytes.toFixed(1)} GB`;
}

export function msText(milliseconds: unknown): string {
  if (!isNum(milliseconds)) return NOT_KNOWN;
  if (milliseconds >= 1000) return `${(milliseconds / 1000).toFixed(1)} s`;
  return `${milliseconds >= 10 ? Math.round(milliseconds) : milliseconds.toFixed(1)} ms`;
}

export const heatText = (celsius: unknown) => (isNum(celsius) ? `${Math.round(celsius)} °C` : NOT_KNOWN);

/** A figure of so many a minute: 42 · 0.6 · under 0.1. */
export function perMinuteText(value: unknown): string {
  if (!isNum(value)) return NOT_KNOWN;
  if (value <= 0) return '0';
  if (value < 0.1) return 'under 0.1';
  return value >= 9.95 ? fmtInt(value) : value.toFixed(1).replace(/\.0$/, '');
}

function collectionsText(perMinute: unknown): string {
  const text = perMinuteText(perMinute);
  return text === NOT_KNOWN ? 'how many full collections ran is not known' : `${text} full ${text === '1' ? 'collection' : 'collections'} a minute`;
}

export function countText(count: number, one: string, many = `${one}s`): string {
  return `${fmtInt(count)} ${count === 1 ? one : many}`;
}

/** "a, b and c". */
export function listText(items: string[]): string {
  if (items.length < 2) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

export function clockText(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function isSameDay(a: number, b: number): boolean {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

/** "14:05" today, "Tue 14:05" this week, "3 Dec 14:05" before that. */
export function whenText(ms: number, now: number): string {
  if (isSameDay(ms, now)) return clockText(ms);
  const day = now - ms < 6 * 86_400_000 && now >= ms
    ? new Date(ms).toLocaleDateString('en-GB', { weekday: 'short' })
    : new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(new Date(ms).getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}) });
  return `${day} ${clockText(ms)}`;
}

/** "14:05 today", "21 December", "21 December 2025". For how far back something is known. */
export function dayText(ms: number, now: number): string {
  if (isSameDay(ms, now)) return `${clockText(ms)} today`;
  const sameYear = new Date(ms).getFullYear() === new Date(now).getFullYear();
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) });
}

/** The time a list of 30 days really covers: "in the last 30 days", "since 21 December". Null when the server does not say. */
export function coveredWords(sinceMs: number | null | undefined, now: number): string | null {
  if (!isNum(sinceMs) || sinceMs <= 0) return null;
  // Half a day of leeway: a log read this morning reaches 30 days back from then.
  return now - sinceMs >= 29.5 * 86_400_000 ? 'in the last 30 days' : `since ${dayText(sinceMs, now)}`;
}

export const toneOf = (tone: string | null | undefined): Tone => (tone === 'ok' || tone === 'warn' || tone === 'crit' ? tone : 'neutral');

// ───────────────────────────── who is which colour ─────────────────────────────

/**
 * Colour says who, and stays with them: a consumer keeps its colour whatever its rank. Omnipotent's
 * services are the cool family (blue to teal to violet), other programs the plum one, and everything
 * that is nobody's in particular is grey. A colour is never handed out twice: when a family runs out,
 * the rest of it shares one muted tone. Green, amber and red stay out of it: in this console they mean
 * state. Checked with the palette validator on the panel surface: neighbours in slot order are
 * at least 16 apart (OKLab) and 11 under the two common colour blindnesses.
 */
export interface Paint { fill: string; ink: 'light' | 'dark' }

const SERVICE_PAINT: Paint[] = [
  { fill: '#3f86ee', ink: 'light' },
  { fill: '#1fb4a6', ink: 'dark' },
  { fill: '#6a55d2', ink: 'light' },
  { fill: '#45a4ee', ink: 'dark' },
  { fill: '#0f8f83', ink: 'light' },
  { fill: '#9a8ede', ink: 'dark' },
  { fill: '#1b78a8', ink: 'light' },
];
const PROGRAM_PAINT: Paint[] = [
  { fill: '#cf6bd6', ink: 'dark' },
  { fill: '#9b3f9e', ink: 'light' },
  { fill: '#d95a86', ink: 'dark' },
];
/** Services and programs without a colour of their own. */
const SERVICE_REST: Paint = { fill: '#4b6884', ink: 'light' };
const PROGRAM_REST: Paint = { fill: '#7c5886', ink: 'light' };
/** Omnipotent as a whole, which is none of its services. */
const OMNIPOTENT_PAINT: Paint = { fill: '#9dbdf4', ink: 'dark' };
const GC_PAINT: Paint = { fill: '#c9cfc4', ink: 'dark' };
const RUNTIME_PAINT: Paint = { fill: '#a3ab9d', ink: 'dark' };
const WINDOWS_PAINT: Paint = { fill: '#747c70', ink: 'light' };
const CACHE_PAINT: Paint = { fill: '#3d463b', ink: 'light' };
const REST_PAINT: Paint = { fill: '#50584d', ink: 'light' };
const IDLE_PAINT: Paint = { fill: 'transparent', ink: 'light' };

/** The usual heavy users have a colour of their own, so it is the same on every visit and every device. */
const FIXED_SLOT: Record<string, number> = {
  'service:OmniscienceV3': 0,
  'service:Demiurge': 1,
  'service:KliveAPI': 2,
  'service:KliveAgent': 3,
  'service:OmniTrader': 4,
  'service:MemeScraper': 5,
  'service:KliveLLM': 6,
  'program:chrome': 0,
  'program:vmmemwsl': 1,
  'program:vmmem': 1,
};

export type SlotBook = Record<string, number>;

const familyOf = (kind: string) => (kind === 'service' ? SERVICE_PAINT : kind === 'program' ? PROGRAM_PAINT : null);

/** "Everything else" and "small programs" are not somebody. */
const isMany = (key: string) => key.startsWith('rest') || key === 'program:other-programs' || key === 'omnipotent';

/** Gives newcomers a free colour of their family, first come first served, and never changes one already given. */
export function claimSlots(book: SlotBook, wanted: { key: string; kind: string }[]): SlotBook {
  let next: SlotBook | null = null;
  for (const item of wanted) {
    const family = familyOf(item.kind);
    const taken = next ?? book;
    if (!family || taken[item.key] != null || isMany(item.key)) continue;
    const sameFamily = (key: string) => familyOf(key.slice(0, key.indexOf(':'))) === family;
    const held = new Set<number>();
    // Kept for the usual heavy users, whether they are running or not.
    for (const key of Object.keys(FIXED_SLOT)) if (sameFamily(key) && key !== item.key) held.add(FIXED_SLOT[key]);
    for (const key of Object.keys(taken)) if (sameFamily(key)) held.add(taken[key]);
    const slot = FIXED_SLOT[item.key] ?? family.findIndex((_, index) => !held.has(index));
    if (slot < 0) continue;
    next = next ?? { ...book };
    next[item.key] = slot;
  }
  return next ?? book;
}

export function paintOf(key: string, kind: string, book: SlotBook): Paint {
  if (key === 'omnipotent') return OMNIPOTENT_PAINT;
  const family = familyOf(kind);
  if (family) return family[book[key] ?? FIXED_SLOT[key] ?? -1] ?? (kind === 'service' ? SERVICE_REST : PROGRAM_REST);
  if (key === 'runtime:gc') return GC_PAINT;
  if (kind === 'runtime') return RUNTIME_PAINT;
  if (kind === 'system') return WINDOWS_PAINT;
  return REST_PAINT;
}

// ───────────────────────────── the machine as one bar ─────────────────────────────

export type ShareMode = 'cpu' | 'memory' | 'churn';
export const SHARE_MODES: { value: ShareMode; label: string }[] = [
  { value: 'cpu', label: 'Processor' },
  { value: 'memory', label: 'Memory' },
  { value: 'churn', label: 'Memory churn' },
];

export type GroupId = 'service' | 'omnipotent' | 'gc' | 'runtime' | 'program' | 'system' | 'rest' | 'cache' | 'free';

export interface ShareRow {
  key: string;
  name: string;
  /** A few words under the name: what is behind it, or what it is. */
  sub: string;
  group: GroupId;
  paint: Paint;
  value: number;
  /** Part of the whole bar, 0 to 100. */
  share: number;
  valueText: string;
  secondText: string;
  consumer: Consumer | null;
}

export interface ShareBlock {
  key: string;
  name: string;
  group: GroupId;
  paint: Paint;
  /** Width as part of the bar. */
  share: number;
  valueText: string;
  /** Row it opens. Null for a block that is several things, or nobody's. */
  row: string | null;
}

export interface ShareGroup { id: GroupId; label: string; value: number; share: number; valueText: string; fills: string[] }
export interface ShareTick { at: number; label: string }

export interface ShareView {
  mode: ShareMode;
  figure: string;
  figureUnit: string;
  sentence: string;
  asides: string[];
  columns: [string, string];
  rows: ShareRow[];
  blocks: ShareBlock[];
  groups: ShareGroup[];
  ticks: ShareTick[];
  notes: string[];
  empty: string | null;
}

const GROUP_LABEL: Record<GroupId, string> = {
  service: 'Omnipotent’s services',
  omnipotent: 'Omnipotent',
  gc: 'Garbage collection',
  runtime: 'Rest of Omnipotent',
  program: 'Other programs',
  system: 'Windows',
  rest: 'Not put to a name',
  cache: 'File cache',
  free: 'Idle',
};
const UNPLACED_LABEL = 'Not put to a service';
const FOLD_LABEL: Partial<Record<GroupId, string>> = { service: 'more services', program: 'more programs', system: 'more parts of Windows', runtime: 'more parts of Omnipotent' };
/** Below this a block is a sliver nobody can point at; two or more of them are drawn as one. */
const FOLD_BELOW = 0.9;

function groupOf(consumer: { key: string; kind: string }): GroupId {
  if (consumer.key === 'runtime:gc') return 'gc';
  const kind = consumer.kind;
  return kind === 'service' || kind === 'runtime' || kind === 'program' ? kind : 'system';
}

/** How long the five-minute figures really cover: less, just after Omnipotent started. */
export function spanWords(now: HealthNow): string {
  const up = now.atMs - now.machine.omnipotentStartedMs;
  if (now.machine.omnipotentStartedMs > 0 && up >= 0 && up < 290_000) return `since Omnipotent started ${fmtDuration(up / 1000)} ago`;
  return 'over the last five minutes';
}
export const isJustStarted = (now: HealthNow) => spanWords(now).startsWith('since');

/** The route or job behind a service, in a few words. */
export function activityWords(consumer: Consumer, by: 'cpu' | 'churn' = 'cpu'): string {
  const measure = (activity: ConsumerActivity) => (by === 'cpu' ? activity.cpu5mPct : activity.alloc5mMBPerSec);
  const whole = by === 'cpu' ? consumer.cpu5mPct : consumer.alloc5mMBPerSec ?? 0;
  const top = [...(consumer.activities ?? [])].sort((a, b) => measure(b) - measure(a))[0];
  if (!top || whole <= 0 || measure(top) <= 0) return '';
  if (measure(top) / whole < 0.4) return `${top.name} and others`;
  return `mostly ${top.name === 'Background work' ? 'background work' : top.name}`;
}

function describe(consumer: Consumer, by: 'cpu' | 'churn' = 'cpu'): string {
  if (consumer.gone) return 'has ended or gone quiet since';
  if (consumer.kind === 'service') return activityWords(consumer, by);
  if (consumer.about) return consumer.about;
  return consumer.processes > 1 ? countText(consumer.processes, 'process', 'processes') : '';
}

/** Blocks in reading order: group by group, largest first, the slivers of a group drawn as one. */
function blocksOf(rows: ShareRow[], order: GroupId[], text: (value: number) => string): ShareBlock[] {
  const blocks: ShareBlock[] = [];
  for (const group of order) {
    const members = rows.filter(row => row.group === group && row.share > 0);
    const small = members.filter(row => row.share < FOLD_BELOW);
    const folded = small.length > 1 ? small : [];
    for (const row of members) {
      if (folded.includes(row)) continue;
      blocks.push({ key: row.key, name: row.name, group, paint: row.paint, share: row.share, valueText: row.valueText, row: row.key });
    }
    if (!folded.length) continue;
    const share = folded.reduce((sum, row) => sum + row.share, 0);
    blocks.push({
      key: `more:${group}`,
      name: `${folded.length} ${FOLD_LABEL[group] ?? 'more'}`,
      group,
      paint: group === 'service' ? SERVICE_REST : group === 'program' ? PROGRAM_REST : folded[0].paint,
      share,
      valueText: text(folded.reduce((sum, row) => sum + row.value, 0)),
      row: null,
    });
  }
  return blocks;
}

function groupsOf(blocks: ShareBlock[], rows: ShareRow[], order: GroupId[], text: (value: number) => string, labels: Partial<Record<GroupId, string>> = {}): ShareGroup[] {
  const groups: ShareGroup[] = [];
  for (const id of order) {
    const mine = blocks.filter(block => block.group === id);
    if (!mine.length) continue;
    const value = rows.filter(row => row.group === id).reduce((sum, row) => sum + row.value, 0);
    groups.push({ id, label: labels[id] ?? GROUP_LABEL[id], value, share: mine.reduce((sum, block) => sum + block.share, 0), valueText: text(value), fills: [...new Set(mine.map(block => block.paint.fill))].slice(0, 3) });
  }
  return groups;
}

/** A block that belongs to nobody: idle time, free memory, the part no name could be put to. */
function plainRow(key: string, name: string, group: GroupId, paint: Paint, value: number, share: number, text: string): ShareRow {
  return { key, name, sub: '', group, paint, value, share, valueText: text, secondText: '', consumer: null };
}

export function processorView(now: HealthNow, book: SlotBook): ShareView {
  const order: GroupId[] = ['service', 'gc', 'runtime', 'program', 'system', 'rest', 'free'];
  const consumers = [...now.consumers].sort((a, b) => b.cpu5mPct - a.cpu5mPct || b.cpuPct - a.cpuPct);
  const named = consumers.reduce((sum, consumer) => sum + Math.max(0, consumer.cpu5mPct), 0);
  const used = Math.max(Math.min(100, now.cpu.avg5mPct), named);
  // Two measurements that never line up exactly: readings can add up to a hair over the machine.
  const whole = Math.max(100, used);
  const rows: ShareRow[] = consumers.map(consumer => ({
    key: consumer.key,
    name: consumer.name,
    sub: describe(consumer),
    group: groupOf(consumer),
    paint: paintOf(consumer.key, consumer.kind, book),
    value: consumer.cpu5mPct,
    share: (Math.max(0, consumer.cpu5mPct) / whole) * 100,
    valueText: pctText(consumer.cpu5mPct),
    secondText: pctText(consumer.cpuPct),
    consumer,
  }));
  const hole = used - named;
  const nobody = [
    ...(hole >= 0.5 ? [plainRow('rest', GROUP_LABEL.rest, 'rest', REST_PAINT, hole, (hole / whole) * 100, pctText(hole))] : []),
    plainRow('idle', 'Idle', 'free', IDLE_PAINT, whole - used, ((whole - used) / whole) * 100, pctText(whole - used)),
  ];
  const blocks = blocksOf([...rows, ...nobody], order, pctText);

  const cores = now.machine.logicalProcessors || now.cpu.corePct.length || now.machine.cores || 0;
  const ticks: ShareTick[] = cores > 1 && cores <= 8
    ? Array.from({ length: cores + 1 }, (_, index) => ({ at: (index / cores) * 100, label: index === 0 ? '0' : index === cores ? `all ${cores} cores` : index === 1 ? '1 core' : `${index} cores` }))
    : [0, 25, 50, 75, 100].map(at => ({ at, label: `${at}%` }));

  const asides = [`${pctText(now.cpu.pct)} right now`];
  if (now.cpu.waitingThreads && now.cpu.waitingThreads >= 1) asides.push(`${countText(now.cpu.waitingThreads, 'thread')} waiting for a free core`);
  if (isNum(now.cpu.speedLimitPct) && now.cpu.speedLimitPct < 97) asides.push(`held to ${pctText(now.cpu.speedLimitPct)} of full speed`);
  if (now.cpu.interruptPct >= 3) asides.push(`${pctText(now.cpu.interruptPct)} on hardware interrupts`);

  return {
    mode: 'cpu',
    figure: pctText(Math.min(100, now.cpu.avg5mPct)),
    figureUnit: 'of the processor',
    sentence: `In use, on average ${spanWords(now)}.`,
    asides,
    columns: [isJustStarted(now) ? 'Since start' : 'Five minutes', 'Right now'],
    rows,
    blocks,
    groups: groupsOf(blocks, [...rows, ...nobody], order, pctText),
    ticks,
    notes: [],
    empty: rows.length ? null : 'Nobody has been measured yet. The first figures come with the second reading.',
  };
}

export function memoryView(now: HealthNow, book: SlotBook): ShareView {
  const { memory } = now;
  const order: GroupId[] = ['omnipotent', 'program', 'system', 'rest', 'cache', 'free'];
  const total = memory.totalMB || now.machine.memoryTotalMB || 1;
  // Without these only what the programs report themselves is known. The rest is then neither called used nor free.
  const known = isNum(memory.totalMB) && isNum(memory.availableMB);
  const available = Math.max(0, memory.availableMB ?? 0);
  const cache = Math.min(Math.max(0, memory.cacheMB ?? 0), available);
  const free = available - cache;
  const used = Math.max(0, total - available);

  interface Held { key: string; name: string; sub: string; group: GroupId; paint: Paint; mb: number | null; consumer: Consumer | null }
  const held: Held[] = [{
    key: 'omnipotent', name: 'Omnipotent', sub: 'all of its services together', group: 'omnipotent', paint: OMNIPOTENT_PAINT, mb: memory.omnipotentMB, consumer: null,
  }];
  for (const consumer of now.consumers) {
    // Windows' own share is kernelMB, below; the kernel's row would count it twice.
    if ((consumer.kind !== 'program' && consumer.kind !== 'system') || consumer.key === 'system:system' || !isNum(consumer.memoryMB) || consumer.memoryMB <= 0) continue;
    held.push({ key: consumer.key, name: consumer.name, sub: describe(consumer), group: groupOf(consumer), paint: paintOf(consumer.key, consumer.kind, book), mb: consumer.memoryMB, consumer });
  }
  if (memory.kernelMB) held.push({ key: 'kernel', name: 'Windows itself', sub: 'its own working memory and drivers', group: 'system', paint: WINDOWS_PAINT, mb: memory.kernelMB, consumer: null });
  held.sort((a, b) => (b.mb ?? 0) - (a.mb ?? 0));

  // What programs hold can be more than what is in memory, when some of it sits in the page file.
  const named = held.reduce((sum, item) => sum + (item.mb ?? 0), 0);
  const squeeze = named > used && named > 0 ? used / named : 1;
  const rows: ShareRow[] = held.map(item => ({
    key: item.key, name: item.name, sub: item.sub, group: item.group, paint: item.paint,
    value: item.mb ?? 0, share: (((item.mb ?? 0) * squeeze) / total) * 100, valueText: sizeText(item.mb), secondText: pctText(item.mb == null ? null : (item.mb / total) * 100), consumer: item.consumer,
  }));
  const hole = Math.max(0, used - named);
  const part = (key: string, name: string, group: GroupId, paint: Paint, mb: number) => plainRow(key, name, group, paint, mb, (mb / total) * 100, sizeText(mb));
  const nobody = !known ? [part('unknown', NOT_KNOWN, 'free', IDLE_PAINT, hole)] : [
    ...(hole >= total * 0.01 ? [part('rest', 'Shared between programs', 'rest', REST_PAINT, hole)] : []),
    ...(cache > 0 ? [part('cache', 'File cache', 'cache', CACHE_PAINT, cache)] : []),
    part('free', 'Free', 'free', IDLE_PAINT, free),
  ];
  const blocks = blocksOf([...rows, ...nobody], order, sizeText);

  const totalGB = total / 1024;
  const step = [1, 2, 4, 8, 16, 32, 64, 128].find(size => totalGB / size <= 6) ?? 256;
  const ticks: ShareTick[] = [];
  for (let at = 0; at <= totalGB * 1.001; at += step) {
    // The last mark is the whole of memory; one just short of it would print over it.
    if (at < totalGB * 0.93) ticks.push({ at: (at / totalGB) * 100, label: at === 0 ? '0' : `${at} GB` });
  }
  ticks.push({ at: 100, label: `all ${Math.round(totalGB)} GB` });

  const asides = known ? [`${sizeText(used)} of ${sizeText(total)}`] : [];
  if (memory.commitLimitMB) {
    const ceiling = Math.max(memory.commitLimitMB, memory.commitCeilingMB ?? 0);
    asides.push(`${sizeText(memory.commitMB)} promised to programs, of ${sizeText(ceiling)} with the page file${ceiling > memory.commitLimitMB * 1.01 ? ' at its largest' : ''}`);
  }
  if ((memory.hardFaultsPerSec ?? 0) >= 50) asides.push(`${fmtInt(memory.hardFaultsPerSec)} reads a second to fetch memory back from disk`);

  const notes = ['Omnipotent is one block: its services share one memory, so it cannot honestly be divided between them. Memory churn shows which of them allocate.'];
  if (squeeze < 0.97) notes.push('Together these hold more than is in memory: the rest of it sits in the page file on disk. The blocks are drawn to fit.');
  return {
    mode: 'memory',
    figure: known ? pctText(memory.usedPct) : NOT_KNOWN,
    figureUnit: known ? 'of memory' : 'how much is in use',
    sentence: known ? 'In use at the last reading. This one is not an average.' : 'Windows did not say at the last reading. Below is what the programs report themselves.',
    asides,
    columns: ['Holds', 'Of all memory'],
    rows,
    blocks,
    groups: groupsOf(blocks, [...rows, ...nobody], order, sizeText, { free: known ? 'Free' : NOT_KNOWN, rest: 'Shared between programs' }),
    ticks,
    notes,
    empty: null,
  };
}

export interface Allocation {
  /** Everything Omnipotent allocated, MB a second over five minutes. Null when the server does not say. */
  total: number | null;
  /** The part of it that could not be put to a service, when it is worth a word. */
  unplaced: number;
  /** Who allocated, largest first. */
  by: Consumer[];
  share: (megabytesPerSecond: number | null | undefined) => number;
}

/**
 * Shares are of everything Omnipotent allocated, not of what could be put to a service: work that stays
 * on one thread is not, and the one service that is would get the blame for all of it.
 */
export function allocationOf(now: HealthNow): Allocation {
  const by = now.consumers.filter(consumer => (consumer.alloc5mMBPerSec ?? 0) > 0).sort((a, b) => (b.alloc5mMBPerSec ?? 0) - (a.alloc5mMBPerSec ?? 0));
  const placed = by.reduce((sum, consumer) => sum + (consumer.alloc5mMBPerSec ?? 0), 0);
  const whole = now.runtime?.alloc5mMBPerSec;
  const total = isNum(whole) ? Math.max(whole, placed) : by.length ? placed : null;
  const share = (part: number | null | undefined) => (total ? ((part ?? 0) / total) * 100 : 0);
  const unplaced = (total ?? 0) - placed;
  return { total, unplaced: share(unplaced) >= 0.5 ? unplaced : 0, by, share };
}

export function churnView(now: HealthNow, book: SlotBook): ShareView {
  const order: GroupId[] = ['service', 'runtime', 'gc', 'rest'];
  const { total, unplaced, by, share } = allocationOf(now);
  const { runtime } = now;
  const rows: ShareRow[] = by.map(consumer => ({
    key: consumer.key,
    name: consumer.name,
    sub: describe(consumer, 'churn'),
    group: groupOf(consumer),
    paint: paintOf(consumer.key, consumer.kind, book),
    value: consumer.alloc5mMBPerSec ?? 0,
    share: share(consumer.alloc5mMBPerSec),
    valueText: rateText(consumer.alloc5mMBPerSec),
    secondText: rateText(consumer.allocMBPerSec),
    consumer,
  }));
  if (unplaced > 0) {
    const placedNow = now.consumers.reduce((sum, consumer) => sum + (consumer.allocMBPerSec ?? 0), 0);
    rows.push({
      ...plainRow('unplaced', UNPLACED_LABEL, 'rest', REST_PAINT, unplaced, share(unplaced), rateText(unplaced)),
      sub: 'nobody knows whose it is', secondText: rateText(Math.max(0, runtime.allocMBPerSec - placedNow)),
    });
    rows.sort((a, b) => b.value - a.value);
  }
  const blocks = blocksOf(rows, order, rateText);
  return {
    mode: 'churn',
    figure: rateText(total).replace(/ [MG]B\/s$/, ''),
    figureUnit: total == null ? 'how much is allocated' : total >= 1024 ? 'GB allocated a second' : 'MB allocated a second',
    sentence: `By Omnipotent, on average ${spanWords(now)}.`,
    asides: [
      collectionsText(runtime.fullGcPerMin),
      `everything stopped for ${pctText(runtime.gcPausePct)} of the time`,
      ...(runtime.gcPauseLongestMs > 0 ? [`longest stop ${msText(runtime.gcPauseLongestMs)}`] : []),
    ],
    columns: [isJustStarted(now) ? 'Since start' : 'Five minutes', 'Right now'],
    rows,
    blocks,
    groups: groupsOf(blocks, rows, order, rateText, { rest: UNPLACED_LABEL }),
    ticks: [0, 25, 50, 75, 100].map(at => ({ at, label: at === 100 ? 'all of it' : `${at}%` })),
    notes: ['Churn is memory asked for and soon thrown away. It is not memory held, but it is what makes garbage collection run.'],
    empty: rows.length ? null : 'Nothing has been put to a service yet.',
  };
}

export function shareView(mode: ShareMode, now: HealthNow, book: SlotBook): ShareView {
  if (mode === 'memory') return memoryView(now, book);
  return mode === 'churn' ? churnView(now, book) : processorView(now, book);
}

// ───────────────────────────── one consumer, opened ─────────────────────────────

export interface DetailBar {
  name: string;
  /** Length of the bar, 0 to 100, against everything the consumer uses. */
  part: number;
  text: string;
  second: string;
  route: { method: string; path: string } | null;
}
export interface ConsumerView {
  key: string;
  name: string;
  paint: Paint;
  about: string;
  lead: string;
  barsTitle: string;
  bars: DetailBar[];
  barsEmpty: string;
  facts: { label: string; value: string }[];
  reasons: string[];
  /** Offer the way to another view of the same machine. */
  goto: { mode: ShareMode; label: string } | null;
  logsOf: string | null;
}

const ROUTE = /^(GET|POST|PUT|DELETE|PATCH)\s+(\/\S*)$/;
function routeOf(name: string): DetailBar['route'] {
  const match = ROUTE.exec(name.trim());
  return match ? { method: match[1], path: match[2] } : null;
}

function coresWords(pct: number, now: HealthNow): string {
  const cores = now.machine.logicalProcessors || now.cpu.corePct.length;
  if (cores < 2 || pct < 100 / cores / 4) return '';
  const held = (pct / 100) * cores;
  return ` That is ${held.toFixed(1).replace(/\.0$/, '')} of its ${cores} cores.`;
}

export function reasonWords(reason: GcReason): string {
  const full = reason.full === 0 ? 'none of them full' : reason.full >= reason.count ? 'all of them full' : `${fmtInt(reason.full)} of them full`;
  return `${reason.reason}: ${countText(reason.count, 'time')}, ${reason.count === 1 ? (reason.full ? 'a full one' : 'not a full one') : full}`;
}

export function consumerView(row: ShareRow, mode: ShareMode, now: HealthNow, book: SlotBook): ConsumerView {
  const consumer = row.consumer;
  const base: ConsumerView = {
    key: row.key, name: row.name, paint: row.paint, about: consumer?.about ?? '', lead: '', barsTitle: '', bars: [], barsEmpty: '', facts: [], reasons: [], goto: null, logsOf: null,
  };

  if (row.key === 'omnipotent') {
    const { runtime } = now;
    const heapFree = Math.min(runtime.heapFreeMB, runtime.heapMB);
    const outside = Math.max(0, runtime.privateMB - runtime.heapMB);
    const claimed = runtime.heapMB + outside;
    const whole = Math.max(1, claimed);
    const parts: [string, number][] = [['In use by its services', runtime.heapMB - heapFree], ['Held but empty', heapFree], ['Libraries, threads and native code', outside]];
    return {
      ...base,
      // Windows moves what is not used out to disk, so what it is made of is more than what is in memory.
      lead: !isNum(now.memory.omnipotentMB) ? `It has claimed ${sizeText(claimed)}. How much of that is in memory now is not known.`
        : claimed > row.value * 1.02
        ? `It has claimed ${sizeText(claimed)}. ${row.valueText} of that is in memory now, ${row.secondText} of all there is.`
        : `${row.valueText}, ${row.secondText} of all memory.`,
      barsTitle: 'What it has claimed',
      bars: parts.map(part => ({ name: part[0], part: (part[1] / whole) * 100, text: sizeText(part[1]), second: '', route: null })),
      facts: [
        { label: 'In large objects', value: sizeText(runtime.largeObjectsMB) },
        { label: 'Threads', value: fmtInt(runtime.threads) },
        { label: 'Open handles', value: fmtInt(runtime.handles) },
      ],
      goto: { mode: 'churn', label: 'See who allocates' },
    };
  }

  if (row.key === 'unplaced') {
    return {
      ...base,
      lead: `${row.valueText} ${spanWords(now)}, ${pctText(row.share)} of the total.`,
      about: 'What a job allocates is only put to its service when the job pauses. A long job that never does ends up here, and so does work that belongs to no service.',
      facts: [{ label: 'Right now', value: row.secondText }],
    };
  }

  if (!consumer) return { ...base, about: row.sub, lead: `${row.valueText}, ${row.secondText} of all memory.` };

  const cpuLead = `${pctText(consumer.cpu5mPct)} of the processor ${spanWords(now)}.${coresWords(consumer.cpu5mPct, now)}`;
  const allocation = allocationOf(now);
  if (consumer.kind === 'service') {
    const byChurn = mode === 'churn';
    const measure = (activity: ConsumerActivity) => (byChurn ? activity.alloc5mMBPerSec : activity.cpu5mPct);
    const activities = [...(consumer.activities ?? [])].filter(activity => measure(activity) > 0).sort((a, b) => measure(b) - measure(a));
    const whole = Math.max(byChurn ? consumer.alloc5mMBPerSec ?? 0 : consumer.cpu5mPct, activities.reduce((sum, activity) => sum + measure(activity), 0), 1e-6);
    return {
      ...base,
      lead: byChurn ? `Allocates ${rateText(consumer.alloc5mMBPerSec)} ${spanWords(now)}: ${pctText(row.share)} of the total.` : cpuLead,
      barsTitle: 'What it is busy with',
      bars: activities.map(activity => ({
        name: activity.name,
        part: (measure(activity) / whole) * 100,
        text: byChurn ? rateText(activity.alloc5mMBPerSec) : pctText(activity.cpu5mPct),
        second: byChurn ? pctText(activity.cpu5mPct) : rateText(activity.alloc5mMBPerSec),
        route: routeOf(activity.name),
      })),
      barsEmpty: 'No route or job of it has been measured yet.',
      facts: [
        { label: 'Right now', value: byChurn ? rateText(consumer.allocMBPerSec) : pctText(consumer.cpuPct) },
        byChurn
          ? { label: 'Processor', value: pctText(consumer.cpu5mPct) }
          : { label: 'Allocates', value: isNum(consumer.alloc5mMBPerSec) ? `${rateText(consumer.alloc5mMBPerSec)}${allocation.total ? `, ${pctText(allocation.share(consumer.alloc5mMBPerSec))} of the churn` : ''}` : NOT_KNOWN },
        { label: 'Errors thrown', value: isNum(consumer.exceptionsPerMin) ? `${fmtInt(consumer.exceptionsPerMin)} a minute` : NOT_KNOWN },
      ],
      logsOf: consumer.name,
    };
  }

  if (consumer.key === 'runtime:gc') {
    const allocators = [
      ...allocation.by.map(other => ({ name: other.name, rate: other.alloc5mMBPerSec ?? 0 })),
      ...(allocation.unplaced > 0 ? [{ name: UNPLACED_LABEL, rate: allocation.unplaced }] : []),
    ].sort((a, b) => b.rate - a.rate);
    return {
      ...base,
      about: consumer.about || 'Clearing up memory that services have finished with.',
      lead: cpuLead,
      barsTitle: 'Who makes the work for it',
      bars: allocators.slice(0, 5).map(other => ({
        name: other.name, part: allocation.share(other.rate), text: pctText(allocation.share(other.rate)), second: rateText(other.rate), route: null,
      })),
      barsEmpty: 'No service has been measured allocating yet.',
      facts: [
        { label: 'Everything stopped', value: `${pctText(now.runtime.gcPausePct)} of the time` },
        { label: 'Longest stop', value: msText(now.runtime.gcPauseLongestMs) },
        { label: 'Full collections', value: `${perMinuteText(now.runtime.fullGcPerMin)} a minute` },
      ],
      reasons: (now.runtime.gcReasons ?? []).slice(0, 4).map(reasonWords),
      goto: { mode: 'churn', label: 'See all of the churn' },
    };
  }

  if (consumer.gone) {
    return { ...base, lead: cpuLead, facts: [{ label: 'Right now', value: 'Ended, or doing next to nothing' }, ...(consumer.startedByOmnipotent ? [{ label: 'Started by', value: 'Omnipotent' }] : [])] };
  }
  const facts = [{ label: 'Right now', value: `${pctText(consumer.cpuPct)} of the processor` }];
  if (consumer.kind !== 'runtime') {
    facts.push({ label: 'In memory', value: sizeText(consumer.memoryMB) });
    if (isNum(consumer.claimedMB)) facts.push({ label: 'Claimed from Windows', value: sizeText(consumer.claimedMB) });
    facts.push({ label: 'Files and network', value: rateText(consumer.ioMBPerSec) });
    if (consumer.processes > 0) facts.push({ label: 'Running', value: `${countText(consumer.processes, 'process', 'processes')}, ${countText(consumer.threads, 'thread')}` });
    if (consumer.startedByOmnipotent) facts.push({ label: 'Started by', value: 'Omnipotent' });
  }
  return { ...base, lead: mode === 'memory' ? `Holds ${row.valueText}, ${row.secondText} of all memory.` : cpuLead, facts };
}

// ───────────────────────────── the answer ─────────────────────────────

const SEVERITY_RANK: Record<string, number> = { crit: 0, warn: 1 };
export const worstFirst = (a: Incident, b: Incident) => (SEVERITY_RANK[a.severity] ?? 2) - (SEVERITY_RANK[b.severity] ?? 2) || a.startedMs - b.startedMs;

export interface Answer {
  tone: Tone;
  title: string;
  detail: string;
  advice: string;
  since: string;
  /** What the title is about. Its words change every minute while something goes on, this does not. */
  about: number | null;
  /** Everything else going on. With nothing going on: what is just over, which the title then speaks of. */
  others: Incident[];
}

const FEW = 4;

export function answerOf(now: HealthNow, incidents: Incident[] | null, at: number, sinceMs: number | null = null): Answer {
  const open = [...(now.open ?? [])].sort(worstFirst);
  // In the server's order, newest ending first: its headline is about the first serious one, or else the first.
  const lately = open.length ? [] : now.lately ?? [];
  const lead = open[0] ?? lately.find(incident => incident.severity === 'crit') ?? lately[0] ?? null;
  let detail = now.verdict.detail ?? '';
  if (!lead && now.verdict.tone === 'ok') {
    const last = (incidents ?? []).filter(incident => incident.endedMs != null).sort((a, b) => (b.endedMs ?? 0) - (a.endedMs ?? 0))[0];
    if (last) detail = [detail, `The last problem ended ${fmtDuration((at - (last.endedMs ?? at)) / 1000)} ago: ${lowerFirst(last.title)}.`].filter(Boolean).join(' ');
    else if (incidents) detail = [detail, nothingWrong(sinceMs, at)].filter(Boolean).join(' ');
  }
  return {
    tone: toneOf(now.verdict.tone),
    title: now.verdict.title,
    detail,
    advice: lead?.advice ?? '',
    since: open[0] ? `Since ${whenText(open[0].startedMs, at)}, ${fmtDuration((at - open[0].startedMs) / 1000)} so far` : '',
    about: lead?.id ?? null,
    others: open.length ? open.slice(1) : lately.slice(0, FEW),
  };
}

/** Said of the time that was watched, and no more. */
export function nothingWrong(sinceMs: number | null | undefined, at: number): string {
  const covered = coveredWords(sinceMs, at);
  return covered ? `Nothing has gone wrong ${covered}.` : 'No problem has been written down.';
}

/** For use inside a sentence. A drive ("C: is…") or a name ("Omnipotent froze…") keeps its capital. */
export function lowerFirst(text: string): string {
  const clean = text.replace(/\.$/, '');
  return /^(The|A|An|Memory|Garbage|Everything|Moving)\s/.test(clean) ? clean[0].toLowerCase() + clean.slice(1) : clean;
}

// ───────────────────────────── incidents ─────────────────────────────

/** The month's list with whatever the live reading knows, which is the fresher of the two; what is still open goes on top. */
export function mergeIncidents(month: Incident[] | null, live: Incident[]): Incident[] {
  const known = new Set(live.map(incident => incident.id));
  const rest = (month ?? []).filter(incident => !known.has(incident.id));
  const isOpen = (incident: Incident) => incident.endedMs == null;
  return [...live, ...rest].sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || (isOpen(a) ? worstFirst(a, b) : b.startedMs - a.startedMs));
}

export function lastedText(incident: Incident, now: number): string {
  if (incident.endedMs == null) return `${fmtDuration((now - incident.startedMs) / 1000)} so far`;
  const seconds = (incident.endedMs - incident.startedMs) / 1000;
  return seconds < 1 ? '' : `Lasted ${fmtDuration(seconds)}`;
}

export function peakText(incident: Incident): string {
  if (!isNum(incident.peak)) return '';
  const unit = (incident.unit ?? '').trim();
  if (unit === '%') return pctText(incident.peak);
  if (unit === 'ms') return msText(incident.peak);
  if (unit === '°C') return heatText(incident.peak);
  if (unit === 'MB') return sizeText(incident.peak);
  if (unit === 'GB') return gbText(incident.peak);
  if (unit === 'errors') return countText(incident.peak, 'error');
  const value = Math.abs(incident.peak) >= 100 ? fmtInt(incident.peak) : String(Number(incident.peak.toFixed(1)));
  if (unit.startsWith('%')) return `${value}${unit}`;
  return unit ? `${value} ${unit}` : value;
}

const CAUSE_OF: Record<string, string> = { cpu: 'of the processor', gc: 'of what is allocated', memory: 'of memory', commit: 'of memory and page file', 'out-of-memory': 'of memory' };
export function causesTitle(incident: Incident): string {
  const of = CAUSE_OF[incident.kind];
  return of ? `Share ${of}` : 'Share of it';
}
export const causePaint = (cause: IncidentCause, book: SlotBook) => paintOf(cause.key, cause.kind, book);

// ───────────────────────────── time charts ─────────────────────────────

const mean = (values: Nullable[] | undefined, members: number[]): Nullable => {
  let sum = 0;
  let count = 0;
  for (const index of members) { const value = values?.[index]; if (value != null) { sum += value; count++; } }
  return count ? sum / count : null;
};

/**
 * The history made ready to draw. The server lists every step of the range by when it began, also
 * those nothing was measured in. Here empty steps are left out, a reading sits in the middle of its
 * step, and steps too narrow to see are joined: an average stays an average, a highest a highest.
 */
export function drawable(history: HistoryReport, width: number, narrowest = 3): HistoryReport {
  const span = Math.max(1, history.toMs - history.fromMs);
  const grouped = (t: number[], stepSeconds: number, has: (index: number) => boolean) => {
    const stepMs = Math.max(1, stepSeconds) * 1000;
    const joined = width > 0 ? Math.max(1, Math.ceil(narrowest / ((width * stepMs) / span))) : 1;
    const groups = new Map<number, number[]>();
    t.forEach((at, index) => {
      if (!has(index)) return;
      const group = Math.floor(at / (stepMs * joined));
      const members = groups.get(group);
      if (members) members.push(index); else groups.set(group, [index]);
    });
    const members = [...groups.values()];
    return { members, stepSeconds: stepSeconds * joined, t: members.map(group => Math.min(history.toMs, t[group[0]] + ((group[group.length - 1] - group[0] + 1) * stepMs) / 2)) };
  };

  const names = Object.keys(history.avg);
  const main = grouped(history.t, history.stepSeconds, index => names.some(name => history.avg[name][index] != null));
  const avg: HistoryReport['avg'] = {};
  const peak: HistoryReport['peak'] = {};
  for (const name of names) {
    avg[name] = main.members.map(group => mean(history.avg[name], group));
    peak[name] = main.members.map(group => {
      const known = group.map(index => history.peak[name]?.[index]).filter(isNum);
      return known.length ? Math.max(...known) : null;
    });
  }
  const { usage } = history;
  const who = grouped(usage.t, usage.stepSeconds, index => usage.series.some(series => series.cpuPct[index] != null));
  return {
    ...history, t: main.t, stepSeconds: main.stepSeconds, avg, peak,
    usage: { ...usage, t: who.t, stepSeconds: who.stepSeconds, series: usage.series.map(series => ({ ...series, cpuPct: who.members.map(group => mean(series.cpuPct, group)) })) },
  };
}

export interface Track {
  id: string;
  label: string;
  metrics: { key: string; label: string }[];
  /** Fixed top of the scale. Left out, it fits the data. */
  max?: number;
  /** The smallest top a fitted scale may have, so a flat quiet line is not blown up into mountains. */
  floor?: number;
  /** How many of it make the next unit up: 1,024 MB are a GB. The top of a scale is then round in the unit it is printed in. */
  nextUnit?: number;
  format: (value: Nullable | undefined) => string;
  /** Left out of the page when the machine does not say. Otherwise the row stays and says so. */
  optional?: boolean;
}

export const TRACKS: Track[] = [
  { id: 'memory', label: 'Memory in use', metrics: [{ key: 'memoryUsedPct', label: '' }], max: 100, format: pctText },
  { id: 'omnipotent-memory', label: 'Omnipotent’s memory', metrics: [{ key: 'omnipotentMB', label: '' }], floor: 100, nextUnit: 1024, format: sizeText },
  { id: 'gc', label: 'Stopped for garbage collection', metrics: [{ key: 'gcPausePct', label: '' }], floor: 10, format: pctText },
  { id: 'full-gc', label: 'Full collections a minute', metrics: [{ key: 'fullGcPerMin', label: '' }], floor: 10, format: perMinuteText },
  { id: 'disk-busy', label: 'Busiest disk', metrics: [{ key: 'diskBusyPct', label: '' }], max: 100, format: pctText },
  { id: 'disk-wait', label: 'Wait for the busiest disk', metrics: [{ key: 'diskLatencyMs', label: '' }], floor: 10, format: msText },
  { id: 'network', label: 'Network', metrics: [{ key: 'netInMBPerSec', label: 'in' }, { key: 'netOutMBPerSec', label: 'out' }], floor: 1, format: rateText },
  // The hottest sensor is often a disk's, and few machines tell the processor's.
  { id: 'heat', label: 'Temperature', metrics: [{ key: 'machineTemperatureC', label: 'machine' }, { key: 'temperatureC', label: 'hottest' }], floor: 80, format: heatText, optional: true },
];

export const hasValues = (values: Nullable[] | undefined) => Boolean(values?.some(value => value != null));

export function niceMax(value: number): number {
  if (!(value > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 5, 10]) if (value <= step * power * 1.0001) return step * power;
  return 10 * power;
}

export function trackMax(track: Track, history: HistoryReport): number {
  if (track.max) return track.max;
  let highest = track.floor ?? 0;
  for (const metric of track.metrics) {
    for (const values of [history.avg[metric.key], history.peak[metric.key]]) {
      for (const value of values ?? []) if (value != null && value > highest) highest = value;
    }
  }
  const unit = track.nextUnit && highest >= track.nextUnit ? track.nextUnit : 1;
  return niceMax(highest / unit) * unit;
}

export interface Frame { from: number; to: number; width: number; height: number; max: number }

const round = (value: number) => Math.round(value * 10) / 10;
export const xAt = (frame: Frame, t: number) => ((t - frame.from) / Math.max(1, frame.to - frame.from)) * frame.width;
const yAt = (frame: Frame, value: number) => frame.height - (Math.min(frame.max, Math.max(0, value)) / frame.max) * frame.height;

/** Stretches of readings with nothing missing between them, as [first, last] positions. */
export function runsOf(t: number[], stepMs: number, has: (index: number) => boolean): [number, number][] {
  const runs: [number, number][] = [];
  let start = -1;
  for (let i = 0; i < t.length; i++) {
    const joined = start >= 0 && has(i) && t[i] - t[i - 1] <= stepMs * 1.75;
    if (start >= 0 && !joined) { runs.push([start, i - 1]); start = -1; }
    if (start < 0 && has(i)) start = i;
  }
  if (start >= 0) runs.push([start, t.length - 1]);
  return runs;
}

/** Each reading stands for its whole step, so a lone one is still wide enough to see. */
function edgeX(frame: Frame, t: number, half: number): number {
  return round(Math.min(frame.width, Math.max(0, xAt(frame, t + half))));
}

export function linePath(frame: Frame, t: number[], values: Nullable[], stepMs: number): string {
  let path = '';
  for (const run of runsOf(t, stepMs, index => values[index] != null)) {
    path += `M${edgeX(frame, t[run[0]], -stepMs / 2)} ${round(yAt(frame, values[run[0]] as number))}`;
    for (let i = run[0]; i <= run[1]; i++) path += `L${round(xAt(frame, t[i]))} ${round(yAt(frame, values[i] as number))}`;
    path += `L${edgeX(frame, t[run[1]], stepMs / 2)} ${round(yAt(frame, values[run[1]] as number))}`;
  }
  return path;
}

/** The space between two lines: from the average up to the highest reading within each step. */
export function bandPath(frame: Frame, t: number[], low: Nullable[], high: Nullable[], stepMs: number): string {
  let path = '';
  for (const run of runsOf(t, stepMs, index => low[index] != null && high[index] != null)) {
    const top: string[] = [`${edgeX(frame, t[run[0]], -stepMs / 2)} ${round(yAt(frame, high[run[0]] as number))}`];
    const under: string[] = [`${edgeX(frame, t[run[0]], -stepMs / 2)} ${round(yAt(frame, low[run[0]] as number))}`];
    for (let i = run[0]; i <= run[1]; i++) {
      const x = round(xAt(frame, t[i]));
      top.push(`${x} ${round(yAt(frame, Math.max(high[i] as number, low[i] as number)))}`);
      under.push(`${x} ${round(yAt(frame, low[i] as number))}`);
    }
    top.push(`${edgeX(frame, t[run[1]], stepMs / 2)} ${round(yAt(frame, high[run[1]] as number))}`);
    under.push(`${edgeX(frame, t[run[1]], stepMs / 2)} ${round(yAt(frame, low[run[1]] as number))}`);
    path += `M${top.join('L')}L${under.reverse().join('L')}Z`;
  }
  return path;
}

export interface StackLayer { key: string; name: string; kind: string; paint: Paint; path: string; average: number; values: Nullable[] }

const KIND_ORDER: Record<string, number> = { service: 0, runtime: 1, program: 2, system: 3 };

/**
 * Who used the processor, layer on layer. Layers are ordered by who they are, not by how much they
 * used: a service sits in the same place in every range, and next to a colour it was checked against.
 */
export function stackLayers(frame: Frame, usage: UsageHistory, book: SlotBook): StackLayer[] {
  const { t } = usage;
  const stepMs = usage.stepSeconds * 1000;
  const slotOf = (series: UsageSeries) => book[series.key] ?? FIXED_SLOT[series.key] ?? 99;
  const ordered = [...usage.series].sort((a, b) => (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9) || slotOf(a) - slotOf(b) || a.name.localeCompare(b.name));
  const runs = runsOf(t, stepMs, index => ordered.some(series => series.cpuPct[index] != null));
  const base = new Array<number>(t.length).fill(0);
  return ordered.map(series => {
    let path = '';
    let sum = 0;
    let counted = 0;
    const top = base.map((value, index) => value + Math.max(0, series.cpuPct[index] ?? 0));
    for (const run of runs) {
      const above: string[] = [`${edgeX(frame, t[run[0]], -stepMs / 2)} ${round(yAt(frame, top[run[0]]))}`];
      const below: string[] = [`${edgeX(frame, t[run[0]], -stepMs / 2)} ${round(yAt(frame, base[run[0]]))}`];
      for (let i = run[0]; i <= run[1]; i++) {
        const x = round(xAt(frame, t[i]));
        above.push(`${x} ${round(yAt(frame, top[i]))}`);
        below.push(`${x} ${round(yAt(frame, base[i]))}`);
        sum += series.cpuPct[i] ?? 0;
        counted++;
      }
      above.push(`${edgeX(frame, t[run[1]], stepMs / 2)} ${round(yAt(frame, top[run[1]]))}`);
      below.push(`${edgeX(frame, t[run[1]], stepMs / 2)} ${round(yAt(frame, base[run[1]]))}`);
      path += `M${above.join('L')}L${below.reverse().join('L')}Z`;
    }
    for (let i = 0; i < base.length; i++) base[i] = top[i];
    return { key: series.key, name: series.name, kind: series.kind, paint: paintOf(series.key, series.kind, book), path, average: counted ? sum / counted : 0, values: series.cpuPct };
  });
}

/** Position of the reading nearest to `at`, or -1 when the closest one is further off than its own step. */
export function nearest(t: number[], at: number, stepMs: number): number {
  if (!t.length) return -1;
  let low = 0;
  let high = t.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (t[mid] < at) low = mid + 1; else high = mid;
  }
  const best = low > 0 && at - t[low - 1] < t[low] - at ? low - 1 : low;
  return Math.abs(t[best] - at) <= stepMs * 1.5 ? best : -1;
}

export function averageOf(values: Nullable[] | undefined): number | null {
  let sum = 0;
  let count = 0;
  for (const value of values ?? []) if (value != null) { sum += value; count++; }
  return count ? sum / count : null;
}
export function highestOf(values: Nullable[] | undefined): number | null {
  let highest: number | null = null;
  for (const value of values ?? []) if (value != null && (highest == null || value > highest)) highest = value;
  return highest;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export interface TimeTick { t: number; label: string }

/** Round times to mark, about one per 90 px, on the reader's own clock. */
export function timeTicks(from: number, to: number, width: number): TimeTick[] {
  const span = to - from;
  if (!(span > 0) || width < 60) return [];
  const wanted = Math.max(2, Math.floor(width / 66));
  const step = [5 * MINUTE, 10 * MINUTE, 15 * MINUTE, 30 * MINUTE, HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 5 * DAY, 7 * DAY].find(size => span / size <= wanted);
  const ticks: TimeTick[] = [];
  if (!step) {
    // Months are not all as long as each other.
    const every = Math.ceil(span / (30 * DAY) / wanted);
    const cursor = new Date(from);
    cursor.setDate(1);
    cursor.setHours(0, 0, 0, 0);
    for (let month = 0; cursor.getTime() <= to; month++) {
      if (cursor.getTime() >= from && month % every === 0) ticks.push({ t: cursor.getTime(), label: cursor.toLocaleDateString('en-GB', cursor.getMonth() === 0 ? { month: 'short', year: 'numeric' } : { month: 'short' }) });
      cursor.setMonth(cursor.getMonth() + 1);
    }
    return ticks;
  }
  const midnight = new Date(from);
  midnight.setHours(0, 0, 0, 0);
  if (step >= DAY) {
    const days = Math.round(step / DAY);
    const cursor = midnight;
    // Stepped by calendar day, so a clock change does not push every later mark an hour off midnight.
    while (cursor.getTime() < from) cursor.setDate(cursor.getDate() + 1);
    while (cursor.getTime() <= to) {
      ticks.push({ t: cursor.getTime(), label: cursor.toLocaleDateString('en-GB', span > 8 * DAY ? { day: 'numeric', month: 'short' } : { weekday: 'short', day: 'numeric' }) });
      cursor.setDate(cursor.getDate() + days);
    }
    return ticks;
  }
  for (let t = midnight.getTime() + Math.ceil((from - midnight.getTime()) / step) * step; t <= to; t += step) {
    const at = new Date(t);
    const isMidnight = at.getHours() === 0 && at.getMinutes() === 0;
    ticks.push({ t, label: isMidnight && span > 6 * HOUR ? at.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' }) : clockText(t) });
  }
  return ticks;
}

/** The moment under the crosshair, only as exact as the readings are. */
export function momentText(t: number, stepSeconds: number, span: number): string {
  const at = new Date(t);
  const day = at.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  if (stepSeconds >= 86_400) return day;
  const time = at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', ...(stepSeconds < 60 ? { second: '2-digit' } : {}) });
  return span <= DAY && isSameDay(t, Date.now()) ? time : `${day}, ${time}`;
}

export interface LaneMark { incident: Incident; left: number; width: number; row: number }

/** Incidents as bars on the time axis, moved to a row of their own where they overlap. When all rows are taken the last one is shared. */
export function incidentLane(incidents: Incident[], from: number, to: number, width: number, rows = 6): LaneMark[] {
  const span = Math.max(1, to - from);
  const smallest = (7 / Math.max(1, width)) * 100;
  const ends = new Array<number>(rows).fill(-1);
  const marks: LaneMark[] = [];
  for (const incident of [...incidents].sort((a, b) => a.startedMs - b.startedMs)) {
    const end = Math.min(to, incident.endedMs ?? to);
    if (end < from || incident.startedMs > to) continue;
    const start = Math.max(from, incident.startedMs);
    const wide = Math.max(smallest, ((end - start) / span) * 100);
    const left = Math.min(100 - wide, ((start - from) / span) * 100);
    let row = ends.findIndex(taken => taken <= left);
    if (row < 0) row = rows - 1;
    ends[row] = Math.max(ends[row], left + wide + (2 / Math.max(1, width)) * 100);
    marks.push({ incident, left, width: wide, row });
  }
  return marks;
}

/** Troubles no line on the page can show: tinting the charts for as long as they last would point at nothing. The hottest sensor need not be the disk's. */
const NOT_ON_THE_CHARTS = ['disk-space', 'disk-health', 'disk-heat', 'hardware-error'];
export const isOnCharts = (incident: Incident) => !NOT_ON_THE_CHARTS.includes(incident.kind);

/** Steps something was measured in, before any are joined to fit the screen. */
export function measuredSteps(history: HistoryReport | null): number {
  if (!history) return 0;
  const lines = Object.values(history.avg);
  return history.t.filter((_, index) => lines.some(values => values[index] != null)).length;
}

/** Stretches without readings worth a word on the chart. */
export function gapsOf(history: HistoryReport): { from: number; to: number; first: boolean }[] {
  const { t, fromMs, toMs } = history;
  const step = history.stepSeconds * 1000;
  const gaps: { from: number; to: number; first: boolean }[] = [];
  if (!t.length) return gaps;
  if (t[0] - fromMs > step * 2) gaps.push({ from: fromMs, to: t[0], first: true });
  for (let i = 1; i < t.length; i++) if (t[i] - t[i - 1] > step * 1.75) gaps.push({ from: t[i - 1], to: t[i], first: false });
  if (toMs - t[t.length - 1] > step * 3) gaps.push({ from: t[t.length - 1], to: toMs, first: false });
  return gaps;
}

// ───────────────────────────── disks and space ─────────────────────────────

/** The server decides whether a drive is in trouble. A second opinion here would contradict it sooner or later. */
export function volumeState(volume: VolumeNow, open: Incident[]): { tone: Tone; words: string } {
  const trouble = open.find(incident => incident.kind === 'disk-space' && incident.subject === volume.drive && incident.endedMs == null);
  if (!trouble) return { tone: 'ok', words: '' };
  return { tone: trouble.severity === 'crit' ? 'crit' : 'warn', words: volume.usedPct >= 90 ? 'Almost full' : 'Filling up' };
}

/** A folder's size. The server rounds to a thousandth of a GB, so a small one arrives as nothing at all. */
export function folderText(gigabytes: number): string {
  return gigabytes < 0.001 ? 'under 1 MB' : gbText(gigabytes);
}

export function fullText(volume: VolumeNow): string {
  const { growthGBPerDay: growth, fullInDays: days } = volume;
  if (!isNum(growth)) return 'When it fills up is not known yet: that takes about four days of readings.';
  if (!isNum(days) || growth <= 0) return growth < -0.05 ? `Not filling up: ${gbText(-growth)} a day was freed this week.` : 'Not filling up.';
  const rate = `at ${gbText(growth)} a day`;
  if (days < 1) return `Full within a day ${rate}.`;
  if (days < 21) return `Full in ${countText(Math.round(days), 'day')} ${rate}.`;
  if (days < 75) return `Full in about ${Math.round(days / 7)} weeks ${rate}.`;
  if (days < 730) return `Full in about ${Math.round(days / 30.4)} months ${rate}.`;
  return `Years from full, ${rate}.`;
}

export function changeText(gigabytes: number | null | undefined): string {
  if (!isNum(gigabytes)) return 'not known yet';
  if (Math.abs(gigabytes) < 0.01) return 'no change';
  return `${gigabytes > 0 ? '+' : '−'}${gbText(Math.abs(gigabytes))}`;
}

// ───────────────────────────── the machine ─────────────────────────────

function diskHeatText({ temperatureC, warnAtC, saysTooHot }: PhysicalDisk): string {
  if (saysTooHot) return isNum(temperatureC) ? `${heatText(temperatureC)}, which the disk says is too hot` : 'Too hot, says the disk';
  return isNum(temperatureC) && isNum(warnAtC) ? `${heatText(temperatureC)}, too hot from ${heatText(warnAtC)}` : heatText(temperatureC);
}

export function diskFacts(disk: PhysicalDisk): { label: string; value: string }[] {
  return [
    { label: 'Temperature', value: diskHeatText(disk) },
    { label: 'Worn', value: isNum(disk.wearPct) ? `${pctText(disk.wearPct)} of its rated life` : NOT_KNOWN },
    { label: 'Powered on', value: isNum(disk.powerOnHours) ? hoursText(disk.powerOnHours) : NOT_KNOWN },
    { label: 'Read and write errors', value: isNum(disk.readErrors) || isNum(disk.writeErrors) ? fmtInt((disk.readErrors ?? 0) + (disk.writeErrors ?? 0)) : NOT_KNOWN },
  ];
}

export function hoursText(hours: number): string {
  if (hours < 48) return `${Math.round(hours)} hours`;
  const days = hours / 24;
  return days < 60 ? `${Math.round(days)} days` : days < 700 ? `${Math.round(days / 30.4)} months` : `${(days / 365.25).toFixed(1)} years`;
}

export const healthWord = (tone: string) => (({ ok: 'Healthy', warn: 'Needs watching', crit: 'Failing' } as Record<string, string>)[tone] ?? NOT_KNOWN);

export function memoryWords(modules: MemoryModule[]): string {
  if (!modules.length) return NOT_KNOWN;
  const counts = new Map<string, number>();
  for (const module of modules) {
    const text = [isNum(module.sizeGB) ? gbText(module.sizeGB).replace('.0 ', ' ') : 'one of unknown size', isNum(module.speedMHz) ? `at ${fmtInt(module.speedMHz)} MHz` : '', module.maker ? `(${module.maker})` : ''].filter(Boolean).join(' ');
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  return listText([...counts.keys()].map(text => ((counts.get(text) ?? 1) > 1 ? `${counts.get(text)} × ${text}` : text)));
}

// ───────────────────────────── what watching costs ─────────────────────────────

export function monitorWords(monitor: MonitorCost): string {
  const cost = `Watching the server costs ${pctText(monitor.cpuPct)} of its processor.`;
  const named = isNum(monitor.accountedPct) && monitor.accountedPct > 0 ? ` ${pctText(Math.min(100, monitor.accountedPct))} of Omnipotent’s own use could be put to a name.` : '';
  return `${cost}${named}`;
}

// ───────────────────────────── for the Admin page ─────────────────────────────

/** Who is behind a full processor and a busy garbage collector, for the issues on the Admin page. */
export interface Blame { cpu: string | null; churn: string | null }

export function blameOf(now: HealthNow | null): Blame | null {
  if (!now || !Array.isArray(now.consumers) || !now.consumers.length) return null;
  // One name when it has most of it, two when they share it: a third would not change what to do.
  const name = (items: { consumer: Consumer; share: number }[]) => {
    const picked = items.sort((a, b) => b.share - a.share).slice(0, 2).filter(item => item.share >= 10);
    return picked.length ? { words: listText(picked.map(item => `${inSentence(item.consumer)} (${pctText(item.share)})`)), share: picked.reduce((sum, item) => sum + item.share, 0) } : null;
  };
  const cpu = name(now.consumers.map(consumer => ({ consumer, share: consumer.cpu5mPct })));
  const allocation = allocationOf(now);
  const churn = name(allocation.by.map(consumer => ({ consumer, share: allocation.share(consumer.alloc5mMBPerSec) })));
  return {
    cpu: cpu ? (cpu.share >= (now.cpu?.avg5mPct ?? 100) / 2 ? `Mostly ${cpu.words}.` : `Shared by many, led by ${cpu.words}.`) : null,
    churn: churn ? (churn.share >= 50 ? `Most of what it clears up was allocated by ${churn.words}.` : `Of all services ${churn.words} allocated the most of what it clears up.`) : null,
  };
}

/** Rows whose label would read oddly in a sentence, in the words the server uses there. */
const IN_SENTENCE: Record<string, string> = {
  'runtime:gc': 'Omnipotent’s garbage collection',
  'runtime:jit': 'Omnipotent compiling its code',
  'runtime:unassigned': 'Omnipotent work that could not be put to a service',
  'system:short-lived': 'small programs that came and went',
  'system:interrupts': 'devices interrupting the processor',
  'program:other-programs': 'many small programs',
};
const inSentence = (consumer: Consumer) => IN_SENTENCE[consumer.key] ?? consumer.name;

export const HEALTH_PAGE = '/administration/server-health';
