// The people map's arithmetic: what colour and size each person is drawn in, which names fit on screen, the outline
// round a circle, which people a filter keeps, and what a group has in common. Pure functions of the map's data, so
// the page and its tests share them and nothing here touches the DOM.

import type { CommunitiesDto, MapCircleDto, MapHoodDto, MapLikenessDto, MapPointDto, MapTraitKeyDto, PeopleMapDto } from './contracts';

export type MapColour = 'circle' | 'hood' | 'like' | 'close' | 'trend' | 'active' | 'mood' | 'platform' | 'tier' | 'trait';
export type LikePart = 'overall' | 'content' | 'tone' | 'style' | 'rhythm';
export type MapSize = 'messages' | 'recent' | 'close' | 'same';
export type MapLayer = 'names' | 'hoods' | 'outlines' | 'ties' | 'like' | 'trails' | 'bridges';
export type TrailSpan = '1' | '7' | '30';

export const COLOUR_MODES: { value: MapColour; label: string }[] = [
    { value: 'circle', label: 'Circle' },
    { value: 'hood', label: 'Neighbourhood' },
    { value: 'like', label: 'Likeness to someone' },
    { value: 'close', label: 'Closeness to you' },
    { value: 'trend', label: 'Rising or fading' },
    { value: 'active', label: 'Last active' },
    { value: 'mood', label: 'Mood (90 days)' },
    { value: 'platform', label: 'Platform' },
    { value: 'tier', label: 'Tier' },
    { value: 'trait', label: 'A trait' },
];

export const LIKE_PARTS: { value: LikePart; label: string }[] = [
    { value: 'overall', label: 'overall' },
    { value: 'content', label: 'what they write about' },
    { value: 'tone', label: 'how their messages read' },
    { value: 'style', label: 'how they write' },
    { value: 'rhythm', label: 'when they write' },
];

export const SIZE_MODES: { value: MapSize; label: string }[] = [
    { value: 'messages', label: 'Messages this year' },
    { value: 'recent', label: 'Messages, last 30 days' },
    { value: 'close', label: 'Closeness to you' },
    { value: 'same', label: 'All the same' },
];

export const LAYERS: { value: MapLayer; label: string; help: string }[] = [
    { value: 'names', label: 'Names', help: 'The most prominent people in view; more as you zoom in.' },
    { value: 'hoods', label: 'Neighbourhood captions', help: 'What sets each region of the map apart.' },
    { value: 'outlines', label: 'Circle outlines', help: 'A soft outline round the members of each circle.' },
    { value: 'ties', label: 'Who talks to whom', help: 'Each person’s strongest ties, thicker when closer.' },
    { value: 'like', label: 'Look-alike lines', help: 'From whoever you point at or pick to the five people most like them.' },
    { value: 'trails', label: 'Movement', help: 'Where people were before, and a replay of the past nights.' },
    { value: 'bridges', label: 'Bridges', help: 'A ring in the colour of the other circle someone connects to.' },
];

export const DEFAULT_LAYERS = 'names,hoods,like';

export const ACTIVE_WINDOWS: { value: string; label: string }[] = [
    { value: '', label: 'Any time' },
    { value: '7', label: '7 days' },
    { value: '30', label: '30 days' },
    { value: '90', label: '90 days' },
    { value: '365', label: 'a year' },
];

/** Ten hues that stay apart on the near-black map and from one another; red and green are left to meaning. */
export const CATEGORICAL = ['#9f8fff', '#5fd3ff', '#f2b94b', '#ff8fb1', '#7ee0d0', '#ff9b6a', '#c3dc6e', '#d2a8ff', '#6fb1ff', '#e6c98a'];
export const OTHER = '#6b7088';
export const NONE = '#3d4256';
/** People who belong to no group in a category scheme (no circle, platform not known) are drawn as rings of this. */
export const HOLLOW = '#8b91a8';
const SEQUENTIAL = ['#2e3352', '#5146a8', '#9f8fff', '#ddd7ff'];
const DIVERGING = ['#f2b94b', '#8f8470', '#5c6278', '#5f93a8', '#5fd3ff'];
const GOOD_BAD = ['#ff6276', '#a8606c', '#5c6278', '#4f9c7c', '#55d39a'];
const TIERS: Record<string, string> = { tracked: '#55d39a', watch: '#f2b94b', archive: '#6b7088' };

const DAY = 86_400_000;

