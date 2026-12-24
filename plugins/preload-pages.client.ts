import { frecencyMap, HOME_PAGES, VISITS_KEY, type VisitRecord } from '~/scripts/home';
import { isNavigationFailure, NavigationFailureType } from 'vue-router';
import { resolvePageAccess, satisfiesRule, type AccessRule } from '~/scripts/pageAccess';

const LOOK_AGAIN_MS = 3_000;
/** One at a time took so long that an early click found its page not there yet; all at once hold up the click. */
const AT_ONCE = 3;

/**
 * Has the code of the pages ready before they are opened, without being in the way: a few pages at a time, while
 * the browser is idle, and none while a page is being opened. First the pages this browser opens most, then
 * those linked from the page on screen (a section's own tabs), then the rest. After that it looks every few
 * seconds for links that came later, with a list that was slow to answer. Only pages the profile may open, by
 * the rules of the guard and the nav; nothing on the sign-in page or where the visitor saves data.
 */
export default defineNuxtPlugin((nuxtApp) => {
  const router = useRouter();
  const current = useCurrentProfile();
  const done = new Set<string>();
  /** Addresses already looked at, loaded or refused: looking again costs next to nothing. */
  const seen = new Set<string>();
  let ready = false;
  let opening = false;
  let loading = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const savesData = () => {
    const connection = (navigator as any).connection;
    return !!connection && (connection.saveData === true || /2g/.test(connection.effectiveType ?? ''));
  };

  function mostVisited(): string[] {
    try {
      const records = JSON.parse(localStorage.getItem(VISITS_KEY) || '[]') as VisitRecord[];
      return [...frecencyMap(records, Date.now())].sort((a, b) => b[1] - a[1]).map(([path]) => path);
    } catch { return []; }
  }

  function nextPage(): string | null {
    if (!current.profile.value) return null;
    const linked = Array.from(document.querySelectorAll('a[href^="/"]:not([href^="//"])'), link => link.getAttribute('href')!);
    for (const path of [...mostVisited(), ...linked, ...HOME_PAGES.map(page => page.path)]) {
      if (seen.has(path)) continue;
      seen.add(path);
      const route = router.resolve(path);
      const page = route.matched[route.matched.length - 1]?.path;
      if (!page || done.has(page)) continue;
      if (!satisfiesRule(resolvePageAccess(route.path, (route.meta.access as AccessRule | undefined) ?? null).rule, current.can, true)) continue;
      done.add(page);
      return route.path;
    }
    return null;
  }

  function step() {
    if (opening || savesData()) return;
    while (loading < AT_ONCE) {
      const path = nextPage();
      if (!path) {
        if (!loading && current.profile.value) schedule(LOOK_AGAIN_MS);
        return;
      }
      void load(path);
    }
  }

  async function load(path: string) {
    loading++;
    try {
      await nuxtApp.runWithContext(() => preloadRouteComponents(path, router));
    } catch { /* opening the page tries again, and says so if it fails */ } finally {
      loading--;
    }
    schedule(0);
  }

  function schedule(delay: number) {
    clearTimeout(timer);
    if (!ready || opening) return;
    timer = setTimeout(() => {
      if (window.requestIdleCallback) window.requestIdleCallback(() => step());
      else step();
    }, delay);
  }

  /**
   * Stylesheets that did not arrive. The page's script did, and Vite does not ask for a stylesheet twice, so such a
   * page used to open without its styles until the tab was reloaded.
   */
  const lostStyles = new Map<string, HTMLLinkElement>();
  window.addEventListener('error', event => {
    const link = event.target;
    if (link instanceof HTMLLinkElement && link.rel === 'stylesheet' && link.href.startsWith(location.origin)) lostStyles.set(link.href, link);
  }, true);
  router.beforeResolve(async () => {
    if (!lostStyles.size) return;
    const lost = [...lostStyles];
    lostStyles.clear(); // one that fails again comes back through the listener
    await Promise.race([
      Promise.all(lost.map(([href, before]) => new Promise<void>(resolve => {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = href;
        link.onload = link.onerror = () => resolve();
        before.remove();
        document.head.appendChild(link);
      }))),
      new Promise(resolve => setTimeout(resolve, 3_000)),
    ]);
  });

  router.beforeEach(() => { opening = true; clearTimeout(timer); });
  router.afterEach((_to, _from, failure) => {
    // Overtaken by another click: that one is still being opened.
    if (isNavigationFailure(failure, NavigationFailureType.cancelled)) return;
    opening = false;
    schedule(300);
  });
  router.onError(() => { opening = false; schedule(300); });

  onNuxtReady(() => { ready = true; schedule(300); });
  // Signed in, or access changed: there may be more to load.
  watch(current.profile, () => { seen.clear(); schedule(300); });
});
