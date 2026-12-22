# Decisions

- **One database, two products.** Each venue has a `product`, and each app serves only its own. If one product grows a lot, it can move to its own database without code changes.
- **npm workspaces, plain SQL.** Two apps don't need Turborepo. The booking writes depend on exact atomic batches, which are clearer in SQL than through an ORM.
- **Cloudflare Pages** for each app, serving the web app and `/api` from one address, so there is no CORS and cookies stay first-party.
- **Google sign-in with our own session.** Google's ID token is verified against its public keys. The session cookie is random, HttpOnly and stored only as a hash.
- **Plan status is worked out from dates on each request**, with 5 days of grace. There is no scheduled job to fail.
- **Holds expire without a job too**: the next booking for that time clears them, and availability ignores them.
- **A late confirm is allowed** if the slot is still free, because owners often answer after the hold ends.
- **A visitor becomes a customer only when confirmed**, so strangers can't fill or rename the customer list.
- **No-show** keeps money already paid and owes nothing more.
- **WhatsApp uses links only.** The app never claims a message was sent, because it can't know.
- **Not built yet:** online payments, automatic WhatsApp messages, offline use, tournaments, self sign-up for venues.