function hex(c: string): [number, number, number] {
    const n = parseInt(c.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The colour at t (0 to 1) along a ramp of stops. */
export function ramp(stops: string[], t: number): string {
    const x = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0)) * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(x));
    const f = x - i;
    const a = hex(stops[i]!), b = hex(stops[i + 1]!);
    const mix = a.map((v, k) => Math.round(v + (b[k]! - v) * f));
    return `rgb(${mix[0]}, ${mix[1]}, ${mix[2]})`;
}

export interface LegendRow { key: string; label: string; colour: string; count: number; hollow?: boolean }

export interface ColourScheme {
    kind: 'category' | 'scale';
    /** What colour means, in words, for the line under the map. */
    title: string;
    colourOf: (i: number) => string;
    /** The legend row a person belongs to (category schemes only): what a legend click isolates. */
    keyOf?: (i: number) => string;
    rows: LegendRow[];
    /** Scale schemes: the ramp and what its two ends mean. */
    stops?: string[];
    low?: string;
    high?: string;
    /** Scale schemes: people the measure says nothing about, and why. */
    missing?: { label: string; count: number };
    /** Shown instead of a legend when the scheme needs something first (someone to compare with). */
    hint?: string;
}

/** A circle's name when the server sends none (an older build): its best-connected members, as the server would put it. */
export function circleLabel(names: (string | null | undefined)[], size: number): string {
    const named = [...new Set(names.filter((n): n is string => !!n && !!n.trim()).map(n => n.trim()))].slice(0, 2);
    if (!named.length) return size === 1 ? 'One person' : `${size} people`;
    const rest = Math.max(0, size - named.length);
    if (!rest) return named.join(' and ');
    return `${named.join(', ')} and ${rest} ${rest === 1 ? 'other' : 'others'}`;
}

/** The circles the map knows, named: from the map itself, or from the communities read when the map has none. */
export function mapCircles(map: PeopleMapDto | null | undefined, communities: CommunitiesDto | null | undefined): MapCircleDto[] {
    if (map?.circles) return map.circles;
    const onMap = new Map<string, number>();
    for (const p of map?.points ?? []) if (p.communityId) onMap.set(p.communityId, (onMap.get(p.communityId) ?? 0) + 1);
    return (communities?.communities ?? []).map(c => ({
        communityId: c.communityId, label: c.label ?? circleLabel(c.top.map(t => t.name), c.size), place: c.place ?? null, placeId: c.placeId ?? null,
        size: c.size, onMap: onMap.get(c.communityId) ?? 0,
    }));
}

/** The circles that get a colour of their own (the ten with most people on the map); the rest share one. */
export function circleColours(circles: MapCircleDto[]): Map<string, string> {
    const ranked = [...circles].filter(c => c.onMap > 0).sort((a, b) => b.onMap - a.onMap || b.size - a.size || a.communityId.localeCompare(b.communityId));
    return new Map(ranked.slice(0, CATEGORICAL.length).map((c, i) => [c.communityId, CATEGORICAL[i]!]));
}

export function hoodColours(hoods: MapHoodDto[]): Map<string, string> {
    return new Map(hoods.map((h, i) => [h.hoodId, i < CATEGORICAL.length ? CATEGORICAL[i]! : OTHER]));
}

/** How long ago someone was last seen, in the buckets the map colours by. */
export function activeBucket(lastSeenMs: number | null | undefined, now: number): string {
    if (!lastSeenMs) return 'unknown';
    const days = (now - lastSeenMs) / DAY;
    return days <= 7 ? 'week' : days <= 30 ? 'month' : days <= 90 ? 'quarter' : days <= 365 ? 'year' : 'older';
}
const ACTIVE_ROWS: { key: string; label: string; colour: string }[] = [
    { key: 'week', label: 'This week', colour: '#ddd7ff' },
    { key: 'month', label: 'This month', colour: '#9f8fff' },
    { key: 'quarter', label: 'Within 3 months', colour: '#6a5fc7' },
    { key: 'year', label: 'Within a year', colour: '#433b86' },
    { key: 'older', label: 'Longer ago', colour: '#2e3352' },
    { key: 'unknown', label: 'Not known', colour: HOLLOW },
];

/** Rising or fading: the last 30 days against the 60 before them, as a power of two (+1: twice as busy). */
export function activityTrend(p: MapPointDto): number | null {
    if (p.msgs30 == null || p.msgs90 == null) return null;
    const before = Math.max(0, p.msgs90 - p.msgs30) / 2;
    return Math.log2((p.msgs30 + 1) / (before + 1));
}

