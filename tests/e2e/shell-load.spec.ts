import { expect, test } from '@playwright/test';
import { openDashboard } from './fixtures/dashboard-api';

/* What the site loads around a page: its font. */

test('the font comes from the site, every subset of it, and Google is not asked', async ({ page }) => {
  const google: string[] = [];
  await page.route(/fonts\.(googleapis|gstatic)\.com/, route => { google.push(route.request().url()); return route.abort(); });
  await openDashboard(page, 'Klives');
  // One character of each subset: latin, latin-ext, vietnamese, cyrillic, cyrillic-ext, greek, greek-ext, math, symbols.
  const loaded = await page.evaluate(async () => {
    const found: number[] = [];
    for (const character of ['a', 'ł', 'ạ', 'Я', 'Ѡ', 'Ω', 'ἀ', '∑', '⌘']) {
      const faces = await document.fonts.load('500 16px Roboto', character);
      found.push(faces.filter(face => face.status === 'loaded').length);
    }
    return { found, faces: [...document.fonts].filter(face => /Roboto/.test(face.family)).length };
  });
  expect(loaded.found.every(count => count > 0), JSON.stringify(loaded.found)).toBe(true);
  expect(loaded.faces).toBe(9);
  expect(google).toEqual([]);
});
