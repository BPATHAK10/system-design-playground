// Covers server/access.ts.
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, type JsonWebKey } from 'node:crypto';
import { test } from 'node:test';
import { cloudflareAccess } from '../server/access.ts';

const TEAM = 'myteam.cloudflareaccess.com';
const AUD = 'app-audience-tag';
const NOW = Date.UTC(2026, 11, 22, 12) / 1000;

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const { privateKey: otherKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1' } as JsonWebKey;

const part = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

/** A token like the ones Access sends, changed by `overrides`. */
function token({
  header = {},
  claims = {},
  key = privateKey,
}: {
  header?: Record<string, unknown>;
  claims?: Record<string, unknown>;
  key?: typeof privateKey;
} = {}): string {
  const head = part({ alg: 'RS256', kid: 'k1', ...header });
  const body = part({
    aud: [AUD],
    iss: `https://${TEAM}`,
    email: 'Ada@Example.com',
    iat: NOW - 60,
    nbf: NOW - 60,
    exp: NOW + 3600,
    ...claims,
  });
  const signature = sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key);
  return `${head}.${body}.${signature.toString('base64url')}`;
}

const access = (fetchKeys = async () => [jwk]) =>
  cloudflareAccess({
    teamDomain: TEAM,
    audience: AUD,
    fetchKeys,
    now: () => NOW * 1000,
  });

test('a token Access signed for this application names who signed in', async () => {
  assert.equal(await access().verify(token()), 'ada@example.com');
});

test('a token for another application, issuer or time is refused', async () => {
  const check = access();
  assert.equal(await check.verify(token({ claims: { aud: ['other'] } })), null);
  assert.equal(
    await check.verify(token({ claims: { iss: 'https://evil.example' } })),
    null,
  );
  assert.equal(
    await check.verify(token({ claims: { exp: NOW - 3600 } })),
    null,
  );
  assert.equal(
    await check.verify(token({ claims: { nbf: NOW + 3600 } })),
    null,
  );
});

test('a forged signature, a made-up algorithm or garbage is refused', async () => {
  const check = access();
  assert.equal(await check.verify(token({ key: otherKey })), null);
  assert.equal(await check.verify(token({ header: { alg: 'none' } })), null);
  assert.equal(await check.verify(token({ header: { alg: 'HS256' } })), null);
  assert.equal(await check.verify(token({ header: { kid: 'unknown' } })), null);
  assert.equal(await check.verify('not.a.token'), null);
  assert.equal(await check.verify(''), null);
  // The claims changed after signing.
  const [head, , signature] = token().split('.');
  const altered = part({
    aud: [AUD],
    iss: `https://${TEAM}`,
    email: 'me@x.com',
    exp: NOW + 60,
  });
  assert.equal(await check.verify(`${head}.${altered}.${signature}`), null);
});

test('keys are fetched once, and a fetch that fails keeps the known ones', async () => {
  let fetches = 0;
  let failing = false;
  let clock = NOW * 1000;
  const check = cloudflareAccess({
    teamDomain: TEAM,
    audience: AUD,
    now: () => clock,
    fetchKeys: async () => {
      fetches++;
      if (failing) throw new Error('offline');
      return [jwk];
    },
  });
  const lasting = token({ claims: { exp: NOW + 86_400 } });
  await check.verify(lasting);
  await check.verify(lasting);
  assert.equal(fetches, 1);
  // Two hours on, the keys are asked for again; Cloudflare is unreachable.
  clock += 2 * 3_600_000;
  failing = true;
  assert.equal(await check.verify(lasting), 'ada@example.com');
  assert.equal(fetches, 2);
});

test('tokens arriving together share one fetch, and a failure waits before asking again', async () => {
  let fetches = 0;
  let failing = true;
  const check = cloudflareAccess({
    teamDomain: TEAM,
    audience: AUD,
    now: () => NOW * 1000,
    fetchKeys: async () => {
      fetches++;
      if (failing) throw new Error('offline');
      return [jwk];
    },
  });
  const results = await Promise.all(
    Array.from({ length: 20 }, () => check.verify(token())),
  );
  assert.deepEqual(new Set(results), new Set([null]));
  assert.equal(fetches, 1);
  // Within the minute after a failure, Cloudflare isn't asked again.
  failing = false;
  assert.equal(await check.verify(token()), null);
  assert.equal(fetches, 1);
});
