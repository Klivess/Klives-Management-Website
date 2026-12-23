<template>
  <Teleport to="body">
    <template v-if="open">
      <div class="dmx-layer dmx-scrim" @click="$emit('close')"></div>
      <aside ref="panel" class="dmx-layer dmx-sheet dmpcd" data-wide role="dialog" aria-modal="true" :aria-label="label" tabindex="-1" @keydown.esc.stop="$emit('close')">
        <header class="dmx-sheet__head">
          <div class="dmx-sheet__titles">
            <h2 class="dmx-sheet__title">{{ label }}</h2>
            <p v-if="computer" class="dmx-sheet__sub dmpcd__state" :data-tone="state!.tone"><span class="dmap-dot" :data-live="state!.live || undefined"></span>{{ state!.words }}</p>
          </div>
          <button class="dmx-iconbtn" title="Read it again" aria-label="Read it again" :disabled="loading" @click="load"><DemiurgeIcon name="refresh" :class="{ 'dmx-spin': loading }" /></button>
          <button class="dmx-iconbtn" aria-label="Close" @click="$emit('close')"><DemiurgeIcon name="x" /></button>
        </header>

        <div class="dmx-sheet__body dmpcd__body">
          <button v-if="computer && isAwake(computer)" class="dmpcd__screen" title="Take control" :aria-label="`Take control of ${label}`" @click="$emit('control')">
            <DemiurgeLiveDesktop :container-id="computer.containerID" :label="label" still bare><DemiurgeIcon name="monitor" /></DemiurgeLiveDesktop>
          </button>

          <DemiurgeFigures v-if="figures.length" :items="figures" label="This computer" />

          <div v-if="loading && !diag" class="dmpcd__wait"><div v-for="n in 4" :key="n" class="dmx-skel"></div></div>
          <p v-else-if="error && computer?.state === 'asleep'" class="dmx-dim">It is asleep. There is more to see once it wakes.</p>
          <div v-else-if="error" class="dmx-banner" data-tone="need" role="status">
            <div class="dmx-banner__body"><b>There is no more to read right now</b>{{ error }}</div>
            <div class="dmx-banner__actions"><button class="dmx-btn dmx-btn--sm" @click="load">Try again</button></div>
          </div>

          <section v-if="parts.length" aria-label="Its parts">
            <h3>Its parts</h3>
            <ul class="dmpcd__parts">
              <li v-for="p in parts" :key="p.key" :data-up="p.up || undefined" :data-tone="p.up ? 'work' : p.optional ? undefined : 'need'" :title="p.help"><span class="dmap-dot"></span>{{ p.label }}<small v-if="!p.up">{{ p.optional ? 'off' : 'not working' }}</small></li>
            </ul>
          </section>

          <section v-if="programs.length" aria-label="Biggest programs">
            <h3>Biggest programs</h3>
            <ul class="dmpcd__programs">
              <li v-for="p in programs" :key="p.pid"><span class="dmx-truncate">{{ p.comm }}</span><span class="dmx-meter"><span class="dmx-meter__fill" :style="{ width: barWidth(p.rssMB) }"></span></span><span class="dmx-num">{{ megabytes(p.rssMB) }}</span></li>
            </ul>
          </section>

          <section v-if="diag || events.length" aria-label="What happened">
            <h3>What happened</h3>
            <p v-if="!events.length" class="dmx-dim">Nothing since it started.</p>
            <ol v-else class="dmpcd__events">
              <li v-for="e in events" :key="e.seq" :data-bad="BAD.has(e.kind) || undefined"><span class="dmpcd__dot"></span>{{ e.message }}<small>{{ dmTime(e.at) }}</small></li>
            </ol>
          </section>

          <section v-if="logNames.length" aria-label="Logs">
            <h3>Logs</h3>
            <details v-for="name in logNames" :key="name" class="dmpcd__log">
              <summary>{{ logTitle(name) }}</summary>
              <pre>{{ diag.logs[name] }}</pre>
            </details>
          </section>
          <p v-if="versions" class="dmx-faint dmpcd__versions">{{ versions }}</p>
        </div>

        <footer class="dmx-sheet__foot dmpcd__foot">
          <p>Gentlest first. Files and sign-ins stay, and its agent is told what changed.</p>
          <button v-for="r in DM_REPAIRS" :key="r.action" class="dmx-btn dmx-btn--sm" :title="r.detail" :disabled="busy" @click="$emit('repair', r.action)">{{ r.label }}</button>
        </footer>
      </aside>
    </template>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { RequestGETFromKliveAPI } from '~/scripts/APIInterface';
import { DM_REPAIRS, dmDuration, dmTime, type DemiurgeComputer } from '~/composables/useDemiurgeUi';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgeFigures from '~/components/Demiurge/Figures.vue';
import DemiurgeLiveDesktop from '~/components/Demiurge/LiveDesktop.vue';
import { computerMemory, computerState, isAwake, megabytes } from '~/components/Demiurge/ComputerCard.vue';
import type { DmFigure } from '~/scripts/demiurgeMap';

/** Everything about one computer. What the list already knows shows at once; the computer's own answer fills in the rest. */
const props = defineProps<{ open: boolean; containerId: string | null; label: string; busy?: boolean; computer?: DemiurgeComputer | null }>();
defineEmits<{ close: []; repair: [action: string]; control: [] }>();

const panel = ref<HTMLElement | null>(null);
const diag = ref<any>(null);
const loading = ref(false);
const error = ref('');
const now = ref(Date.now());
const health = computed(() => diag.value?.health ?? null);
const known = computed(() => props.computer?.daemon ?? null);
const state = computed(() => props.computer ? computerState(props.computer, now.value) : null);

