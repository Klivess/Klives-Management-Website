<template>
  <div class="dmx-up">
    <div class="dmx-up__pick" :data-off="disabled || undefined">
      <div><b>{{ title }}</b><p v-if="hint">{{ hint }}</p></div>
      <label class="dmx-btn dmx-btn--sm" :data-off="disabled || busy || undefined">
        <DemiurgeIcon name="plus" />Add files
        <input class="dmx-sr" type="file" multiple :disabled="disabled || busy" @change="pickFiles" />
      </label>
      <label class="dmx-btn dmx-btn--sm" :data-off="disabled || busy || undefined">
        <DemiurgeIcon name="folder" />Add folder
        <input class="dmx-sr" type="file" multiple webkitdirectory :disabled="disabled || busy" @change="pickFiles" />
      </label>
    </div>

    <ul v-if="items.length" class="dmx-up__list">
      <li v-for="item in items" :key="item.path">
        <span class="dmx-truncate" :title="item.path">{{ item.path }}</span>
        <span class="dmx-dim dmx-num">{{ formatBytes(item.file.size) }}</span>
        <span class="dmx-meter"><span class="dmx-meter__fill" :style="{ width: `${item.progress}%` }"></span></span>
        <span class="dmx-up__state" :data-status="item.status" :title="item.error">{{ statusLabel(item) }}</span>
      </li>
    </ul>

    <p v-if="error" class="dmx-note" data-tone="fault" role="alert">{{ error }}</p>
    <div v-if="items.length" class="dmx-up__foot">
      <span class="dmx-dim">{{ completedCount }} of {{ items.length }} ready · {{ formatBytes(totalBytes) }}</span>
      <button v-if="failedCount" type="button" class="dmx-btn dmx-btn--sm" :disabled="busy" @click="retryFailed">Try again</button>
      <template v-if="purpose === 'existingSteward' && ready && !committed">
        <select v-model="policy" class="dmx-select" aria-label="If a file is already there">
          <option value="Fail">Stop if a file is already there</option>
          <option value="KeepBoth">Keep both</option>
          <option value="Replace">Replace it</option>
          <option value="Skip">Skip it</option>
        </select>
        <button type="button" class="dmx-btn dmx-btn--primary dmx-btn--sm" :disabled="committing || disabled" @click="commit">{{ committing ? 'Adding…' : 'Add to its files' }}</button>
      </template>
      <button type="button" class="dmx-btn dmx-btn--ghost dmx-btn--sm" :disabled="cancelling" @click="clear">{{ cancelling ? 'Clearing…' : 'Clear' }}</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import type { ConflictPolicy } from '~/composables/useStewardFiles';
import { useStewardFiles } from '~/composables/useStewardFiles';

type UploadStatus = 'queued' | 'uploading' | 'done' | 'failed';
interface UploadItem { file: File; path: string; offset: number; progress: number; status: UploadStatus; error?: string }

const props = withDefaults(defineProps<{
  purpose: 'initial' | 'existingSteward';
  stewardId?: string;
  destinationPrefix?: string;
  title?: string;
  hint?: string;
  disabled?: boolean;
}>(), {
  destinationPrefix: '',
  title: 'Upload files',
  hint: '',
  disabled: false,
});

const emit = defineEmits<{
  state: [value: { sessionID: string | null; selected: number; ready: boolean; busy: boolean }];
  committed: [];
}>();

const api = useStewardFiles();
const items = ref<UploadItem[]>([]);
const sessionID = ref<string | null>(null);
const chunkSize = ref(8 * 1024 * 1024);
const maxFileBytes = ref(10 * 1024 * 1024 * 1024);
const busy = ref(false);
const committing = ref(false);
const cancelling = ref(false);
const committed = ref(false);
const error = ref('');
const policy = ref<ConflictPolicy>('Fail');
let generation = 0;

const completedCount = computed(() => items.value.filter(x => x.status === 'done').length);
const failedCount = computed(() => items.value.filter(x => x.status === 'failed').length);
const ready = computed(() => items.value.length > 0 && completedCount.value === items.value.length && !!sessionID.value);
const totalBytes = computed(() => items.value.reduce((sum, x) => sum + x.file.size, 0));

function notify() {
  emit('state', { sessionID: sessionID.value, selected: items.value.length, ready: items.value.length === 0 || ready.value, busy: busy.value || committing.value });
}

