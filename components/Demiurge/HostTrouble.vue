<template>
  <div v-if="trouble" class="dmx-banner dmhost" :data-tone="trouble.tone" :role="trouble.tone === 'work' ? 'status' : 'alert'" data-testid="host-trouble">
    <DemiurgeIcon :name="trouble.busy ? 'refresh' : 'octagon-x'" :class="{ 'dmx-spin': trouble.busy }" />
    <div class="dmx-banner__body">
      <b v-if="titled">{{ trouble.headline }}</b>{{ trouble.detail }}
      <p v-if="trouble.facts.length" class="dmhost__facts">{{ sentence }}</p>
      <details v-if="tries.length || health?.diagnostics" class="dmx-cpanel__details">
        <summary>What was tried</summary>
        <ol v-if="tries.length" class="dmhost__tries">
          <li v-for="t in tries" :key="t.atUtc" :title="new Date(t.atUtc).toLocaleString()">
            <span class="dmx-faint">{{ ageWords(t.atUtc, now) }} ago</span>
            <span>{{ t.what }}</span>
            <span>{{ t.worked ? 'Worked' : t.outcome || 'Did not work' }} <span class="dmx-faint">after {{ took(t.seconds) }}</span></span>
          </li>
        </ol>
        <p v-if="known" class="dmhost__technical">{{ known }}</p>
      </details>
    </div>
    <div class="dmx-banner__actions">
      <button v-if="canManage && trouble.canTry" class="dmx-btn dmx-btn--sm" :disabled="trying" @click="tryNow">{{ trying ? 'Trying…' : 'Try now' }}</button>
      <slot></slot>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import { dmHostTrouble, dmPost, type DemiurgeHostHealth } from '~/composables/useDemiurgeUi';
import { useDmxToasts } from '~/composables/useDemiurgeConsole';
import { ageWords } from '~/scripts/demiurgeConsole';

/** What is wrong with the computer host, what is being done about it, and what was tried. */
const props = withDefaults(defineProps<{
  health: DemiurgeHostHealth | null; now: number;
  /** Off where the page's own headline says it already. */
  titled?: boolean;
}>(), { titled: true });
const emit = defineEmits<{ tried: [] }>();
const { toast } = useDmxToasts();
const access = useAccess();
const canManage = computed(() => access.can('demiurge.lifecycle.manage'));
const trouble = computed(() => dmHostTrouble(props.health, props.now));
const sentence = computed(() => { const s = trouble.value?.facts.join(', ') ?? ''; return s ? `${s.charAt(0).toUpperCase()}${s.slice(1)}.` : ''; });
const tries = computed(() => props.health?.recovery?.attempts ?? []);
const known = computed(() => props.health?.diagnostics && props.health.diagnostics !== 'not collected' ? props.health.diagnostics : '');
const trying = ref(false);

function took(seconds: number) { return seconds < 90 ? `${Math.round(seconds)} seconds` : `${Math.round(seconds / 60)} minutes`; }

async function tryNow() {
  trying.value = true;
  try {
    const result = await dmPost<{ outcome: string }>('/demiurge/computers/recover', {});
    toast(result.outcome || 'Trying now.', 'work', 6000);
    emit('tried');
  } catch (e: any) { toast(e?.message || 'The repair could not be started.', 'fault', 6000); }
  finally { trying.value = false; }
}
</script>
