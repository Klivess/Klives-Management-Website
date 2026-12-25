<template>
  <DemiurgeDialog :open="confirm === 'halt'" title="Halt every Steward?" :subtitle="`Stops ${haltable} ${haltable === 1 ? 'Steward' : 'Stewards'} and their in-flight wakes. Each one remembers where it was; Unhalt all puts it back.`" @close="confirm = ''">
    <template #foot>
      <button class="dmx-btn dmx-btn--ghost" @click="confirm = ''">Cancel</button>
      <button class="dmx-btn dmx-btn--stop" :disabled="busy" @click="runFleet('halt')"><DemiurgeIcon name="pause" />Halt all</button>
    </template>
  </DemiurgeDialog>
  <DemiurgeDialog :open="confirm === 'unhalt'" title="Unhalt every Steward?" :subtitle="`Restores ${haltedCount} ${haltedCount === 1 ? 'Steward' : 'Stewards'} to the status each held before the halt. Active ones wake within the warm-up ramp and start spending again.`" @close="confirm = ''">
    <template #foot>
      <button class="dmx-btn dmx-btn--ghost" @click="confirm = ''">Cancel</button>
      <button class="dmx-btn dmx-btn--go" :disabled="busy" @click="runFleet('unhalt')"><DemiurgeIcon name="play" />Unhalt all</button>
    </template>
  </DemiurgeDialog>
  <DemiurgeBroadcastDialog :broadcast="props.fleet.broadcast" />

  <Teleport to="body">
    <template v-if="defaultsOpen">
      <div class="dmx-layer dmx-scrim" @click="defaultsOpen = false"></div>
      <aside class="dmx-layer dmx-sheet" data-wide role="dialog" aria-modal="true" aria-label="Steward defaults" @keydown.esc="defaultsOpen = false">
        <header class="dmx-sheet__head">
          <div class="dmx-sheet__titles"><div class="dmx-sheet__title">Steward defaults</div><div class="dmx-sheet__sub">What every new Steward inherits; existing Stewards keep their own settings.</div></div>
          <button class="dmx-iconbtn" aria-label="Close" @click="defaultsOpen = false"><DemiurgeIcon name="x" /></button>
        </header>
        <div class="dmx-sheet__body"><DemiurgeSettingsPanel system /></div>
      </aside>
    </template>
  </Teleport>
</template>

<script setup lang="ts">
import type { useDemiurgeFleet } from '~/composables/useDemiurgeFleet';
import DemiurgeSettingsPanel from '~/components/Demiurge/SettingsPanel.vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgeDialog from '~/components/Demiurge/Dialog.vue';
import DemiurgeBroadcastDialog from '~/components/Demiurge/BroadcastDialog.vue';

const props = defineProps<{ fleet: ReturnType<typeof useDemiurgeFleet> }>();
const { confirm, haltable, haltedCount, busy, defaultsOpen, fleet: runFleet } = props.fleet;
</script>
