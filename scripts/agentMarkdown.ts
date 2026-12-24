// Shared markdown + syntax-highlighting helpers for the KliveAgent UI.
// Extracted so the page and its child components (AgentMessage, ScriptResultCard)
// render chat prose and scripts identically without duplicating the setup.
import MarkdownIt from 'markdown-it';
import { shallowRef } from 'vue';
import common from 'highlight.js/lib/common';

/** Text to HTML, the longest unused dropped first when there are too many or they take too much memory. */
class Kept {
  private map = new Map<string, string>();
  private chars = 0;
  constructor(private maxEntries: number, private maxChars: number) {}

  get(key: string): string | undefined {
    const html = this.map.get(key);
    if (html !== undefined) { this.map.delete(key); this.map.set(key, html); }
    return html;
  }

  set(key: string, html: string) {
    if (this.map.has(key) || key.length + html.length > this.maxChars) return;
    this.map.set(key, html);
    this.chars += key.length + html.length;
    for (const [oldKey, oldHtml] of this.map) {
      if (this.map.size <= this.maxEntries && this.chars <= this.maxChars) break;
      this.map.delete(oldKey);
      this.chars -= oldKey.length + oldHtml.length;
    }
  }
}

// Colouring is what costs: guessing the language of 20 lines takes about 18 ms, and a chat is drawn again
// on every update. The HTML follows from the text alone, so nothing here can be out of date.
const colouredBlocks = new Kept(300, 4_000_000);
const finishedTexts = new Kept(300, 4_000_000);
// Blocks of an answer still being written: many are half a block, so they do not push the others out.
const draftBlocks = new Kept(30, 1_000_000);

// The 36 common languages come with the page. The other 156 are fetched when a block names one of them;
// guessing keeps to the common ones, so a block looks the same before and after.
const COMMON_LANGUAGES = common.listLanguages();
let hljs = common;
let loadingAll = false;
/** All languages are here, or cannot be had. Every render reads it, so what waited is drawn again. */
const allLanguages = shallowRef(false);

function loadAllLanguages() {
  if (loadingAll) return;
  loadingAll = true;
  import('highlight.js')
    .then(module => { hljs = module.default; }, () => { /* an unknown language is guessed, as before */ })
    .finally(() => { allLanguages.value = true; });
}

// About the render under way (markdown-it renders in one go).
let writing = false;
let waiting = false;

function colour(code: string, lang: string): string {
  if (!code) return ''; // also a block whose first line is still being written: "```javasc" names no language yet
  const known = !!lang && !!hljs.getLanguage(lang);
  if (lang && !known && !allLanguages.value) {
    waiting = true;
    loadAllLanguages();
    return ''; // shown plain until then
  }
  const key = `${known ? lang : ''}\n${code}`;
  let html = colouredBlocks.get(key) ?? draftBlocks.get(key);
  if (html === undefined) {
    html = known
      ? hljs.highlight(code, { language: lang, ignoreIllegals: true }).value
      : hljs.highlightAuto(code, COMMON_LANGUAGES).value;
  }
  (writing ? draftBlocks : colouredBlocks).set(key, html);
  return html;
}

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
  highlight(str: string, lang: string) {
    try {
      return colour(str, lang);
    } catch {
      return '';
    }
  },
});

/**
 * Render chat message markdown to HTML (used with v-html). Call it while rendering or in a computed: a block
 * in a rare language is coloured once that language has arrived. `stillWriting` keeps the many states of an
 * answer being written from pushing finished messages out.
 */
export function renderMarkdown(text?: string, stillWriting = false): string {
  if (!text) return '';
  void allLanguages.value;
  if (!stillWriting) {
    const kept = finishedTexts.get(text);
    if (kept !== undefined) return kept;
  }
  writing = stillWriting;
  waiting = false;
  const html = md.render(text);
  if (!stillWriting && !waiting) finishedTexts.set(text, html);
  return html;
}

// KliveAgent's scripts are JavaScript since 22 Nov 2026; conversations from before then hold C#. These
// are the C# shapes that JavaScript never has, the same ones the server's "this looks like C#" hint checks.
const LOOKS_LIKE_CSHARP = /\bforeach\s*\(|\$"|\bnew\s+(List|Dictionary|HashSet)<|\b(string|int|bool|double|long|decimal|object)\s+[A-Za-z_]\w*\s*[=;]|\((Action|Func)<|\busing\s+(var|System)\b|\bawait\s+Aw\(\(|\(Task<|\bvar\s+\w+\s*=\s*Dyn\(|\bDyn\(/;

// KliveAgent v2 (29 Nov 2026) records each tool call on the run as one line ("call_route GET /path {…}"), not code.
const V2_TOOL_CALL = /^(find|describe|call_route|service_op|inspect|read_result|shell|computer|web|memory|agent_tool) /;

/** What a step the agent ran is: a tool call (v2), or a script in the language it was written in (C# before
 * 22 Nov 2026 and again in v2, JavaScript between). */
export function scriptLanguage(code?: string): 'javascript' | 'csharp' | 'call' {
  if (code && V2_TOOL_CALL.test(code)) return 'call';
  return code && LOOKS_LIKE_CSHARP.test(code) ? 'csharp' : 'javascript';
}

// Highlight a raw script body for the script-result cards, in the language it was written in.
export function highlightScript(code?: string): string {
  if (!code) return '';
  const language = scriptLanguage(code);
  if (language === 'call') return md.utils.escapeHtml(code);
  try {
    return hljs.highlight(code, { language, ignoreIllegals: true }).value;
  } catch {
    return md.utils.escapeHtml(code);
  }
}

export async function copyToClipboard(text?: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text ?? '');
  } catch {
    /* clipboard unavailable — ignore */
  }
}