/** How far from most people someone is on one trait (0 when within half a standard deviation, which is not sent). */
export function traitZ(p: MapPointDto, traitIndex: number): number {
    const at = p.traitIndex?.indexOf(traitIndex) ?? -1;
    return at < 0 ? 0 : p.traitZ?.[at] ?? 0;
}

export function likenessOf(l: MapLikenessDto | undefined, part: LikePart): number | null {
    return l ? l[part] : null;
}

export function platformKey(p: MapPointDto): string {
    const list = p.platforms ?? [];
    return list.length > 1 ? 'several' : list[0] ?? 'unknown';
}

export interface SchemeContext {
    map: PeopleMapDto;
    circles: MapCircleDto[];
    now: number;
    part: LikePart;
    trait: string;
    /** Likeness to the chosen person, by person; null when nobody is chosen or it has not come yet. */
    likeness: Map<string, MapLikenessDto> | null;
    /** The person everyone is compared with (drawn white). */
    likeRef: string | null;
    likeName: string | null;
    platformLabel: (platform: string) => string;
}

function counted(rows: LegendRow[], keys: string[]): LegendRow[] {
    const n = new Map<string, number>();
    for (const k of keys) n.set(k, (n.get(k) ?? 0) + 1);
    return rows.map(r => ({ ...r, count: n.get(r.key) ?? 0 })).filter(r => r.count > 0);
}

