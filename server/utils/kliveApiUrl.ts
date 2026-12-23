const KLIVE_API = 'https://klive.dev';

/**
 * Where a forwarded request goes: `path` on KliveAPI, or null when it is not a path there. Joined
 * straight onto the host, ".example.com/" would name the server klive.dev.example.com instead.
 */
export function kliveApiUrl(path: unknown): string | null {
  if (path === undefined || path === '') return `${KLIVE_API}/`;
  if (typeof path !== 'string' || !path.startsWith('/')) return null;
  try {
    const url = new URL(KLIVE_API + path);
    return url.origin === KLIVE_API ? url.href : null;
  } catch {
    return null;
  }
}
