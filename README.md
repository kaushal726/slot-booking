# Slot booking

Booking software for badminton courts and turfs. Owners manage bookings and payments from their phone. Each venue gets one link where players see free slots and send a request on WhatsApp.

| Product | Local address | Folder |
|---|---|---|
| Badminton Slots | http://localhost:5301 | `apps/badminton` |
| Turf Slots | http://localhost:5302 | `apps/turf` |

## Run it

```bash
npm install
cp apps/badminton/.dev.vars.example apps/badminton/.dev.vars
cp apps/turf/.dev.vars.example apps/turf/.dev.vars
npm run dev:badminton   # and in another terminal: npm run dev:turf
npm run seed:local      # demo data, while both are running
```

Local test sign-ins: `owner@demo.test`, `staff@demo.test`, `admin@demo.test` (runs the SaaS). They work only on localhost.
Demo player links: http://localhost:5301/v/smash-arena and http://localhost:5302/v/green-park

API changes need a restart of `npm run dev:...`; screens reload by themselves.

`npm run check` runs lint, types, tests and both builds.

## Go live

See [docs/go-live.md](docs/go-live.md). Design choices are in [docs/decisions.md](docs/decisions.md).