function normalPath(file: File) {
  const relative = file.webkitRelativePath || file.name;
  const prefix = props.destinationPrefix.replace(/^\/+|\/+$/g, '');
  return [prefix, relative.replace(/\\/g, '/').replace(/^\/+/, '')].filter(Boolean).join('/');
}

async function pickFiles(event: Event) {
  const input = event.target as HTMLInputElement;
  const incoming = Array.from(input.files || []);
  input.value = '';
  if (!incoming.length) return;
  committed.value = false;
  error.value = '';
  const existing = new Set(items.value.map(x => x.path.toLocaleLowerCase()));
  for (const file of incoming) {
    const path = normalPath(file);
    if (existing.has(path.toLocaleLowerCase())) continue;
    items.value.push({ file, path, offset: 0, progress: 0, status: 'queued' });
    existing.add(path.toLocaleLowerCase());
  }
  notify();
  await uploadQueued();
}

async function ensureSession() {
  if (sessionID.value) return;
  const started = await api.startUpload(props.purpose, props.stewardId);
  sessionID.value = started.session.sessionID;
  chunkSize.value = started.maxChunkBytes;
  maxFileBytes.value = started.maxFileBytes;
}

async function uploadOne(item: UploadItem, runGeneration: number) {
  if (item.file.size > maxFileBytes.value) {
    item.status = 'failed';
    item.error = `Larger than the ${formatBytes(maxFileBytes.value)} limit`;
    return;
  }
  item.status = 'uploading';
  try {
    do {
      if (generation !== runGeneration || !sessionID.value) return;
      item.offset = await api.uploadChunk(sessionID.value, item.path, item.file, item.offset, chunkSize.value);
      item.progress = item.file.size ? Math.min(100, Math.round(item.offset / item.file.size * 100)) : 100;
      notify();
    } while (item.offset < item.file.size);
    item.status = 'done';
  } catch (e: any) {
    item.status = 'failed';
    item.error = e?.message || 'Upload failed';
    error.value = `${item.path}: ${item.error}`;
  }
}

async function uploadQueued() {
  if (busy.value) return;
  busy.value = true;
  const runGeneration = generation;
  try {
    await ensureSession();
    const queue = items.value.filter(x => x.status === 'queued');
    let index = 0;
    const worker = async () => {
      while (index < queue.length && generation === runGeneration) {
        const item = queue[index++];
        await uploadOne(item, runGeneration);
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, queue.length) }, worker));
  } catch (e: any) {
    error.value = e?.message || 'Could not start upload';
    for (const item of items.value.filter(x => x.status === 'queued')) item.status = 'failed';
  } finally {
    busy.value = false;
    notify();
  }
}

async function retryFailed() {
  error.value = '';
  if (sessionID.value) {
    try {
      const remote = await api.getUpload(sessionID.value);
      for (const item of items.value) {
        const saved = remote.items.find(x => x.path.toLocaleLowerCase() === item.path.toLocaleLowerCase());
        if (saved) {
          item.offset = saved.receivedSize;
          item.progress = item.file.size ? Math.min(100, Math.round(item.offset / item.file.size * 100)) : 100;
        }
      }
    } catch (e: any) {
      error.value = e?.message || 'Could not recover upload progress.';
      return;
    }
  }
  for (const item of items.value.filter(x => x.status === 'failed')) item.status = 'queued';
  await uploadQueued();
}

async function commit() {
  if (!sessionID.value || !ready.value) return;
  committing.value = true;
  error.value = '';
  notify();
  try {
    await api.commitUpload(sessionID.value, policy.value);
    emit('committed');
    sessionID.value = null;
    items.value = [];
    committed.value = false;
  } catch (e: any) {
    error.value = e?.message || 'Could not add the files. Say what to do with files already there, and try again.';
  } finally {
    committing.value = false;
    notify();
  }
}

async function clear() {
  generation++;
  cancelling.value = true;
  const current = sessionID.value;
  sessionID.value = null;
  try { if (current) await api.cancelUpload(current); } catch { /* expired/already committed */ }
  items.value = [];
  error.value = '';
  busy.value = false;
  committed.value = false;
  cancelling.value = false;
  notify();
}

function statusLabel(item: UploadItem) {
  if (item.status === 'uploading') return `${item.progress}%`;
  if (item.status === 'failed') return item.error || 'Failed';
  return item.status === 'done' ? 'Ready' : 'Waiting';
}

function formatBytes(value: number) {
  if (!value) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)));
  return `${(value / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`;
}

defineExpose({ clear });
notify();
</script>
