import { expect, test } from '@playwright/test';
import common from 'highlight.js/lib/common';
import { renderMarkdown } from '../../scripts/agentMarkdown';
import { openKliveAgent } from './fixtures/kliveagent-api';

/*
 * Chat Markdown. Guessing the language of one unlabelled block costs about 18 ms, and a chat is drawn again
 * on every update: a text or a block is coloured once. Rare languages come from the full library, on demand.
 */

const fence = (code: string, lang = '') => `\`\`\`${lang}\n${code}\n\`\`\``;

/** How often the language of a block was guessed while `run` ran. */
function countGuesses(run: () => void) {
  const { highlightAuto } = common;
  let guessed = 0;
  common.highlightAuto = ((...args: Parameters<typeof highlightAuto>) => { guessed++; return highlightAuto.apply(common, args); }) as typeof highlightAuto;
  try {
    run();
  } finally { common.highlightAuto = highlightAuto; }
  return guessed;
}

test('a message drawn a hundred times is coloured once, and gives the same HTML', () => {
  const text = `Look:\n\n${fence('const total = items.reduce((a, b) => a + b, 0);')}`;
  let first = '';
  const guessed = countGuesses(() => {
    first = renderMarkdown(text);
    for (let i = 0; i < 100; i++) expect(renderMarkdown(text)).toBe(first);
  });
  expect(guessed).toBe(1);
  expect(first).toContain('hljs-keyword');
});

test('an answer being written colours its finished blocks once and pushes no finished message out', () => {
  const kept = `Finished\n\n${fence('SELECT name FROM people WHERE id = 7;')}`;
  const keptHtml = renderMarkdown(kept);
  const block = fence('let answer = 42;\nconsole.log(answer);');
  const guessed = countGuesses(() => {
    for (let i = 0; i < 1_000; i++) renderMarkdown(`${block}\n\n${'word '.repeat(i)}`, true);
    expect(renderMarkdown(kept)).toBe(keptHtml);
  });
  expect(guessed).toBe(1);
});

test('a language label still being written is not looked up', () => {
  const { getLanguage } = common;
  const asked: string[] = [];
  common.getLanguage = name => { asked.push(name); return getLanguage.call(common, name); };
  try {
    for (const text of ['```j', '```javasc', '```javascript', '```javascript\n']) {
      expect(renderMarkdown(text, true)).toContain('<pre><code class="language-');
    }
    expect(asked).toEqual([]);
    expect(renderMarkdown('```javascript\nconst a', true)).toContain('hljs-keyword');
    expect(asked).toContain('javascript');
  } finally { common.getLanguage = getLanguage; }
});

test('text is still escaped and links still made', () => {
  expect(renderMarkdown('<b>x</b> https://example.com')).toContain('&lt;b&gt;x&lt;/b&gt; <a href="https://example.com">');
  expect(renderMarkdown(fence('<script>alert(1)</script>', 'nosuchlanguage'))).not.toContain('<script>');
  expect(renderMarkdown('')).toBe('');
});

const answer = (content: string) => ({
  conversationId: 'conv_mine_recent', sourceChannel: 'API', lastUpdated: new Date().toISOString(), recentRuns: [],
  messages: [
    { messageId: 'm1', requestId: 'r1', role: 'User', senderName: 'Website', content: 'Show me', timestamp: new Date().toISOString(), deliveryStatus: 'completed' },
    { messageId: 'm2', requestId: 'r1', role: 'KliveAgent', content, timestamp: new Date().toISOString(), deliveryStatus: 'completed', scriptResults: [] },
  ],
});

for (const { name, code, language, full } of [
  { name: 'a common language needs only the common library', code: 'const a = 1;', language: 'javascript', full: false },
  { name: 'a rare language is coloured once the full library has come', code: 'defmodule Shop do\n  def open, do: :ok\nend', language: 'elixir', full: true },
]) {
  test(name, async ({ page }) => {
    const libraries: string[] = [];
    page.on('request', request => { if (/highlight[._]+js\.js/.test(request.url())) libraries.push(request.url()); });
    await openKliveAgent(page);
    await page.route('https://klive.dev/kliveagent/conversations/get?**', route => route.fulfill({
      headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(answer(fence(code, language))),
    }));
    await page.goto('/kliveagent?conversation=conv_mine_recent', { waitUntil: 'domcontentloaded' });
    const block = page.locator(`.kax-md code.language-${language}`);
    await expect(block).toHaveText(code, { timeout: 30_000 });
    await expect(block.locator('.hljs-keyword').first()).toBeVisible();
    expect(libraries.length > 0).toBe(full);
  });
}
