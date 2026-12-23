<template>
  <div class="dmx-fs" @contextmenu="pageMenu">
    <div class="dmx-fs__bar">
      <nav v-if="view === 'files'" class="dmx-fs__crumbs" aria-label="Current folder">
        <button type="button" :aria-current="currentPath ? undefined : 'page'" @click="goTo('')">All files</button>
        <template v-for="crumb in crumbs" :key="crumb.path"><DemiurgeIcon name="chevron-right" /><button type="button" :aria-current="crumb.path === currentPath ? 'page' : undefined" @click="goTo(crumb.path)">{{ crumb.name }}</button></template>
      </nav>
      <b v-else class="dmx-fs__crumbs">What happened to the files</b>
      <div class="dmx-fs__tools">
        <template v-if="view === 'files'">
          <label class="dmx-find"><DemiurgeIcon name="search" /><input v-model.trim="search" placeholder="Search this folder" aria-label="Search this folder" @keyup.enter="searchFiles" /></label>
          <button v-if="!readOnly" class="dmx-btn dmx-btn--ghost dmx-btn--sm" :aria-expanded="uploading" @click="uploading = !uploading"><DemiurgeIcon :name="uploading ? 'x' : 'arrow-up'" />{{ uploading ? 'Close upload' : 'Upload' }}</button>
          <button v-if="!readOnly" class="dmx-btn dmx-btn--ghost dmx-btn--sm" @click="openDialog('folder')"><DemiurgeIcon name="plus" />Folder</button>
          <button class="dmx-iconbtn dmx-iconbtn--sm" :disabled="loading" title="Refresh" aria-label="Refresh the file list" @click="load"><DemiurgeIcon name="refresh" :class="{ 'dmx-spin': loading }" /></button>
        </template>
        <div class="dmx-seg" role="group" aria-label="Files view">
          <button v-for="v in VIEWS" :key="v.id" type="button" class="dmx-seg__opt" :aria-pressed="shown === v.id" @click="show(v.id)">{{ v.label }}</button>
        </div>
      </div>
    </div>

    <div v-if="error" class="dmx-banner" data-tone="fault" role="alert"><div class="dmx-banner__body">{{ error }}</div>
      <div class="dmx-banner__actions"><button class="dmx-btn dmx-btn--ghost dmx-btn--sm" @click="error = ''">Dismiss</button></div></div>

    <template v-if="view === 'files'">
      <p v-if="readOnly" class="dmx-dim"><DemiurgeIcon name="lock" /> This Steward is {{ status.toLowerCase() }}: its files can be opened and downloaded, but not changed.</p>
      <DemiurgeFileUploader
        v-else-if="uploading"
        purpose="existingSteward"
        :steward-id="stewardId"
        :destination-prefix="currentPath"
        :title="currentPath ? `Upload to ${baseName(currentPath)}` : 'Upload files'"
        hint="Folders keep their shape. An interrupted file can be tried again."
        @committed="afterMutation"
      />

      <p v-if="loading && !entries.length" class="dmx-dim"><DemiurgeIcon name="refresh" class="dmx-spin" /> Loading files…</p>
      <div v-else-if="!entries.length" class="dmx-empty">
        <DemiurgeIcon name="folder" /><b>{{ search ? 'No matching files' : 'This folder is empty' }}</b>
        <span>{{ search ? 'Search looks inside this folder and below.' : 'You and every agent share these files.' }}</span>
      </div>

      <template v-else-if="layout === 'grid'">
        <ul v-if="folders.length" class="dmx-fs__folders" aria-label="Folders">
          <li v-for="f in folders" :key="f.fileID">
            <button type="button" class="dmx-fs__folder" :title="f.description || undefined" @click="openEntry(f)" @contextmenu="openMenu($event, baseName(f.path), entryMenu(f))">
              <DemiurgeIcon name="folder" />
              <span><b class="dmx-truncate">{{ baseName(f.path) }}<i v-if="f.important" title="Important to the agents">★</i></b><small class="dmx-truncate">{{ whoWhen(f) }}</small></span>
            </button>
          </li>
        </ul>
        <ul v-if="files.length" class="dmx-fs__grid" aria-label="Files">
          <li v-for="f in files" :key="f.fileID">
            <button type="button" class="dmx-fs__tile" :title="f.description || undefined" @click="openEntry(f)" @contextmenu="openMenu($event, baseName(f.path), entryMenu(f))">
              <DemiurgePicture v-if="picture(f)" class="dmx-fs__pic" :steward-id="stewardId" :file-path="f.path" alt=""><span class="dmx-fs__kind"><DemiurgeIcon name="eye-off" /></span></DemiurgePicture>
              <span v-else class="dmx-fs__pic"><span class="dmx-fs__kind"><DemiurgeIcon :name="kindIcon(f.path)" />{{ extension(f.path) }}</span></span>
              <b class="dmx-truncate">{{ baseName(f.path) }}<i v-if="f.important" title="Important to the agents">★</i></b>
              <small class="dmx-truncate">{{ whoWhen(f) }}</small>
            </button>
          </li>
        </ul>
      </template>

      <div v-else class="dmx-fs__table">
        <table>
          <thead><tr><th>Name</th><th class="dmx-fs__num">Size</th><th>Made by</th><th>Changed</th><th>Notes</th><th aria-label="Actions"></th></tr></thead>
          <tbody>
            <tr v-for="entry in entries" :key="entry.fileID" @dblclick="openEntry(entry)" @contextmenu="openMenu($event, baseName(entry.path), entryMenu(entry))">
              <td>
                <button type="button" class="dmx-fs__name" @click="openEntry(entry)">
                  <DemiurgePicture v-if="picture(entry)" class="dmx-fs__thumb" :steward-id="stewardId" :file-path="entry.path" alt=""><DemiurgeIcon name="eye-off" /></DemiurgePicture>
                  <span v-else class="dmx-fs__thumb"><DemiurgeIcon :name="entry.kind === 'Directory' ? 'folder' : kindIcon(entry.path)" /></span>
                  <span class="dmx-truncate">{{ baseName(entry.path) }}</span>
                  <i v-if="entry.important" title="Important to the agents">★</i>
                </button>
              </td>
              <td class="dmx-fs__num dmx-dim">{{ entry.kind === 'Directory' ? '' : formatBytes(entry.size) }}</td>
              <td class="dmx-dim" :title="originWords(entry.origin)">{{ who(entry) }}</td>
              <td class="dmx-dim" :title="formatDate(entry.modifiedUtc)">{{ when(entry.modifiedUtc) }}</td>
              <td class="dmx-fs__note" :title="entry.description || ''">{{ entry.description }}</td>
              <td class="dmx-fs__actions">
                <button v-if="entry.kind !== 'Directory'" class="dmx-iconbtn dmx-iconbtn--sm" title="Download" :aria-label="`Download ${baseName(entry.path)}`" @click="download(entry)"><DemiurgeIcon name="download" /></button>
                <template v-if="!readOnly">
                  <button class="dmx-iconbtn dmx-iconbtn--sm" title="Notes and importance" :aria-label="`Edit notes for ${baseName(entry.path)}`" @click="openDialog('metadata', entry)"><DemiurgeIcon name="edit" /></button>
                  <button class="dmx-iconbtn dmx-iconbtn--sm" title="Move or rename" :aria-label="`Move or rename ${baseName(entry.path)}`" @click="openDialog('move', entry)"><DemiurgeIcon name="arrow-right" /></button>
                  <button class="dmx-iconbtn dmx-iconbtn--sm" title="Copy" :aria-label="`Copy ${baseName(entry.path)}`" @click="openDialog('copy', entry)"><DemiurgeIcon name="copy" /></button>
                  <button class="dmx-iconbtn dmx-iconbtn--sm" title="Delete" :aria-label="`Delete ${baseName(entry.path)}`" @click="openDialog('delete', entry)"><DemiurgeIcon name="trash" /></button>
                </template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="total > entries.length || cursorStack.length" class="dmx-fs__pages">
        <span class="dmx-dim">{{ total }} {{ total === 1 ? 'item' : 'items' }}</span>
        <button class="dmx-btn dmx-btn--ghost dmx-btn--sm" :disabled="!cursorStack.length" @click="previousPage"><DemiurgeIcon name="chevron-left" />Previous</button>
        <button class="dmx-btn dmx-btn--ghost dmx-btn--sm" :disabled="!nextCursor" @click="nextPage">Next<DemiurgeIcon name="chevron-right" /></button>
      </div>
    </template>

    <template v-else>
      <p v-if="historyLoading" class="dmx-dim"><DemiurgeIcon name="refresh" class="dmx-spin" /> Loading the history…</p>
      <div v-else-if="!events.length" class="dmx-empty"><DemiurgeIcon name="clock" /><b>Nothing has happened to these files yet</b></div>
      <ol v-else class="dmx-fs__history">
        <li v-for="event in events" :key="event.eventID" @contextmenu="openMenu($event, baseName(event.path), historyMenu(event))">
          <DemiurgeFace :name="event.actor?.displayName || 'Unknown'" :size="28" />
          <p><b>{{ event.actor?.displayName || 'Someone' }}</b> <span class="dmx-dim">{{ opWords(event.operation) }}</span> {{ baseName(event.path) }}<span v-if="place(event.path)" class="dmx-dim"> in {{ place(event.path) }}</span><span v-if="event.previousPath" class="dmx-dim">, from {{ event.previousPath }}</span></p>
          <span class="dmx-dim" :title="formatDate(event.timestampUtc)"><template v-if="event.size">{{ formatBytes(event.size) }} · </template>{{ when(event.timestampUtc) }}</span>
        </li>
      </ol>
      <button v-if="historyCursor" class="dmx-btn dmx-btn--ghost dmx-btn--sm" style="align-self: flex-start" @click="loadMoreHistory">Show older</button>
    </template>

    <!-- One file up close: the picture (or its kind), who made it, and everything that can be done to it. -->
    <DemiurgeDialog :open="!!peek" :title="peek ? baseName(peek.path) : ''" :subtitle="peek ? `${whoWhen(peek)} · ${formatBytes(peek.size)}${place(peek.path) ? ` · in ${place(peek.path)}` : ''}` : ''" @close="peek = null">
      <div v-if="peek" class="dmx-fs__peek" @contextmenu="openMenu($event, baseName(peek.path), entryMenu(peek).slice(1))">
        <DemiurgePicture v-if="picture(peek)" :steward-id="stewardId" :file-path="peek.path" :alt="baseName(peek.path)"><span class="dmx-fs__kind"><DemiurgeIcon name="eye-off" />The picture could not be opened.</span></DemiurgePicture>
        <span v-else class="dmx-fs__kind"><DemiurgeIcon :name="kindIcon(peek.path)" />{{ extension(peek.path) }}</span>
        <p v-if="peek.description">{{ peek.description }}</p>
        <p v-if="error" class="dmx-note" data-tone="fault" role="alert">{{ error }}</p>
      </div>
      <template #foot>
        <template v-if="peek && !readOnly">
          <button class="dmx-iconbtn" title="Notes and importance" aria-label="Notes and importance" @click="openDialog('metadata', peek)"><DemiurgeIcon name="edit" /></button>
          <button class="dmx-iconbtn" title="Move or rename" aria-label="Move or rename" @click="openDialog('move', peek)"><DemiurgeIcon name="arrow-right" /></button>
          <button class="dmx-iconbtn" title="Copy" aria-label="Copy" @click="openDialog('copy', peek)"><DemiurgeIcon name="copy" /></button>
          <button class="dmx-iconbtn" title="Delete" aria-label="Delete" @click="openDialog('delete', peek)"><DemiurgeIcon name="trash" /></button>
        </template>
        <button class="dmx-btn dmx-btn--ghost" style="margin-left: auto" @click="peek = null">Close</button>
        <button v-if="peek" class="dmx-btn dmx-btn--primary" @click="download(peek)"><DemiurgeIcon name="download" />Download</button>
      </template>
    </DemiurgeDialog>

    <!-- One dialog for every change to a file. -->
    <DemiurgeDialog :open="!!dialog" :title="dialogTitle" :subtitle="dialog?.entry?.path" @close="dialog = null">
      <template v-if="dialog">
        <p v-if="dialog.kind === 'delete'" class="dmx-note">
          {{ dialog.entry?.kind === 'Directory' ? 'The folder and everything inside it will be deleted, for you and every agent.' : 'The file will be deleted, for you and every agent.' }}
        </p>
        <template v-else-if="dialog.kind === 'metadata'">
          <div class="dmx-field">
            <label class="dmx-field__label" for="dmx-fs-notes">Notes for the agents</label>
            <textarea id="dmx-fs-notes" v-model="dialog.description" class="dmx-textarea" maxlength="500" rows="3" placeholder="How should agents use this file?"></textarea>
          </div>
          <label class="dmx-toggle">
            <span class="dmx-toggle__copy"><b>Important</b><span>Every agent is told about it.</span></span>
            <span class="dmx-switchbox"><input v-model="dialog.important" type="checkbox" class="dmx-switchbox__input" aria-label="Important" /><span class="dmx-switch" :data-on="dialog.important || undefined" aria-hidden="true"></span></span>
          </label>
        </template>
        <div v-else class="dmx-field">
          <label class="dmx-field__label" for="dmx-fs-path">{{ dialog.kind === 'folder' ? 'Folder name' : 'Folder and name' }}</label>
          <input id="dmx-fs-path" v-model.trim="dialog.value" class="dmx-input" @keyup.enter="confirmDialog" />
        </div>
        <p v-if="dialogError" class="dmx-note" data-tone="fault" role="alert">{{ dialogError }}</p>
      </template>
      <template #foot>
        <button class="dmx-btn dmx-btn--ghost" @click="dialog = null">Cancel</button>
        <button class="dmx-btn" :class="dialog?.kind === 'delete' ? 'dmx-btn--danger' : 'dmx-btn--primary'" :disabled="working" @click="confirmDialog">
          {{ working ? 'Working…' : dialogAction }}
        </button>
      </template>
    </DemiurgeDialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import DemiurgeDialog from '~/components/Demiurge/Dialog.vue';
