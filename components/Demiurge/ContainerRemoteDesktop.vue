<template>
  <div ref="root" class="crd" :class="{ 'crd-fullscreen': isFullscreen }">
    <div class="crd-toolbar">
      <button type="button" class="crd-btn crd-take" :aria-pressed="control" :title="control ? 'Stop sending what you type and click' : 'Send what you type and click to this computer'" @click="control = !control">
        <DemiurgeIcon :name="control ? 'pause' : 'play'" />{{ control ? 'Stop controlling' : 'Take control' }}
      </button>
      <span class="crd-status" role="status"><i :data-on="(live && (inputConnected || !control)) || undefined"></i>{{ status }}<span v-if="label" class="crd-label">{{ label }}</span></span>

      <div class="crd-tools">
        <div v-if="control" class="crd-keys" role="group" aria-label="Keys to send">
          <button v-for="k in KEYS" :key="k.label" type="button" class="crd-btn" :title="k.title" @click="pressKeys(k.keys)">{{ k.label }}</button>
        </div>
        <button type="button" class="crd-btn" @click="toggleFullscreen">{{ isFullscreen ? 'Exit full screen' : 'Full screen' }}</button>
      </div>
    </div>

    <!-- The live picture, and what catches the mouse and keyboard over it -->
    <div
      ref="stage"
      class="crd-stage"
      tabindex="0"
      :class="{ 'crd-stage-control': control }"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @wheel.prevent="onWheel"
      @contextmenu.prevent.stop
      @keydown="onKeyDown"
    >
      <canvas v-show="painted" ref="canvas" :class="painted ? 'crd-frame' : undefined" :data-stored="!live || undefined" role="img" :aria-label="label ? `${label}'s screen` : 'An agent\'s screen'"></canvas>
      <img v-if="!painted && frameSrc" ref="img" :src="frameSrc" class="crd-frame" :data-stored="!live || undefined" :alt="label ? `${label}'s screen` : 'An agent\'s screen'" draggable="false" />
      <div v-else-if="!painted" class="crd-empty"><DemiurgeIcon name="monitor" /><p>{{ asleep ? 'Asleep. It wakes when its agent needs it.' : streamConnected ? 'Waiting for the picture…' : 'Connecting…' }}</p></div>
      <p v-if="stored" class="crd-stored">{{ stored }}</p>
    </div>

    <p class="crd-hint">{{ control ? 'When you stop or close this, the agent looks at its screen again and carries on.' : 'You are only watching. Take control to sign in or solve a CAPTCHA for the agent.' }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount, watch } from 'vue';
import { KliveAPIUrl, GetAuthToken } from '~/scripts/APIInterface';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import { useComputerScreen } from '~/composables/useComputerScreen';
import { useDmxPoll } from '~/composables/useDemiurgeConsole';
import { ageWords } from '~/scripts/demiurgeConsole';

const props = withDefaults(defineProps<{
  containerId: string;
  label?: string;
  fps?: number;
  quality?: number;
  /* Full-resolution frames by default: precise clicking wants unscaled pixels. */
  maxWidth?: number;
  startControl?: boolean;
}>(), { fps: 20, quality: 60, maxWidth: 1920, startControl: false });

const root = ref<HTMLElement | null>(null);
const stage = ref<HTMLElement | null>(null);
const img = ref<HTMLImageElement | null>(null);
const control = ref(props.startControl);
const isFullscreen = ref(false);

/** This browser's sign-in (a revocable session token): WebSockets carry it as `authorization=`. */
function authCredential() { return GetAuthToken(); }
function wsBase() { return KliveAPIUrl.replace('https', 'wss').replace('http', 'ws'); }

// ── The picture (as in LiveDesktop, sharper and more often for interaction) ──
let stopped = false;
let streamReconnect: ReturnType<typeof setTimeout> | null = null;
const { src: frameSrc, live, takenAt, asleep, connected: streamConnected, canvas, painted, open, close: closeStream } = useComputerScreen({ closed: scheduleStreamReconnect });

function openStream() {
  if (stopped || !props.containerId || typeof window === 'undefined') return;
  if (!open(props.containerId, { fps: props.fps, quality: props.quality, maxWidth: props.maxWidth }, true)) scheduleStreamReconnect();
}
function scheduleStreamReconnect() {
  if (stopped || streamReconnect) return;
  streamReconnect = setTimeout(() => { streamReconnect = null; openStream(); }, 2000);
}

