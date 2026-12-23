# <img src="public/logo.svg" alt="" height="28" /> System Design Playground

[![Checks](https://github.com/JoaoGeraldes/system-design-playground/actions/workflows/check.yml/badge.svg)](https://github.com/JoaoGeraldes/system-design-playground/actions/workflows/check.yml)

Build a system design on a board, send up to 10 million daily users through
it, and see which part breaks first and how to fix it.

**Live:** <https://joaogeraldes.github.io/system-design-playground/>

![A design with a load balancer, four servers, a cache and two shards, all coping with 1 million daily users](src/landing/after.webp)

## Quick start

Needs Node 22.18 or newer.

```sh
npm install
npm run dev       # http://localhost:5173: landing page; the board is at /app/
npm run check     # types, formatting and tests: run before pushing
```

`npm run build` makes the site in `dist/`; `npm run preview` serves it.

Or, with only Docker installed:

```sh
docker compose -f compose.dev.yaml up    # the same dev server, with hot reload
```

It answers this computer only. To try it from a phone on the same Wi-Fi,
start it with `DEV_BIND=0.0.0.0 docker compose -f compose.dev.yaml up` (or
`npm run dev -- --host`) and open `http://<this computer's IP>:5173/app/` (on
a Mac: `ipconfig getifaddr en0`). Anyone on that Wi-Fi can then use the dev
server and read your personal readings (never the database, backups or
`.env`), so only do it on a network you trust and stop it when you're done.

### The Library: questions and readings

**Library** (under _In a nutshell_) lists interview questions and readings by
source. A reading opens full page, with **← Library** to go back. A question
opens on its own board, saved as you go: empty the first time, when Undo
brings in the board you had to start from. It reveals
its answer one step at a time, only when asked. **Full screen** and **Side by
side** switch how a question sits beside the board, and the choice is kept.
Each has **My notes**, kept with your data.

Once a question's last step is revealed, **Put the answer on the board** builds
the design its answer key describes (`src/simulation/answerBoard.ts`): the
parts and paths it quotes, a copy where it asks for redundancy, and the
traffic it states, with copies added until that traffic holds on the worst
day. A part the key doesn't connect is wired the way the lesson boards wire
its kind, and the drawer names those parts. An empty board fills by itself;
otherwise your board is one Undo away and kept as A in Score → Compare.

Filters narrow the list by kind, status, source, topic (the source's own
groups) and level (the world of the Map it belongs to). Each row can be
marked done (the same mark the Map uses) or hidden, and **Look-alike titles**
lists titles that say the same thing in other words, to tidy up duplicates.

`npm run fetch-sources [primer bytebytego karan sd101]` saves them:

| Source                                                  | Where                     | Why                                     |
| ------------------------------------------------------- | ------------------------- | --------------------------------------- |
| System Design Primer: 8 worked questions                | `public/readings/`        | CC BY 4.0: committed, with credit       |
| ByteByteGo _System Design Interview_: the free chapters | `public/private-content/` | All rights reserved: personal copy      |
| karanpratapsingh/system-design: 5 interviews, a guide   | `public/private-content/` | CC BY-NC-ND 4.0: adapted, so not shared |
| ByteByteGoHq/system-design-101: about 400 short guides  | `public/private-content/` | CC BY-NC-ND 4.0: adapted, so not shared |

Git and Docker images ignore `public/private-content/`: it must never be
published. System Design School and NeetCode are linked, never copied (their
terms forbid it): their questions open on their sites or in a frame, from
`src/content/questionLinks.json`.

**Answer keys.** A question's key sits beside it (`pastebin.key.json` next to
`pastebin.json`): rules **Check your design** tests the board and your answers
against (`src/simulation/answerKey.ts`). A rule asks for a component, a path
of components, no single point of failure, a number of users held, a number
worked out, or a choice, and quotes the sentence it comes from.
`npm run draft-keys` drafts keys from the text (components by their words,
numbers from the estimates, services it can't place); a person reviews each
draft before writing the key, and `tests/answerKeys.test.ts` checks every
quote is word for word in its reading. Keys from personal copies stay with
them. Linked questions use the keys of readings that answer the same question
(`keys` in `questionLinks.json`), and anyone can add rules of their own.

## I want to…

| I want to…                                    | Do this                                                                                                         |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Add or change a component                     | Edit `src/content/components/<category>/<id>.json`; list new ones in `index.ts` there                           |
| Add a board                                   | Build it in the app, press **Copy board as JSON**, save it in `src/content/templates/`, link it on `index.html` |
| Change which connections get a warning        | Edit `src/content/connectionRules.json`                                                                         |
| Change what Terraform is made for a component | Edit `src/content/terraform/aws.json` or `railway.json` (add a new platform the same way)                       |
| Change what Fix suggests                      | Edit `src/content/fixes.json`                                                                                   |
| Change the _In a nutshell_ page               | Edit `src/content/nutshell.json`                                                                                |
| Change how busy things get                    | `capacity` in a component's JSON, or the rules in `src/simulation/load.ts`                                      |
| Change a price                                | Edit `src/content/costs.json` (and its `read` date)                                                             |
| Change the worlds of the Map                  | Edit `src/content/worlds.json`: levels are lesson boards or Library readings, bosses have answer keys           |
| Change the landing page                       | `index.html` and `src/landing/`                                                                                 |
| Change the help page                          | Edit `src/content/help.json`                                                                                    |
| Run it on a server                            | `make setup`, then `make deploy` (see _Running it on your home server_)                                         |

## Where things live

| Path              | What                                      |
| ----------------- | ----------------------------------------- |
| `index.html`      | Landing page (styles in `src/landing/`)   |
| `app/index.html`  | The playground; `src/main.ts` wires it up |
| `src/content/`    | Everything editable without code          |
| `src/model/`      | The design: components, cables, undo      |
| `src/simulation/` | How busy things get, and what to try      |
| `src/board/`      | The canvas: drawing, camera, snapping     |
| `src/ui/`         | Panels, menus and drawers                 |
| `src/app/`        | The app's parts, wired up by `main.ts`    |
| `server/`         | The API for accounts and data             |
| `deploy/`         | nginx and the Makefile's longer jobs      |
| `tests/`          | One test file per source file             |

Imports run one way: content and model ← simulation ← board and UI ← app.
Board and UI never import each other. `src/app/` puts them together, one
file per part of the app (boards, pages, questions, exams, the drawer,
pointer and keyboard input…); what several parts share is in
`src/app/state.ts`. An app file only declares things and sets up its own
listeners as it loads; `main.ts` starts everything, in order.

## On the board

Search the palette by name, example or another word for a part (_redis_
finds Cache, _kafka_ Stream, _push_ the Notification Service); Enter adds
the first match. **Select** (or Shift-drag on empty board) draws a box around
several components, and Shift- or Cmd-click adds or removes one: Delete
removes them all and dragging one moves them all, each as one Undo. A
component's drawer lists the Library readings that name it or its examples.

**My designs** (in the sidebar) saves the board under a name, and Start from
lists your designs above the lessons; ⌘/Ctrl+S saves too. A design you open
saves itself as you work, and so does each question's board, kept apart from
any exam on it, so you can leave and come back. The blank board comes back
after a reload. Saved boards sync like the rest of your data (`design:…` and
`board:…` items). **F**, or ⤢ beside the board, fits the whole design on
screen. Drag the sidebar's edge to resize it; a double-click resets it.

**On an iPad**, the sidebar slides in from ☰ and the drawer stays on the
right, so the board keeps most of the screen; zoom buttons sit at the side.
With an **Apple Pencil**, the Pencil edits precisely (drag parts, draw
cables, draw a selection box on empty board) and, once it has been used,
fingers only pan, pinch and tap. Touches while the Pencil is down, or just
after, are taken for a resting palm and ignored. A tapped part shows its
ports, and a finger reaches them from further away. Pencil hover (iPad Pro,
M2 and later) works like a mouse. **Sketch** draws freehand over the board
(Pencil pressure sets the line's width) in four colours, with an eraser;
sketches are saved with the board, its export and Undo. Notes and answers
take Scribble, so handwriting turns into text.

Six parts came from what the sources name most: Notification Service,
Service Discovery, Graph Database, Geospatial Index, Data Warehouse and
Batch Processing. Batch jobs run on a schedule over stored data, so the
simulation sends them no live traffic and nobody waits for them.

## Export, import and the command line

The sidebar exports the board as **JSON**, a **PNG** image or **Terraform**
(AWS or Railway), and imports JSON or `.tf` files. **Tidy up** on the board
rearranges components so cables cross less. Terraform output is a starting
point to review, not something to apply untouched; components with no
equivalent are left as comments.

The same code runs from a terminal (Node 22.18 or newer, run from the repo):

```sh
npm run sdp -- check board.json [--worst-day]   # exits 1 if the design doesn't work
npm run sdp -- layout board.json
npm run sdp -- export-terraform board.json --target aws
npm run sdp -- import-terraform ./infra
```

With Docker, `docker build --target cli -t sdp .` makes the command-line tool;
to run the site, see _Running it on your home server_.

## Help

**Help** (in the sidebar, the **?** key, or `app/#help`, linked from the
landing page) has a guide for every part of the app, each with a Try it that
opens what it describes, and answers to common questions; a search narrows
both. The text lives in `src/content/help.json`: change it there when the
app changes.

## The Map: worlds, levels and bosses

**Map** (top of the sidebar) lists five worlds in order
(`src/content/worlds.json`). Each has levels (lesson boards and Library
readings) and bosses: questions with answer keys. **Mark as done** at the end
of a lesson or reading ticks its level, synced with the rest of your data.
The first world is open; clearing a boss opens the next. A locked world's
levels and bosses can still be opened and practised; only its boss exams wait.
Levels and bosses from personal copies only count where those copies exist.

### Practice and exams

Practice is the app as it is: every aid on. Each **Check my design** on a
question with a key is saved as a practice attempt. **Start exam** (on a
question with a key; 45 minutes by default) starts on a clean board (the
practice board stays saved with the question) and hides hints, Fix, the flow check, the score, the estimates' working, the
answer steps, the Library and the Map until **Submit**. When time runs out it
submits by itself. The result (`src/simulation/exam.ts`) needs a grade of B or
better and 7 in 10 of the key's checks right (close numbers count half),
including any traffic the question states; a pass on a boss clears it and
opens the next world. Either way the answer steps unlock. **Your attempts**
lists every attempt at the question, and compares any two side by side.

## Your data and accounts

Everything you write or reveal is saved in the browser at once, so the app
works offline and without an account. **Sign in** (top of the sidebar, or
`app/#account`) syncs it to your account on a small API (`server/`, Node's
built-in `node:sqlite`, no dependencies): a sync sends what changed and gets
back everything that account holds, the newer change to each item winning,
so a laptop, phone and iPad stay in step. What you did as a guest joins your
account when you sign up or in; signing out syncs, then clears the browser's
copy. **Your data** in the sidebar shows where things stand, and **Export my
data** / **Import my data** save and merge a JSON copy.

- **Accounts** are an email and a password, stored as a salted scrypt hash.
  Making one shows a **recovery code** once, the only way to reset a
  forgotten password (nothing sends email); using it gives a new one.
  Sessions are an HttpOnly, SameSite cookie for 30 days. Ten wrong tries on
  an account in 15 minutes (or 50 from one address) are turned away for a
  while, and requests from other sites are refused.
- **Each account's data is kept apart** (`user_items`). Data synced before
  accounts existed goes to the account whose email is `OWNER_EMAIL`.
- `docker compose -f compose.dev.yaml up` runs the API beside the dev server;
  its data is a Docker volume, kept by `down` and removed by `down -v`. Put
  `OWNER_EMAIL=you@example.com` in a `.env` file beside it (git ignores it).
- Without Docker: `npm run api` (data in `data/sdp.sqlite`), then
  `API_URL=http://localhost:8787 npm run dev`.

Keep the whole site behind Cloudflare Access (an invite list) until it's
meant to be public (see _Running it on your home server_).

## How the simulation works

Deliberately simple, so every number can be explained:

- A client's users are **daily users**, each making about 50 requests a day:
  1 million users send about 580 requests a second.
- Requests follow cables from caller to callee (the direction a cable was
  drawn). Each component can take `capacity` requests a second: _Busy_ from
  75%, _Too busy_ above 100%.
- Load balancers, gateways, shard routers, DNS and queues split requests
  evenly; everything else passes each request on to each kind of thing it
  calls, shared among copies of the same kind.
- 80% of traffic is reads. A cache answers 90% of them, a CDN 95%; writes
  always go on.
- A cable between two databases makes the second a replica: writes go to the
  primary, reads to its replicas.
- Only actions (20% of requests) go into a queue, stream, pub/sub or
  notification service. Work behind them can make users wait (_Delayed_) but
  never gives them errors. Batch jobs take no live traffic at all.
- _Worst day_ means 3× the traffic and 4 database queries per request.
- A component can stand for several identical **copies** (its wheel's
  **Copies**, shown as "×3"): capacity and hourly cost multiply, each copy
  answers its share of the requests, and two or more mean it isn't a single
  point of failure. Terraform still exports one resource per component.

### Traffic mode: requests as dots

With **Show traffic** on, each client sends dots along the cables, more for
more users (each dot then stands for many requests), and the panel in the
corner plays, pauses, steps and changes speed. Each dot's trip is planned
by the same rules as the load model (`src/simulation/requests.ts`): a load
balancer picks one server, a cache answers 90% of reads (so they never
reach the database), only writes hand work to a queue (pink dots nobody
waits for), dots wait in line at busy parts (longer as they fill, like a
single queue), and a part that's too busy or down drops them (a red ✕).
**Follow one** follows a single request and lists each hop's time from the
latency model, next to the score's p50 and p99. It's hidden in exams.

### Latency, cost and the score

The **Score** button (under the flow check) shows all three.

- **Latency** (`src/simulation/latency.ts`): a component with `capacity` C
  getting R requests a second takes on average 1 ÷ (C − R) seconds per
  request: a single queue (M/M/1). Each cable after the first adds 0.5 ms, the
  primer's "round trip within same datacenter"; the trip from the user's
  device isn't counted. The slowest request meets the slowest of each set of
  copies and uses each kind of thing in turn (a cache, then a database). Its
  p50 adds 0.69× (ln 2) of each average, its p99 4.6× (ln 100). Nobody waits
  for work behind a queue, for monitoring, or for a database's replicas.
- **Cost** (`src/content/costs.json`): AWS on-demand prices in US East for the
  resources the Terraform export creates, read from AWS's public price list.
  Servers and databases cost by the hour (730 hours a month); pay-per-request
  services cost by an average day's traffic.
- **Score** (`src/simulation/score.ts`): five questions, 10 points each, and
  every lost point says why. _Performance_ is how users fare on both days.
  _Scalability_ is how many times today's traffic fits before the busiest
  part is full (4× is full marks: the worst day without getting busy).
  _Reliability_ loses 3 points per single point of failure: something users
  wait on with no copy, unless it's a managed service (`"redundant": true` in
  its JSON). _Cost_ loses 2 per set of hourly-billed copies beyond what the
  worst day needs plus a spare. _Operability_ needs metrics or logs, then
  alerting, and loses a point per cable that looks wrong or component nothing
  reaches. Grades: A from 8, B from 6, C from 4.

### What if: take a part down, spike the traffic, compare

- **Take down** (on any component's wheel, except clients) makes it answer
  nothing. Load balancers and gateways send traffic to the copies still
  working; something that needs a kind of component with no working copy left
  fails too, up to the users. A database that copies its changes to a standby
  hands over to it. A component standing for several copies loses one copy:
  the rest carry its traffic. Behind a queue, users still get answers but the
  work waits (_Delayed_). Monitoring going down stops nobody. **Restore**
  brings it back; opening another board brings everything back.
- **Spike** (beside Worst day) multiplies the traffic by 10, on either day.
- **Compare** (at the bottom of the score) saves the board's numbers as A or
  B and shows them side by side, with the better one ticked on each row.

The score and the estimates always judge the design itself, on an average
day and the worst day; taking parts down and spikes change what the board,
the flow check and the status show.

### Work it out

The **≈** button (under the score) asks for your own numbers on the board as
it is: requests a second, how busy the busiest part is, p50 and p99, the
monthly cost and what breaks first on the worst day. **Check** marks each
right (within 10%), close (within 25%) or not quite, and shows the working
step by step (`src/simulation/estimate.ts`). The questions come from the board
and the simulation's rules, so there is nothing to look up.

## Content formats

A component (`src/content/components/data/cache.json`, shortened):

```json
{
  "id": "cache",
  "label": "Cache",
  "badge": "CA",
  "category": "data",
  "capacity": 100000,
  "info": {
    "what": "…",
    "why": "…",
    "analogy": "…",
    "examples": ["Redis", "Memcached", "Valkey"]
  }
}
```

A board (`src/content/templates/01-hello-world.json`, shortened):

```json
{
  "id": "hello-world",
  "title": "Hello World",
  "summary": "A client talks to a single server.",
  "lesson": { "problem": "…", "why": ["…"], "takeaways": ["…"] },
  "nodes": [
    { "id": "client", "kind": "client", "users": 100000, "x": 0, "y": 0 },
    { "id": "server", "kind": "app-server", "x": 250, "y": 0 }
  ],
  "cables": [{ "from": "client.right", "to": "server.left", "label": "HTTP" }]
}
```

The file name sets a board's place in the list. Foundations live in
`templates/foundations/`. You don't need to learn every rule: `npm test`
checks each file and names anything missing or wrong.

## Tests

`tests/<name>.test.ts` covers `src/**/<name>.ts`; for example,
`tests/load.test.ts` covers `src/simulation/load.ts`. On top of that,
`components`, `templates` and `landing` tests check every content file.
The UI in `src/ui/`, `src/app/` and `src/board/render.ts` has no unit
tests: check it in the browser.

```sh
npm test                           # all
node --test tests/load.test.ts     # one file
```

## Running it on your home server

`compose.yaml` runs three small containers: **web** (nginx: the built site,
with `/api` passed on), **api** (Node and SQLite, nothing else) and
**tunnel** (Cloudflare's connector). No port is opened on the server:
visitors come in through Cloudflare, which asks them to sign in first
(Cloudflare Access), so only people you invite reach the site. In the app,
each of them then makes an account or stays a guest.

It needs Docker with Compose, `make`, and a domain on Cloudflare. `make` on
its own lists every command.

### The first time

1. Clone the repository on the server and run `make setup`: it makes `.env`
   (git and Docker builds ignore it).
2. In Cloudflare **Zero Trust → Networks → Tunnels**, create a tunnel
   (Cloudflared), choose Docker, and copy the token (the long string after
   `--token`) into `.env` as `TUNNEL_TOKEN`.
3. In the tunnel's **Public hostname** tab, add your subdomain (for example
   `system-design.example.com`) with service **HTTP** and URL `web:8080`.
4. In **Zero Trust → Access → Applications**, add a **Self-hosted**
   application for the same hostname, with a policy that allows the emails
   of the people you invite, yours first. One-time PIN, Access's default
   login method, works with no other setup. Keep the policy's action
   **Allow** with an **Include → Emails** list: never add a Bypass or
   Everyone rule.
5. Set `OWNER_EMAIL` in `.env` to the email you sign in to Access with, and
   turn on the token check: `CF_ACCESS_TEAM_DOMAIN` (Zero Trust → Settings →
   Custom pages, like `myteam.cloudflareaccess.com`) and `CF_ACCESS_AUD`
   (Access → Applications → your app → Overview → Application Audience
   (AUD) Tag). The API then refuses any request without Access's signed
   token, so nothing that gets around Access is let in, and each person's
   app account is the email they signed in to Access with. Without these,
   nobody gets the personal readings.
6. From your laptop, copy your personal readings across, if you have them:
   `make send-content HOST=me@server`.
7. On the server, run `make deploy`. Open your subdomain: Cloudflare asks you
   to sign in, then the site opens. Sign up in the app with `OWNER_EMAIL` to
   take the data kept before there were accounts.

To invite someone, add their email to the Access policy. To stop someone,
take it off; their app data stays until you remove it. `make users` lists
the accounts.

### Day to day

| Command                        | What it does                                                         |
| ------------------------------ | -------------------------------------------------------------------- |
| `git pull`, then `make deploy` | Brings in changes: builds, restarts, waits until healthy             |
| `make status`                  | Containers, health, memory, image sizes, data and backups            |
| `make logs` / `SERVICE=api`    | Follows the logs                                                     |
| `make users`                   | Lists the accounts, with when each was made and how much each holds  |
| `make update`                  | Newer nginx, Node and tunnel images, rebuilt and restarted (monthly) |
| `make prune`                   | Frees the disk: this site's old images and Docker's build cache      |
| `make down` / `make up`        | Stops and starts the site without building; data is kept             |
| `make check`                   | Types, formatting and tests, in a container                          |

### Backups

`make backup` saves everyone's data to `backups/sdp-<date and time>.sqlite.gz`.
It's a consistent copy, safe while people use the site, and only the newest
`BACKUP_KEEP` (14) are kept. To make one every night, add this with
`crontab -e` (with your own path):

```sh
0 3 * * * cd ~/system-design-playground && make backup >> backups/cron.log 2>&1
```

Copy `backups/` to another disk now and then: a backup on the same disk
won't survive that disk. `.env` is the only other file worth keeping.

`make restore FILE=backups/<name>.sqlite.gz` checks the file first, backs up
the current data, swaps the file in and restarts the API. To bring your dev
server's data across, run `make backup ENV=dev` on your laptop, copy the file
to the server's `backups/`, and restore it there.

### On a small server

- Each container has a memory cap in `compose.yaml` (web 32 MB, api 160 MB,
  tunnel 128 MB) and Node's heap is held to 96 MB. Their logs are capped at
  3 MB each.
- The images are small: nginx's slim build with the site, and Node with its
  package managers removed.
- If building on the server is too slow or takes too much memory,
  `make ship HOST=me@server` builds on your laptop, loads the images on the
  server over SSH and starts them there with `make up` (the repository must
  be cloned there, in `DIR`, `system-design-playground` by default). It
  builds for `linux/amd64`: add `PLATFORM=linux/arm64` for a Raspberry Pi.

### Already running a tunnel?

Leave `COMPOSE_PROFILES` empty in `.env`, and give the site a port that only
the server itself can reach in a `compose.override.yaml` beside
`compose.yaml` (Compose reads it, git ignores it):

```yaml
services:
  web:
    ports: ['127.0.0.1:8080:8080']
```

Then point your tunnel's public hostname at `http://localhost:8080`, behind
an Access application as in step 4.

### What keeps it safe

- **Only invited people reach it.** Cloudflare Access is in front of
  everything and nothing listens on the server. With `CF_ACCESS_TEAM_DOMAIN`
  and `CF_ACCESS_AUD` set, the API also checks Access's signed token on every
  request (`server/access.ts`), so a misrouted tunnel or a request that gets
  around Access is refused, and the email it names can't be made up. The
  plain email header Access also adds is never trusted.
- **Each person only ever reaches their own account:** behind Access, an app
  account is the email signed in to Access, so nobody can make, guess at or
  lock out someone else's, and a copied cookie is useless to anyone else.
  Each account holds at most 10 MB, so nobody fills the server.
- **Accounts:** passwords are salted scrypt hashes; sessions are random
  tokens stored only as hashes, in an HttpOnly, SameSite=Strict, Secure
  cookie; requests from other sites are refused. Wrong passwords (also when
  changing one), recovery codes and new accounts are limited per account and
  per address, and nginx limits each visitor's requests on top.
- **The browser:** a strict Content Security Policy (scripts only from this
  site) and the usual security headers (`deploy/security-headers.conf`), so
  injected script can't run; links and frames from copied pages only ever
  open web pages, and files under `/readings/` and `/private-content/`
  opened on their own run no script at all.
- **The personal readings** in `public/private-content/` are never in git or
  an image. nginx hands them out only after the API confirms that the
  signed-in Access email is `OWNER_EMAIL`; everyone else sees the Library
  without them.
- **The containers** can't change their own files, run without root, without
  Linux capabilities and with a process limit, on separate networks (the
  tunnel never reaches the API); the tunnel's token reaches it as a file,
  not an environment variable; the build runs no package install scripts,
  and `.env` and backups are readable by you alone.
- **Keep it updated:** `make update` monthly (newer nginx, Node and tunnel),
  and `npm audit` when you change dependencies.
- The lessons are João Geraldes's work: ask him for a license before
  anything here goes public.

Pull requests and pushes to `main` run the checks in
`.github/workflows/check.yml`.
