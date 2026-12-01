import { computed, onBeforeUnmount, reactive, ref } from 'vue';

/** A rectangle of the map, in the map's own units. */
export interface MapBox { x0: number; y0: number; x1: number; y1: number }

/** A rectangle of the screen, in pixels from the frame's top-left corner. */
export interface ScreenBox { x0: number; y0: number; x1: number; y1: number }

export interface MapGestures {
    /** Whether a drag from here draws a selection box instead of moving the map (select mode, or shift held). */
    boxes: (event: PointerEvent) => boolean;
    hover: (x: number, y: number) => void;
    leave: () => void;
    click: (x: number, y: number, event: PointerEvent) => void;
    box: (box: ScreenBox, done: boolean, event: PointerEvent) => void;
}

/**
 * Pan and zoom for a flat map drawn in a frame of `size` pixels. The view is the map point at the frame's centre
 * (`cx`, `cy`) and the pixels per map unit (`k`); `toScreen` and `toMap` convert between the two. The wheel zooms
 * about the pointer, a drag pans (or draws a box, when the page says so), two fingers pinch, a double click zooms in,
 * and a short drag still counts as a click. `flyTo` and `fitTo` move smoothly unless reduced motion is asked for.
 */
export function useOmniMapView() {
    const size = reactive({ w: 600, h: 400 });
    const view = reactive({ cx: 0, cy: 0, k: 1 });
    const fitK = ref(1);
    const home = reactive({ cx: 0, cy: 0 });
    let frame = 0;

    const relK = computed(() => view.k / fitK.value);
    const minK = () => fitK.value * 0.5;
    const maxK = () => fitK.value * 60;

    function toScreen(x: number, y: number): [number, number] {
        return [(x - view.cx) * view.k + size.w / 2, (y - view.cy) * view.k + size.h / 2];
    }
    function toMap(sx: number, sy: number): [number, number] {
        return [(sx - size.w / 2) / view.k + view.cx, (sy - size.h / 2) / view.k + view.cy];
    }
    /** The part of the map in view. */
    const visible = computed<MapBox>(() => {
        const [x0, y0] = toMap(0, 0), [x1, y1] = toMap(size.w, size.h);
        return { x0, y0, x1, y1 };
    });

    function stop() {
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
    }

    function reduced(): boolean {
        return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    }

    /** Moves to (cx, cy, k), smoothly over a third of a second. */
    function animate(cx: number, cy: number, k: number) {
        stop();
        k = Math.min(maxK(), Math.max(minK(), k));
        if (reduced() || typeof requestAnimationFrame === 'undefined') {
            Object.assign(view, { cx, cy, k });
            return;
        }
        const from = { ...view }, start = performance.now(), span = 340;
        const step = (now: number) => {
            const t = Math.min(1, (now - start) / span), e = 1 - Math.pow(1 - t, 3);
            // Zoom moves on a log scale, so a big change in zoom feels as even as a small one.
            view.k = Math.exp(Math.log(from.k) + (Math.log(k) - Math.log(from.k)) * e);
            view.cx = from.cx + (cx - from.cx) * e;
            view.cy = from.cy + (cy - from.cy) * e;
            frame = t < 1 ? requestAnimationFrame(step) : 0;
        };
        frame = requestAnimationFrame(step);
    }

    /** The zoom at which a box fills the frame, with a margin. */
    function kFor(box: MapBox, margin = 0.08): number {
        const w = Math.max(box.x1 - box.x0, 1e-6), h = Math.max(box.y1 - box.y0, 1e-6);
        return Math.min(size.w / (w * (1 + 2 * margin)), size.h / (h * (1 + 2 * margin)));
    }

    /** Takes the whole map's box: what "fit" goes back to and what zoom is measured against. */
    function setHome(box: MapBox) {
        fitK.value = kFor(box);
        home.cx = (box.x0 + box.x1) / 2;
        home.cy = (box.y0 + box.y1) / 2;
    }

    function fit(smooth = true) {
        if (smooth) animate(home.cx, home.cy, fitK.value);
        else {
            stop();
            Object.assign(view, { cx: home.cx, cy: home.cy, k: fitK.value });
        }
    }

    /** Frames a set of map points (a circle's members, a neighbourhood, a selection), never closer than a set zoom. */
    function fitTo(box: MapBox, maxRel = 6) {
        animate((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, Math.min(kFor(box, 0.2), fitK.value * maxRel));
    }

    function flyTo(x: number, y: number, rel?: number) {
        animate(x, y, rel == null ? Math.max(view.k, fitK.value * 2) : fitK.value * rel);
    }

    function zoomAt(factor: number, sx = size.w / 2, sy = size.h / 2) {
        stop();
        const [mx, my] = toMap(sx, sy);
        const k = Math.min(maxK(), Math.max(minK(), view.k * factor));
        view.k = k;
        view.cx = mx - (sx - size.w / 2) / k;
        view.cy = my - (sy - size.h / 2) / k;
    }

    function panBy(dx: number, dy: number) {
        stop();
        view.cx -= dx / view.k;
        view.cy -= dy / view.k;
    }

    // ── gestures ───────────────────────────────────────────────────────────

    let detach: (() => void) | null = null;

    function attach(el: HTMLElement, on: MapGestures) {
        detach?.();
        const down = new Map<number, { x: number; y: number }>();
        let mode: 'pan' | 'box' | 'pinch' | null = null;
        let start = { x: 0, y: 0 };
        let moved = false;
        let pinch = { d: 0, x: 0, y: 0 };

        const local = (e: PointerEvent | WheelEvent | MouseEvent) => {
            const r = el.getBoundingClientRect();
            return { x: e.clientX - r.left, y: e.clientY - r.top };
        };
        const spread = () => {
            const [a, b] = [...down.values()];
            return { d: Math.hypot(a!.x - b!.x, a!.y - b!.y), x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
        };
        const boxOf = (a: { x: number; y: number }, b: { x: number; y: number }): ScreenBox =>
            ({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) });

        const onDown = (e: PointerEvent) => {
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            if ((e.target as Element | null)?.closest?.('[data-map-ui]')) return;
            const p = local(e);
            down.set(e.pointerId, p);
            el.setPointerCapture?.(e.pointerId);
            stop();
            if (down.size === 2) {
                mode = 'pinch';
                pinch = spread();
                moved = true;
                return;
            }
            mode = on.boxes(e) ? 'box' : 'pan';
            start = p;
            moved = false;
        };
        const onMove = (e: PointerEvent) => {
            const p = local(e);
            if (!down.has(e.pointerId)) {
                if (e.pointerType === 'mouse') on.hover(p.x, p.y);
                return;
            }
            const last = down.get(e.pointerId)!;
            down.set(e.pointerId, p);
            if (mode === 'pinch' && down.size === 2) {
                const now = spread();
                if (pinch.d > 0) zoomAt(now.d / pinch.d, now.x, now.y);
                panBy(now.x - pinch.x, now.y - pinch.y);
                pinch = now;
                return;
            }
            if (!moved && Math.hypot(p.x - start.x, p.y - start.y) > 4) moved = true;
            if (!moved) return;
            if (mode === 'pan') panBy(p.x - last.x, p.y - last.y);
            else if (mode === 'box') on.box(boxOf(start, p), false, e);
        };
        const onUp = (e: PointerEvent) => {
            if (!down.has(e.pointerId)) return;
            const p = local(e);
            down.delete(e.pointerId);
            el.releasePointerCapture?.(e.pointerId);
            if (mode === 'pinch') {
                if (down.size === 0) mode = null;
                return;
            }
            if (!moved) on.click(p.x, p.y, e);
            else if (mode === 'box') on.box(boxOf(start, p), true, e);
            mode = null;
        };
        const onCancel = (e: PointerEvent) => {
            down.delete(e.pointerId);
            if (mode === 'box') on.box({ x0: 0, y0: 0, x1: 0, y1: 0 }, true, e);
            mode = null;
        };
        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            const p = local(e);
            const lines = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
            zoomAt(Math.exp(-e.deltaY * lines * 0.0016), p.x, p.y);
        };
        const onDouble = (e: MouseEvent) => {
            if ((e.target as Element | null)?.closest?.('[data-map-ui]')) return;
            const p = local(e);
            const [mx, my] = toMap(p.x, p.y);
            const k = Math.min(maxK(), view.k * 2.2);
            animate(mx - (p.x - size.w / 2) / k, my - (p.y - size.h / 2) / k, k);
        };
        const onLeave = () => { if (!down.size) on.leave(); };

        el.addEventListener('pointerdown', onDown);
        el.addEventListener('pointermove', onMove);
        el.addEventListener('pointerup', onUp);
        el.addEventListener('pointercancel', onCancel);
        el.addEventListener('pointerleave', onLeave);
        el.addEventListener('wheel', onWheel, { passive: false });
        el.addEventListener('dblclick', onDouble);
        detach = () => {
            el.removeEventListener('pointerdown', onDown);
            el.removeEventListener('pointermove', onMove);
            el.removeEventListener('pointerup', onUp);
            el.removeEventListener('pointercancel', onCancel);
            el.removeEventListener('pointerleave', onLeave);
            el.removeEventListener('wheel', onWheel);
            el.removeEventListener('dblclick', onDouble);
        };
    }

    onBeforeUnmount(() => {
        stop();
        detach?.();
    });

    return { size, view, fitK, relK, visible, toScreen, toMap, setHome, fit, fitTo, flyTo, zoomAt, panBy, attach, kFor };
}
