<template>
  <DemiurgeShell @contextmenu="sim?.pageMenu($event)">
    <section class="dmx-verdict" aria-label="Costs">
      <div class="dmx-verdict__text">
        <h1 class="dmx-verdict__headline" title="Prices every recorded token again at your rates. Nothing is charged.">What would the fleet have cost?</h1>
      </div>
      <div class="dmx-verdict__actions">
        <NuxtLink to="/demiurge/analytics" class="dmx-btn"><DemiurgeIcon name="chart" />Analytics</NuxtLink>
      </div>
    </section>

    <DemiurgeCostSimulator ref="sim" />
  </DemiurgeShell>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import DemiurgeShell from '~/components/Demiurge/Shell.vue';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';
import DemiurgeCostSimulator from '~/components/Demiurge/CostSimulator.vue';

definePageMeta({ layout: 'navbar' });
useHead({ title: 'Demiurge · Costs' });

const sim = ref<InstanceType<typeof DemiurgeCostSimulator> | null>(null);
</script>
