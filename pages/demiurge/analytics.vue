<template>
  <DemiurgeShell @contextmenu="dash?.pageMenu($event)">
    <section class="dmx-verdict" aria-label="Analytics summary" data-testid="analytics-verdict">
      <div class="dmx-verdict__text">
        <h1 class="dmx-verdict__headline">{{ verdict.headline }}</h1>
        <p v-if="verdict.sub" class="dmx-verdict__sub">{{ verdict.sub }}</p>
      </div>
      <div class="dmx-verdict__actions">
        <NuxtLink to="/demiurge/cost-simulator" class="dmx-btn" title="Price the same work again at other rates"><DemiurgeIcon name="coins" />Try other prices</NuxtLink>
      </div>
    </section>

    <DemiurgeAnalyticsDashboard ref="dash" all-stewards compact-header @loaded="onLoaded" />
  </DemiurgeShell>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import DemiurgeShell from '~/components/Demiurge/Shell.vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgeAnalyticsDashboard from '~/components/Demiurge/AnalyticsDashboard.vue';
import { countText, dmUsd } from '~/scripts/demiurgeConsole';

definePageMeta({ layout: 'navbar' });
useHead({ title: 'Demiurge · Analytics' });

const dash = ref<InstanceType<typeof DemiurgeAnalyticsDashboard> | null>(null);
const payload = ref<any>(null);
function onLoaded(value: any) { payload.value = value; }

// One sentence on what the fleet did in the chosen time, from the same figures the charts draw.
const verdict = computed<{ headline: string; sub: string }>(() => {
  const p = payload.value;
  if (!p) return { headline: 'What the fleet did', sub: '' };
  const s = p.summary ?? {}, e = p.execution ?? {}, label = String(p.range?.label ?? '');
  const when = /^last/i.test(label) ? `in the ${label.toLowerCase()}` : /^all/i.test(label) ? 'since the start' : 'in the chosen time';
  const turns = Number(s.wakes ?? e.observedWakes ?? 0), spend = dmUsd(Number(s.rangeSpendUsd ?? 0) + Number(s.rangeMoneySpendUsd ?? 0));
  if (!turns) return { headline: `Nothing ran ${when}`, sub: `${spend} spent` };
  const moved = typeof e.productiveRate === 'number' ? `, ${e.productiveRate.toFixed(0)}% moved work on` : '';
  return { headline: `${countText(turns, 'agent turn')}${moved}`, sub: `${spend} spent ${when}` };
});
</script>