import DemiurgeFace from '~/components/Demiurge/Face.vue';
import DemiurgeFileUploader from '~/components/Demiurge/FileUploader.vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgePicture from '~/components/Demiurge/Picture.vue';
import { useDmxMenu, type DmxMenuItem } from '~/composables/useDemiurgeMenu';
import { useStewardFiles, type StewardFileEntry } from '~/composables/useStewardFiles';
import { ageShort } from '~/scripts/demiurgeConsole';
import { isImageFile, shortDate } from '~/scripts/demiurgeMap';

const props = defineProps<{ stewardId: string; status: string }>();
const api = useStewardFiles();
const { openMenu, openPageMenu, copyText, pictureItems } = useDmxMenu();
const currentPath = ref('');
const entries = ref<StewardFileEntry[]>([]);
const total = ref(0);
const nextCursor = ref('');
const cursor = ref('');
const cursorStack = ref<string[]>([]);
const search = ref('');
const loading = ref(false);
const error = ref('');
const uploading = ref(false);
const view = ref<'files' | 'history'>('files');
const events = ref<any[]>([]);
const historyCursor = ref('');
const historyLoading = ref(false);

type DialogKind = 'folder' | 'metadata' | 'move' | 'copy' | 'delete';
interface FileDialog { kind: DialogKind; entry?: StewardFileEntry; value: string; description: string; important: boolean }
const dialog = ref<FileDialog | null>(null);
const dialogError = ref('');
const working = ref(false);