const now = ref(Date.now());
useDmxPoll(() => { now.value = Date.now(); }, 10_000);
const status = computed(() => asleep.value ? 'Asleep' : !live.value ? 'Connecting…' : !control.value ? 'Watching live'
  : !inputConnected.value ? 'Reconnecting your keyboard and mouse…' : agentBusy.value ? 'Its agent is finishing something. You are next…' : 'You are in control');
/** What a picture that is not live is, so nobody takes it for the screen as it is now. */
const stored = computed(() => {
  if (!(painted.value || frameSrc.value) || live.value) return '';
  const age = takenAt.value ? ageWords(new Date(takenAt.value).toISOString(), now.value) : '';
  return asleep.value ? `Asleep. This is its last picture${age ? `, from ${age} ago` : ''}.` : `Picture from ${age || 'some time'} ago. The live one is on its way.`;
});

// ── Input channel (two-way; same wire protocol as the host remote desktop) ──
const inputConnected = ref(false);
/** An agent's action that types or clicks is still running; what is typed and clicked now follows it. */
const agentBusy = ref(false);
let inputWs: WebSocket | null = null;
let inputReconnect: ReturnType<typeof setTimeout> | null = null;

function openInput() {
  if (stopped || !props.containerId || typeof window === 'undefined') return;
  try {
    inputWs = new WebSocket(`${wsBase()}/demiurge/containers/remote/input?containerID=${encodeURIComponent(props.containerId)}&authorization=${encodeURIComponent(authCredential())}`);
    inputWs.onopen = () => { inputConnected.value = true; };
    inputWs.onmessage = e => { try { agentBusy.value = !!JSON.parse(e.data).waiting; } catch { /* ignore */ } };
    inputWs.onclose = () => { inputConnected.value = agentBusy.value = false; if (!stopped) scheduleInputReconnect(); };
    inputWs.onerror = () => { try { inputWs && inputWs.close(); } catch { /* ignore */ } };
  } catch { scheduleInputReconnect(); }
}
function scheduleInputReconnect() {
  if (stopped || inputReconnect) return;
  inputReconnect = setTimeout(() => { inputReconnect = null; openInput(); }, 1500);
}
function send(obj: Record<string, unknown>) {
  // What you type and click belongs on the screen as it is, not on an earlier picture of it. Only letting go
  // of a button always goes through, so that none is left held down.
  if (!live.value && obj.t !== 'up') return;
  if (inputWs && inputWs.readyState === WebSocket.OPEN) {
    try { inputWs.send(JSON.stringify(obj)); } catch { /* ignore */ }
  }
}

