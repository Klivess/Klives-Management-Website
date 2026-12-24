<template>
  <section id="shx-hardware" class="adm-panel shx-hardware" aria-label="The machine">
    <header class="adm-panel__head">
      <h2 class="adm-panel__title"><AdminIcon name="server" />The machine</h2>
      <span class="adm-panel__meta adm-truncate">{{ hardware?.model || now?.machine.name }}</span>
      <span v-if="hardware" class="adm-panel__meta shx-hardware__read">read {{ whenText(hardware.atMs, at) }}</span>
    </header>

    <div v-if="hardware" class="adm-panel__body">
      <div v-if="hardware.restartPending" class="adm-banner shx-restart" data-tone="warn" data-testid="shx-restart">
        <AdminIcon class="adm-banner__mark" name="restart" />
        <div class="adm-banner__text">
          <div class="adm-banner__title">The server is waiting to be restarted</div>
          <div class="adm-banner__detail">{{ hardware.restartReasons.join('. ') || 'Windows does not say why.' }}</div>
        </div>
      </div>

      <div class="shx-hardware__grid">
        <div class="shx-hardware__disks">
          <h3 class="adm-subhead">Disks</h3>
          <ul v-if="hardware.disks.length">
            <li v-for="disk in hardware.disks" :key="disk.index" class="shx-disk" :data-tone="toneOf(disk.health)" :data-testid="`shx-disk-${disk.index}`">
              <div class="shx-disk__head">
                <b class="shx-disk__name" :title="disk.name">{{ disk.name || `Disk ${disk.index + 1}` }}</b>
                <span class="adm-state" :data-tone="toneOf(disk.health)"><AdminIcon :name="glyphOf(disk.health)" />{{ healthWord(disk.health) }}</span>
              </div>
              <p class="shx-disk__what">{{ [disk.type, disk.sizeGB > 0 ? gbText(disk.sizeGB) : '', disk.drives.length ? `holds ${listText(disk.drives)}` : ''].filter(Boolean).join(', ') }}</p>
              <p v-if="disk.healthDetail" class="shx-disk__why">{{ disk.healthDetail }}</p>
              <dl class="shx-pairs">
                <template v-for="fact in factsOf(disk)" :key="fact.label">
                  <dt>{{ fact.label }}</dt>
                  <dd class="adm-num" :class="{ 'adm-dim': fact.value === NOT_KNOWN }">{{ fact.value }}</dd>
                </template>
              </dl>
            </li>
          </ul>
          <p v-else class="adm-dim">No disk could be read.</p>
        </div>

        <div>
          <h3 class="adm-subhead">What it is made of</h3>
          <dl class="shx-pairs shx-pairs--wide">
            <template v-for="fact in facts" :key="fact.label">
              <dt>{{ fact.label }}</dt>
              <dd :class="{ 'adm-dim': fact.value === NOT_KNOWN }">{{ fact.value }}</dd>
            </template>
          </dl>
          <template v-if="temperatures.length">
            <h3 class="adm-subhead">Temperatures</h3>
            <dl class="shx-pairs">
              <template v-for="reading in temperatures" :key="reading.name">
                <dt>{{ reading.name }}</dt>
                <dd class="adm-num">{{ heatText(reading.celsius) }}</dd>
              </template>
            </dl>
          </template>
          <template v-if="hardware.notKnown.length">
            <h3 class="adm-subhead">Not known</h3>
            <ul class="shx-unknown" data-testid="shx-not-known">
              <li v-for="item in hardware.notKnown" :key="item"><AdminIcon name="help-circle" />{{ item }}</li>
            </ul>
          </template>
        </div>

        <div>
          <h3 class="adm-subhead">Crashes and errors Windows wrote down</h3>
          <ul v-if="events.length" class="shx-events" data-testid="shx-events">
            <li v-for="event in events" :key="`${event.atMs}-${event.kind}-${event.title}`" class="shx-event" :data-tone="toneOf(event.severity)">
              <AdminIcon :name="event.severity === 'crit' ? 'octagon-x' : 'alert'" />
              <div class="shx-event__text">
                <span class="shx-event__title">{{ event.title }}</span>
                <span v-if="event.detail" class="shx-event__detail">{{ event.detail }}</span>
              </div>
              <span class="shx-event__when">{{ whenText(event.atMs, at) }}<i v-if="event.count > 1">{{ event.count }} times</i><i v-if="downFor(event)">down for {{ downFor(event) }}</i></span>
            </li>
          </ul>
          <p v-else class="adm-dim" data-testid="shx-no-events">{{ logged ? `None ${logged}.` : NOT_KNOWN }}</p>
          <button v-if="hardware.events.length > FIRST" class="adm-btn adm-btn--sm adm-btn--ghost shx-more" type="button" @click="all = !all">{{ all ? `Show the newest ${FIRST}` : `Show all ${hardware.events.length}` }}</button>
        </div>
      </div>
      <p v-if="problem" class="shx-note">The hardware could not be read again. This is from {{ whenText(hardware.atMs, at) }}.</p>
    </div>

    <div v-else class="adm-panel__body">
      <div class="adm-empty" data-testid="shx-hardware-pending">
        <template v-if="pending">The server is reading its own hardware. That takes a minute after a start, and shows here by itself.</template>
        <template v-else-if="problem">The hardware could not be read. It is asked for again shortly.</template>
        <template v-else>Reading the hardware…</template>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { fmtDuration, shortCpuName } from '~/scripts/adminConsole';