/** What colour each person is drawn in, and the legend that says why. */
export function colourScheme(mode: MapColour, ctx: SchemeContext): ColourScheme {
    const pts = ctx.map.points;
    switch (mode) {
        case 'hood': {
            const hoods = ctx.map.hoods ?? [];
            const colours = hoodColours(hoods);
            const keyOf = (i: number) => pts[i]!.hood ?? 'none';
            const rows: LegendRow[] = [...hoods.map(h => ({ key: h.hoodId, label: h.label, colour: colours.get(h.hoodId)!, count: 0 })),
                { key: 'none', label: 'In no neighbourhood', colour: HOLLOW, count: 0, hollow: true }];
            return { kind: 'category', title: 'Colour is the neighbourhood: a region of the map where people resemble each other', keyOf,
                colourOf: i => colours.get(keyOf(i)) ?? HOLLOW, rows: counted(rows, pts.map((_, i) => keyOf(i))) };
        }
        case 'like': {
            if (!ctx.likeness) return { kind: 'scale', title: 'Colour is how alike someone is to the person you pick', colourOf: () => NONE, rows: [], hint: 'Pick someone on the map to colour everyone by how alike they are to them.' };
            const part = LIKE_PARTS.find(x => x.value === ctx.part)?.label ?? 'overall';
            const values = pts.map(p => likenessOf(ctx.likeness!.get(p.personId), ctx.part));
            const known = values.filter((v): v is number => v != null);
            const lo = Math.min(...known, 0), hi = Math.max(...known, 0.0001);
            return {
                kind: 'scale', title: `Colour is how alike someone is to ${ctx.likeName ?? 'the person picked'}, ${part}`, stops: SEQUENTIAL, low: 'unlike', high: 'alike', rows: [],
                colourOf: i => (pts[i]!.personId === ctx.likeRef ? '#ffffff' : values[i] == null ? NONE : ramp(SEQUENTIAL, (values[i]! - lo) / (hi - lo || 1))),
                missing: { label: 'not compared', count: pts.filter((p, i) => values[i] == null && p.personId !== ctx.likeRef).length },
            };
        }
        case 'close': {
            const values = pts.map(p => p.closeness ?? null);
            const hi = Math.max(0.0001, ...values.filter((v): v is number => v != null));
            return {
                kind: 'scale', title: 'Colour is how close someone is to you: your share of each other’s conversation', stops: SEQUENTIAL, low: 'a little', high: 'close', rows: [],
                colourOf: i => (values[i] == null ? NONE : ramp(SEQUENTIAL, Math.sqrt(values[i]! / hi))),
                missing: { label: 'no tie with you', count: values.filter(v => v == null).length },
            };
        }
        case 'trend': {
            const values = pts.map(activityTrend);
            return {
                kind: 'scale', title: 'Colour is whether someone writes more or less than before: the last 30 days against the 60 before', stops: DIVERGING, low: 'fading', high: 'rising', rows: [],
                colourOf: i => (values[i] == null ? NONE : ramp(DIVERGING, (Math.max(-2, Math.min(2, values[i]!)) + 2) / 4)),
                missing: { label: 'not known', count: values.filter(v => v == null).length },
            };
        }
        case 'mood': {
            const values = pts.map(p => p.mood ?? null);
            return {
                kind: 'scale', title: 'Colour is the mood of someone’s messages over the last 90 days', stops: GOOD_BAD, low: 'negative', high: 'positive', rows: [],
                colourOf: i => (values[i] == null ? NONE : ramp(GOOD_BAD, (Math.max(-0.6, Math.min(0.6, values[i]!)) + 0.6) / 1.2)),
                missing: { label: 'not read', count: values.filter(v => v == null).length },
            };
        }
        case 'trait': {
            const keys = ctx.map.traitKeys ?? [];
            const at = keys.findIndex(k => k.trait === ctx.trait);
            if (at < 0) return { kind: 'scale', title: 'Colour is one trait', colourOf: () => NONE, rows: [], hint: 'Choose a trait to colour by.' };
            const key = keys[at]!;
            return {
                kind: 'scale', title: `Colour is how far from most people someone is on “${key.high}”`, stops: DIVERGING, low: key.low, high: key.high, rows: [],
                colourOf: i => ramp(DIVERGING, (Math.max(-2.5, Math.min(2.5, traitZ(pts[i]!, at))) + 2.5) / 5),
            };
        }
        case 'active': {
            const keyOf = (i: number) => activeBucket(pts[i]!.lastSeenMs, ctx.now);
            const colours = new Map(ACTIVE_ROWS.map(r => [r.key, r.colour]));
            return { kind: 'category', title: 'Colour is when someone was last seen', keyOf, colourOf: i => colours.get(keyOf(i)) ?? NONE,
                rows: counted(ACTIVE_ROWS.map(r => ({ ...r, count: 0, hollow: r.key === 'unknown' })), pts.map((_, i) => keyOf(i))) };
        }
        case 'platform': {
            const keys = pts.map(platformKey);
            const order = [...new Set(keys)].filter(k => k !== 'several' && k !== 'unknown').sort((a, b) => keys.filter(k => k === b).length - keys.filter(k => k === a).length || a.localeCompare(b));
            const colours = new Map<string, string>(order.map((k, i) => [k, i < CATEGORICAL.length ? CATEGORICAL[i]! : OTHER]));
            colours.set('several', '#eceef6');
            colours.set('unknown', HOLLOW);
            const rows: LegendRow[] = [...order.map(k => ({ key: k, label: ctx.platformLabel(k), colour: colours.get(k)!, count: 0 })),
                { key: 'several', label: 'Several platforms', colour: '#eceef6', count: 0 }, { key: 'unknown', label: 'Not known', colour: HOLLOW, count: 0, hollow: true }];
            return { kind: 'category', title: 'Colour is the platform someone writes on', keyOf: i => keys[i]!, colourOf: i => colours.get(keys[i]!) ?? HOLLOW, rows: counted(rows, keys) };
        }
        case 'tier': {
            const keyOf = (i: number) => pts[i]!.tier ?? 'unknown';
            const rows: LegendRow[] = [{ key: 'tracked', label: 'Tracked', colour: TIERS.tracked!, count: 0 }, { key: 'watch', label: 'Watched', colour: TIERS.watch!, count: 0 },
                { key: 'archive', label: 'Archive', colour: TIERS.archive!, count: 0 }, { key: 'unknown', label: 'Not known', colour: HOLLOW, count: 0, hollow: true }];
            return { kind: 'category', title: 'Colour is how closely Omniscience follows someone', keyOf, colourOf: i => TIERS[keyOf(i)] ?? HOLLOW, rows: counted(rows, pts.map((_, i) => keyOf(i))) };
        }
        case 'circle':
        default: {
            const colours = circleColours(ctx.circles);
            const named = new Map(ctx.circles.map(c => [c.communityId, c]));
            const keyOf = (i: number) => {
                const c = pts[i]!.communityId;
                return !c ? 'none' : colours.has(c) ? c : 'other';
            };
            const rows: LegendRow[] = [...[...colours.keys()].map(id => ({ key: id, label: named.get(id)?.label ?? 'A circle', colour: colours.get(id)!, count: 0 })),
                { key: 'other', label: 'Smaller circles', colour: OTHER, count: 0 }, { key: 'none', label: 'In no circle', colour: HOLLOW, count: 0, hollow: true }];
            return { kind: 'category', title: 'Colour is the circle: the people someone talks with most', keyOf,
                colourOf: i => { const k = keyOf(i); return k === 'none' ? HOLLOW : k === 'other' ? OTHER : colours.get(k)!; }, rows: counted(rows, pts.map((_, i) => keyOf(i))) };
        }
    }
}

