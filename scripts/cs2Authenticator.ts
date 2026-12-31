/**
 * Reads the Steam identity secret out of an authenticator file (steamguard-cli, Steam Desktop Authenticator) or out of
 * pasted text. It runs in the browser on purpose: the file also holds the code generator's secret and the recovery
 * code, which nobody but its owner needs, so only the two values below ever leave the page.
 */
export interface Cs2AuthenticatorSecret {
  secret: string;
  /** The account the file belongs to; null when only the secret was pasted. */
  steamId: string | null;
}

export type Cs2AuthenticatorReading = Cs2AuthenticatorSecret | { problem: string };

/** 20 bytes in base64; tools differ on the padding and the alphabet. */
const SECRET = /^[A-Za-z0-9+/_-]{27}=?$/;

/** A JSON string field, read as text: Steam ids are larger than a JavaScript number can hold exactly. */
function field(text: string, name: string): string | null {
  const match = new RegExp(`"${name}"\\s*:\\s*("(?:[^"\\\\]|\\\\.)*")`).exec(text);
  if (!match) return null;
  try { return JSON.parse(match[1]); } catch { return null; }
}

export function readAuthenticator(text: string): Cs2AuthenticatorReading {
  const clean = text.replace(/^\uFEFF/, '').trim();
  if (!clean) return { problem: 'There is nothing in it.' };
  const bare = clean.replace(/^["']|["'],?$/g, '').trim();
  if (SECRET.test(bare)) return { secret: bare, steamId: null };

  const secret = field(clean, 'identity_secret')?.trim();
  if (secret) {
    if (!SECRET.test(secret)) return { problem: "Its identity_secret isn't readable, so the file may be damaged." };
    return { secret, steamId: /"steam_?id"\s*:\s*"?(7656\d{13})\b/i.exec(clean)?.[1] ?? null };
  }
  if (/"entries"\s*:/.test(clean)) return { problem: 'This is only the list of accounts. Choose the file next to it that ends in .maFile.' };
  if (/"(shared_secret|account_name|identity_secret)"\s*:/.test(clean)) return { problem: 'There is no identity_secret in it.' };
  if (/^[A-Za-z0-9+/=\s]{60,}$/.test(clean)) {
    return { problem: 'This file is encrypted. Run “steamguard decrypt” (or remove the password in Steam Desktop Authenticator), choose it again, and encrypt it again afterwards.' };
  }
  return { problem: "That isn't an identity secret (28 characters, ending in =) or an authenticator file." };
}
