<template>
  <Teleport to="body">
    <template v-if="event">
      <div class="dmx-layer dmx-scrim" @click="$emit('close')"></div>
      <aside ref="root" class="dmx-layer dmx-sheet" role="dialog" aria-modal="true" tabindex="-1"
        :aria-label="`${word}, ${who}`" @keydown.esc="$emit('close')">
        <header class="dmx-sheet__head">
          <DemiurgeFace :name="who" :size="38" />
          <div class="dmx-sheet__titles">
            <div class="dmx-sheet__title">{{ word }}</div>
            <div class="dmx-sheet__sub">{{ [who, fullTime].filter(Boolean).join(' · ') }}</div>
          </div>
          <button class="dmx-iconbtn" aria-label="Close" @click="$emit('close')"><DemiurgeIcon name="x" /></button>
        </header>

        <div class="dmx-sheet__body ed-body">
          <section v-if="event.artifactIDs && event.artifactIDs.length" class="ed-artifacts" aria-label="Pictures">
            <DemiurgeArtifactImage v-for="id in event.artifactIDs" :key="id" :steward-id="stewardId" :artifact-id="id" />
          </section>

          <p v-if="event.toolName" class="ed-tool"><DemiurgeIcon name="zap" />{{ toolWord(event.toolName) }}</p>

          <section v-if="event.text" class="ed-section" aria-label="Detail">
            <div class="ed-text" @contextmenu="openMenu($event, word, [{ label: 'Copy text', icon: 'copy', run: () => copyText(event.text) }])">{{ event.text }}</div>
            <button class="dmx-btn dmx-btn--ghost dmx-btn--xs ed-copy" @click="copy(event.text, 'Text')"><DemiurgeIcon name="copy" />Copy</button>
          </section>
          <p v-else-if="!event.artifactIDs?.length" class="ed-none">Nothing more was written about this.</p>

          <!-- What the server recorded, word for word: only for when the plain version is not enough. -->
          <details class="ed-raw">
            <summary>The raw record<DemiurgeIcon name="chevron-down" /></summary>
            <dl>
              <dt>Kind</dt><dd class="dmx-mono">{{ event.type }}</dd>
              <template v-if="event.toolName"><dt>Tool</dt><dd class="dmx-mono">{{ event.toolName }}</dd></template>
              <template v-if="event.sequence != null"><dt>Place in the log</dt><dd class="dmx-num">{{ Number(event.sequence).toLocaleString() }}</dd></template>
            </dl>
            <section v-if="prettyPayload" class="ed-section" aria-label="Payload">
              <pre class="ed-payload dmx-mono">{{ prettyPayload }}</pre>
              <button class="dmx-btn dmx-btn--ghost dmx-btn--xs ed-copy" @click="copy(prettyPayload, 'Record')"><DemiurgeIcon name="copy" />Copy</button>
            </section>
          </details>
        </div>
      </aside>
    </template>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import DemiurgeArtifactImage from '~/components/Demiurge/ArtifactImage.vue';
import DemiurgeFace from '~/components/Demiurge/Face.vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import { eventWho, eventWord, toolWord } from '~/components/Demiurge/eventWords';
import { copyToClipboard } from '~/scripts/agentMarkdown';
import { useDmxToasts } from '~/composables/useDemiurgeConsole';
import { useDmxMenu } from '~/composables/useDemiurgeMenu';

/** `agentLabels` maps agents to their names; without it an agent is named by the event itself, or not at all. */
const props = defineProps<{ stewardId: string; event: any | null; agentLabels?: Record<string, string> }>();
defineEmits<{ (e: 'close'): void }>();

const root = ref<HTMLElement | null>(null);
const { toast } = useDmxToasts();
const { openMenu, copyText } = useDmxMenu();
const word = computed(() => eventWord(props.event?.type ?? ''));
const who = computed(() => eventWho(props.event, props.agentLabels));

const fullTime = computed(() => {
  const d = new Date(props.event?.timestamp);
  return isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
});

const prettyPayload = computed(() => {
  const p = props.event?.payloadJson;
  if (!p) return '';
  try { return JSON.stringify(JSON.parse(p), null, 2); } catch { return p; }
});

async function copy(text: string, what: string) {
  try { await copyToClipboard(text); toast(`${what} copied.`, 'work', 2500); }
  catch { toast(`Could not copy the ${what.toLowerCase()}.`, 'fault'); }
}

// Focus the sheet when it opens, so Escape closes it without a click first.
watch(() => props.event, async e => { if (!e) return; await nextTick(); root.value?.focus(); });
</script>

<style scoped>
.ed-body { display: flex; flex-direction: column; gap: 18px; }
.ed-section { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; min-width: 0; }
.ed-tool { display: flex; align-items: center; gap: 8px; font-size: 14px; color: var(--dmx-ink-2); }
.ed-tool .dmx-icon { color: var(--dmx-ink-3); }
.ed-text { width: 100%; color: var(--dmx-ink); font-size: 15px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; }
.dmx-layer .ed-copy { margin-left: -7px; }
.ed-none { color: var(--dmx-ink-3); font-size: 13.5px; }
.ed-raw { padding-top: 14px; border-top: 1px solid var(--dmx-line); }
.ed-raw summary { display: inline-flex; align-items: center; gap: 6px; color: var(--dmx-ink-3); font-size: 13px; cursor: pointer; list-style: none; }
.ed-raw summary::-webkit-details-marker { display: none; }
.ed-raw summary:hover { color: var(--dmx-ink); }
.ed-raw summary:focus-visible { outline: 1.5px solid var(--dmx-focus); outline-offset: 3px; border-radius: 4px; }
.ed-raw summary .dmx-icon { transition: transform 0.15s; }
.ed-raw[open] summary .dmx-icon { transform: rotate(180deg); }
.ed-raw dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 5px 14px; margin: 12px 0 14px; font-size: 13px; }
.ed-raw dt { color: var(--dmx-ink-3); }
.ed-raw dd { margin: 0; color: var(--dmx-ink-2); overflow-wrap: anywhere; }
.ed-payload { width: 100%; max-height: 360px; margin: 0; overflow: auto; color: var(--dmx-ink-2); font-size: 12.5px; line-height: 1.5; }
.ed-artifacts { display: flex; flex-direction: column; gap: 10px; }
.ed-artifacts :deep(.artifact) { margin-top: 0; }
</style>
