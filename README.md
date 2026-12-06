# TransitPulse YYC

**A real-time Calgary Transit tracker that spots ghost buses and shows how reliable each route really is.**

![CI](https://github.com/kyrianlucas/transitpulse-yyc/actions/workflows/ci.yml/badge.svg)

TypeScript · Node.js · Express · Socket.IO · PostgreSQL · Redis · React · Leaflet · Docker Compose · Vitest · GitHub Actions

<!-- Screenshot placeholder: replace with a GIF of the live map (save it as docs/screenshots/live-map.gif). -->

> 📸 _Screenshot coming soon: live map with buses moving and ghost trips marked._

---

## The problem

You check the app and it says your bus comes in 4 minutes. You wait. It never shows up.

That is a **ghost bus**: a trip that is on the timetable, but no real bus is driving it. Riders cannot tell a ghost bus from a late one, so they keep waiting.

A second problem is that riders have no easy way to answer simple questions:

- "Is route 3 usually on time at 8 a.m.?"
- "How often does this route have ghost trips?"

The City of Calgary publishes the timetable and live bus positions as open data. TransitPulse YYC compares the two all day, every 30 seconds, and turns the result into:

1. a **live map** that shows ghost trips next to the real buses,
2. **reliability scores** for every route, by day of week and hour,
3. a **"my stop" page** that shows your next buses and how much to trust them.

## Features

### 🗺️ Live map

- Every Calgary Transit bus on a map, updated every 30 seconds over a WebSocket (Socket.IO).
- Click a bus to see its route, where it is going and how old its position is.
- Filter by route. Service alerts appear in the sidebar.

<!-- Screenshot placeholder: docs/screenshots/live-map.png -->

### 👻 Ghost bus detection

A trip is a **ghost** when the timetable says it should be running, Calgary Transit has not cancelled it, and no bus has reported being on it for more than 5 minutes.

Real data is messy, so the detector does not just compare "scheduled" with "seen". Every running trip goes through these checks, in order:

| Check          | What it means                                                     | Result        |
| -------------- | ----------------------------------------------------------------- | ------------- |
| tracked        | A bus reports being on this trip                                  | fine          |
| canceled       | Calgary Transit cancelled it (riders were told)                   | not a ghost   |
| covered        | The bus for this trip is still finishing its previous trip (late) | not a ghost   |
| signal gap     | A bus was on this trip less than 3 minutes ago                    | wait          |
| finished early | The bus ran this trip and disappeared in its last few minutes     | not a ghost   |
| pending        | Missing, but for less than 5 minutes                              | wait          |
| **ghost**      | Missing for longer than 5 minutes                                 | **ghost bus** |

Ghost trips show on the map as dashed purple badges at the place the bus should be right now.

### 📊 Reliability scores

- Every arrival the live feed predicts is saved in PostgreSQL, along with how many seconds late or early it was.
- **On time** means from 1 minute early to 5 minutes late (the same window many transit agencies use).
- For every route you get on-time %, average delay, ghost trips and cancelled trips over the last 7, 28 or 90 days.
- A **heatmap** shows on-time % by day of the week and hour, so you can see that a route is fine at noon but bad at 5 p.m.
- History older than 90 days is deleted automatically.

<!-- Screenshot placeholder: docs/screenshots/reliability-heatmap.png -->

### 🚏 My stop

- Search for a stop by name or by the number on the sign.
- See the next buses for the next 90 minutes, with live predictions when there are some and timetable times when there are not.
- Each bus says if it is **live**, **scheduled only**, **cancelled** or **not stopping here**, and warns you when **no bus is tracked** on that trip.
- Each route shows how often it is on time **at this hour, on this type of day** (weekday or weekend).
- Save it as "my stop". It is kept only in your browser: no account, nothing sent to a server.

<!-- Screenshot placeholder: docs/screenshots/my-stop.png -->

## Architecture

```mermaid
flowchart LR
    City["data.calgary.ca<br/>GTFS static timetable<br/>GTFS-Realtime feeds"]

    subgraph Backend
        Worker["Worker<br/>polls feeds every 30 s<br/>detects ghost buses<br/>records arrivals"]
        Redis[("Redis<br/>latest live snapshot<br/>+ pub/sub channel")]
        Postgres[("PostgreSQL<br/>timetable<br/>reliability history")]
        Server["API server<br/>Express REST API<br/>Socket.IO"]
    end

    Browser["React + Leaflet app<br/>live map, reliability,<br/>my stop"]

    City -- "timetable zip (import script)" --> Postgres
    City -- "protobuf feeds" --> Worker
    Worker -- "save snapshot, publish update" --> Redis
    Worker -- "arrivals and trip outcomes" --> Postgres
    Worker -- "read timetable" --> Postgres
    Redis -- "subscribe" --> Server
    Postgres -- "SQL queries" --> Server
    Server -- "REST JSON" --> Browser
    Server -- "Socket.IO push" --> Browser
```

**How a live update travels:**

1. The **worker** downloads the three GTFS-Realtime feeds (vehicle positions, trip updates and alerts) every 30 seconds. They are in Protocol Buffers format, so it decodes them to plain objects.
2. It adds the route and destination to each bus (from the timetable in Postgres) and runs the ghost check.
3. It saves the newest snapshot in **Redis** and publishes a short "something changed" message on a Redis channel.
4. It also saves the predicted arrivals and the ghost results in **Postgres** for the reliability history.
5. The **API server** is subscribed to that channel. It reads the new snapshot and pushes it to every open browser with **Socket.IO**.
6. The **React app** moves the buses on the map. Pages that are not live (reliability, my stop) use the REST API.

**Why there are two Node processes:** the worker does the slow, scheduled work (downloading, decoding, writing history). The API server only answers requests. If the worker crashes, the website stays up and shows the last data. You could also run several API servers behind a load balancer, and Redis pub/sub keeps them all up to date.

### Project layout

```
shared/   Types and constants used by both the server and the web app
server/   Worker, API server, GTFS import, SQL migrations
web/      React app (Vite), Leaflet map
docker/   Postgres start-up script (creates the test database)
```

### REST API

| Endpoint                            | What it returns                                     |
| ----------------------------------- | --------------------------------------------------- |
| `GET /api/health`                   | Server, Redis and feed status                       |
| `GET /api/vehicles?route=`          | Latest bus positions                                |
| `GET /api/alerts`                   | Service alerts                                      |
| `GET /api/ghosts?route=`            | Current ghost trips                                 |
| `GET /api/routes`                   | All routes                                          |
| `GET /api/stops?q=`                 | Stop search by name or stop number                  |
| `GET /api/stops/:stopId`            | One stop                                            |
| `GET /api/stops/:stopId/arrivals`   | Next buses at a stop, with reliability at this hour |
| `GET /api/reliability?days=`        | Reliability of every route (1–90 days, default 28)  |
| `GET /api/reliability/:route?days=` | One route, with the day-of-week by hour grid        |

Socket.IO events: `vehicles`, `alerts` and `ghosts`. A new browser gets the latest of each as soon as it connects.

## Things I learned from the real data

The Calgary feeds do not always match the GTFS specification. These are the problems I found and what the code does about them:

- **Predictions a day late.** Most trip-update times were exactly 86,400 seconds (24 hours) in the future. `fixDayShift` in `server/src/realtime/decode.ts` removes whole days so every time lands close to the feed's own timestamp.
- **First stops say "now".** At a trip's first stop the feed gives no arrival, and the departure is just the current time. Using it made buses look 2 hours late, so only arrival times are recorded.
- **No CTrains in the live feed.** Trains have a timetable but never report a position, so they are skipped. Otherwise every train would look like a ghost.
- **Buses have a trip but no route.** The route is looked up from the timetable using the trip ID.
- **Cut-off downloads.** The City server sometimes stops a download at exactly 64 KB. The file then fails to decode, and the poller tries again.
- **Old feed data.** If the feed is more than 3 minutes old, the ghost check is skipped. Otherwise a feed outage would turn every trip into a ghost.
- **Time zones.** Times are shown in Calgary time with `Intl` and the `America/Edmonton` zone. Alberta has stayed on UTC−6 all year since 1 November 2026. Computers and browsers with time-zone data from before that change show Calgary times one hour off, so keep Node.js and your browser up to date.

## Run it on your computer

### What you need

- **Node.js 26** or newer (see `.nvmrc`)
- **Docker Desktop** (for Postgres and Redis)

### Setup

```bash
# 1. Get the code
git clone https://github.com/kyrianlucas/transitpulse-yyc.git
cd transitpulse-yyc

# 2. Create your settings file, then open .env and choose a Postgres password
cp .env.example .env

# 3. Start Postgres (port 5433) and Redis (port 6380)
docker compose up -d --wait

# 4. Install packages
npm install

# 5. Create the database tables and load the Calgary Transit timetable (about 1 minute)
npm run gtfs:import
```

The timetable changes a few times a year. Run `npm run gtfs:import` again to load a new one.

### Start the app

Open three terminals:

```bash
npm run dev:worker   # downloads live feeds every 30 s
npm run dev:server   # API on http://localhost:4000
npm run dev:web      # website on http://localhost:5173
```

Open **http://localhost:5173**. Buses appear after the first poll (up to 30 seconds).

The reliability page needs history, so it fills in while the worker runs. After an hour or so the busy routes have numbers; give it a few days for a useful heatmap.

### After pulling new code

```bash
npm install
npm run db:migrate   # adds any new database tables
```

### Tests and checks

```bash
npm test         # all tests (shared, server, web)
npm run check    # lint + formatting + type check + tests, the same as CI
```

The database tests need the `transitpulse_test` database. Docker creates it on first start, and `TEST_DATABASE_URL` in `.env` points at it. The tests **wipe** that database, so never point it at real data. Each test file uses its own Postgres schema, so the files can run at the same time.

GitHub Actions runs lint, formatting, type check, the tests (with a throwaway Postgres) and the web build on every push and pull request.

### Settings

All settings live in `.env`. Look at `.env.example` for the full list with comments. `.env` is in `.gitignore` and is never committed.

| Setting                 | Default | What it does                                  |
| ----------------------- | ------- | --------------------------------------------- |
| `DATABASE_URL`          |         | Postgres connection                           |
| `REDIS_URL`             |         | Redis connection                              |
| `PORT`                  | `4000`  | API server port                               |
| `POLL_INTERVAL_SECONDS` | `30`    | How often the worker downloads the live feeds |
| `GTFS_*_URL`            |         | The City of Calgary feed addresses            |

## What I'd build next

- **Deploy it.** Put the worker, API, Postgres and Redis on a small cloud server, with the web app on a CDN, so anyone can use it.
- **Alerts for my stop.** A browser push notification when my bus becomes a ghost or is more than 10 minutes late.
- **Public ghost-bus report.** A weekly page of the routes with the most ghost trips, to share with the city.
- **Better ghost locations.** Draw the route shape (`shapes.txt`) and place ghost badges along the real road, not on a straight line between two stops.
- **Load test the live updates.** Find how many browsers one API server can handle, then run two servers behind a load balancer.
- **Mobile layout and offline support.** Make the "my stop" page an installable PWA that works with a weak signal.
- **CTrain support.** Use trip updates (not positions) so trains can be tracked once the City adds them to the feed.
- **Long-term storage.** Summarise old arrivals into daily totals, so history can go back years without a huge table.

## Data and licence

Transit data comes from the City of Calgary's open data portal ([data.calgary.ca](https://data.calgary.ca)).

Contains information licensed under the [Open Government Licence – City of Calgary](https://data.calgary.ca/stories/s/Open-Calgary-Terms-of-Use/u45n-7awa).

TransitPulse YYC is an independent project and is not affiliated with or endorsed by The City of Calgary or Calgary Transit.

## Interview notes

The questions I expect about this project, with short answers, are in [docs/INTERVIEW.md](docs/INTERVIEW.md).
