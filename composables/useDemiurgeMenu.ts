import { shallowRef } from 'vue';
import { useDmxToasts } from '~/composables/useDemiurgeConsole';
import { dmxHoldPicture, dmxReleasePicture } from '~/composables/useDemiurgeStory';

/** One line of a right-click menu. `to` is a page, `run` an action; `gap` draws a divider above it. */
export interface DmxMenuItem { label: string; icon: string; to?: string; run?: () => unknown; disabled?: boolean; tone?: 'stop' | 'go'; gap?: boolean }
export interface DmxMenu { title: string; items: DmxMenuItem[]; x: number; y: number; target: HTMLElement | null; /** Where the target stood when it opened. */ top: number; left: number }

// Only ever set by a click in the browser. components/Demiurge/Menu.vue, mounted by the shell, draws it.
const menu = shallowRef<DmxMenu | null>(null);

/** The right-click menu of every Demiurge page. */
export function useDmxMenu() {
  const { toast } = useDmxToasts();

  function closeMenu() {
    menu.value?.target?.removeAttribute('data-menu');
    menu.value = null;
  }
  /** Opens a menu in place of the browser's. Text fields and Shift + right-click keep the browser's own. */
  function openMenu(e: MouseEvent, title: string, items: DmxMenuItem[]) {
    if (e.shiftKey || !items.length || (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    e.preventDefault();
    e.stopPropagation();
    closeMenu();
    const target = e.currentTarget as HTMLElement | null, box = target?.getBoundingClientRect();
    const keyboard = !e.clientX && !e.clientY && !!box;
    target?.setAttribute('data-menu', '');
    menu.value = { title, items, target, top: box?.top ?? 0, left: box?.left ?? 0, x: keyboard ? box!.left + box!.width / 2 : e.clientX, y: keyboard ? box!.top + box!.height / 2 : e.clientY };
  }
  /** The menu of the empty space on a page. Links and buttons there keep the browser's own menu. */
  function openPageMenu(e: MouseEvent, title: string, items: DmxMenuItem[]) {
    if (!(e.target as HTMLElement | null)?.closest?.('a, button')) openMenu(e, title, items);
  }

  async function copyText(text: string) {
    try { await navigator.clipboard.writeText(text); toast('Copied.', 'work'); }
    catch { toast('The browser did not allow copying.', 'fault', 6000); }
  }
  /** Save and copy, for a picture a Steward made. */
  function pictureItems(path: string, name: string): DmxMenuItem[] {
    async function withPicture(use: (url: string) => Promise<void> | void) {
      const held = dmxHoldPicture(path);
      try {
        const url = held.value ?? await held.url;
        if (!url) { toast('The picture is no longer on the server.', 'fault', 6000); return; }
        await use(url);
      } catch { toast('The browser did not allow that.', 'fault', 6000); }
      finally { dmxReleasePicture(held); }
    }
    return [
      { label: 'Save picture', icon: 'download', gap: true, run: () => withPicture(async url => {
        const type = (await loadBlob(url)).type.split('/')[1]?.replace('jpeg', 'jpg').replace('svg+xml', 'svg') || 'png';
        const a = document.createElement('a');
        a.href = url; a.download = `${name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'picture'}.${type}`;
        a.click();
      }) },
      { label: 'Copy picture', icon: 'copy', run: () => withPicture(async url => {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': asPng(url) })]);
        toast('Picture copied.', 'work');
      }) },
    ];
  }
  return { menu, openMenu, openPageMenu, closeMenu, copyText, pictureItems };
}

const loadBlob = async (url: string) => (await fetch(url)).blob();
/** Browsers only put PNG on the clipboard, so any other picture is redrawn as one. */
async function asPng(url: string): Promise<Blob> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
  canvas.getContext('2d')!.drawImage(img, 0, 0);
  return new Promise((done, fail) => canvas.toBlob(b => (b ? done(b) : fail(new Error('no picture'))), 'image/png'));
}