/** Each person's dot radius in pixels at the map's fitted zoom. */
export function radii(points: MapPointDto[], mode: MapSize): number[] {
    const value = (p: MapPointDto): number => (mode === 'recent' ? p.msgs30 ?? 0 : mode === 'close' ? p.closeness ?? 0 : mode === 'same' ? 1 : p.messages);
    const max = Math.max(1e-9, ...points.map(value));
    return points.map(p => (mode === 'same' ? 4.5 : 2.6 + 8.4 * Math.sqrt(Math.max(0, value(p)) / max)));
}

export function sizeTitle(mode: MapSize, points: MapPointDto[]): string {
    const max = (f: (p: MapPointDto) => number) => Math.max(0, ...points.map(f));
    switch (mode) {
        case 'recent': return `Size is messages in the last 30 days (most: ${max(p => p.msgs30 ?? 0).toLocaleString()})`;
        case 'close': return 'Size is how close someone is to you';
        case 'same': return 'Everyone is drawn the same size';
        default: return `Size is messages in the last year (most: ${max(p => p.messages).toLocaleString()})`;
    }
}

// ── filters ──────────────────────────────────────────────────────────────────

export interface MapFilter { circles: string[]; places: string[]; platforms: string[]; tiers: string[]; min: number; activeDays: number }

export function filterActive(f: MapFilter): number {
    return [f.circles.length, f.places.length, f.platforms.length, f.tiers.length, f.min > 0 ? 1 : 0, f.activeDays > 0 ? 1 : 0].filter(Boolean).length;
}

/** Whether a person passes the filters (each one that is set must hold). */
export function passes(p: MapPointDto, f: MapFilter, placeIds: string[], now: number): boolean {
    if (f.circles.length && !f.circles.includes(p.communityId ?? 'none')) return false;
    if (f.places.length && !(p.places ?? []).some(i => f.places.includes(placeIds[i] ?? ''))) return false;
    if (f.platforms.length && !(p.platforms ?? []).some(x => f.platforms.includes(x))) return false;
    if (f.tiers.length && !f.tiers.includes(p.tier ?? '')) return false;
    if (f.min > 0 && p.messages < f.min) return false;
    if (f.activeDays > 0 && (!p.lastSeenMs || now - p.lastSeenMs > f.activeDays * DAY)) return false;
    return true;
}

// ── names on the map ─────────────────────────────────────────────────────────

export interface LabelCandidate { i: number; x: number; y: number; r: number; text: string; strong: boolean }
export interface PlacedLabel { i: number; x: number; y: number; text: string; anchor: 'start' | 'end' | 'middle'; strong: boolean }

/**
 * Names that fit: candidates in priority order (the selected and pointed-at first, then the busiest), each tried to
 * the right, left, above and below its dot, kept where it overlaps no name already placed and stays inside the frame.
 */
