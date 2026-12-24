import { BuildKliveHeaders, KliveAPIUrl } from '~/scripts/APIInterface';
import { requestThumbSlot } from './thumbs';

/* Thumbnails on the owner's page. GetPreview needs the Authorization header, which an <img> can't
   send, so each one is fetched and held as an object URL. The URL stays the same between visits
   and the server now answers with a validator, so the browser's own cache turns a repeat into a
   304 (or nothing at all for five minutes) instead of the full JPEG and a server-side read. */

const ready = new Map<string, string>();
/** On their way: in line for a slot, or loading. `wanted` counts who is waiting; once nobody is, one still in line is dropped. */
interface Pending { promise: Promise<string | null>; wanted: number; drop: () => void }
const waiting = new Map<string, Pending>();
const failed = new Set<string>();
/** Raised when the page goes away: an answer that arrives later is thrown away. */
let generation = 0;

const keyFor = (id: string, size: number) => `${id.toLowerCase()}:${size}`;

/** The thumbnail if it has already arrived. */
export function readyThumb(id: string, size = 300): string | null {
    return ready.get(keyFor(id, size)) ?? null;
}

/**
 * Fetches a thumbnail (null when there is none). `cancel` says it is no longer wanted: one still in line is dropped, one
 * already loading finishes and is kept, as the server may have made it for this.
 */
export function loadThumb(id: string, size = 300): { url: Promise<string | null>; cancel: () => void } {
    const key = keyFor(id, size);
    const have = ready.get(key);
    if (have || failed.has(key)) return { url: Promise.resolve(have ?? null), cancel: () => {} };
    const pending = waiting.get(key) ?? fetchThumb(key, id, size);
    pending.wanted++;
    let cancelled = false;
    return {
        url: pending.promise,
        cancel: () => {
            if (cancelled) return;
            cancelled = true;
            if (--pending.wanted === 0) pending.drop();
        },
    };
}

function fetchThumb(key: string, id: string, size: number): Pending {
    const born = generation;
    let loading = false;
    let leave = () => {};
    let settle: (url: string | null) => void = () => {};
    const promise = new Promise<string | null>(resolve => { settle = resolve; });
    const entry: Pending = {
        promise,
        wanted: 0,
        drop: () => {
            if (loading) return;
            leave();
            if (waiting.get(key) === entry) waiting.delete(key);
            settle(null);
        },
    };
    waiting.set(key, entry);
    leave = requestThumbSlot(async release => {
        loading = true;
        try {
            const url = `${KliveAPIUrl}/KliveCloud/GetPreview?itemID=${encodeURIComponent(id)}&maxWidth=${size}&maxHeight=${size}`;
            const res = await fetch(url, { mode: 'cors', headers: BuildKliveHeaders(false) });
            const blob = res.ok ? await res.blob() : null;
            if (born !== generation) { settle(null); return; }
            if (!blob) { failed.add(key); settle(null); return; }
            const objectUrl = URL.createObjectURL(blob);
            ready.set(key, objectUrl);
            settle(objectUrl);
        } catch {
            if (born === generation) failed.add(key);
            settle(null);
        } finally {
            if (waiting.get(key) === entry) waiting.delete(key);
            release();
        }
    });
    return entry;
}

/** Lets a thumbnail be tried again (the file was replaced, or the server is back). */
export function forgetFailedThumbs() {
    failed.clear();
}

/** Frees every thumbnail and drops those still in line (the page is going away). */
export function forgetThumbs() {
    generation++;
    for (const pending of [...waiting.values()]) pending.drop();
    waiting.clear();
    for (const url of ready.values()) URL.revokeObjectURL(url);
    ready.clear();
    failed.clear();
}
