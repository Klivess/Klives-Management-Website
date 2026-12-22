import { expect, test } from '@playwright/test';
import { openDashboard } from './fixtures/dashboard-api';

test.describe.configure({ timeout: 120_000 });

test('a refused attachment is named with the reason, and the other files still upload', async ({ page }) => {
  await openDashboard(page, 'Klives');
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'Authorization, Content-Type, X-Klive-Client, X-Klive-Page' };
  const uploads: string[] = [];
  await page.route('https://klive.dev/stratum/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers, body: '' });
    if (url.pathname === '/stratum/attachments/upload') {
      const name = url.searchParams.get('fileName')!;
      uploads.push(name);
      if (name === 'huge.step') return route.fulfill({ status: 413, headers, contentType: 'application/json', body: JSON.stringify({ error: 'Request body too large.', maxBodyBytes: 104_857_600 }) });
      if (name === 'extra.pdf') return route.fulfill({ status: 413, headers, contentType: 'text/plain', body: 'Stratum storage quota reached (5119 MB on disk of 5120 MB).' });
      return route.fulfill({ status: 200, headers, contentType: 'application/json', body: '{}' });
    }
    if (url.pathname === '/stratum/projects/get') {
      return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify({ projectID: 'p1', name: 'Bracket', description: '', revisions: [], artifacts: [], attachments: [], runs: [] }) });
    }
    return route.fulfill({ status: 200, headers, contentType: 'application/json', body: '[]' });
  });
  await page.goto('/stratum/p1');
  const picker = page.locator('.upload-row input[type="file"]');
  await picker.waitFor({ state: 'attached', timeout: 45_000 });
  await picker.setInputFiles(['huge.step', 'extra.pdf', 'fine.png'].map(name => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from('x') })));
  const box = page.locator('.swal2-popup');
  await expect(box).toContainText('2 files were not attached');
  await expect(box).toContainText('huge.step: This file is over the 100 MB limit.');
  await expect(box).toContainText('extra.pdf: Stratum storage quota reached');
  expect(uploads).toEqual(['huge.step', 'extra.pdf', 'fine.png']);
});
