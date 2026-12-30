<template>
  <Teleport to="body">
    <template v-if="stewards.length">
      <div class="dmx-layer dmx-scrim" @click="leave"></div>
      <aside ref="root" class="dmx-layer dmx-sheet" data-wide role="dialog" aria-modal="true" :aria-label="title" tabindex="-1">
        <header class="dmx-sheet__head">
          <div class="dmx-sheet__titles"><div class="dmx-sheet__title">{{ title }}</div><div class="dmx-sheet__sub" :title="names.join(', ')">{{ named }}</div></div>
          <button class="dmx-iconbtn" aria-label="Close" @click="leave"><DemiurgeIcon name="x" /></button>
        </header>
        <div class="dmx-sheet__body"><DemiurgeSettingsPanel ref="panel" :stewards="stewards" /></div>
        <div v-if="asking" class="dmx-sheet__foot" role="alert">
          <span class="dmx-note" data-tone="need">Your changes are not saved.</span>
          <button class="dmx-btn dmx-btn--ghost dmx-btn--sm" @click="$emit('close')">Close without saving</button>
          <button ref="stay" class="dmx-btn dmx-btn--sm" @click="asking = false">Go on editing</button>
        </div>
      </aside>
    </template>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgeSettingsPanel from '~/components/Demiurge/SettingsPanel.vue';

/** The settings of the Stewards he picked on the list; empty while closed. */
const props = defineProps<{ stewards: { stewardID: string; name: string }[] }>();
const emit = defineEmits<{ (e: 'close'): void }>();

const names = computed(() => props.stewards.map(s => s.name));
const title = computed(() => props.stewards.length === 1 ? `Settings of ${names.value[0]}` : `Settings of ${props.stewards.length} Stewards`);
const named = computed(() => names.value.length === 1 ? '' : names.value.length <= 4 ? names.value.join(', ') : `${names.value.slice(0, 3).join(', ')} and ${names.value.length - 3} more`);

// Heard on the window: saving switches the pressed button off, the focus goes with it, and the sheet itself would hear nothing.
// First of all listeners, and the only one: by the time the page's own hears the key the sheet is gone, and it would clear the selection too.
function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !props.stewards.length || document.querySelector('.dmx-layer.dmx-palette')) return; // the palette lies on top, and closes itself
  e.stopImmediatePropagation();
  if (asking.value) asking.value = false; else leave();
}
onMounted(() => window.addEventListener('keydown', onKey, true));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true));

// Changes he has not saved are not thrown away by a stray key or click.
const panel = ref<{ unsaved: boolean } | null>(null);
const asking = ref(false);
const stay = ref<HTMLElement | null>(null);
async function leave() {
  if (!panel.value?.unsaved) { emit('close'); return; }
  asking.value = true;
  await nextTick();
  stay.value?.focus();
}
watch(() => panel.value?.unsaved, unsaved => { if (!unsaved) asking.value = false; });

const root = ref<HTMLElement | null>(null);
watch(() => props.stewards.length > 0, async open => { asking.value = false; if (open) { await nextTick(); root.value?.focus(); } });
</script>
