#!/usr/bin/env node
// The API for your own data:   npm run api
// DATA_FILE says where the SQLite file lives (data/sdp.sqlite by default),
// PORT where to listen (8787).
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname } from 'node:path';
import { createApi } from './api.ts';

const file = process.env.DATA_FILE ?? 'data/sdp.sqlite';
const port = Number(process.env.PORT ?? 8787);
mkdirSync(dirname(file), { recursive: true });
const api = createApi(file);
createServer((req, res) => void api.handle(req, res)).listen(port, () =>
  console.log(`API listening on :${port}, data in ${file}`),
);