const figures = computed<DmFigure[]>(() => {
  const out: DmFigure[] = [], r = health.value?.resources, d = known.value;
  const memory = computerMemory(r?.memory ?? d?.memory);
  if (memory) {
    const kills = r?.memory?.oomKills ?? d?.memory?.oomKills ?? 0;
    out.push({ label: 'Memory', value: memory.used, share: memory.pct, low: memory.pct >= 90, sub: `of ${memory.limit}${kills ? `, ran out ${kills === 1 ? 'once' : `${kills} times`}` : ''}` });
  }
  const up = health.value?.browserUp ?? d?.browser?.up, tabs = health.value?.browser?.tabs ?? d?.browser?.tabs, opening = health.value?.browser?.process ?? d?.browser?.process;
  if (up != null) out.push({ label: 'Browser', value: up ? tabs != null ? `${tabs} ${tabs === 1 ? 'tab' : 'tabs'}` : 'Open' : opening ? 'Busy' : 'Closed', sub: !up && opening ? 'open, not answering' : '' });
  const load1 = r?.load1 ?? d?.load, cpus = r?.cpus ?? d?.cpus;
  if (load1 != null && cpus) out.push({ label: 'Processor', value: `${Math.min(100, Math.round(100 * load1 / cpus))}%`, share: 100 * load1 / cpus, sub: `of ${cpus} ${cpus === 1 ? 'core' : 'cores'}` });
  const disk = r?.rootFreeMB ?? d?.diskFreeMB;
  if (disk != null) out.push({ label: 'Disk free', value: megabytes(disk), sub: r?.stewardFreeMB != null ? `${megabytes(r.stewardFreeMB)} for its project` : '' });
  const uptime = health.value?.uptimeSeconds ?? d?.uptimeSeconds;
  if (uptime != null) out.push({ label: 'Awake for', value: dmDuration(uptime), sub: '' });
  return out;
});

const PARTS: { key: string; label: string; optional?: boolean; help: string }[] = [
  { key: 'display', label: 'Display', help: 'Draws the screen.' },
  { key: 'x11vnc', label: 'Screen sharing', help: 'The live screen and remote control (VNC).' },
  { key: 'windowManager', label: 'Windows', help: 'Focus, maximise and move windows.' },
  { key: 'panel', label: 'Taskbar', optional: true, help: 'For people; it restarts itself.' },
  { key: 'session', label: 'Desktop session', optional: true, help: 'The XFCE session manager.' },
  { key: 'desktop', label: 'Wallpaper and icons', optional: true, help: 'Looks only.' },
  { key: 'browserProcess', label: 'Browser', optional: true, help: 'Chromium is running.' },
  { key: 'browserCdp', label: 'Browser control', optional: true, help: 'Lets the agent work in web pages directly.' },
];
const parts = computed(() => {
  const up = health.value?.components ?? known.value?.components;
  if (!up) return [];
  const fast = known.value ?? health.value;
  return [
    ...PARTS.map(p => ({ ...p, up: !!up[p.key] })),
    { key: 'daemon', label: 'Fast control', optional: false, up: !!fast && (known.value ? known.value.authConfigured : true), help: 'A small helper inside the computer (the control daemon). Without it everything still works, more slowly; Refresh helpers installs it.' },
    ...(props.computer ? [{ key: 'vnc', label: 'Connected to the server', optional: true, up: props.computer.vncConnected, help: 'The server holds this screen open (VNC).' }] : []),
  ];
});

const programs = computed<{ pid: number; comm: string; rssMB: number }[]>(() => diag.value?.topMemory ?? []);
const BAD = new Set(['oom-kill', 'browser-exited', 'browser-hung-killed', 'watchdog-error']);
const events = computed<{ seq: number; at: string; kind: string; message: string }[]>(() =>
  [...(diag.value?.events?.length ? diag.value.events : known.value?.events ?? [])].reverse().slice(0, 30));
const logNames = computed(() => Object.keys(diag.value?.logs ?? {}));
const logTitle = (name: string) => { const words = name.replace(/[-_.]+/g, ' ').trim(); return words.charAt(0).toUpperCase() + words.slice(1); };
const versions = computed(() => {
  const image = health.value?.image?.version ?? known.value?.imageVersion, helper = health.value?.protocol ?? known.value?.protocol;
  return [image ? `Computer version ${image}` : '', helper ? `helper version ${helper}` : ''].filter(Boolean).join(', ');
});

function barWidth(rss: number) {
  const max = Math.max(...programs.value.map(p => p.rssMB), 1);
  return `${Math.max(2, Math.round(100 * rss / max))}%`;
}

async function load() {
  const id = props.containerId;
  if (!id) return;
  loading.value = true;
  error.value = '';
  now.value = Date.now();
  try {
    const res = await RequestGETFromKliveAPI(`/demiurge/computers/diagnostics?containerID=${encodeURIComponent(id)}`, false, false);
    const body = res.ok ? await res.json() : null;
    if (id !== props.containerId) return;
    if (!body || body.ok === false) throw new Error(body?.error || `The server answered with error ${res.status}.`);
    diag.value = body;
  } catch (e: any) {
    if (id === props.containerId) error.value = e?.message || 'The computer could not be read.';
  } finally { if (id === props.containerId) loading.value = false; }
}

watch(() => [props.open, props.containerId], async ([open]) => {
  if (!open) return;
  diag.value = null;
  load();
  await nextTick();
  panel.value?.focus({ preventScroll: true });
}, { immediate: true });
defineExpose({ reload: load });
</script>
