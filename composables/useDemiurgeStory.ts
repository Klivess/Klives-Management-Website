import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';
import { dmxGet } from '~/composables/useDemiurgeConsole';
import { RequestGETFromKliveAPI } from '~/scripts/APIInterface';
import type { StoryView } from '~/scripts/demiurgeMap';

export type StoryState = 'idle' | 'loading' | 'ready' | 'denied' | 'missing' | 'failed';

/** One Steward's story, reloaded while it is open. A story seen before shows at once and then refreshes. */
export function useDemiurgeStory(stewardID: Ref<string>, changed: Ref<unknown>) {
  const story = ref<StoryView | null>(null);
  const state = ref<StoryState>('idle');
  const seen = new Map<string, StoryView>();
  let controller: AbortController | null = null;
  let loadedAt = 0;
  let timer: ReturnType<typeof setInterval> | undefined;

  async function load() {
    const id = stewardID.value;
    controller?.abort();
    if (!id) { story.value = null; state.value = 'idle'; return; }
    const mine = controller = new AbortController();
    loadedAt = Date.now();
    const r = await dmxGet<StoryView>(`/demiurge/story?stewardID=${encodeURIComponent(id)}`, mine.signal);
    if (mine !== controller || mine.signal.aborted) return;
    if (r.ok && r.body && Array.isArray(r.body.milestones)) {
      seen.set(id, r.body);
      story.value = r.body;
      state.value = 'ready';
    } else if (!story.value) state.value = r.status === 403 ? 'denied' : r.status === 404 ? 'missing' : 'failed';
  }
  watch(stewardID, id => {
    story.value = seen.get(id) ?? null;
    state.value = !id ? 'idle' : story.value ? 'ready' : 'loading';
    if (import.meta.client) load();
  }, { immediate: true });
  // The overview refreshes on every fleet event; the story follows it, at most every ten seconds.
  watch(changed, () => { if (stewardID.value && Date.now() - loadedAt > 10_000) load(); });
  onMounted(() => { timer = setInterval(() => { if (stewardID.value && !document.hidden && Date.now() - loadedAt > 25_000) load(); }, 30_000); });
  onBeforeUnmount(() => { clearInterval(timer); controller?.abort(); controller = null; });
  return { story, state, reload: load };
}

// ── pictures ──
// The image routes need the session header, so an <img src> cannot load them. Each is fetched once and
// kept as an object URL while anything shows it, then for the last few dozen.

interface Held { url: Promise<string | null>; value: string | null; uses: number; at: number }
const pictures = new Map<string, Held>();
const KEEP = 60;

export function dmxHoldPicture(path: string): Held {
  let held = pictures.get(path);
  if (!held) {
    const entry: Held = { url: Promise.resolve(null), value: null, uses: 0, at: 0 };
    entry.url = (async () => {
      try {
        const res = await RequestGETFromKliveAPI(path, false, false);
        if (!res.ok) { if (res.status !== 410 && res.status !== 404) pictures.delete(path); return null; }
        const blob = await res.blob();
        if (!/^image\/(png|jpe?g|webp|gif)/i.test(blob.type)) return null;
        return entry.value = URL.createObjectURL(blob);
      } catch { pictures.delete(path); return null; }
    })();
    pictures.set(path, held = entry);
  }
  held.uses++;
  held.at = Date.now();
  return held;
}

export function dmxReleasePicture(held: Held) {
  held.uses--;
  if (pictures.size <= KEEP) return;
  const idle = [...pictures.entries()].filter(([, h]) => h.uses <= 0).sort((a, b) => a[1].at - b[1].at);
  for (const [path, h] of idle.slice(0, pictures.size - KEEP)) {
    pictures.delete(path);
    void h.url.then(url => { if (url) URL.revokeObjectURL(url); });
  }
}
