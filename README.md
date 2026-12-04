# TransitPulse YYC

A real-time Calgary Transit tracker that detects **ghost buses** (trips that are scheduled but have no vehicle) and scores **route reliability**.

> 🚧 Work in progress, built phase by phase. The full README (architecture diagram, screenshots, features) arrives in the final phase.

## Quick start

Requirements: Node.js 26 LTS or newer (see `.nvmrc`) and Docker Desktop.

```bash
cp .env.example .env          # then set a password in .env
docker compose up -d          # starts Postgres and Redis
npm install
npm run gtfs:import            # downloads and loads the timetable (about 1 minute)
npm run dev:worker            # downloads live Calgary Transit feeds every 30 s
npm run dev:server            # API on http://localhost:4000
npm run dev:web               # live map on http://localhost:5173
```

Run every check that CI runs:

```bash
npm run check
```

## Data and licence

Transit data comes from the City of Calgary's open data portal ([data.calgary.ca](https://data.calgary.ca)).

Contains information licensed under the [Open Government Licence – City of Calgary](https://data.calgary.ca/stories/s/Open-Calgary-Terms-of-Use/u45n-7awa).

TransitPulse YYC is an independent project and is not affiliated with or endorsed by The City of Calgary or Calgary Transit.
