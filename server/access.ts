import {
  createPublicKey,
  verify,
  type JsonWebKey,
  type KeyObject,
} from 'node:crypto';
import { normalEmail } from './auth.ts';

/**
 * Checks the token Cloudflare Access puts on every request it lets through
 * (the Cf-Access-Jwt-Assertion header): signed by your team's keys, for
 * this application, and not expired. With it, a request that didn't come
 * through Access is refused even if it reaches the server some other way,
 * and the email it names can't be made up.
 */
export interface AccessOptions {
  /** Your team's domain, like myteam.cloudflareaccess.com. */
  teamDomain: string;
  /** The application's Audience (AUD) tag. */
  audience: string;
  /** Your team's public keys; fetched from Cloudflare unless given. */
  fetchKeys?: () => Promise<JsonWebKey[]>;
  now?: () => number;
}

export interface AccessCheck {
  /** The email the token was issued to, or null if it isn't valid. */
  verify(token: string): Promise<string | null>;
}

// Cloudflare rotates its keys every few weeks: an hour's cache is plenty,
// and an unknown key asks again at most once a minute.
const KEYS_FOR_MS = 60 * 60_000;
const ASK_AGAIN_AFTER_MS = 60_000;
// Clocks differ a little between Cloudflare and this server.
const SKEW_SECONDS = 60;

export function cloudflareAccess({
  teamDomain,
  audience,
  fetchKeys = () => keysFromCloudflare(teamDomain),
  now = Date.now,
}: AccessOptions): AccessCheck {
  let keys = new Map<string, KeyObject>();
  let fetchedAt = -Infinity;
  // When Cloudflare was last asked, answered or not, so a failure or a
  // flood of unknown keys never turns into a request each.
  let askedAt = -Infinity;
  let asking: Promise<void> | null = null;

  /** Fetches the keys; requests arriving meanwhile share the one fetch. */
  function refresh(): Promise<void> {
    asking ??= (async () => {
      askedAt = now();
      try {
        const fresh = new Map<string, KeyObject>();
        for (const jwk of await fetchKeys()) {
          if (typeof jwk.kid === 'string' && jwk.kty === 'RSA') {
            fresh.set(jwk.kid, createPublicKey({ key: jwk, format: 'jwk' }));
          }
        }
        keys = fresh;
        fetchedAt = now();
      } catch (error) {
        // Cloudflare unreachable: the keys already known keep working.
        console.error('Could not fetch the Cloudflare Access keys:', error);
      } finally {
        asking = null;
      }
    })();
    return asking;
  }

  async function keyFor(kid: string): Promise<KeyObject | null> {
    const mayAsk = now() - askedAt > ASK_AGAIN_AFTER_MS;
    const known = keys.get(kid);
    if (known) {
      // Old keys renewed in the background: nobody waits for Cloudflare.
      if (now() - fetchedAt > KEYS_FOR_MS && mayAsk) void refresh();
      return known;
    }
    if (mayAsk || asking) await refresh();
    return keys.get(kid) ?? null;
  }

  return {
    async verify(token: string): Promise<string | null> {
      const [head, body, signature, ...extra] = token.split('.');
      if (!head || !body || !signature || extra.length > 0) return null;
      let header: { alg?: unknown; kid?: unknown };
      let claims: Record<string, unknown>;
      try {
        header = JSON.parse(Buffer.from(head, 'base64url').toString('utf8'));
        claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
      } catch {
        return null;
      }
      // Only Cloudflare's algorithm: never "none", never one chosen by the token.
      if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;
      const key = await keyFor(header.kid);
      if (!key) return null;
      const signed = verify(
        'RSA-SHA256',
        Buffer.from(`${head}.${body}`),
        key,
        Buffer.from(signature, 'base64url'),
      );
      if (!signed) return null;
      const seconds = now() / 1000;
      const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
      if (!audiences.includes(audience)) return null;
      if (claims.iss !== `https://${teamDomain}`) return null;
      if (
        typeof claims.exp !== 'number' ||
        claims.exp < seconds - SKEW_SECONDS
      ) {
        return null;
      }
      if (
        typeof claims.nbf === 'number' &&
        claims.nbf > seconds + SKEW_SECONDS
      ) {
        return null;
      }
      return typeof claims.email === 'string' && claims.email
        ? normalEmail(claims.email)
        : null;
    },
  };
}

async function keysFromCloudflare(teamDomain: string): Promise<JsonWebKey[]> {
  const response = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Cloudflare answered ${response.status}`);
  const { keys } = (await response.json()) as { keys?: JsonWebKey[] };
  if (!Array.isArray(keys)) throw new Error('No keys in the answer');
  return keys;
}
