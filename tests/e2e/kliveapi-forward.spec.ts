import { expect, test } from '@playwright/test';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { kliveApiUrl } from '../../server/utils/kliveApiUrl';

test('the forwarding route builds KliveAPI addresses only', () => {
  expect(kliveApiUrl('/omnitrader/firm?a=1&b=two%20words')).toBe('https://klive.dev/omnitrader/firm?a=1&b=two%20words');
  expect(kliveApiUrl(undefined)).toBe('https://klive.dev/');
  expect(kliveApiUrl('')).toBe('https://klive.dev/');
  for (const path of ['@example.com/', ':x@example.com/', '.example.com/', ':8443/', 'example.com', 'https://example.com/', ['/a', '/b'], 5, null])
    expect(kliveApiUrl(path), String(path)).toBeNull();
  // Odd, but still a path on KliveAPI.
  for (const path of ['//example.com/', '/\\example.com/', '/\t/example.com/', '/@example.com/'])
    expect(new URL(kliveApiUrl(path)!).host, JSON.stringify(path)).toBe('klive.dev');
});

test('the forwarding route refuses a path that names another server, and does not contact it', async ({ request }) => {
  let reached = 0;
  const other = createServer(socket => { reached++; socket.on('error', () => {}); socket.destroy(); });
  await new Promise<void>(resolve => other.listen(0, '127.0.0.1', resolve));
  const { port } = other.address() as AddressInfo;
  try {
    for (const path of [`.localhost:${port}/x`, `@127.0.0.1:${port}/x`]) {
      const response = await request.post('/api/kliveapi', { params: { path }, data: {} });
      expect(response.status()).toBe(400);
    }
    expect(reached).toBe(0);
  } finally {
    other.close();
  }
});
