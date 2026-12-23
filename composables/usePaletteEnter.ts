import { computed, ref, watch } from 'vue';
import { hasTypedWords } from '~/scripts/adminConsole';

/** `typed`: the command is made from the typed text itself ("Search for “gold”"), so it always matches. */
interface PaletteRow { title: string; keywords?: string; typed?: boolean }

/**
 * Enter in a command palette whose names (games, Stewards, servers…) may still be on their way.
 * Pressed before they are in, it was dropped, or ran a command that merely shares the letters. It now
 * waits for them and runs the first match, unless the query or the row changes, the palette closes
 * or they cannot be read. A command that has the typed words, or a row chosen with the arrow keys, runs at once.
 */
export function usePaletteEnter(options: {
  open: () => boolean;
  query: () => string;
  /** What is being read, for the line under the matches: "games". */
  names: string;
  /** The names are still being read, so a better match may come in a moment. */
  loading: () => boolean | undefined;
  /** They are in (and not: they could not be read). */
  ready: () => boolean | undefined;
  /** The matches as shown, best first. */
  rows: () => readonly PaletteRow[];
  run: (index: number) => void;
}) {
  const picked = ref(false);
  const waiting = ref(false);

  function reset() { picked.value = false; waiting.value = false; }
  watch(options.open, reset);
  watch(options.query, reset);
  watch(() => Boolean(options.loading()), loading => {
    if (loading || !waiting.value) return;
    waiting.value = false;
    if (options.ready() && options.rows().length) options.run(0);
  });

  /** A row was chosen by hand: Enter means that row. */
  function pick() { picked.value = true; waiting.value = false; }

  function enter(index: number) {
    const query = options.query().trim();
    const first = options.rows()[0];
    if (query && options.loading() && !picked.value && !(first && !first.typed && hasTypedWords(query, first))) waiting.value = true;
    else options.run(index);
  }

  /** What to say while the names are read; empty once they are in. */
  const note = computed(() => (!options.loading() ? ''
    : waiting.value ? `Reading ${options.names}… the first match opens when they are in.` : `Reading ${options.names}…`));

  return { pick, enter, note };
}
