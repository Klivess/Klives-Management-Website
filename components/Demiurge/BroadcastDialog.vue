<template>
  <DemiurgeDialog :open="open" :title="run ? summary : 'Broadcast to every Steward'" :subtitle="run ? undefined : HOW" @close="open = false">
    <div v-if="!run" class="dmx-field">
      <label for="dmx-broadcast">Message</label>
      <textarea id="dmx-broadcast" ref="field" v-model="text" class="dmx-textarea" rows="5" @keydown.ctrl.enter="send"></textarea>
    </div>
    <div v-else class="dmx-cast" data-testid="broadcast-progress">
      <div class="dmx-cast__figure">
        <div class="dmx-cast__bar" role="progressbar" aria-label="Stewards sent to" aria-valuemin="0" :aria-valuemax="run.total" :aria-valuenow="run.broadcastID ? run.done : undefined"
          :data-tone="run.pending ? undefined : lost || run.rejected ? 'need' : 'work'" :data-starting="run.pending && !run.done || undefined">
          <span :style="{ width: `${run.total ? (run.done / run.total) * 100 : 100}%` }"></span>
        </div>
        <span class="dmx-cast__count" role="status">{{ run.done - (run.pending ? 0 : run.rejected) }} of {{ run.total }}</span>
      </div>
      <p v-if="lost" class="dmx-cast__lost"><DemiurgeIcon name="alert" />{{ lost }}</p>
      <ul class="dmx-cast__list">
        <li v-for="r in run.recipients" :key="r.stewardID" :data-state="r.state">
          <DemiurgeIcon :name="LOOK[r.state].icon" :class="{ 'dmx-spin': r.state === 'Sending' && run.pending }" />
          <span class="dmx-truncate" :title="r.name">{{ r.name }}</span>
          <span class="dmx-cast__state">{{ lost && (r.state === 'Sending' || r.state === 'Waiting') ? 'Not known' : LOOK[r.state].words }}</span>
          <small v-if="r.state === 'Rejected' && r.reason">{{ r.reason }}</small>
        </li>
      </ul>
    </div>
    <template #foot>
      <template v-if="!run">
        <span class="dmx-dim" style="margin-right: auto; font-size: 11.5px; align-self: center"><span class="dmx-kbd">Ctrl</span> <span class="dmx-kbd">Enter</span> sends</span>
        <button class="dmx-btn dmx-btn--ghost" @click="open = false">Cancel</button>
        <button class="dmx-btn dmx-btn--primary" :disabled="!text.trim()" @click="send"><DemiurgeIcon name="broadcast" />Send to all</button>
      </template>
      <template v-else>
        <span v-if="run.pending" class="dmx-dim" style="margin-right: auto; font-size: 12.5px; align-self: center">It keeps sending if you close this.</span>
        <button ref="closeButton" class="dmx-btn" @click="open = false">Close</button>
      </template>
    </template>
  </DemiurgeDialog>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import type { DmBroadcastState, useDemiurgeBroadcast } from '~/composables/useDemiurgeBroadcast';
import DemiurgeDialog from '~/components/Demiurge/Dialog.vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';

const props = defineProps<{ broadcast: ReturnType<typeof useDemiurgeBroadcast> }>();
const { open, text, run, lost, summary, send } = props.broadcast;

const HOW = "Sent to each live Steward's Commander as a task. Shelved and completed Stewards are skipped; paused ones read it when they next wake.";
const LOOK: Record<DmBroadcastState, { icon: string; words: string }> = {
  Waiting: { icon: 'dot', words: 'Waiting' },
  Sending: { icon: 'refresh', words: 'Sending' },
  Delivered: { icon: 'check', words: 'Delivered' },
  Deferred: { icon: 'clock', words: 'Reads it on waking' },
  Rejected: { icon: 'octagon-x', words: 'Not sent' },
};

// What held the focus goes when the dialog changes over, and Escape only reaches a dialog that holds it.
const field = ref<HTMLTextAreaElement | null>(null);
const closeButton = ref<HTMLButtonElement | null>(null);
watch(() => !!run.value, async sending => {
  await nextTick();
  if (open.value) (sending ? closeButton : field).value?.focus();
});
</script>

<style lang="scss">
.dmx-cast { display: flex; flex-direction: column; gap: 14px; }
.dmx-cast__figure { display: flex; align-items: center; gap: 12px; }
.dmx-cast__count { flex: none; font-size: 13px; color: var(--dmx-ink-2); font-variant-numeric: tabular-nums; }
.dmx-cast__bar { position: relative; flex: 1; height: 4px; border-radius: 2px; background: rgba(168, 176, 214, 0.18); overflow: hidden; }
.dmx-cast__bar span { position: absolute; inset: 0 auto 0 0; border-radius: 2px; background: var(--dmx-accent); transition: width 240ms ease-out, background 240ms; }
.dmx-cast__bar[data-tone='work'] span { background: var(--dmx-work); }
.dmx-cast__bar[data-tone='need'] span { background: var(--dmx-need); }
/* Until the first Steward has it there is no share to show, only that it is under way. */
.dmx-cast__bar[data-starting]::after { content: ''; position: absolute; inset: 0 auto 0 0; width: 30%; border-radius: 2px; background: var(--dmx-accent); animation: dmx-cast-start 1.1s ease-in-out infinite; }
@keyframes dmx-cast-start { from { transform: translateX(-100%); } to { transform: translateX(340%); } }
.dmx-cast__lost { display: flex; gap: 8px; margin: 0; font-size: 13.5px; color: var(--dmx-ink-2); }
.dmx-cast__lost .dmx-icon { flex: none; margin-top: 3px; color: var(--dmx-need); }
.dmx-cast__list { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; max-height: 46vh; overflow-y: auto; }
.dmx-cast__list li { display: grid; grid-template-columns: 18px minmax(0, 1fr) auto; align-items: center; gap: 2px 10px; padding: 7px 0; font-size: 14px; color: var(--dmx-ink); }
.dmx-cast__list li[data-state='Waiting'] { color: var(--dmx-ink-3); }
.dmx-cast__list .dmx-icon { font-size: 15px; color: var(--dmx-ink-3); }
.dmx-cast__list [data-state='Sending'] .dmx-icon { color: var(--dmx-accent); }
.dmx-cast__list [data-state='Delivered'] .dmx-icon { color: var(--dmx-work); }
.dmx-cast__list [data-state='Deferred'] .dmx-icon { color: var(--dmx-need); }
.dmx-cast__list [data-state='Rejected'] .dmx-icon { color: var(--dmx-fault); }
.dmx-cast__state { font-size: 13px; color: var(--dmx-ink-3); }
.dmx-cast__list small { grid-column: 2 / -1; font-size: 12.5px; color: var(--dmx-ink-3); overflow-wrap: anywhere; }
</style>
