# Slot booking

Booking software for badminton courts and turfs. Owners manage bookings and payments from their phone. Each venue gets one link where players see free slots and send a request on WhatsApp.

| Product | Local address | Folder |
|---|---|---|
| Badminton Slots | http://localhost:5301 | `apps/badminton` |
| Turf Slots | http://localhost:5302 | `apps/turf` |
| Slots Admin (runs both) | http://localhost:5303 | `apps/admin` |

## Run it

```bash
npm install
npm run dev          # all three sites
npm run seed:local   # demo data, in another terminal while they run
```

Local test sign-ins: `badminton@demo.test` or `turf@demo.test` (owner) and `badminton-staff@demo.test` or `turf-staff@demo.test` on that product's site, `admin@demo.test` on the admin site. They work only on localhost.
Demo player links: http://localhost:5301/v/smash-arena and http://localhost:5302/v/green-park-turf (all venues: /book)

`npm run check` runs lint, types, tests and all builds.

## Go live

See [docs/go-live.md](docs/go-live.md). Design choices are in [docs/decisions.md](docs/decisions.md).
