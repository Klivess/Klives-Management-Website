/**
 * Where links to the first Omniscience land now. Bookmarks, Discord messages and old notifications still
 * point at its console (`/omniscience?view=person&id=…`), at the pages before that (`/omniscience-person?personId=…`)
 * and at the address these pages had while they stood beside it (`/omniscience-v3/…`).
 */
export interface OmniLinkTarget { path: string; query: Record<string, string> }

type Query = Record<string, unknown>;

const BASE = '/omniscience';
const text = (query: Query, name: string) => String((Array.isArray(query[name]) ? (query[name] as unknown[])[0] : query[name]) ?? '');
const at = (path: string, query: Record<string, string> = {}): OmniLinkTarget => ({ path: BASE + path, query: Object.fromEntries(Object.entries(query).filter(([, value]) => value)) });

/** The dossier's tabs, old and older, and the tab that holds the same thing now. */
const PERSON_TABS: Record<string, string> = { knowledge: 'knowledge', activity: 'timeline', timeline: 'timeline' };

function person(id: string, tab: string): OmniLinkTarget {
    if (!id) return at('/people');
    const key = tab.toLowerCase();
    if (key === 'replica') return at(`/replicas/${encodeURIComponent(id)}`);
    return at(`/people/${encodeURIComponent(id)}`, { tab: PERSON_TABS[key] ?? '' });
}

function consoleView(query: Query): OmniLinkTarget {
    switch (text(query, 'view')) {
        case 'people': return at('/people', { q: text(query, 'q') });
        case 'person': return person(text(query, 'id'), text(query, 'tab'));
        case 'ask': return at('/ask', { q: text(query, 'q'), person: text(query, 'person') });
        case 'review': {
            const tab = text(query, 'tab');
            return tab === 'mentions' ? at('/signals') : tab === 'watch' ? at('/signals', { tab: 'watches' }) : at('/review');
        }
        case 'talk': return text(query, 'c') ? at('/communities', { scopeKind: 'conversation', scopeId: text(query, 'c') }) : at('/communities');
        case 'engine': return at('/engine');
        default: return at('');
    }
}

function explorer(query: Query): OmniLinkTarget {
    const id = text(query, 'personId');
    switch (text(query, 'tab')) {
        case 'Health': return at('/health');
        case 'Compare': return at('/people');
        case 'Network': return id ? person(id, '') : at('/communities', { tab: 'map' });
        case 'Timeline': return person(id, 'timeline');
        default: return at('/explore');
    }
}

/** The page an old link means, or null when the link is not an old one. */
export function omniLegacyLink(path: string, query: Query): OmniLinkTarget | null {
    const clean = path.replace(/\/+$/, '');
    if (clean === '/omniscience-v3' || clean.startsWith('/omniscience-v3/'))
        return { path: BASE + clean.slice('/omniscience-v3'.length), query: query as Record<string, string> };
    switch (clean) {
        case BASE: return text(query, 'view') ? consoleView(query) : null;
        case '/omniscience-person': return person(text(query, 'personId'), text(query, 'tab'));
        case '/omniscience-review': return at('/review');
        case '/omniscience-search': return at('/ask', { q: text(query, 'q') });
        case '/omniscience-explore': return explorer(query);
        default: return null;
    }
}
