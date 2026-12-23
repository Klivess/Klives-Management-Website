<template>
  <div class="obx" data-testid="obx-sendpage">
    <main class="obx-sendpage">
      <section class="obx-card obx-sendpage__card" :aria-label="`Playtest of ${title}`">
        <header class="obx-sendpage__head">
          <span class="obx-sendpage__art"><ObxImg :path="bloxMediaPath(gameId, 'icon.png')" alt="" :fallback="obxInitials(title)" eager /></span>
          <div style="min-width: 0">
            <h1 class="obx-sendpage__title">{{ title }}</h1>
            <p class="obx-dim">{{ sub }}</p>
          </div>
        </header>

        <div class="obx-sendpage__body">
          <ObxPlayProgress :phase="play.phase.value" :job="play.job.value" :elapsed-ms="play.elapsedMs.value" :stage-ms="play.stageMs.value" :idle-ms="play.idleMs.value" :reachable="play.reachable.value" />
          <p v-if="play.error.value" class="obx-banner" data-tone="crit" role="alert" data-testid="obx-send-error" style="margin: 0"><ObxIcon class="obx-banner__glyph" name="octagon" /><span class="obx-banner__text"><strong>The playtest did not start</strong><span>{{ play.error.value }}</span></span></p>
          <p v-else-if="play.note.value" class="obx-banner" data-tone="info" role="status" style="margin: 0"><ObxIcon class="obx-banner__glyph" name="info" /><span class="obx-banner__text"><span>{{ play.note.value }}</span></span></p>
        </div>

        <footer class="obx-sendpage__foot">
          <template v-if="play.result.value">
            <p class="obx-dim">Opening Roblox…</p>
            <a class="obx-btn obx-btn--brand" :href="play.result.value.joinUrl" data-testid="obx-send-join"><ObxIcon name="play" />Open Roblox</a>
          </template>
          <template v-else-if="play.active.value">
            <p class="obx-dim">Roblox opens here as soon as it is ready. Closing this tab does not stop it.</p>
            <button v-if="play.job.value?.canCancel" class="obx-btn" :disabled="cancelling" data-testid="obx-send-cancel" @click="cancel"><ObxIcon name="x" />Cancel</button>
          </template>
          <template v-else>
            <p class="obx-dim">{{ play.phase.value === 'cancelled' ? bloxCancelled(play.job.value) : '' }}</p>
            <NuxtLink class="obx-btn obx-btn--ghost" :to="bloxPlayPath(gameId)">Back to the game</NuxtLink>
            <button class="obx-btn obx-btn--brand" data-testid="obx-send-again" @click="begin"><ObxIcon name="refresh" />Try again</button>
          </template>
        </footer>
      </section>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { bloxBuildWord, bloxCancelled, useBloxPlaytest } from '~/composables/useBloxPlaytest';
import { bloxMediaPath, bloxPlayPath, useBloxOverview } from '~/composables/useOmniBlox';
import { obxInitials } from '~/scripts/omniblox/console';

/**
 * The tab Play opens: it starts the playtest, shows every step on the way into Roblox, and goes there when it is ready.
 * It opens on this address in the click itself (a tab opened later would be blocked), so it is also a page that can be
 * reloaded: a playtest already on its way is joined, never sent twice.
 */
definePageMeta({ layout: 'empty' });

const route = useRoute();
const router = useRouter();
const gameId = computed(() => String(route.params.gameId ?? ''));
const build = computed(() => String(route.query.build ?? '') || 'latest');
const fresh = ref(route.query.fresh === '1');

const play = useBloxPlaytest(() => gameId.value);
const { overview, refresh } = useBloxOverview();
const cancelling = ref(false);

const title = computed(() => play.job.value?.title || overview.value?.Games?.find(g => g.GameId === gameId.value)?.Title || 'Your game');
const sub = computed(() => {
  const label = play.result.value?.build ?? play.job.value?.build;
  return label ? `Playtest of ${label}` : `Playtest of ${bloxBuildWord(build.value)}`;
});

const begin = () => play.start(build.value, fresh.value);

async function cancel() {
  cancelling.value = true;
  try { await play.cancel(); } finally { cancelling.value = false; }
}

// Fresh saves were started over once the server took the request: a reload must not do it again.
watch(() => play.phase.value, phase => {
  if (phase === 'starting' || !fresh.value || !(play.job.value || play.result.value)) return;
  fresh.value = false;
  if (route.query.fresh) void router.replace({ query: { ...route.query, fresh: undefined } });
});

watch(() => play.result.value, result => {
  if (!result) return;
  window.opener = null; // the game's page does not belong to whatever opens here next
  window.location.replace(result.joinUrl);
});

onMounted(() => {
  void begin();
  if (!overview.value) void refresh();
});

useHead({
  title: computed(() => {
    const state = play.phase.value;
    const lead = state === 'done' ? 'Ready' : state === 'failed' ? 'Failed' : state === 'cancelled' ? 'Cancelled' : `${play.job.value?.percent ?? 0}%`;
    return `${lead} · ${title.value}`;
  }),
});
</script>

<style lang="scss" src="~/assets/scss/omniblox.scss"></style>
