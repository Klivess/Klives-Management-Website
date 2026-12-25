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
 *
 * With `parts` the live pictures are painted on `canvas`, which the caller puts on the page: the server then sends
 * only what changed, `{ part: { x, y } }` before it, and never more than this browser has said it received. Without
 * that, pictures queue up in the network, and whoever moves the mouse sees it move later and later.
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
  const canvas = ref<HTMLCanvasElement | null>(null);
  /** The canvas shows this computer, newer than `src`. */
  const painted = ref(false);
  /** Parts were painted since the last whole picture, so only the canvas has the newest one. */
  let patched = false;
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
    keepCanvas();
  }

  /** Keeps what the canvas shows for whoever opens this computer next. */
  function keepCanvas() {
    if (!patched) return;
    patched = false;
    const containerId = id, at = takenAt.value ?? Date.now();
    canvas.value?.toBlob(blob => {
      const newest = kept.get(containerId);
      if (blob && (!newest || at > newest.at)) kept.set(containerId, { blob, at });
    }, 'image/jpeg', 0.7);
  }

  async function paint(blob: Blob, part: { x: number; y: number } | null) {
    const picture = await createImageBitmap(blob);
    const on = canvas.value;
    if (on) {
      if (!part && (on.width !== picture.width || on.height !== picture.height)) { on.width = picture.width; on.height = picture.height; }
      on.getContext('2d')!.drawImage(picture, part?.x ?? 0, part?.y ?? 0);
    }
    picture.close();
  }

  function forget() {
    painted.value = patched = false;
    src.value = '';
    takenAt.value = null;
    asleep.value = false;
    if (url) URL.revokeObjectURL(url);
    url = '';
  }

  /** Shows what is known of this computer and asks for the rest. False when no connection could be made. */
  function open(containerId: string, quality: { fps: number; quality?: number; maxWidth?: number }, parts = false): boolean {
    close();
    if (containerId !== id) { forget(); id = containerId; }
    if (!containerId || typeof window === 'undefined') return false;
    const known = kept.get(containerId);
    if (known && !src.value) show(known.blob, known.at);

    const query = new URLSearchParams({ containerID: containerId });
    for (const [name, value] of Object.entries(quality)) if (value != null) query.set(name, String(value));
    // This browser's sign-in (a revocable session token): WebSockets carry it as `authorization=`.
    query.set('authorization', GetAuthToken() ?? '');
    if (parts) query.set('answers', '1');
    let mine: WebSocket;
    try { mine = ws = new WebSocket(`${KliveAPIUrl.replace(/^http/i, 'ws')}/demiurge/containers/screen/stream?${query}`); } catch { return false; }
    // Until the server says otherwise a picture is live: one without this change sends nothing else.
    let note: { live?: boolean; takenAt?: string | null; asleep?: boolean } = {};
    let part: { x: number; y: number } | null = null;
    let painting = Promise.resolve();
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
        let said;
        try { said = JSON.parse(e.data) ?? {}; } catch { return; }
        if (said.part) { part = said.part; return; }
        note = said;
        asleep.value = !!note.asleep;
        if (note.live === false) live.value = false;
        return;
      }
      const now = note.live !== false;
      const at = now ? Date.now() : Date.parse(note.takenAt ?? '') || 0;
      if (now && parts) {
        const blob = e.data, where = part;
        part = null;
        painting = painting.then(async () => {
          if (mine !== ws) return;
          try { await paint(blob, where); } catch { /* one picture that cannot be read; the next whole one repairs it */ }
          if (mine !== ws) return;
          patched = !!where;
          if (!where) kept.set(containerId, { blob, at });
          takenAt.value = at;
          painted.value = true;
          if (note.live !== false) live.value = true;
          if (mine.readyState === WebSocket.OPEN) mine.send('1');
          events.picture?.(true);
        });
        return;
      }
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

  return { src, live, takenAt, asleep, connected, canvas, painted, open, close };
}