// ── Coordinate mapping: client pixel → normalized [0,1] of the streamed framebuffer ──
// Accounts for object-fit: contain letterboxing inside the stage. While a button is down, a place beside
// the picture counts as its edge, so that a drag can end there.
function norm(e: { clientX: number; clientY: number }) {
  const el = painted.value ? canvas.value : img.value;
  const width = el instanceof HTMLImageElement ? el.naturalWidth : el?.width, height = el instanceof HTMLImageElement ? el.naturalHeight : el?.height;
  if (!el || !width || !height) return null;
  const rect = el.getBoundingClientRect();
  const scale = Math.min(rect.width / width, rect.height / height);
  const dispW = width * scale;
  const dispH = height * scale;
  const offX = (rect.width - dispW) / 2;
  const offY = (rect.height - dispH) / 2;
  const x = (e.clientX - rect.left - offX) / dispW;
  const y = (e.clientY - rect.top - offY) / dispH;
  if (!pressed && (x < 0 || x > 1 || y < 0 || y > 1)) return null;
  return { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
}

const BTN: Record<number, string> = { 0: 'left', 1: 'middle', 2: 'right' };
let pressed = false;
let lastMoveSent = 0;
let restingMove: ReturnType<typeof setTimeout> | null = null;
let lastPt = { x: 0, y: 0 };

function onPointerDown(e: PointerEvent) {
  if (!control.value) return;
  try { stage.value && stage.value.focus(); } catch { /* ignore */ }
  const p = norm(e);
  if (!p) return;
  lastPt = p;
  pressed = true;
  forgetMove();
  // The button may be let go anywhere on the page.
  try { stage.value?.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  send({ t: 'down', x: p.x, y: p.y, button: BTN[e.button] || 'left' });
}
function onPointerMove(e: PointerEvent) {
  if (!control.value) return;
  const p = norm(e);
  if (!p) return;
  lastPt = p;
  // ~45 a second, and always the place where the mouse came to rest.
  restingMove ??= setTimeout(() => {
    restingMove = null;
    lastMoveSent = performance.now();
    if (control.value) send({ t: 'move', x: lastPt.x, y: lastPt.y });
  }, Math.max(0, 22 - (performance.now() - lastMoveSent)));
}
/** A click says itself where it is, and a move sent after it would come late. */
function forgetMove() {
  if (restingMove) clearTimeout(restingMove);
  restingMove = null;
}
function onPointerUp(e: PointerEvent) {
  if (!control.value) return;
  const p = norm(e) || lastPt;
  forgetMove();
  if (pressed) send({ t: 'up', x: p.x, y: p.y, button: BTN[e.button] || 'left' });
  pressed = false;
}
function onWheel(e: WheelEvent) {
  if (!control.value) return;
  const p = norm(e) || lastPt;
  // A trackpad sends dozens of small turns a second. One notch each scrolled far too much and went on for
  // seconds, so they add up to whole notches of 100 pixels.
  const pixels = e.deltaMode === 1 ? 100 / 3 : e.deltaMode === 2 ? 800 : 1;
  if (e.timeStamp - wheel.at > 400 || Math.sign(e.deltaY) === -Math.sign(wheel.y)) wheel.x = wheel.y = 0;
  wheel.at = e.timeStamp;
  wheel.x += e.deltaX * pixels;
  wheel.y += e.deltaY * pixels;
  const notches = (d: number) => Math.min(5, Math.max(-5, Math.trunc(Math.round(d) / 100)));
  const dy = notches(wheel.y), dx = notches(wheel.x);
  if (!dy && !dx) return;
  wheel.y -= dy * 100;
  wheel.x -= dx * 100;
  send({ t: 'scroll', x: p.x, y: p.y, dy: -dy, dx });
}
const wheel = { x: 0, y: 0, at: 0 };

// ── Keyboard (X11 keysym names understood by the container's VNC transport) ──
const KEYMAP: Record<string, string> = {
  Enter: 'enter', Backspace: 'backspace', Tab: 'tab', Escape: 'escape', ' ': 'space',
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  Delete: 'delete', Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown', Insert: 'insert',
  Control: 'ctrl', Alt: 'alt', Shift: 'shift', Meta: 'win',
};
function mapKey(k: string) {
  if (KEYMAP[k]) return KEYMAP[k];
  if (/^F\d{1,2}$/.test(k)) return k.toLowerCase();
  if (k && k.length === 1) return k.toLowerCase();
  return null;
}
function onKeyDown(e: KeyboardEvent) {
  if (!control.value) return;
  // Plain printable character → type it verbatim (handles shift/symbols/unicode correctly).
  if (e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
    send({ t: 'text', text: e.key });
    e.preventDefault();
    return;
  }
  const name = mapKey(e.key);
  if (!name) return;
  // A lone modifier press is meaningless on its own — chords are emitted on the non-modifier key.
  if (['ctrl', 'alt', 'shift', 'win'].includes(name)) { e.preventDefault(); return; }
  const mods: string[] = [];
  if (e.ctrlKey) mods.push('ctrl');
  if (e.altKey) mods.push('alt');
  if (e.shiftKey) mods.push('shift');
  if (e.metaKey) mods.push('win');
  send({ t: 'key', keys: [...mods, name] });
  e.preventDefault();
}
const KEYS = [
  { label: 'Esc', title: 'Escape', keys: ['escape'] },
  { label: 'Tab', title: 'Tab', keys: ['tab'] },
  { label: 'Enter', title: 'Enter', keys: ['enter'] },
  { label: 'Select all', title: 'Ctrl + A', keys: ['ctrl', 'a'] },
  { label: 'Paste', title: 'Ctrl + V', keys: ['ctrl', 'v'] },
  { label: 'Reload', title: 'F5', keys: ['f5'] },
];
function pressKeys(keys: string[]) {
  send({ t: 'key', keys });
  try { stage.value && stage.value.focus(); } catch { /* ignore */ }
}

// ── Fullscreen ──
async function toggleFullscreen() {
  try {
    if (!document.fullscreenElement) { await root.value?.requestFullscreen(); }
    else { await document.exitFullscreen(); }
  } catch { /* ignore */ }
}
function onFsChange() { isFullscreen.value = !!document.fullscreenElement; }

// ── Lifecycle ──
function start() {
  stopped = false;
  openStream();
  openInput();
}
function stop() {
  stopped = true;
  forgetMove();
  if (streamReconnect) { clearTimeout(streamReconnect); streamReconnect = null; }
  if (inputReconnect) { clearTimeout(inputReconnect); inputReconnect = null; }
  closeStream();
  try { inputWs && inputWs.close(); } catch { /* ignore */ }
  inputWs = null;
  inputConnected.value = agentBusy.value = false;
}

onMounted(() => {
  start();
  document.addEventListener('fullscreenchange', onFsChange);
});
onBeforeUnmount(() => {
  stop();
  document.removeEventListener('fullscreenchange', onFsChange);
});
// A different container in the same modal → reconnect both channels cleanly.
watch(() => props.containerId, () => { stop(); start(); });

defineExpose({ controlling: control });
</script>

<style scoped>
/* Also shown in KliveAgent, so every --dmx-* token has an ot-os fallback. */
.crd { display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0; overflow: hidden; color: var(--dmx-ink, var(--ot-text)); background: var(--dmx-bg, var(--ot-surface)); }
.crd-toolbar { flex: none; display: flex; align-items: center; gap: 8px 16px; flex-wrap: wrap; padding: 10px 16px; }
.crd-status { display: inline-flex; align-items: center; gap: 8px; font-size: 13.5px; color: var(--dmx-ink-2, var(--ot-text-2)); }
.crd-status > i { width: 6px; height: 6px; border-radius: 50%; background: var(--dmx-ink-3, var(--ot-muted)); }
.crd-status > i[data-on] { background: var(--dmx-work, var(--ot-positive)); }
.crd-label { color: var(--dmx-ink-3, var(--ot-muted)); }
.crd-tools { margin-left: auto; display: flex; align-items: center; gap: 4px 14px; flex-wrap: wrap; }
.crd-keys { display: flex; flex-wrap: wrap; gap: 2px; }
.crd .crd-btn { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 7px; height: 30px; padding: 0 9px; border-radius: 8px; font-size: 13px; color: var(--dmx-ink-2, var(--ot-text-2)); cursor: pointer; white-space: nowrap; }
.crd .crd-btn:hover { color: var(--dmx-ink, var(--ot-text)); background: rgba(168, 176, 214, 0.08); }
.crd .crd-btn:focus-visible { outline: 1.5px solid var(--dmx-focus, var(--ot-accent)); outline-offset: 1px; }
.crd .crd-take { padding: 0 12px; border: 1px solid rgba(199, 192, 255, 0.5); color: var(--dmx-ink, var(--ot-text)); }
.crd .crd-btn :deep(.dmx-icon) { width: 1em; height: 1em; fill: none; stroke: currentColor; stroke-width: 1.8; }
.crd-stage { position: relative; flex: 1 1 0; min-height: 0; display: flex; align-items: center; justify-content: center; outline: none; overflow: hidden; touch-action: none; background: #07080b; }
.crd-stage:focus-visible { box-shadow: inset 0 0 0 1.5px rgba(169, 157, 255, 0.6); }
.crd-stage-control { cursor: crosshair; }
.crd-frame { max-width: 100%; max-height: 100%; object-fit: contain; display: block; user-select: none; -webkit-user-drag: none; }
/* As large as the live picture that follows, whatever size it was stored in. */
.crd-frame[data-stored] { width: 100%; height: 100%; max-width: min(100%, 1920px); max-height: min(100%, 1080px); opacity: 0.72; }
.crd .crd-stored { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); margin: 0; padding: 6px 12px; border-radius: 8px; font-size: 13px; white-space: nowrap; color: #e6e8f2; background: rgba(9, 10, 15, 0.82); pointer-events: none; }
.crd-empty { display: flex; flex-direction: column; align-items: center; gap: 12px; text-align: center; font-size: 13.5px; color: var(--dmx-ink-3, var(--ot-muted)); }
.crd-empty :deep(.dmx-icon) { width: 28px; height: 28px; fill: none; stroke: currentColor; stroke-width: 1.3; }
.crd .crd-hint { flex: none; margin: 0; padding: 9px 16px 11px; font-size: 12.5px; color: var(--dmx-ink-3, var(--ot-muted)); }
</style>
