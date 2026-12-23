import { computed, nextTick, onScopeDispose, shallowRef, type ShallowRef } from 'vue';
import { NavigationFailureType, isNavigationFailure, type LocationQueryRaw, type Router } from 'vue-router';

type Changes = Record<string, string | null | undefined>;

interface LinkState {
  /** What the address is on its way to. */
  pending: ShallowRef<{ path: string; query: Record<string, any> } | null>;
  /** The page being opened, or the one that is open. Unknown until the first navigation seen here. */
  heading: string | null;
}

/** Per router: the server has one for every request. */
const states = new WeakMap<Router, LinkState>();

function stateOf(router: Router): LinkState {
  const known = states.get(router);
  if (known) return known;
  const state: LinkState = { pending: shallowRef(null), heading: null };
  states.set(router, state);
  const arrived = () => { state.heading = router.currentRoute.value.path; };
  router.beforeEach(to => { state.heading = to.path; });
  // A navigation that a newer one replaced says nothing: the newer one has set `heading` already.
  router.afterEach((_to, _from, failure) => { if (!isNavigationFailure(failure, NavigationFailureType.cancelled)) arrived(); });
  router.onError(arrived);
  return state;
}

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
  const state = stateOf(router);
  const { pending } = state;
  let gone = false;
  onScopeDispose(() => { gone = true; });

  const query = computed<Record<string, any>>(() => (pending.value?.path === route.path ? pending.value.query : route.query));

  /**
   * Changes parts of the query without a history entry; an empty value takes the key out. Does
   * nothing once the page has been left or another one is being opened, so an answer that comes late
   * does not bring the person back.
   */
  function patch(changes: Changes) {
    if (gone || (state.heading !== null && state.heading !== route.path)) return;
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
