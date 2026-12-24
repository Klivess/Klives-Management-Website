<template>
    <!-- Stored attachments sit behind auth, which an <img src> cannot send: they load as blobs. -->
    <span ref="root" class="omni-media" :class="[state, { contain }]" :style="ratio ? { aspectRatio: ratio } : undefined">
        <img v-if="url" :src="url" :alt="alt" draggable="false" @error="onError" />
        <span v-else class="ph">{{ state === 'loading' ? '…' : late ? 'Still being prepared' : fallback }}</span>
    </span>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { loadMedia, loadMediaInTurn } from '~/composables/useOmniTumblr';
import { omniMediaPath } from '~/scripts/omniscience/api';

/**
 * One stored attachment, as its thumbnail or the file itself. A file that is not stored (not
 * downloaded yet, expired at the source, not an image) says so instead of showing a broken image.
 * One the server is still making is asked for again until it is there. Thumbnails are asked for once they are near
 * the screen, a few at a time; the file itself, opened by hand, waits for neither.
 */
const props = withDefaults(defineProps<{
    attachmentId: string | null;
    /** The stored file rather than its thumbnail. */
    full?: boolean;
    alt?: string;
    /** CSS aspect-ratio, e.g. "1 / 1"; reserves the space before the image arrives. */
    ratio?: string;
    fallback?: string;
    contain?: boolean;
}>(), { full: false, alt: '', fallback: 'No image stored', contain: false });

const root = ref<HTMLElement | null>(null);
const url = ref<string | null>(null);
const state = ref<'loading' | 'ready' | 'missing'>('loading');
/** The server never finished making it while this was waiting: not the same as having none. */
const late = ref(false);
let request = 0;
let giveUp: AbortController | null = null;
let near = false;
let observer: IntersectionObserver | null = null;

async function load() {
    const mine = ++request;
    giveUp?.abort();
    giveUp = null;
    if (!props.attachmentId) {
        url.value = null;
        late.value = false;
        state.value = 'missing';
        return;
    }
    if (!url.value) state.value = 'loading';
    const path = omniMediaPath(props.attachmentId, !props.full);
    giveUp = new AbortController();
    const next = await (props.full ? loadMedia : loadMediaInTurn)(path, giveUp.signal);
    if (mine !== request) return;
    giveUp = null;
    url.value = next.url;
    late.value = next.status === 202;
    state.value = next.url ? 'ready' : 'missing';
}

function onError() {
    url.value = null;
    late.value = false;
    state.value = 'missing';
}

watch(() => [props.attachmentId, props.full], () => { if (near || props.full) return load(); });
onMounted(() => {
    if (props.full || !root.value || typeof IntersectionObserver === 'undefined') { near = true; return load(); }
    observer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        near = true;
        observer?.disconnect();
        void load();
    }, { rootMargin: '400px' });
    observer.observe(root.value);
});
onBeforeUnmount(() => { observer?.disconnect(); request++; giveUp?.abort(); });
</script>

<style scoped>
.omni-media {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    min-height: 0;
    border-radius: var(--omni-radius-sm);
    background: var(--omni-surface-2);
}
.omni-media img { width: 100%; height: 100%; object-fit: cover; display: block; }
.omni-media.contain img { object-fit: contain; }
.omni-media .ph { padding: 8px; font-size: 11.5px; color: var(--omni-muted); text-align: center; }
</style>