const readOnly = computed(() => ['Completed', 'Archived'].includes(props.status));

// ── how the files are shown: pictures first, or the plain list ──
const VIEWS = [{ id: 'grid', label: 'Grid' }, { id: 'list', label: 'List' }, { id: 'history', label: 'History' }] as const;
type ViewId = typeof VIEWS[number]['id'];
const LAYOUT_KEY = 'dmx-files-layout';
const layout = ref<'grid' | 'list'>('grid');
const shown = computed<ViewId>(() => (view.value === 'history' ? 'history' : layout.value));
function show(id: ViewId) {
  if (id === 'history') { openHistory(); return; }
  view.value = 'files';
  layout.value = id;
  try { localStorage.setItem(LAYOUT_KEY, id); } catch { /* private mode: it lasts until the page closes */ }
}
const picture = (f: StewardFileEntry) => f.kind !== 'Directory' && isImageFile({ filePath: f.path, mimeType: f.mimeType ?? null });
const folders = computed(() => entries.value.filter(f => f.kind === 'Directory'));
const files = computed(() => {
  const plain = entries.value.filter(f => f.kind !== 'Directory');
  return [...plain.filter(picture), ...plain.filter(f => !picture(f))];
});
const peek = ref<StewardFileEntry | null>(null);
const crumbs = computed(() => {
  let path = '';
  return currentPath.value.split('/').filter(Boolean).map(name => ({ name, path: path = path ? `${path}/${name}` : name }));
});
const dialogTitle = computed(() => {
  const d = dialog.value;
  if (!d) return '';
  const name = d.entry ? baseName(d.entry.path) : '';
  return ({ folder: 'New folder', metadata: `Notes on ${name}`, move: `Move or rename ${name}`, copy: `Copy ${name}`, delete: `Delete ${name}?` } as Record<DialogKind, string>)[d.kind];
});
const dialogAction = computed(() => ({ folder: 'Create folder', metadata: 'Save', move: 'Move', copy: 'Copy', delete: 'Delete' } as Record<DialogKind, string>)[dialog.value?.kind ?? 'folder']);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const result = await api.list(props.stewardId, currentPath.value, search.value, cursor.value);
    entries.value = result.entries || [];
    total.value = result.total || 0;
    nextCursor.value = result.nextCursor || '';
  } catch (e: any) { error.value = e?.message || 'Could not load the files.'; }
  finally { loading.value = false; }
}

