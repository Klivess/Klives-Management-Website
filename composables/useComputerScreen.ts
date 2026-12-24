import { onBeforeUnmount, ref } from 'vue';
import { KliveAPIUrl, GetAuthToken } from '~/scripts/APIInterface';

/**
 * The last picture of every computer seen in this tab. A computer that is opened from its tile starts with
 * the picture the tile had, and a tile that comes back starts with its own, before anything is fetched.
 */
const kept = new Map<string, { blob: Blob; at: number }>();

/**
 * One computer's screen. The server sends the last picture it has at once and the live one after it, with
 * a line of JSON before a picture whenever that changes: `{ live, takenAt, asleep }`.
 */
export function useComputerScreen(events: { picture?: (live: boolean) => void; closed?: () => void } = {}) {
  /** The picture to show, live or not. Empty until there is any. */
  const src = ref('');
  /** The picture is the live one. */
  const live = ref(false);
  /** When the picture was taken, for one that is not live. */
  const takenAt = ref<number | null>(null);
  const asleep = ref(false);
  const connected = ref(false);
  let ws: WebSocket | null = null;
  let id = '';
  let url = '';

  function show(blob: Blob, at: number) {
    const old = url;
    src.value = url = URL.createObjectURL(blob);
    takenAt.value = at;
    if (old) URL.revokeObjectURL(old);
  }

  function close() {
    const old = ws;
    ws = null;
    if (old) { try { old.close(); } catch { /* ignore */ } }
    connected.value = live.value = false;
  }

  function forget() {
    src.value = '';
    takenAt.value = null;
    asleep.value = false;
    if (url) URL.revokeObjectURL(url);
    url = '';
  }

  /** Shows what is known of this computer and asks for the rest. False when no connection could be made. */
  function open(containerId: string, quality: { fps: number; quality?: number; maxWidth?: number }): boolean {
    close();
    if (containerId !== id) { forget(); id = containerId; }
    if (!containerId || typeof window === 'undefined') return false;
    const known = kept.get(containerId);
    if (known && !src.value) show(known.blob, known.at);

    const query = new URLSearchParams({ containerID: containerId });
    for (const [name, value] of Object.entries(quality)) if (value != null) query.set(name, String(value));
    // This browser's sign-in (a revocable session token): WebSockets carry it as `authorization=`.
    query.set('authorization', GetAuthToken() ?? '');
    let mine: WebSocket;
    try { mine = ws = new WebSocket(`${KliveAPIUrl.replace(/^http/i, 'ws')}/demiurge/containers/screen/stream?${query}`); } catch { return false; }
    // Until the server says otherwise a picture is live: one without this change sends nothing else.
    let note: { live?: boolean; takenAt?: string | null; asleep?: boolean } = {};
    mine.binaryType = 'blob';
    mine.onopen = () => { if (mine === ws) connected.value = true; };
    mine.onerror = () => { try { mine.close(); } catch { /* ignore */ } };
    mine.onclose = () => {
      if (mine !== ws) return;
      ws = null;
      connected.value = live.value = false;
      events.closed?.();
    };
    mine.onmessage = e => {
      if (mine !== ws) return;
      if (!(e.data instanceof Blob)) {
        try { note = JSON.parse(e.data) ?? {}; } catch { return; }
        asleep.value = !!note.asleep;
        if (note.live === false) live.value = false;
        return;
      }
      const now = note.live !== false;
      const at = now ? Date.now() : Date.parse(note.takenAt ?? '') || 0;
      const newest = kept.get(containerId);
      if (now || !newest || at > newest.at) {
        kept.set(containerId, { blob: e.data, at });
        show(e.data, at);
      }
      live.value = now;
      events.picture?.(now);
    };
    return true;
  }

  onBeforeUnmount(() => { close(); forget(); });

  return { src, live, takenAt, asleep, connected, open, close };
}
