/**
 * Nuxt 3.21 keeps what a page put in <head> (its title, a class on <html>) and the scroll to the top
 * until the leaving page's animation has ended, by a promise that only that animation settles. It never
 * does when nothing is leaving (the first page redirects) or when the layout's animation puts another
 * promise in its place, so the old title stayed on every later page. Fixed in Nuxt 4 (nuxt#36395 and
 * #36535), not in 3.x: here all open promises are settled together, when an animation ends or, once the
 * new page is in, when nothing is leaving any more. Can go when the site moves to Nuxt 4.
 */
export default defineNuxtPlugin((nuxtApp) => {
  const app = nuxtApp as unknown as Record<string, any>;
  const open = new Set<() => void>();
  const leaving = () => document.querySelector('.page-leave-active, .layout-leave-active') !== null;
  const finishAll = () => {
    const finishing = [...open];
    open.clear();
    finishing.forEach(finish => finish());
  };

  // Nuxt sets, calls and deletes this on the app itself. With an accessor on the app's prototype
  // no promise is replaced unseen, and the delete, which finds nothing on the app, changes nothing.
  Object.setPrototypeOf(app, Object.create(Object.getPrototypeOf(app), {
    '~transitionFinish': {
      get: () => finishAll,
      set: (finish: () => void) => { open.add(finish); },
    },
  }));

  nuxtApp.hook('page:finish', () => {
    const settle = (triesLeft: number) => {
      if (triesLeft > 0 && leaving()) { setTimeout(settle, 50, triesLeft - 1); return; }
      delete app['~transitionPromise'];
      finishAll();
    };
    settle(40); // two seconds at most: the animations take a fraction of one
  });
});
