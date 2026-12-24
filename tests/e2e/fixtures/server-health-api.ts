import type {
  Consumer, HardwareReport, HealthNow, HistoryReport, Incident, IncidentCause, StorageReport, UsageSeries, UsageTotal,
} from '../../../scripts/serverHealth';

/**
 * What /serverhealth/* answers, in the shape of the server's HealthModels.cs. Three machines:
 *   busy          the live server as it usually is: 4 cores at 100%, 42 full collections a minute
 *   calm          the same machine with nothing wrong and little running
 *   just-started  90 seconds after a start: hardly any history, hardware still being read
 *   warming       the first seconds: it answers, but has not measured anything
 * The values are invented; the names are the real services, and what went wrong is worded as the
 * server's HealthRules.cs words it.
 */
export type HealthMachine = 'busy' | 'calm' | 'just-started' | 'warming';
export interface HealthAnswer { status: number; body: any }
/** A machine, or one with something changed in its answers: `change` gets each answer with its path and may alter or replace it. */
export type HealthVariant = HealthMachine | { machine: HealthMachine; change: (path: string, answer: HealthAnswer) => HealthAnswer | void };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Repeatable noise between 0 and 1: the same moment always draws the same. */
function noise(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

type Part = Partial<Consumer> & { name: string };
const service = (cpu5m: number, churn: number, part: Part, activities: [string, number, number][] = []): Consumer => ({
  key: `service:${part.name}`, kind: 'service', about: null, cpuPct: Number((cpu5m * (0.82 + noise(part.name.length + cpu5m) * 0.4)).toFixed(2)), cpu5mPct: cpu5m,
  memoryMB: null, allocMBPerSec: Number((churn * (0.7 + noise(part.name.length) * 0.6)).toFixed(1)), alloc5mMBPerSec: churn, ioMBPerSec: null, exceptionsPerMin: 0,
  processes: 0, threads: 0, startedByOmnipotent: false,
  activities: activities.map(entry => ({ name: entry[0], cpu5mPct: entry[1], alloc5mMBPerSec: entry[2] })), ...part,
});
const program = (key: string, cpu5m: number, memoryMB: number, part: Part): Consumer => ({
  key: `program:${key}`, kind: 'program', about: null, cpuPct: Number((cpu5m * (0.6 + noise(cpu5m + memoryMB) * 0.8)).toFixed(2)), cpu5mPct: cpu5m, memoryMB,
  claimedMB: memoryMB > 0 ? Math.round(memoryMB * 1.3) : null,
  allocMBPerSec: null, alloc5mMBPerSec: null, ioMBPerSec: 0.2, exceptionsPerMin: null, processes: 1, threads: 18, gone: false, startedByOmnipotent: false, activities: [], ...part,
});

function busyConsumers(): Consumer[] {
  return [
    service(41.2, 486, { name: 'OmniscienceV3', exceptionsPerMin: 38 }, [
      ['enrich job: embeddings', 21.6, 262], ['enrich job: facts', 9.8, 131], ['GET /omniscience/people', 4.7, 48], ['GET /omniscience/workspace/health', 2.1, 19], ['rollups job', 1.6, 14], ['Background work', 1.4, 12],
    ]),
    { key: 'runtime:gc', kind: 'runtime', name: 'Garbage collection', about: 'Clearing up memory that services have finished with. The more they allocate, the more it runs.', cpuPct: 23.8, cpu5mPct: 22.4, memoryMB: null, allocMBPerSec: null, alloc5mMBPerSec: null, ioMBPerSec: null, exceptionsPerMin: null, processes: 0, threads: 5, startedByOmnipotent: false, activities: [] },
    service(6.1, 118, { name: 'Demiurge', exceptionsPerMin: 4 }, [['Steward Atlas', 2.2, 41], ['Steward Meridian', 1.1, 26], ['GET /demiurge/overview', 0.9, 22], ['Background work', 0.8, 14]]),
    service(4.9, 96, { name: 'KliveAPI', exceptionsPerMin: 61 }, [['POST /batch', 1.9, 44], ['GET /omnidefence/overview', 0.8, 15], ['Background work', 1.6, 21]]),
    program('chrome', 4.1, 2140, { name: 'Chrome', about: 'Browsers that Omnipotent drives for Tumblr, Instagram and Roblox.', processes: 31, threads: 604, ioMBPerSec: 1.8, startedByOmnipotent: true }),
    service(3.4, 71, { name: 'OmniTrader', exceptionsPerMin: 2 }, [['Lab backtest: BTC momentum', 2.4, 52], ['GET /api/omnitrader/terminal/candles', 0.5, 11]]),
    program('vmmemwsl', 3.2, 2905, { name: 'WSL virtual machine', about: 'The Linux machine Docker runs in, with the computers of Demiurge’s agents.', processes: 1, threads: 41, ioMBPerSec: 3.4, startedByOmnipotent: false }),
    service(2.8, 64, { name: 'MemeScraper' }, [['Scrape: instagram reels', 1.9, 49], ['GET /memescraper/dashboard', 0.5, 9]]),
    { ...program('msmpeng', 2.3, 312, { name: 'Windows Defender', about: 'Scans files as they are opened and written.', threads: 44, ioMBPerSec: 4.1 }), key: 'system:msmpeng', kind: 'system' },
    service(2.2, 39, { name: 'KliveAgent' }, [['Conversation with Klives', 1.4, 24], ['Scheduled job: morning brief', 0.4, 8]]),
    { ...program('system', 1.7, 0, { name: 'Windows kernel and drivers', about: 'The core of Windows: disk, network and device work done for every program.' }), key: 'system:system', kind: 'system', memoryMB: null },
    service(1.1, 22, { name: 'KliveLLM' }, [['Chat completion: deepseek-v3', 0.8, 17]]),
    { key: 'runtime:jit', kind: 'runtime', name: 'Compiling', about: 'Turning Omnipotent’s code into machine code the first time it runs.', cpuPct: 0.4, cpu5mPct: 0.9, memoryMB: null, allocMBPerSec: null, alloc5mMBPerSec: null, ioMBPerSec: null, exceptionsPerMin: null, processes: 0, threads: 2, startedByOmnipotent: false, activities: [] },
    service(0.8, 9.4, { name: 'OmniDefence' }, [['Score incoming requests', 0.6, 7]]),
    service(0.7, 14.2, { name: 'KliveRAG' }, [['Index: Discord messages', 0.6, 12]]),
    service(0.5, 6.1, { name: 'OmniscienceCapture' }, [['Read Discord messages', 0.4, 5]]),
    program('dotnet', 0.4, 0, { name: '.NET', about: 'Runs or builds .NET programs.', cpuPct: 0, memoryMB: null, ioMBPerSec: null, processes: 0, threads: 0, gone: true }),
    program('sqlservr', 0.3, 421, { name: 'SQL Server', threads: 52 }),
    service(0.2, 3.2, { name: 'KliveTech Hub' }, [['Background work', 0.2, 3]]),
    service(0.2, 1.9, { name: 'CS2ArbitrageBot', exceptionsPerMin: 12 }, [['Trade status poll', 0.1, 1]]),
    service(0.1, 1.1, { name: 'KliveMail' }, [['Background work', 0.1, 1]]),
    service(0.1, 0.9, { name: 'OmniTumblr' }, [['Background work', 0.1, 0.8]]),
    service(0.1, 0.7, { name: 'Omnipotent Service Monitoring and Uptime Records (KM)' }, [['Background work', 0.1, 0.6]]),
    service(0.06, 0.4, { name: 'OmniBlox' }, [['Background work', 0.05, 0.4]]),
    service(0.04, 0.3, { name: 'Time Management' }, [['Background work', 0.04, 0.3]]),
    service(0.03, 0.2, { name: 'KliveCloud' }, [['Background work', 0.03, 0.2]]),
    service(0.02, 0.1, { name: 'Tripwires' }),
    program('explorer', 0.02, 96, { name: 'File Explorer', threads: 61 }),
    program('node', 0, 118, { name: 'Node.js', about: 'Runs the lip-sync and Roblox helpers.', processes: 2, startedByOmnipotent: true }),
  ];
}

function calmConsumers(): Consumer[] {
  return [
    service(3.1, 24, { name: 'OmniscienceV3' }, [['Background work', 2.1, 16], ['GET /omniscience/people', 0.8, 7]]),
    program('chrome', 1.9, 1180, { name: 'Chrome', about: 'Browsers that Omnipotent drives for Tumblr, Instagram and Roblox.', processes: 14, threads: 280, startedByOmnipotent: true }),
    service(1.6, 19, { name: 'KliveAPI' }, [['POST /batch', 0.8, 11], ['Background work', 0.5, 6]]),
    service(1.2, 11, { name: 'Demiurge' }, [['Steward Atlas', 0.8, 8]]),
    { ...program('system', 1.1, 0, { name: 'Windows kernel and drivers', about: 'The core of Windows: disk, network and device work done for every program.' }), key: 'system:system', kind: 'system', memoryMB: null },
    program('vmmemwsl', 0.9, 1420, { name: 'WSL virtual machine', about: 'The Linux machine Docker runs in, with the computers of Demiurge’s agents.', threads: 30 }),
    { key: 'runtime:gc', kind: 'runtime', name: 'Garbage collection', about: 'Clearing up memory that services have finished with. The more they allocate, the more it runs.', cpuPct: 0.5, cpu5mPct: 0.6, memoryMB: null, allocMBPerSec: null, alloc5mMBPerSec: null, ioMBPerSec: null, exceptionsPerMin: null, processes: 0, threads: 5, startedByOmnipotent: false, activities: [] },
    service(0.5, 5, { name: 'OmniTrader' }, [['Background work', 0.4, 4]]),
    { ...program('msmpeng', 0.4, 240, { name: 'Windows Defender', about: 'Scans files as they are opened and written.', threads: 40 }), key: 'system:msmpeng', kind: 'system' },
    service(0.3, 3, { name: 'KliveAgent' }, [['Background work', 0.2, 2]]),
    service(0.1, 1, { name: 'OmniDefence' }, [['Score incoming requests', 0.1, 1]]),
    service(0.1, 1, { name: 'KliveMail' }, [['Background work', 0.1, 1]]),
  ];
}

function startConsumers(): Consumer[] {
  return [
    { key: 'runtime:jit', kind: 'runtime', name: 'Compiling', about: 'Turning Omnipotent’s code into machine code the first time it runs.', cpuPct: 14, cpu5mPct: 26.5, memoryMB: null, allocMBPerSec: null, alloc5mMBPerSec: null, ioMBPerSec: null, exceptionsPerMin: null, processes: 0, threads: 3, startedByOmnipotent: false, activities: [] },
    service(17.8, 160, { name: 'OmniscienceV3' }, [['Background work', 17.8, 160]]),
    service(9.2, 88, { name: 'Demiurge' }, [['Background work', 9.2, 88]]),
    service(4.4, 41, { name: 'KliveAPI' }, [['Background work', 4.1, 40]]),
    { key: 'runtime:gc', kind: 'runtime', name: 'Garbage collection', about: null, cpuPct: 3.2, cpu5mPct: 4.1, memoryMB: null, allocMBPerSec: null, alloc5mMBPerSec: null, ioMBPerSec: null, exceptionsPerMin: null, processes: 0, threads: 5, startedByOmnipotent: false, activities: [] },
    program('chrome', 3.6, 420, { name: 'Chrome', processes: 8, threads: 160, startedByOmnipotent: true }),
    { ...program('msmpeng', 6.8, 330, { name: 'Windows Defender', about: 'Scans files as they are opened and written.', threads: 48 }), key: 'system:msmpeng', kind: 'system' },
  ];
}

const cause = (key: string, name: string, pct: number, activity: string | null = null): IncidentCause => ({ key, name, kind: key.split(':')[0], pct, activity });

function openIncidents(at: number): Incident[] {
  return [
    {
      id: 412, kind: 'cpu', subject: '', severity: 'crit', title: 'The processor has been full for 47 minutes, mostly OmniscienceV3 and Omnipotent\'s garbage collection',
      detail: 'On average 100% of it was in use. OmniscienceV3 used 41% (mostly enrich job: embeddings), Omnipotent\'s garbage collection 22%, Demiurge 6% and KliveAPI 5%.',
      advice: 'If other things need the server, pause or slow down enrich job: embeddings in OmniscienceV3.', startedMs: at - 47 * MINUTE - 20_000, endedMs: null, peak: 100, unit: '%', notified: false,
      causes: [cause('service:OmniscienceV3', 'OmniscienceV3', 41, 'enrich job: embeddings'), cause('runtime:gc', 'Garbage collection', 22), cause('service:Demiurge', 'Demiurge', 6), cause('service:KliveAPI', 'KliveAPI', 5)],
    },
    {
      id: 413, kind: 'gc', subject: '', severity: 'warn', title: 'Garbage collection has been stopping Omnipotent 18% of the time for 41 minutes, mostly because of OmniscienceV3',
      detail: 'Its threads were all stopped 18% of the time, with 42 full collections a minute. They ran because something allocated quickly (612 times, 121 of them full) and code called GC.Collect (88 times, all full). OmniscienceV3 used up 486 MB a second of new memory (mostly enrich job: embeddings) and Demiurge 118 MB a second.',
      advice: 'Make enrich job: embeddings in OmniscienceV3 create less short-lived data, or do its work in smaller pieces.', startedMs: at - 41 * MINUTE - 20_000, endedMs: null, peak: 24, unit: '%', notified: false,
      causes: [cause('service:OmniscienceV3', 'OmniscienceV3', 52, 'enrich job: embeddings'), cause('service:Demiurge', 'Demiurge', 13)],
    },
    {
      id: 398, kind: 'disk-space', subject: 'C:', severity: 'warn', title: 'C: is almost full: 15 GB of 223 GB left', detail: 'That is 6.8% of the drive. It fills by 1.4 GB a day, so it is full in about 11 days.',
      advice: 'Clear what is not needed. The storage list shows which folders are largest and which have grown.', startedMs: at - 3 * DAY - 2 * HOUR, endedMs: null, peak: 15.2, unit: 'GB free', notified: false, causes: [],
    },
  ];
}

const closed = (at: number, id: number, kind: string, severity: string, title: string, detail: string, daysAgo: number, lasted: number, peak: number | null, unit: string | null, causes: IncidentCause[] = [], subject = ''): Incident => ({
  id, kind, subject, severity, title, detail, advice: null, startedMs: Math.round(at - daysAgo * DAY), endedMs: Math.round(at - daysAgo * DAY + lasted), peak, unit, causes, notified: severity === 'crit',
});

/** Over, but recent enough for the verdict to speak of it. */
export function wentDownLately(at: number): Incident {
  return {
    ...closed(at, 431, 'shutdown', 'crit', 'The server stopped without shutting down (power cut, freeze or reset)', 'It was back after 6 minutes.', 5 / 24, 6 * MINUTE, null, null),
    advice: 'If the power did not go off, check the power supply and the temperature.',
  };
}

/** One the charts of a year still show, and the list of a month does not. */
export const longAgo = (at: number): Incident => closed(at, 212, 'memory', 'warn', 'Memory was almost full for 3 hours, mostly Omnipotent', 'Only 1.1 GB of 16 GB was left. Omnipotent held 9.2 GB and Chrome 2.6 GB.', 200, 3 * HOUR, 94, '%', [{ ...cause('omnipotent', 'Omnipotent', 58), kind: 'program' }, cause('program:chrome', 'Chrome', 16)]);

function monthOfIncidents(at: number, variant: HealthMachine): Incident[] {
  if (variant === 'just-started' || variant === 'warming') return [];
  const past = [
    closed(at, 409, 'cpu', 'crit', 'The processor was full for 2 hours, mostly OmniscienceV3 and Omnipotent\'s garbage collection', 'On average 99% of it was in use. OmniscienceV3 used 47% (mostly enrich job: facts) and Omnipotent\'s garbage collection 19%.', 0.55, 2.2 * HOUR, 100, '%', [cause('service:OmniscienceV3', 'OmniscienceV3', 47, 'enrich job: facts'), cause('runtime:gc', 'Garbage collection', 19)]),
    closed(at, 405, 'disk-busy', 'warn', 'The disk with C: (KINGSTON SA400S37240G) was overloaded for 26 minutes, with Windows Defender moving the most', 'It was busy 98% of the time and each request took 84 ms on average, where under 25 ms is normal. At the last look it read 61 MB a second and wrote 12 MB a second. Of all programs Windows Defender moved by far the most then: 58 MB a second, over all disks and the network.', 1.3, 26 * MINUTE, 212, 'ms', [cause('system:msmpeng', 'Windows Defender', 79)], 'C:'),
    closed(at, 401, 'stall', 'warn', 'Everything on the server froze for 14 seconds', 'Even the monitor, which goes before nearly everything else, got no turn. The processor was 99% in use, most of all by OmniscienceV3 (44%).', 2.1, 14_000, 14, 'seconds', [cause('service:OmniscienceV3', 'OmniscienceV3', 44, 'enrich job: facts')]),
    closed(at, 396, 'shutdown', 'crit', 'The server stopped without shutting down (power cut, freeze or reset)', 'It was back after 8 minutes.', 5.2, 8 * MINUTE, null, null),
    closed(at, 390, 'memory', 'crit', 'Memory was almost full on and off for 6 hours, mostly Omnipotent', 'Only 212 MB of 16 GB was left. Omnipotent held 8.8 GB, Chrome 3.4 GB and WSL virtual machine 2.2 GB.', 8.6, 6 * HOUR, 98.7, '%', [{ ...cause('omnipotent', 'Omnipotent', 55), kind: 'program' }, cause('program:chrome', 'Chrome', 21), cause('program:vmmemwsl', 'WSL virtual machine', 14)]),
    closed(at, 384, 'pool', 'warn', 'Omnipotent\'s workers were all stuck waiting, with 1,840 jobs behind them', 'The processor was only 31% busy, so speed was not the problem: all 61 workers were waiting for something slow, such as a disk, another service or a website that did not answer. Every page and job waits behind them.', 11.4, 9 * MINUTE, 1840, 'jobs waiting'),
    closed(at, 381, 'omnipotent-crash', 'warn', 'Omnipotent crashed', 'OutOfMemoryException in OmniscienceV3.Rollups.Rebuild.', 12.1, 0, null, null),
    closed(at, 380, 'out-of-memory', 'crit', 'Windows ran out of memory to give to programs', 'Most was held by Omnipotent (9.1 GB), Chrome (3.4 GB).', 12.101, 0, null, null),
    closed(at, 377, 'speed-limit', 'warn', 'The processor was held to 61% of its speed for 38 minutes', 'Windows would not let it run faster although there was work to do. Heat and power saving are the usual reasons. This machine does not report its processor\'s temperature.', 17.8, 38 * MINUTE, 61, '% of its speed'),
    closed(at, 371, 'leak', 'warn', 'Omnipotent\'s memory was growing by 310 MB an hour for 12 hours', 'It went from 3.1 GB to 6.7 GB without levelling off, which usually means something is kept that should be let go. At this rate the server runs out of memory in about 14 hours.', 22.5, 12 * HOUR, 310, 'MB an hour'),
  ];
  if (variant === 'calm') return past.slice(3).map(incident => ({ ...incident, startedMs: incident.startedMs - 2 * DAY, endedMs: incident.endedMs == null ? null : incident.endedMs - 2 * DAY }));
  return [...openIncidents(at), ...past];
}

/** Every figure at its default, as the server sends it before the first reading. */
function notYet(at: number): HealthNow {
  return {
    atMs: at, stepSeconds: 5,
    machine: { name: 'KLIVESHOMESERVE', os: '', processor: '', cores: 0, logicalProcessors: 4, memoryTotalMB: 0, bootedMs: 0, omnipotentStartedMs: 0 },
    verdict: { tone: 'unknown', title: 'Taking the first reading', detail: '' },
    cpu: { pct: 0, avg5mPct: 0, kernelPct: 0, interruptPct: 0, omnipotentPct: 0, corePct: [], waitingThreads: 0, speedLimitPct: null, maxMHz: 0 },
    memory: { totalMB: 0, availableMB: 0, usedPct: 0, commitMB: 0, commitLimitMB: 0, commitCeilingMB: 0, cacheMB: 0, kernelMB: 0, hardFaultsPerSec: 0, omnipotentMB: 0 },
    disks: [], volumes: [], network: { inMBPerSec: 0, outMBPerSec: 0, resentPct: null, connections: 0, adapters: [] },
    runtime: { privateMB: 0, workingSetMB: 0, heapMB: 0, heapFreeMB: 0, largeObjectsMB: 0, allocMBPerSec: 0, gcPausePct: 0, gcPauseLongestMs: 0, fullGcPerMin: 0, alloc5mMBPerSec: null, gcReasons: [], threads: 0, poolThreads: 0, poolWaiting: 0, handles: 0, lockWaitsPerSec: 0, exceptionsPerSec: 0 },
    temperatureC: null, consumers: [], open: [], lately: [],
    monitor: { cpuPct: 0, switchesPerSec: 0, accountedPct: 0 },
  };
}

export function healthNow(variant: HealthMachine): HealthNow {
  const at = Date.now();
  if (variant === 'warming') return notYet(at);
  const busy = variant === 'busy';
  const start = variant === 'just-started';
  const consumers = busy ? busyConsumers() : start ? startConsumers() : calmConsumers();
  const avg = busy ? 99.6 : start ? 74.2 : 11.9;
  return {
    atMs: at - 1_200,
    stepSeconds: 5,
    machine: {
      name: 'KLIVESHOMESERVE', os: 'Windows 10 Pro (19045)', processor: 'Intel(R) Core(TM) i5-3570 CPU @ 3.40GHz', cores: 4, logicalProcessors: 4, memoryTotalMB: 16_344,
      bootedMs: at - (start ? 6 * MINUTE : 5.2 * DAY), omnipotentStartedMs: at - (start ? 92_000 : 2 * DAY + 3 * HOUR),
    },
    verdict: busy
      ? { tone: 'crit', title: openIncidents(at)[0].title, detail: `${openIncidents(at)[0].detail} 2 other things need attention.` }
      : start
        ? { tone: 'ok', title: 'Omnipotent is starting up', detail: 'Busy is normal for the first few minutes. Processor 74%, memory 52%.' }
        : { tone: 'ok', title: 'The server is healthy', detail: 'Processor 12%, memory 52%.' },
    cpu: {
      pct: busy ? 98.4 : start ? 61.3 : 9.2, avg5mPct: avg, kernelPct: busy ? 9.1 : 2.2, interruptPct: 0.6, omnipotentPct: busy ? 86 : 7,
      corePct: busy ? [100, 97.1, 100, 96.4] : start ? [72, 58, 66, 49] : [14, 6, 11, 5], waitingThreads: busy ? 23 : 0, speedLimitPct: busy ? 100 : 100, maxMHz: 3400,
    },
    memory: busy
      ? { totalMB: 16_344, availableMB: 1_212, usedPct: 92.6, commitMB: 23_910, commitLimitMB: 27_520, commitCeilingMB: 36_864, cacheMB: 804, kernelMB: 1_418, hardFaultsPerSec: 212, omnipotentMB: 6_830 }
      : { totalMB: 16_344, availableMB: 7_920, usedPct: 51.5, commitMB: 11_204, commitLimitMB: 27_520, commitCeilingMB: 36_864, cacheMB: 4_102, kernelMB: 902, hardFaultsPerSec: 2, omnipotentMB: 3_110 },
    disks: [
      { index: 0, name: 'KINGSTON SA400S37240G', drives: ['C:'], busyPct: busy ? 64 : 3, busy5mPct: start ? null : busy ? 58 : 3, wait5mMs: start ? null : busy ? 11.2 : 0.7, moved5mMBPerSec: start ? null : busy ? 31.4 : 2.1, readMBPerSec: 14.2, writeMBPerSec: 22.8, readLatencyMs: busy ? 6.4 : 0.4, writeLatencyMs: busy ? 18.1 : 0.8, requestsPerSec: 912, queue: busy ? 4 : 0 },
      { index: 1, name: 'WDC WD10EZEX-08WN4A0', drives: ['D:'], busyPct: busy ? 11 : 0, busy5mPct: start ? null : busy ? 9 : 0, wait5mMs: null, moved5mMBPerSec: start ? null : 0.9, readMBPerSec: 1.2, writeMBPerSec: 0.4, readLatencyMs: 9.2, writeLatencyMs: null, requestsPerSec: 31, queue: 0 },
    ],
    volumes: [
      { drive: 'C:', label: null, totalGB: 223, freeGB: busy ? 15.2 : 96.4, usedPct: busy ? 93.2 : 56.8, growthGBPerDay: start ? null : busy ? 1.4 : 0.2, fullInDays: start ? null : busy ? 10.8 : 482 },
      { drive: 'D:', label: 'Data', totalGB: 931.5, freeGB: 402.1, usedPct: 56.8, growthGBPerDay: start ? null : -0.4, fullInDays: null },
    ],
    network: {
      inMBPerSec: 1.4, outMBPerSec: 3.1, resentPct: 0.2, connections: 214,
      adapters: [{ name: 'Ethernet', description: 'Intel(R) 82579LM Gigabit Network Connection', speedMbps: 1000, inMBPerSec: 1.4, outMBPerSec: 3.1, errors: 0 }],
    },
    runtime: {
      // A part of what it has claimed is in the page file.
      privateMB: busy ? 7_904 : 3_110, workingSetMB: busy ? 6_120 : 2_900, heapMB: busy ? 4_912 : 1_840, heapFreeMB: busy ? 1_204 : 210, largeObjectsMB: busy ? 1_610 : 320,
      allocMBPerSec: busy ? 961 : 64, alloc5mMBPerSec: busy ? 942 : start ? 330 : 64, gcPausePct: busy ? 18.3 : 0.7, gcPauseLongestMs: busy ? 642 : 21, fullGcPerMin: busy ? 42 : 0.6,
      gcReasons: busy ? [{ reason: 'Something allocated quickly', count: 612, full: 121 }, { reason: 'Code called GC.Collect', count: 88, full: 88 }, { reason: 'The machine was short of memory', count: 3, full: 3 }] : [{ reason: 'Something allocated quickly', count: 21, full: 3 }],
      threads: 248, poolThreads: 61, poolWaiting: busy ? 34 : 0, handles: 7_412, lockWaitsPerSec: busy ? 311 : 4, exceptionsPerSec: 2,
    },
    temperatureC: null,
    consumers,
    open: busy ? openIncidents(at) : [],
    lately: [],
    monitor: { cpuPct: busy ? 0.34 : 0.21, switchesPerSec: busy ? 18_400 : 2_100, accountedPct: 97.2 },
  };
}

const RANGE: Record<string, { span: number; step: number; usageStep: number }> = {
  '1h': { span: HOUR, step: 5, usageStep: 60 },
  '6h': { span: 6 * HOUR, step: 60, usageStep: 60 },
  '24h': { span: DAY, step: 300, usageStep: 300 },
  '7d': { span: 7 * DAY, step: 3_600, usageStep: 3_600 },
  '30d': { span: 30 * DAY, step: 10_800, usageStep: 10_800 },
  '1y': { span: 365 * DAY, step: 86_400, usageStep: 86_400 },
};

export function healthHistory(variant: HealthMachine, range: string): HistoryReport {
  const shape = RANGE[range] ?? RANGE['24h'];
  const to = Date.now();
  const from = to - shape.span;
  const known = variant === 'just-started' || variant === 'warming' ? to - 95_000 : from;
  // A power cut within the last day or week: nothing was measured, and Omnipotent started again after it.
  const outage = variant === 'just-started' ? null : { from: to - 9.4 * HOUR, to: to - 8.6 * HOUR };
  const weight = (name: string, t: number, base: number, swing: number) => {
    const hours = t / HOUR;
    // Longer steps average more away, as they do on the server.
    const jitter = shape.usageStep <= 60 ? 0.24 : 0.12;
    // Full while the incidents below say it was.
    const load = variant === 'busy' && (to - t < 47 * MINUTE || (to - t < 0.55 * DAY && to - t > 0.55 * DAY - 2.2 * HOUR)) ? 1.7 : 1;
    return Math.max(0, load * base * (1 + swing * Math.sin(hours / (2 + noise(name.length) * 4) + name.length)) * (1 - jitter / 2 + jitter * noise(t / 1000 + name.length * 13)));
  };

  const times = (step: number) => {
    const out: number[] = [];
    for (let t = Math.ceil(from / (step * 1000)) * step * 1000; t <= to; t += step * 1000) out.push(t);
    return out;
  };
  /** Every step of the range is listed, as the server does; those nothing was measured in are null. */
  const watched = (t: number) => t >= known && !(outage && t > outage.from && t < outage.to);

  const busy = variant !== 'calm';
  const parts: { key: string; name: string; kind: string; base: number; swing: number }[] = [
    { key: 'service:OmniscienceV3', name: 'OmniscienceV3', kind: 'service', base: busy ? 32 : 3.2, swing: 0.45 },
    { key: 'runtime:gc', name: 'Garbage collection', kind: 'runtime', base: busy ? 15 : 0.7, swing: 0.4 },
    { key: 'service:Demiurge', name: 'Demiurge', kind: 'service', base: busy ? 6.4 : 1.4, swing: 0.5 },
    { key: 'service:KliveAPI', name: 'KliveAPI', kind: 'service', base: busy ? 4.8 : 1.6, swing: 0.3 },
    { key: 'service:OmniTrader', name: 'OmniTrader', kind: 'service', base: busy ? 4.1 : 0.5, swing: 0.9 },
    { key: 'program:chrome', name: 'Chrome', kind: 'program', base: busy ? 4 : 2, swing: 0.4 },
    { key: 'program:vmmemwsl', name: 'WSL virtual machine', kind: 'program', base: busy ? 3.6 : 1, swing: 0.3 },
    { key: 'service:MemeScraper', name: 'MemeScraper', kind: 'service', base: busy ? 2.4 : 0.2, swing: 1 },
    { key: 'system:msmpeng', name: 'Windows Defender', kind: 'system', base: busy ? 2.2 : 0.4, swing: 0.8 },
    { key: 'service:KliveAgent', name: 'KliveAgent', kind: 'service', base: busy ? 1.9 : 0.3, swing: 0.8 },
    { key: 'rest', name: 'Everything else', kind: '', base: busy ? 4.4 : 1.6, swing: 0.2 },
  ];
  const usageT = times(shape.usageStep);
  const raw = parts.map(part => usageT.map(t => weight(part.name, t, part.base, part.swing)));
  const totals = usageT.map((_, index) => raw.reduce((sum, values) => sum + values[index], 0));
  const series: UsageSeries[] = parts.map((part, row) => ({
    key: part.key, name: part.name, kind: part.kind, cpuPct: raw[row].map((value, index) => (watched(usageT[index]) ? Number((totals[index] > 100 ? (value / totals[index]) * 100 : value).toFixed(2)) : null)),
  }));

  const t = times(shape.step);
  let near = 0;
  const cpuOf = (at: number) => {
    while (near + 1 < usageT.length && Math.abs(usageT[near + 1] - at) <= Math.abs(usageT[near] - at)) near++;
    return Math.min(100, totals[near] ?? 0);
  };
  const metric = (make: (at: number) => number) => t.map(at => (watched(at) ? Number(make(at).toFixed(2)) : null));
  const wave = (at: number, hours: number) => Math.sin(at / HOUR / hours);
  const avg: Record<string, (number | null)[]> = {
    cpu: metric(at => cpuOf(at)),
    memoryUsedPct: metric(at => (busy ? 86 : 51) + 5 * wave(at, 3.1) + 2 * noise(at / 977)),
    diskBusyPct: metric(at => Math.max(1, (busy ? 34 : 3) + (busy ? 24 : 2) * wave(at, 1.7) + 9 * noise(at / 733))),
    diskLatencyMs: metric(at => (busy ? 5 : 0.6) + (busy ? 4 : 0.2) * Math.max(0, wave(at, 1.7)) + (busy && noise(at / 311) > 0.97 ? 40 : 0)),
    omnipotentMB: metric(at => (busy ? 5_900 : 3_000) + (busy ? 700 : 90) * wave(at, 3.1) + 60 * noise(at / 977)),
    fullGcPerMin: metric(at => Math.max(0, (busy ? 30 : 0.5) + (busy ? 13 : 0.2) * wave(at, 2.3) + (busy ? 4 : 0.2) * noise(at / 557))),
    gcPausePct: metric(at => Math.max(0, (busy ? 11 : 0.6) + (busy ? 7 : 0.2) * wave(at, 2.3) + 2 * noise(at / 557) * (busy ? 1 : 0.1))),
    netInMBPerSec: metric(at => 0.8 + 0.6 * noise(at / 409) + 0.5 * Math.max(0, wave(at, 2.9))),
    netOutMBPerSec: metric(at => 2.1 + 1.4 * noise(at / 643) + 1.6 * Math.max(0, wave(at, 4.1))),
    temperatureC: t.map(() => null),
    machineTemperatureC: t.map(() => null),
  };
  const peak: Record<string, (number | null)[]> = {};
  // Memory moves slowly: within one step its highest is close to its average.
  const held = (key: string) => key === 'memoryUsedPct' || key === 'omnipotentMB';
  for (const key of Object.keys(avg)) {
    const lift = key === 'cpu' || key === 'memoryUsedPct' || key === 'diskBusyPct' || key === 'gcPausePct' ? 100 : Infinity;
    peak[key] = avg[key].map((value, index) => (value == null ? null : Number(Math.min(lift, value * (held(key) ? 1.03 : 1.25) + (held(key) ? 0 : value * 0.9 * noise(index + key.length))).toFixed(2))));
  }

  // Everybody else, and what the server adds up under one name at the end.
  const others: UsageTotal[] = [
    ...(busy ? busyConsumers() : calmConsumers()).filter(consumer => !parts.some(part => part.key === consumer.key))
      .map(consumer => ({ key: consumer.key, name: consumer.name, kind: consumer.kind, cpuPct: consumer.cpu5mPct, peakCpuPct: consumer.cpu5mPct * 2.4, memoryMB: consumer.memoryMB, peakMemoryMB: null, allocMBPerSec: consumer.alloc5mMBPerSec, ioMBPerSec: consumer.ioMBPerSec })),
    { key: 'rest:program', name: 'Other programs', kind: 'program', cpuPct: 1.2, peakCpuPct: 6.1, memoryMB: 612, peakMemoryMB: null, allocMBPerSec: null, ioMBPerSec: 0.3 },
    { key: 'rest:service', name: 'Other services', kind: 'service', cpuPct: 0.3, peakCpuPct: 1.1, memoryMB: null, peakMemoryMB: null, allocMBPerSec: 2.2, ioMBPerSec: null },
  ];
  return {
    range, fromMs: from, toMs: to, stepSeconds: shape.step, t, avg, peak,
    usage: {
      stepSeconds: shape.usageStep, t: usageT, series,
      totals: [...parts.filter(part => part.key !== 'rest').map((part, row) => {
        const values = series[row].cpuPct.filter((value): value is number => value != null);
        return {
          key: part.key, name: part.name, kind: part.kind, cpuPct: values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length), peakCpuPct: Math.max(0, ...values),
          memoryMB: part.kind === 'program' || part.kind === 'system' ? 300 + part.base * 500 : null, peakMemoryMB: null,
          allocMBPerSec: part.kind === 'service' ? part.base * 11 : null, ioMBPerSec: part.kind === 'program' ? part.base * 0.6 : null,
        };
      }), ...others],
    },
    starts: variant === 'just-started' ? [to - 92_000] : outage && outage.to > from ? [outage.to] : [],
    incidents: [...monthOfIncidents(to, variant), ...(variant === 'busy' ? [longAgo(to)] : [])].filter(incident => (incident.endedMs ?? to) >= from),
    incidentsFromMs: null,
  };
}