function goTo(path: string) {
  currentPath.value = path;
  search.value = '';
  resetPages();
  load();
}
function searchFiles() { resetPages(); load(); }
function resetPages() { cursor.value = ''; cursorStack.value = []; }
function nextPage() { if (!nextCursor.value) return; cursorStack.value.push(cursor.value); cursor.value = nextCursor.value; load(); }
function previousPage() { cursor.value = cursorStack.value.pop() || ''; load(); }
function openEntry(entry: StewardFileEntry) { if (entry.kind === 'Directory') goTo(entry.path); else peek.value = entry; }
async function download(entry: StewardFileEntry) {
  error.value = '';
  try { await api.download(props.stewardId, entry.path); } catch (e: any) { error.value = e?.message || 'The download failed.'; }
}

function openDialog(kind: DialogKind, entry?: StewardFileEntry, folder = currentPath.value) {
  peek.value = null;
  dialogError.value = '';
  dialog.value = {
    kind, entry,
    value: kind === 'folder' ? (folder ? `${folder}/` : '') : entry?.path ?? '',
    description: entry?.description ?? '',
    important: !!entry?.important,
  };
}

async function confirmDialog() {
  const d = dialog.value;
  if (!d || working.value) return;
  const body: Record<string, unknown> = { stewardID: props.stewardId };
  let route: string = d.kind;
  if (d.kind === 'folder') {
    const path = d.value.replace(/\/+$/, '');
    if (!path) { dialogError.value = 'A folder name is required.'; return; }
    route = 'directory'; body.path = path;
  } else if (d.kind === 'move' || d.kind === 'copy') {
    if (!d.value) { dialogError.value = 'Say where it should go.'; return; }
    if (d.value === d.entry?.path) { dialog.value = null; return; }
    body.path = d.entry?.path; body.destination = d.value;
  } else if (d.kind === 'metadata') {
    body.path = d.entry?.path; body.description = d.description; body.important = d.important;
  } else {
    body.path = d.entry?.path; body.recursive = d.entry?.kind === 'Directory';
  }
  working.value = true;
  try {
    await api.mutate(route, body);
    dialog.value = null;
    await afterMutation();
  } catch (e: any) { dialogError.value = e?.message || `Could not ${dialogAction.value.toLowerCase()}.`; }
  finally { working.value = false; }
}
async function setImportant(entry: StewardFileEntry) {
  error.value = '';
  try {
    await api.mutate('metadata', { stewardID: props.stewardId, path: entry.path, description: entry.description ?? '', important: !entry.important });
    await load();
  } catch (e: any) { error.value = e?.message || 'Could not change the file.'; }
}