export function placeLabels(cands: LabelCandidate[], width: number, height: number, measure: (text: string, strong: boolean) => number, budget: number,
    obstacles: [number, number, number, number][] = []): PlacedLabel[] {
    const placed: PlacedLabel[] = [];
    const boxes: [number, number, number, number][] = [];
    const cell = 80;
    const grid = new Map<string, number[]>();
    const keys = (b: [number, number, number, number]) => {
        const out: string[] = [];
        for (let gx = Math.floor(b[0] / cell); gx <= Math.floor(b[2] / cell); gx++)
            for (let gy = Math.floor(b[1] / cell); gy <= Math.floor(b[3] / cell); gy++) out.push(`${gx}:${gy}`);
        return out;
    };
    // What is already on the frame (its buttons, the small map) takes room no name may cover.
    for (const o of obstacles) {
        const at = boxes.push(o) - 1;
        for (const k of keys(o)) (grid.get(k) ?? grid.set(k, []).get(k)!).push(at);
    }
    const free = (b: [number, number, number, number]) => {
        if (b[0] < 2 || b[1] < 2 || b[2] > width - 2 || b[3] > height - 2) return false;
        for (const k of keys(b))
            for (const j of grid.get(k) ?? []) {
                const o = boxes[j]!;
                if (b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) return false;
            }
        return true;
    };
    for (const c of cands) {
        if (placed.length >= budget && !c.strong) break;
        const w = measure(c.text, c.strong), h = 13, gap = c.r + 4;
        const tries: { box: [number, number, number, number]; x: number; y: number; anchor: PlacedLabel['anchor'] }[] = [
            { box: [c.x + gap, c.y - h / 2, c.x + gap + w, c.y + h / 2], x: c.x + gap, y: c.y + 4, anchor: 'start' },
            { box: [c.x - gap - w, c.y - h / 2, c.x - gap, c.y + h / 2], x: c.x - gap, y: c.y + 4, anchor: 'end' },
            { box: [c.x - w / 2, c.y - gap - h, c.x + w / 2, c.y - gap], x: c.x, y: c.y - gap - 3, anchor: 'middle' },
            { box: [c.x - w / 2, c.y + gap, c.x + w / 2, c.y + gap + h], x: c.x, y: c.y + gap + 10, anchor: 'middle' },
        ];
        const fit = tries.find(t => free(t.box));
        if (!fit) continue;
        const at = boxes.push(fit.box) - 1;
        for (const k of keys(fit.box)) (grid.get(k) ?? grid.set(k, []).get(k)!).push(at);
        placed.push({ i: c.i, x: fit.x, y: fit.y, text: c.text, anchor: fit.anchor, strong: c.strong });
    }
    return placed;
}

// ── outlines ─────────────────────────────────────────────────────────────────

/** The convex hull of some points (Andrew's monotone chain), as a closed path; one point or two make a dot or a line. */
export function hullPath(pts: [number, number][]): string {
    if (!pts.length) return '';
    const s = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower: [number, number][] = [];
    for (const p of s) {
        while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
        lower.push(p);
    }
    const upper: [number, number][] = [];
    for (let i = s.length - 1; i >= 0; i--) {
        const p = s[i]!;
        while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
        upper.push(p);
    }
    const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
    const ring = hull.length ? hull : [s[0]!];
    return `M${ring.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('L')}Z`;
}

// ── groups ───────────────────────────────────────────────────────────────────

/** What a group leans to together: the traits whose average across them is furthest from most people's. */
export function sharedTraits(points: MapPointDto[], keys: MapTraitKeyDto[], limit = 5): { text: string; z: number }[] {
    if (!points.length || !keys.length) return [];
    const sum = new Array<number>(keys.length).fill(0);
    for (const p of points) (p.traitIndex ?? []).forEach((t, k) => { sum[t] = (sum[t] ?? 0) + (p.traitZ?.[k] ?? 0); });
    return sum.map((s, t) => ({ t, z: s / points.length })).filter(x => Math.abs(x.z) >= 0.5).sort((a, b) => Math.abs(b.z) - Math.abs(a.z)).slice(0, limit)
        .map(x => ({ text: x.z >= 0 ? keys[x.t]!.high : keys[x.t]!.low, z: x.z }));
}

/** The traits that set one person apart most, strongest first. */
export function topTraits(p: MapPointDto, keys: MapTraitKeyDto[], limit = 3, atLeast = 1): { text: string; z: number }[] {
    return (p.traitIndex ?? []).map((t, k) => ({ t, z: p.traitZ?.[k] ?? 0 })).filter(x => Math.abs(x.z) >= atLeast && keys[x.t])
        .sort((a, b) => Math.abs(b.z) - Math.abs(a.z)).slice(0, limit).map(x => ({ text: x.z >= 0 ? keys[x.t]!.high : keys[x.t]!.low, z: x.z }));
}

/** How far someone moved, as a share of the map's width (`width` in map units; a served map is two across). */
export function movedShare(from: [number, number] | null | undefined, to: [number, number], width = 2): number | null {
    return from ? Math.hypot(to[0] - from[0], to[1] - from[1]) / Math.max(width, 1e-9) : null;
}

/** A night of the map (yyyy-MM-dd) as a short date: "29 Jun". */
export function nightLabel(day: string | null | undefined): string {
    if (!day) return '';
    const d = new Date(`${day}T12:00:00Z`);
    return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** Folds case and accents, for finding people by name. */
export function fold(text: string): string {
    return text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
}
