import { ref, onUnmounted, type Ref } from 'vue';
import { KliveAPIUrl, GetAuthToken } from '~/scripts/APIInterface';

/**
 * Phase 3 server-push client for the Demiurge event log. Connects to /demiurge/events/stream over a
 * WebSocket and delivers events without polling. Two modes:
 *   - per-Steward: pass `stewardID`; receives every StewardEvent (the server first replays events
 *     after `sinceRef`, then streams live). `sinceRef` is advanced as events arrive so a reconnect
 *     resumes without a gap. A page that loads its own recent events passes `latest` instead: the
 *     first connection asks for new events only, and a reconnect for those after the newest one the
 *     socket delivered or was told of (`cursor`). A server from before `latest` reads it as 0 and
 *     replays its oldest events, as it does for a client that names no start. What happened between the
 *     page's own reads and the start of the socket comes with neither: `onResync` is where the page reads again.
 *   - fleet firehose: omit `stewardID`; `onFleet(stewardID, type)` fires on any Steward's event so a
 *     dashboard can refresh live.
 * Mirrors useScreenStream's auth (the session token as `authorization=`) and auto-reconnect.
 *
 * The per-Steward socket also carries live agent activity — who is generating tokens right now and
 * what — which is ephemeral (no sequence, never replayed): `onActivity` receives a whole snapshot
 * per agent, `onActivityEnded` clears one, and a connect delivers a snapshot of everyone mid-turn.
 */
export function useEventStream(opts: {
  stewardId?: string | null;
  sinceRef?: Ref<number>;
  latest?: boolean;
  onEvent?: (e: any) => void;
  onFleet?: (stewardID: string, type: string) => void;
  onActivity?: (a: any) => void;
  onActivityEnded?: (agentID: string) => void;
  /** The socket is listening, and something may have happened that it will not send: between the page's reads and its
   *  first start (`first`), or while it was down (who stopped working is never replayed). Once per connection, and when events were dropped. */
  onResync?: (first: boolean) => void;
}) {
  const connected = ref(false);
  let ws: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  /** With `latest`: the newest sequence this socket knows of; null until it knows one. */
  let newest: number | null = null;
  /** A connection, or an attempt at one, ended since the page was last told to read again. */
  let dropped = false;
  function resync() { const first = !dropped; dropped = false; opts.onResync?.(first); }
  const reached = (sequence: unknown) => { if (typeof sequence === 'number' && sequence > (newest ?? -1)) newest = sequence; };

  function wsBase() {
    return KliveAPIUrl.replace('https', 'wss').replace('http', 'ws');
  }

  function open() {
    if (stopped || typeof window === 'undefined') return;
    const parts = [`authorization=${encodeURIComponent(GetAuthToken())}`];
    if (opts.stewardId) parts.push(`stewardID=${encodeURIComponent(opts.stewardId)}`);
    if (opts.stewardId && opts.sinceRef) parts.push(`since=${opts.sinceRef.value ?? 0}`);
    else if (opts.stewardId && opts.latest) parts.push(`since=${newest ?? 'latest'}`);
    try {
      ws = new WebSocket(`${wsBase()}/demiurge/events/stream?${parts.join('&')}`);
      // Asked for "latest", the server says with `cursor` from when it is listening; otherwise it replays from `since`.
      const fromLatest = !!opts.latest && newest === null;
      ws.onopen = () => { connected.value = true; if (dropped && !fromLatest) resync(); };
      ws.onmessage = (ev) => {
        let msg: any;
        try { msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ''); } catch { return; }
        if (!msg || msg.kind === 'ping') return;
        if (msg.kind === 'event' && msg.event) {
          if (opts.sinceRef && typeof msg.event.sequence === 'number' && msg.event.sequence > opts.sinceRef.value)
            opts.sinceRef.value = msg.event.sequence;
          reached(msg.event.sequence);
          opts.onEvent?.(msg.event);
        } else if (msg.kind === 'cursor') {
          reached(msg.sequence);
          resync();
        } else if (msg.kind === 'steward-event') {
          opts.onFleet?.(msg.stewardID, msg.type);
        } else if (msg.kind === 'resync') {
          // This page was too slow and the server dropped events.
          opts.onFleet?.('', 'resync');
          opts.onResync?.(false);
        } else if (msg.kind === 'activity' && msg.activity) {
          opts.onActivity?.(msg.activity);
        } else if (msg.kind === 'activity-snapshot') {
          for (const a of msg.activities || []) opts.onActivity?.(a);
        } else if (msg.kind === 'activity-ended') {
          opts.onActivityEnded?.(msg.agentID);
        }
      };
      ws.onclose = () => { connected.value = false; if (!stopped) { dropped = true; scheduleReconnect(); } };
      ws.onerror = () => { try { ws && ws.close(); } catch {} };
    } catch {
      dropped = true;
      scheduleReconnect();
    }
  }

  function scheduleReconnect() {
    if (stopped || reconnectTimer) return;
    reconnectTimer = setTimeout(() => { reconnectTimer = null; open(); }, 1500);
  }

  function connect() { stopped = false; if (!ws) open(); }
  function disconnect() {
    stopped = true;
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    try { ws && ws.close(); } catch {}
    ws = null;
    connected.value = false;
  }

  onUnmounted(disconnect);
  return { connected, connect, disconnect };
}