// ── right-click: everything the buttons can do ──
function entryMenu(f: StewardFileEntry): DmxMenuItem[] {
  const folder = f.kind === 'Directory', name = baseName(f.path);
  const items: DmxMenuItem[] = [{ label: folder ? 'Open folder' : picture(f) ? 'Open picture' : 'Open details', icon: folder ? 'folder' : 'eye', run: () => openEntry(f) }];
  if (picture(f)) items.push(...pictureItems(`/demiurge/files/download?${new URLSearchParams({ stewardID: props.stewardId, path: f.path })}`, name.replace(/\.\w+$/, '')));
  else if (!folder) items.push({ label: 'Download', icon: 'download', run: () => download(f) });
  if (!readOnly.value) {
    if (folder) items.push(
      { label: 'Upload here', icon: 'arrow-up', gap: true, run: () => { goTo(f.path); uploading.value = true; } },
      { label: 'New folder inside', icon: 'plus', run: () => openDialog('folder', undefined, f.path) });
    items.push(
      { label: 'Notes for the agents', icon: 'edit', gap: true, run: () => openDialog('metadata', f) },
      { label: f.important ? 'No longer important' : 'Mark as important', icon: 'sparkles', run: () => setImportant(f) },
      { label: 'Move or rename', icon: 'arrow-right', run: () => openDialog('move', f) },
      { label: 'Make a copy', icon: 'copy', run: () => openDialog('copy', f) });
  }
  items.push({ label: 'Copy its location', icon: 'copy', gap: readOnly.value, run: () => copyText(f.path) });
  if (!readOnly.value) items.push({ label: 'Delete', icon: 'trash', tone: 'stop', gap: true, run: () => openDialog('delete', f) });
  return items;
}
function historyMenu(event: any): DmxMenuItem[] {
  return [
    { label: 'Show its folder', icon: 'folder', run: () => { view.value = 'files'; goTo(place(event.path)); } },
    { label: 'Copy its location', icon: 'copy', run: () => copyText(event.path) },
  ];
}
function pageMenu(e: MouseEvent) {
  const items: DmxMenuItem[] = [];
  if (view.value === 'files' && !readOnly.value) items.push(
    { label: 'Upload', icon: 'arrow-up', run: () => { uploading.value = true; } },
    { label: 'New folder', icon: 'plus', run: () => openDialog('folder') });
  for (const v of VIEWS) if (v.id !== shown.value) items.push({ label: v.id === 'history' ? 'Show the history' : `Show as a ${v.id}`, icon: v.id === 'history' ? 'clock' : 'eye', gap: items.length === 2, run: () => show(v.id) });
  items.push({ label: 'Refresh', icon: 'refresh', run: () => (view.value === 'history' ? loadHistory(false) : load()) });
  openPageMenu(e, currentPath.value ? baseName(currentPath.value) : 'Files', items);
}
async function afterMutation() { resetPages(); await load(); }

