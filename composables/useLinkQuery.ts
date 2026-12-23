import { computed, nextTick, shallowRef, type ShallowRef } from 'vue';
import type { LocationQueryRaw, Router } from 'vue-router';

type Changes = Record<string, string | null | undefined>;

/** What the address is on its way to, per router (the server has one for every request). */
const asked = new WeakMap<Router, ShallowRef<{ path: string; query: Record<string, any> } | null>>();

/**
 * The view a page keeps in its link. `route.query` only changes once the navigation has gone
 * through, so a second change made before that was built on the old query and undid the first (From
 * and To filled in quickly, or an action that sets a filter and then opens a tab). Here a change
 * counts at once: `query` already has it, and the next `patch`, from any part of the page, adds to it.
 */
export function useLinkQuery() {
  // Nuxt's own useRoute: the route of this page, also while another one is being opened.
  const route = useRoute();
  const router = useRouter();
  let pending = asked.get(router)!;
  if (!pending) asked.set(router, pending = shallowRef(null));

  const query = computed<Record<string, any>>(() => (pending.value?.path === route.path ? pending.value.query : route.query));

  /** Changes parts of the query without a history entry; an empty value takes the key out. */
  function patch(changes: Changes) {
    const next: Record<string, any> = { ...query.value };
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === undefined || value === '') delete next[key];
      else next[key] = value;
    }
    const mine = pending.value = { path: route.path, query: next };
    const settled = async () => {
      // The route the page sees follows one render behind the router.
      await nextTick();
      if (pending.value === mine) pending.value = null;
    };
    // With the path: while the router is still moving here, a query alone would land on the page before.
    void router.replace({ path: route.path, query: next as LocationQueryRaw }).then(settled, settled);
  }

  return { query, patch };
}
