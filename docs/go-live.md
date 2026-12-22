# Go live

The D1 database `slot-booking` already exists. Do these once per product (`badminton`, `turf`).

1. **Cloudflare Pages project**, from `apps/<product>`:
   `npx wrangler pages project create <product>-slots --production-branch main`
   The address will be `https://<product>-slots.pages.dev` if the name is free. Put it in `PUBLIC_URL` in `wrangler.toml`, with no slash at the end.
2. **Google sign-in**: in Google Cloud Console, create an OAuth client of type *Web application*. Add the public address under *Authorised JavaScript origins*. Copy only the **Client ID** into `GOOGLE_CLIENT_ID`. The client secret is not used; don't put it anywhere. One client can serve both products if both addresses are added.
3. **Bot check**: in Cloudflare > Turnstile, add a widget for the address. The site key goes in `TURNSTILE_SITE_KEY`.
4. **Secrets**, from `apps/<product>`. Each command asks for the value, so it never lands in a file:
   - `npx wrangler pages secret put TURNSTILE_SECRET`
   - `npx wrangler pages secret put PLATFORM_ADMIN_EMAILS` (your Gmail; separate several with commas)
5. Merge to `main`, then from the repo root: `npm run deploy:badminton` and `npm run deploy:turf`. The script refuses if a step above is missing or a check fails.
6. Sign in with the admin Gmail, add a venue, and give the owner the site address.

When a later change adds a migration, run `npm run db:remote` before deploying.

## Keep it safe
- Turn on two-step verification for the Cloudflare, Google and GitHub accounts. Whoever gets into those gets everything.
- Backup: `npx wrangler d1 export slot-booking --remote --output backup.sql`. It holds customers' phone numbers, so store it privately and never commit it.
- Restore: D1 Time Travel can roll the database back to an earlier minute: `npx wrangler d1 time-travel restore slot-booking --timestamp=<time>`. Check the current retention period for your Cloudflare plan.
- Run `npm audit` monthly and update packages.
