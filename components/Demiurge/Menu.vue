<template>
  <Teleport to="body">
    <div v-if="menu" ref="root" class="dmx-layer dmx-menu" role="menu" :aria-label="menu.title" tabindex="-1" :style="{ left: `${at.x}px`, top: `${at.y}px` }" data-testid="menu" @keydown="onKey" @contextmenu.prevent>
      <p class="dmx-menu__title">{{ menu.title }}</p>
      <template v-for="(item, i) in menu.items" :key="`${i}${item.label}`">
        <hr v-if="item.gap && i" />
        <NuxtLink v-if="item.to && !item.disabled" class="dmx-menu__item" role="menuitem" tabindex="-1" :to="item.to" @click="closeMenu"><DemiurgeIcon :name="item.icon" />{{ item.label }}</NuxtLink>
        <button v-else class="dmx-menu__item" role="menuitem" tabindex="-1" type="button" :data-tone="item.tone" :disabled="item.disabled" @click="choose(item)"><DemiurgeIcon :name="item.icon" />{{ item.label }}</button>
      </template>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { dmxZoom } from '~/composables/useDemiurgeConsole';
import { useDmxMenu, type DmxMenuItem } from '~/composables/useDemiurgeMenu';
import DemiurgeIcon from '~/components/Demiurge/Icon.vue';

/** The right-click menu, drawn once by the shell and filled by useDmxMenu. */
const { menu, closeMenu } = useDmxMenu();
const root = ref<HTMLElement | null>(null);
const at = ref({ x: 0, y: 0 });

watch(menu, async m => {
  if (!m) return;
  const zoom = dmxZoom();
  at.value = { x: m.x / zoom, y: m.y / zoom };
  await nextTick();
  const el = root.value;
  if (!el || menu.value !== m) return;
  // Opens down and to the right of the pointer, or the other way where the screen ends.
  const w = el.offsetWidth, h = el.offsetHeight, edge = 8, { x, y } = at.value, right = window.innerWidth / zoom, bottom = window.innerHeight / zoom;
  at.value = {
    x: Math.max(edge, x + w + edge > right ? x - w : x),
    y: Math.max(edge, y + h + edge > bottom ? Math.min(y, bottom - edge) - h : y),
  };
  el.focus({ preventScroll: true });
});

function leave() {
  const target = menu.value?.target;
  closeMenu();
  target?.focus?.({ preventScroll: true });
}
function choose(item: DmxMenuItem) { leave(); item.run?.(); }
function onKey(e: KeyboardEvent) {
  const items = [...(root.value?.querySelectorAll<HTMLElement>('.dmx-menu__item:not(:disabled)') ?? [])];
  const now = items.indexOf(document.activeElement as HTMLElement);
  const go = (i: number) => items[(i + items.length) % items.length]?.focus();
  if (e.key === 'Escape' || e.key === 'Tab') leave();
  else if (e.key === 'ArrowDown') go(now + 1);
  else if (e.key === 'ArrowUp') go(now < 0 ? -1 : now - 1);
  else if (e.key === 'Home') go(0);
  else if (e.key === 'End') go(-1);
  else return; // Enter and Space press the focused item
  e.preventDefault();
  e.stopPropagation();
}

// A press anywhere else only closes the menu: it does not also open what is underneath.
function outside(e: PointerEvent) {
  if (!menu.value || root.value?.contains(e.target as Node)) return;
  closeMenu();
  if (e.button !== 0) return;
  const swallow = (c: MouseEvent) => { c.preventDefault(); c.stopPropagation(); };
  window.addEventListener('click', swallow, { capture: true, once: true });
  window.addEventListener('pointerup', () => setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 50), { once: true });
}
// Scrolling closes it once what was clicked has moved. The browser reports a scroll a moment late, so one that
// ended just before the click would otherwise close the menu as it opens.
function scrolled(e: Event) {
  const m = menu.value;
  if (!m || root.value?.contains(e.target as Node)) return;
  const box = m.target?.getBoundingClientRect();
  if (!box || Math.abs(box.top - m.top) > 4 || Math.abs(box.left - m.left) > 4) closeMenu();
}
const route = useRoute();
watch(() => route.fullPath, closeMenu);
onMounted(() => {
  window.addEventListener('pointerdown', outside, true);
  window.addEventListener('scroll', scrolled, true);
  window.addEventListener('resize', closeMenu);
  window.addEventListener('blur', closeMenu);
});
onBeforeUnmount(() => {
  closeMenu();
  window.removeEventListener('pointerdown', outside, true);
  window.removeEventListener('scroll', scrolled, true);
  window.removeEventListener('resize', closeMenu);
  window.removeEventListener('blur', closeMenu);
});
</script>
