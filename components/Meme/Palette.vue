<template>
  <Teleport to="body">
    <div v-if="open" class="msx-layer">
      <div class="msx-scrim" @click="$emit('close')"></div>
      <div class="msx-palette" role="dialog" aria-modal="true" aria-label="Find and run" data-testid="msx-palette" @keydown="onKey">
        <label class="msx-palette__input">
          <MemeIcon name="search" />
          <input ref="input" v-model="query" placeholder="A source, a reel caption, or an action…" aria-label="Search" aria-controls="msx-palette-list" data-testid="palette-input" />
          <span class="msx-kbd">Esc</span>
        </label>
        <div id="msx-palette-list" class="msx-palette__list" role="listbox">
          <template v-for="group in groups" :key="group.name">
            <div class="msx-palette__group">{{ group.name }}</div>
            <button v-for="item in group.items" :key="item.id" class="msx-palette__item" type="button" role="option"
                    :aria-selected="flat[active]?.id === item.id" :data-danger="item.danger || undefined" @mouseenter="active = flat.indexOf(item)" @click="run(item)">
              <MemeIcon :name="item.icon ?? 'chevron-right'" />
              <span class="msx-truncate">{{ item.title }}</span>
              <span v-if="item.hint" class="msx-palette__hint">{{ item.hint }}</span>
            </button>
          </template>
          <div v-if="!flat.length && !note" class="msx-empty">Nothing matches “{{ query }}”.</div>
        </div>
        <div v-if="note" class="msx-empty" style="min-height: 0; padding: 10px 14px" role="status" data-testid="palette-status">{{ note }}</div>
        <div class="msx-palette__foot"><span><span class="msx-kbd">↑</span> <span class="msx-kbd">↓</span> move</span><span><span class="msx-kbd">Enter</span> run</span><span><span class="msx-kbd">1</span>–<span class="msx-kbd">4</span> views · <span class="msx-kbd">R</span> refresh · <span class="msx-kbd">/</span> search</span></div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { usePaletteEnter } from '~/composables/usePaletteEnter';
import { msRankCommands, type MsCommand } from '~/scripts/memeConsole';

/** `loading`: the sources are still being read. `ready`: they are in. */
const props = defineProps<{ open: boolean; commands: (query: string) => MsCommand[]; loading?: boolean; ready?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const query = ref('');
const active = ref(0);
const input = ref<HTMLInputElement | null>(null);

// Grouped in the order the best match of each group ranks; arrows move through them as shown.
const groups = computed(() => {
  const map = new Map<string, MsCommand[]>();
  for (const item of msRankCommands(props.commands(query.value), query.value, 40)) {
    if (!map.has(item.group)) map.set(item.group, []);
    map.get(item.group)!.push(item);
  }
  return [...map.entries()].map(([name, items]) => ({ name, items }));
});
const flat = computed(() => groups.value.flatMap(g => g.items));

watch(() => props.open, async open => {
  if (!open) return;
  query.value = '';
  active.value = 0;
  await nextTick();
  input.value?.focus();
});
watch(query, () => { active.value = 0; });

function move(step: number) {
  const next = Math.max(0, Math.min(flat.value.length - 1, active.value + step));
  if (next === active.value) return;
  active.value = next;
  pick();
}

function run(item: MsCommand | undefined) {
  if (!item) return;
  emit('close');
  item.run();
}

const { pick, enter, note } = usePaletteEnter({
  open: () => props.open, query: () => query.value, names: 'sources',
  loading: () => props.loading, ready: () => props.ready, rows: () => flat.value, run: index => run(flat.value[index]),
});

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); emit('close'); }
  else if (event.key === 'ArrowDown') { event.preventDefault(); move(1); }
  else if (event.key === 'ArrowUp') { event.preventDefault(); move(-1); }
  else if (event.key === 'Enter') { event.preventDefault(); enter(active.value); }
}
</script>
