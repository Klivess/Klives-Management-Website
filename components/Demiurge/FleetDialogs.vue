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
  <DemiurgeDialog :open="broadcastOpen" title="Broadcast to every Steward" subtitle="Sent to each live Steward's Commander as a task. Shelved and completed Stewards are skipped; paused ones read it when they next wake." @close="broadcastOpen = false">
    <div class="dmx-field">
      <label for="dmx-broadcast">Message</label>
      <textarea id="dmx-broadcast" v-model="broadcastText" class="dmx-textarea" rows="5" :disabled="busy" @keydown.ctrl.enter="sendBroadcast"></textarea>
    </div>
    <template #foot>
      <span class="dmx-dim" style="margin-right: auto; font-size: 11.5px; align-self: center"><span class="dmx-kbd">Ctrl</span> <span class="dmx-kbd">Enter</span> sends</span>
      <button class="dmx-btn dmx-btn--ghost" @click="broadcastOpen = false">Cancel</button>
      <button class="dmx-btn dmx-btn--primary" :disabled="busy || !broadcastText.trim()" @click="sendBroadcast"><DemiurgeIcon name="broadcast" />Send to all</button>
    </template>
  </DemiurgeDialog>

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

const props = defineProps<{ fleet: ReturnType<typeof useDemiurgeFleet> }>();
const { confirm, haltable, haltedCount, busy, broadcastOpen, broadcastText, defaultsOpen, fleet: runFleet, sendBroadcast } = props.fleet;
</script>