import {
  NOT_KNOWN, countText, coveredWords, diskFacts, gbText, healthWord, heatText, listText, memoryWords, msText, pctText, toneOf, whenText,
  type HardwareReport, type HealthNow, type MachineEvent, type MachineInfo, type PhysicalDisk,
} from '~/scripts/serverHealth';

const props = defineProps<{ hardware: HardwareReport | null; pending: boolean; problem: boolean; now: HealthNow | null; at: number }>();

const FIRST = 6;
const all = ref(false);
const events = computed(() => (all.value ? props.hardware?.events ?? [] : (props.hardware?.events ?? []).slice(0, FIRST)));

/** How far back an empty list speaks for. Windows clears its log when it is full, so that can be a day or two. */
const logged = computed(() => coveredWords(props.hardware?.eventsFromMs, props.hardware?.atMs ?? props.at));
/** A disk's own temperature stands with the disk. */
const temperatures = computed(() => (props.hardware?.temperatures ?? []).filter(reading => !reading.isDisk));

const downFor = (event: MachineEvent) => (event.backMs && event.backMs > event.atMs ? fmtDuration((event.backMs - event.atMs) / 1000) : '');

const glyphOf = (tone: string) => (tone === 'ok' ? 'check-circle' : tone === 'crit' ? 'octagon-x' : tone === 'warn' ? 'alert' : 'help-circle');

/** The slow facts, with how hard the disk is working right now. */
function factsOf(disk: PhysicalDisk): { label: string; value: string }[] {
  const working = props.now?.disks.find(candidate => candidate.index === disk.index);
  const waits = [working?.readLatencyMs, working?.writeLatencyMs].filter((value): value is number => value != null);
  return [
    ...(working ? [{ label: 'Busy right now', value: `${pctText(working.busyPct)}${waits.length ? `, ${msText(Math.max(...waits))} a request` : ''}` }] : []),
    ...diskFacts(disk),
  ];
}

const coresOf = (machine: MachineInfo) => `${countText(machine.cores, 'core')}${machine.logicalProcessors > machine.cores ? `, which Windows counts as ${machine.logicalProcessors}` : ''}`;

const facts = computed(() => {
  const { hardware, now } = props;
  if (!hardware) return [];
  const machine = now?.machine;
  const updated = [hardware.lastWindowsUpdateMs ? whenText(hardware.lastWindowsUpdateMs, props.at) : '', hardware.lastWindowsUpdate ?? ''].filter(Boolean).join(', ');
  return [
    { label: 'Computer', value: hardware.model || NOT_KNOWN },
    { label: 'Processor', value: machine ? `${shortCpuName(machine.processor)}, ${coresOf(machine)}` : NOT_KNOWN },
    { label: 'Memory', value: memoryWords(hardware.memory) },
    { label: 'Windows', value: machine?.os || NOT_KNOWN },
    { label: 'Last Windows update', value: updated || NOT_KNOWN },
    { label: 'Power plan', value: hardware.powerPlan || NOT_KNOWN },
    ...(hardware.onBattery ? [{ label: 'Power', value: 'Running on battery' }] : []),
    { label: 'Firmware', value: hardware.bios || NOT_KNOWN },
  ];
});
</script>