export function healthHardware(variant: HealthMachine): HardwareReport | { pending: true } {
  if (variant === 'just-started' || variant === 'warming') return { pending: true };
  const at = Date.now();
  const busy = variant === 'busy';
  return {
    atMs: at - 14 * MINUTE,
    disks: [
      { index: 0, name: 'KINGSTON SA400S37240G', type: 'SSD', sizeGB: 223.6, drives: ['C:'], health: busy ? 'warn' : 'ok', healthDetail: busy ? 'It has used up most of the writes it is rated for.' : null, temperatureC: 41, saysTooHot: false, warnAtC: 70, wearPct: busy ? 87 : 34, powerOnHours: 41_880, readErrors: 0, writeErrors: 0 },
      { index: 1, name: 'WDC WD10EZEX-08WN4A0', type: 'Hard disk', sizeGB: 931.5, drives: ['D:'], health: 'ok', healthDetail: null, temperatureC: 36, saysTooHot: false, warnAtC: null, wearPct: null, powerOnHours: 61_204, readErrors: null, writeErrors: null },
    ],
    memory: [{ slot: 'DIMM1', sizeGB: 8, speedMHz: 1600, maker: 'Kingston' }, { slot: 'DIMM3', sizeGB: 8, speedMHz: 1600, maker: 'Kingston' }],
    temperatures: [{ name: 'KINGSTON SA400S37240G (C:)', celsius: 41, isDisk: true }, { name: 'WDC WD10EZEX-08WN4A0 (D:)', celsius: 36, isDisk: true }],
    events: busy ? [
      { atMs: at - 5.2 * DAY, kind: 'shutdown', severity: 'crit', title: 'The server stopped without shutting down (power cut, freeze or reset)', detail: null, about: null, backMs: at - 5.2 * DAY + 8 * MINUTE, count: 1 },
      { atMs: at - 7.4 * DAY, kind: 'disk', severity: 'warn', title: 'A disk stopped answering and was reset', detail: 'It was KINGSTON SA400S37240G.', about: 'KINGSTON SA400S37240G', backMs: null, count: 14 },
      { atMs: at - 12.1 * DAY, kind: 'omnipotent-crash', severity: 'crit', title: 'Omnipotent crashed', detail: 'OutOfMemoryException in OmniscienceV3.Rollups.Rebuild.', about: null, backMs: null, count: 1 },
      { atMs: at - 12.101 * DAY, kind: 'memory', severity: 'crit', title: 'Windows ran out of memory to give to programs', detail: 'Most was held by Omnipotent (9.1 GB), Chrome (3.4 GB).', about: null, backMs: null, count: 1 },
      { atMs: at - 19.8 * DAY, kind: 'hardware', severity: 'warn', title: 'The hardware made an error and corrected it', detail: 'The processor reported it.', about: 'The processor', backMs: null, count: 3 },
    ] : [],
    eventsFromMs: at - 14 * MINUTE - 30 * DAY,
    restartPending: busy,
    restartReasons: busy ? ['Windows Update needs a restart to finish'] : [],
    lastWindowsUpdateMs: at - 6 * DAY,
    lastWindowsUpdate: 'KB5049981',
    model: 'Dell OptiPlex 7010',
    bios: 'A29, June 2018',
    powerPlan: 'High performance',
    onBattery: false,
    notKnown: ['The processor\'s temperature: this machine does not give it to Windows.', 'Errors of WDC WD10EZEX-08WN4A0: Windows tells these only to an administrator.'],
  };
}

