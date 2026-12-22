#!/usr/bin/env node
// The API for your own data:   npm run api
// DATA_FILE says where the SQLite file lives (data/sdp.sqlite by default),
// PORT where to listen (8787), and OWNER_EMAIL whose account takes the data
// kept before there were accounts. With CF_ACCESS_TEAM_DOMAIN and
// CF_ACCESS_AUD, every request must carry Cloudflare Access's signed token.
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname } from 'node:path';
import { cloudflareAccess } from './access.ts';
import { createApi } from './api.ts';

const file = process.env.DATA_FILE ?? 'data/sdp.sqlite';
const port = Number(process.env.PORT ?? 8787);
mkdirSync(dirname(file), { recursive: true });
const teamDomain = process.env.CF_ACCESS_TEAM_DOMAIN;
const audience = process.env.CF_ACCESS_AUD;
if (!teamDomain !== !audience) {
  // Half set up would look protected and not be: refuse to start.
  console.error(
    'Set both CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD, or neither.',
  );
  process.exit(1);
}
const access =
  teamDomain && audience
    ? cloudflareAccess({ teamDomain, audience })
    : undefined;
const api = createApi(file, { ownerEmail: process.env.OWNER_EMAIL, access });
const server = createServer((req, res) => void api.handle(req, res));
// A slow or stalled request is dropped rather than held open.
server.headersTimeout = 10_000;
server.requestTimeout = 30_000;
server.listen(port, () =>
  console.log(
    `API listening on :${port}, data in ${file}${access ? ', Cloudflare Access tokens checked' : ''}`,
  ),
);
// `docker compose stop` sends SIGTERM: finish what's in flight, then close
// the database rather than be killed mid-write ten seconds later.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    server.close(() => {
      api.close();
      process.exit(0);
    });
    server.closeIdleConnections();
  });
}
