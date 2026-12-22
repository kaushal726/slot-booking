# Go live

Three sites share the D1 database `slot-booking`: `badminton`, `turf` and `admin`.

1. **Cloudflare Pages projects**: done, and set as `PUBLIC_URL` in each `wrangler.toml`:
   - `https://badminton-slots.pages.dev`
   - `https://turf-slots.pages.dev`
   - `https://slots-admin-2kz.pages.dev` (`slots-admin.pages.dev` belongs to someone else, never sign in there)

   If a product's address changes, also update `apps/admin/products.ts`.
2. **Google sign-in**: done, in the Google Cloud project `slot-booking-518513`. After the first deploy, open *Branding*, set the home page to `https://badminton-slots.pages.dev` and the privacy link to `https://badminton-slots.pages.dev/privacy`, then *Audience* > *Publish app*. Until then only test users can sign in. To redo it: in Google Cloud Console, create an OAuth client of type *Web application*. Add all three addresses under *Authorised JavaScript origins*. Copy only the **Client ID** into `GOOGLE_CLIENT_ID` in each `wrangler.toml`. The client secret is not used; don't put it anywhere.
3. **Bot check** (badminton and turf): done. The Turnstile widget `Slot Booking` covers both addresses and its site key is set as `TURNSTILE_SITE_KEY`.
4. **Secrets.** Each command asks for the value, so it never lands in a file:
   - from `apps/badminton` and `apps/turf`: `npx wrangler pages secret put TURNSTILE_SECRET`
   - from `apps/admin`: `npx wrangler pages secret put PLATFORM_ADMIN_EMAILS` (the main admin's Gmail)
5. Merge to `main`, then from the repo root: `npm run db:remote`, then `npm run deploy:badminton`, `npm run deploy:turf` and `npm run deploy:admin`. A deploy refuses if a step above is missing or a check fails.
6. Sign in on the admin site. Tap **New account**, enter the merchant's Gmail, pick a plan, then send them the sign-in steps on WhatsApp. They add the venue name, prices and timings themselves. Add helpers under **Team**.

When a later change adds a migration, run `npm run db:remote` before deploying.

## Keep it safe
- Turn on two-step verification for the Cloudflare, Google and GitHub accounts. Whoever gets into those gets everything.
- Backup: `npx wrangler d1 export slot-booking --remote --output backup.sql`. It holds customers' phone numbers, so store it privately and never commit it.
- Restore: D1 Time Travel can roll the database back to an earlier minute: `npx wrangler d1 time-travel restore slot-booking --timestamp=<time>`. Check the current retention period for your Cloudflare plan.
- Run `npm audit` monthly and update packages.