async function openHistory() {
  view.value = 'history';
  if (!events.value.length) await loadHistory(false);
}
async function loadHistory(append: boolean) {
  historyLoading.value = !append;
  error.value = '';
  try {
    const result = await api.audit(props.stewardId, append ? historyCursor.value : '');
    events.value = append ? [...events.value, ...(result.events || [])] : (result.events || []);
    historyCursor.value = result.nextCursor || '';
  } catch (e: any) { error.value = e?.message || 'Could not load the history.'; }
  finally { historyLoading.value = false; }
}
function loadMoreHistory() { loadHistory(true); }

function baseName(path: string) { return path.split('/').pop() || path; }
function place(path: string) { return path.split('/').slice(0, -1).join('/'); }
function extension(path: string) { const name = baseName(path); return name.includes('.') ? name.split('.').pop()!.toLowerCase().slice(0, 5) : ''; }
function kindIcon(path: string) {
  const e = extension(path);
  return /^(csv|tsv|xlsx?|json|db|sqlite)$/.test(e) ? 'chart' : /^(mp4|mov|webm|mkv|mp3|wav|m4a|ogg)$/.test(e) ? 'play'
    : /^(zip|tar|gz|7z|rar)$/.test(e) ? 'archive' : /^(py|js|ts|sh|cs|html|css|ps1)$/.test(e) ? 'settings' : /^(eml|msg)$/.test(e) ? 'mail' : 'book';
}
function originWords(origin: string) { return ({ InitialUpload: 'You gave it at the start', UserUpload: 'You uploaded it', AgentTool: 'An agent made it', Filesystem: 'Saved on one of its computers' } as Record<string, string>)[origin] ?? ''; }
function who(f: StewardFileEntry) { return f.createdBy?.displayName || (/Upload/.test(f.origin) ? 'You' : 'An agent'); }
function whoWhen(f: StewardFileEntry) { return `${who(f)} · ${when(f.modifiedUtc)}`; }
function opWords(op: string) {
  return ({ Upload: 'uploaded', Write: 'saved', CreateDirectory: 'made the folder', Move: 'moved', Copy: 'copied', Delete: 'deleted', Metadata: 'wrote notes on',
    ReconcileCreate: 'added', ReconcileModify: 'changed', ReconcileDelete: 'removed' } as Record<string, string>)[op] ?? 'changed';
}
function formatBytes(value: number) {
  if (!value) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)));
  return `${(value / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`;
}
function formatDate(value: string) { return value ? new Date(value).toLocaleString() : 'Unknown'; }
function when(value: string) {
  const now = Date.now(), age = now - Date.parse(value);
  return !(age >= 0) ? shortDate(value, now) : age < 60_000 ? 'just now' : age < 172_800_000 ? `${ageShort(value, now)} ago` : shortDate(value, now);
}

watch(() => props.stewardId, () => { currentPath.value = ''; peek.value = null; view.value = 'files'; events.value = []; resetPages(); load(); });
onMounted(() => {
  try { if (localStorage.getItem(LAYOUT_KEY) === 'list') layout.value = 'list'; } catch { /* private mode */ }
  load();
});
</script>
