import { expect, test } from '@playwright/test';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fetchWithoutRedirect, kliveApiUrl } from '../../server/utils/kliveApiForward';

test('the forwarding route builds KliveAPI addresses only', () => {
  expect(kliveApiUrl('/omnitrader/firm?a=1&b=two%20words')).toBe('https://klive.dev/omnitrader/firm?a=1&b=two%20words');
  expect(kliveApiUrl(undefined)).toBe('https://klive.dev/');
  expect(kliveApiUrl('')).toBe('https://klive.dev/');
  for (const path of ['.example.com/', '@example.com/', ':x@example.com/', ':8443/', 'example.com', 'https://example.com/', ['/a', '/b'], 5, null])
    expect(kliveApiUrl(path), String(path)).toBeNull();
  // Odd, but still a path on KliveAPI.
  for (const path of ['//example.com/', '/\\example.com/', '/\t/example.com/', '/@example.com/'])
    expect(new URL(kliveApiUrl(path)!).host, JSON.stringify(path)).toBe('klive.dev');
});

test('the forwarding route refuses a path that names another server', async ({ request }) => {
  for (const path of ['.localhost:9/x', '@127.0.0.1:9/x']) {
    const response = await request.post('/api/kliveapi', { params: { path }, data: {} });
    expect(response.status(), path).toBe(400);
  }
});

test('a redirect is not followed, and any other answer is passed on', async () => {
  const listen = async (handler: RequestListener) => {
    const server = createServer(handler);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
  };
  let reached = 0;
  const other = await listen((_, res) => { reached++; res.end('{}'); });
  const api = await listen((req, res) => {
    if (req.url === '/away') res.writeHead(302, { location: `${other.url}/x` }).end();
    else res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
  });
  try {
    expect(await fetchWithoutRedirect(`${api.url}/away`, { method: 'POST', body: '{}' })).toBeNull();
    expect(reached).toBe(0);
    expect(await (await fetchWithoutRedirect(`${api.url}/here`, { method: 'POST', body: '{}' }))!.json()).toEqual({ ok: true });
  } finally {
    api.server.close();
    other.server.close();
  }
});
