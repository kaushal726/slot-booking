# Decisions

- **One database, two products.** Each venue has a `product`, and each app serves only its own. If one product grows a lot, it can move to its own database without code changes.
- **A separate admin site runs every product.** It has its own address, sign-in and API, so the public sites carry no admin code to attack. A new product is one line in `apps/admin/products.ts`.
- **The main admin is a Cloudflare secret, not a database row.** No screen, bug or team member can create one. Managers add venues, record payments and pause; viewers only look. Only the main admin changes the team.
- **One local server for all sites**, so they share a database on this computer as they do on Cloudflare.
- **npm workspaces, plain SQL.** Two apps don't need Turborepo. The booking writes depend on exact atomic batches, which are clearer in SQL than through an ORM.
- **Cloudflare Pages** for each app, serving the web app and `/api` from one address, so there is no CORS and cookies stay first-party.
- **Google sign-in with our own session.** Google's ID token is verified against its public keys. The session cookie is random, HttpOnly and stored only as a hash.
- **Plan status is worked out from dates on each request**, with 5 days of grace. There is no scheduled job to fail.
- **Holds expire without a job too**: the next booking for that time clears them, and availability ignores them.
- **A late confirm is allowed** if the slot is still free, because owners often answer after the hold ends.
- **A visitor becomes a customer only when confirmed**, so strangers can't fill or rename the customer list.
- **No-show** keeps money already paid and owes nothing more.
- **An account is a Gmail and a plan.** The merchant fills in the venue at first sign-in, which also fixes its link. Until then the venue is hidden from customers.
- **One Gmail, one account**, across both products, for owners and staff. A unique index enforces it, so two people adding the same Gmail at once can't both succeed.
- **One customer link per product** (`/book`) lists every open venue. Each venue also keeps its own link, which doesn't show other venues.
- **WhatsApp uses links only.** The app never claims a message was sent, because it can't know.
- **Not built yet:** online payments, automatic WhatsApp messages, offline use, tournaments, self sign-up for venues.
