import { kliveApiUrl } from '../utils/kliveApiUrl';

/** Forwards a request to KliveAPI, and only there. */
export default defineEventHandler(async (event) => {
  const url = kliveApiUrl(getQuery(event).path);
  if (!url) throw createError({ statusCode: 400, statusMessage: 'path must be a KliveAPI path, such as /omnitrader/firm' });
  const body = await readBody(event);
  const auth = getHeader(event, 'Authorization');

  const response = await fetch(url, {
    method: event.method,
    headers: { 'Authorization': auth || '', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual', // a redirect could lead away from KliveAPI again
  });
  if (response.status >= 300 && response.status < 400) throw createError({ statusCode: 502, statusMessage: 'KliveAPI answered with a redirect' });
  return response.json();
});
