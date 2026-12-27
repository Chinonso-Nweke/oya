# Oya

Find your way around Lagos by danfo, BRT, keke, okada, train and ferry. Routes, stops and fares come from commuters, and each ride shows how far it can be trusted.

- `src/routing.js`: journey finder (easiest, fastest, affordable, fewest changes).
- `src/trust.js`: community, verified and disputed logic. Three different people verify a ride. Two or more flags and it is no longer suggested.
- `src/api.js`: stops, rides, confirm and flag, journeys, contributor points, admin bulk import.
- `public/`: the web app (plain JavaScript, OpenStreetMap through MapLibre, no Google key needed).

## Run it
`cp .env.example .env`, fill in `DATABASE_URL`, `DEVICE_SALT`, `ADMIN_TOKEN`, then `npm install && npm start`.

## Seed routes in bulk
POST rows to `/api/admin/import` with header `X-Admin: <ADMIN_TOKEN>`. See `data/routes-template.csv` for the columns and `scripts/import-csv.js` to send a CSV.

## Data rules
No route or fare is invented. Everything comes from commuters, a field team, or a licensed partner. The MIT Atlas Lagos danfo data and the old WhereIsMyTransport files are not redistributable, so they are not used.

## Tests
`node tests/routing.test.js`; `node tests/api.test.js` and `NODE_PATH=$(npm root -g) node tests/ui.test.js` need a throwaway Postgres (set `TEST_DATABASE_URL`).
