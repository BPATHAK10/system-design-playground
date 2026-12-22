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

It is also reachable from a phone on the same Wi-Fi at
`http://<this computer's IP>:5173/app/` (on a Mac: `ipconfig getifaddr en0`).

### The Library: questions and readings

**Library** (under _In a nutshell_) lists interview questions and readings by
source. A reading opens full page, with **← Library** to go back. A question
opens beside an empty board (the board you had is one Undo away), and reveals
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
| Publish                                       | Build and run the Docker image (see _Publishing_)                                                               |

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
| `tests/`          | One test file per source file             |

Imports run one way: content and model ← simulation ← board and UI. Board
and UI never import each other.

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

With Docker: `docker build -t system-design . && docker run -p 8080:80 system-design`
serves the app; `docker build --target cli -t sdp .` makes the command-line tool.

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
question with a key; 45 minutes by default) clears the board, one Undo away,
and hides hints, Fix, the flow check, the score, the estimates' working, the
answer steps, the Library and the Map until **Submit**. When time runs out it
submits by itself. The result (`src/simulation/exam.ts`) needs a grade of B or
better and 7 in 10 of the key's checks right (close numbers count half),
including any traffic the question states; a pass on a boss clears it and
opens the next world. Either way the answer steps unlock. **Your attempts**
lists every attempt at the question, and compares any two side by side.

## Your data: notes, rules and progress

Everything you write or reveal is saved in the browser at once, and synced to
a small API that keeps it in one SQLite file (`server/`, Node's built-in
`node:sqlite`, no dependencies). A sync sends what changed and gets back
everything; the newer change to each item wins, so a laptop and a phone stay
in step. With no API (stopped, offline, or a plain static build) nothing is
lost: it syncs next time. **Your data** in the sidebar shows where things
stand, and **Export my data** / **Import my data** save and merge a JSON copy.

- `docker compose -f compose.dev.yaml up` runs the API beside the dev server;
  its data is a Docker volume, kept by `down` and removed by `down -v`.
- Without Docker: `npm run api` (data in `data/sdp.sqlite`), then
  `API_URL=http://localhost:8787 npm run dev`.

The API has no login of its own: keep it behind one (see _Publishing_).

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
- 80% of traffic is reads. A cache answers 90% of them, a CDN 95% of requests.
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
  hands over to it. Behind a queue, users still get answers but the work
  waits (_Delayed_). Monitoring going down stops nobody. **Restore** brings it
  back; opening another board brings everything back.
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
The UI in `src/ui/` and `src/board/render.ts` has no unit tests: check it in
the browser.

```sh
npm test                           # all
node --test tests/load.test.ts     # one file
```

## Publishing

The site is served from the root of its domain by the Docker image (see
_Export, import and the command line_). Pull requests and pushes to `main` run
the checks in `.github/workflows/check.yml`.
