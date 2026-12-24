import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';

/**
 * Whether a live screen is worth its stream: somebody can see it. The server reads and compresses a screen several
 * times a second for as long as one is open, so a stream rests a few seconds after its tab is hidden or its picture
 * has left the window (a quick look elsewhere does not stop it), and wakes the moment it is seen again.
 */
export function useDmxScreenAwake(near: Ref<boolean>, restAfter = 5_000) {
  const awake = ref(!import.meta.client || !document.hidden);
  let rest: ReturnType<typeof setTimeout> | undefined;
  function look() {
    if (near.value && !document.hidden) { clearTimeout(rest); rest = undefined; awake.value = true; }
    else if (awake.value) rest ??= setTimeout(() => { rest = undefined; awake.value = false; }, restAfter);
  }
  watch(near, look);
  onMounted(() => { document.addEventListener('visibilitychange', look); look(); });
  onBeforeUnmount(() => { clearTimeout(rest); document.removeEventListener('visibilitychange', look); });
  return awake;
}