export function healthStorage(variant: HealthMachine): StorageReport {
  const at = Date.now();
  const now = healthNow(variant);
  const past = (free: number, slope: number) => ({
    t: Array.from({ length: 60 }, (_, index) => at - (59 - index) * 12 * HOUR),
    freeGB: Array.from({ length: 60 }, (_, index) => Number((free + slope * (59 - index) * 0.5 + noise(index) * 1.2).toFixed(1))),
  });
  if (variant === 'just-started' || variant === 'warming') return { volumes: now.volumes.map(volume => ({ now: volume, t: [], freeGB: [] })), folders: [], foldersAtMs: null, foldersScanSeconds: null, foldersSkipped: 0 };
  return {
    volumes: [{ now: now.volumes[0], ...past(now.volumes[0].freeGB, variant === 'busy' ? 1.4 : 0.2) }, { now: now.volumes[1], ...past(now.volumes[1].freeGB, -0.4) }],
    folders: [
      { name: 'OmniscienceV3', sizeGB: 61.4, files: 1_204, weekChangeGB: 5.8 }, { name: 'KliveCloud', sizeGB: 38.2, files: 22_118, weekChangeGB: 0.4 },
      { name: 'MemeScraper', sizeGB: 21.7, files: 40_311, weekChangeGB: 2.1 }, { name: 'Demiurge', sizeGB: 14.9, files: 91_204, weekChangeGB: 1.2 },
      { name: 'KliveRAG', sizeGB: 9.8, files: 61, weekChangeGB: 0.3 }, { name: 'OmniTrader', sizeGB: 6.1, files: 3_120, weekChangeGB: 0.2 },
      { name: 'KliveGames', sizeGB: 5.2, files: 8_111, weekChangeGB: -1.1 }, { name: 'OmniDefence', sizeGB: 2.4, files: 14, weekChangeGB: 0.1 },
      { name: 'KliveMail', sizeGB: 1.1, files: 9_020, weekChangeGB: 0 }, { name: 'OmniBlox', sizeGB: 0.9, files: 2_004, weekChangeGB: null }, { name: 'KliveAgent', sizeGB: 0.4, files: 311, weekChangeGB: 0 },
    ],
    foldersAtMs: at - 5 * HOUR, foldersScanSeconds: 48, foldersSkipped: variant === 'busy' ? 2 : 0,
  };
}

/** The answer to a /serverhealth/ path. A null variant is a server from before it had any of these routes. */
export function serverHealthAnswer(pathWithQuery: string, variant: HealthVariant | null): HealthAnswer {
  if (variant && typeof variant !== 'string') {
    const answer = serverHealthAnswer(pathWithQuery, variant.machine);
    return variant.change(new URL(pathWithQuery, 'https://klive.dev').pathname, answer) ?? answer;
  }
  const url = new URL(pathWithQuery, 'https://klive.dev');
  if (!variant) return { status: 404, body: 'Route not found.' };
  switch (url.pathname) {
    case '/serverhealth/now': return { status: 200, body: healthNow(variant) };
    case '/serverhealth/history': return { status: 200, body: healthHistory(variant, url.searchParams.get('range') ?? '24h') };
    case '/serverhealth/hardware': return { status: 200, body: healthHardware(variant) };
    case '/serverhealth/storage': return { status: 200, body: healthStorage(variant) };
    case '/serverhealth/incidents': return { status: 200, body: { incidents: monthOfIncidents(Date.now(), variant), sinceMs: Date.now() - (variant === 'just-started' || variant === 'warming' ? 92_000 : 240 * DAY) } };
    default: return { status: 404, body: 'Route not found.' };
  }
}
