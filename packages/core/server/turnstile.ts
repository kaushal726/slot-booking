import type { Env } from "./env.ts";
import { ApiError } from "./http.ts";

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Bot check on public writes. Off only when neither key is set; a half-finished setup refuses requests instead of letting bots in. */
export async function verifyHuman(env: Env, token: string | undefined): Promise<void> {
  if (!env.TURNSTILE_SECRET && !env.TURNSTILE_SITE_KEY) return;
  if (!env.TURNSTILE_SECRET) {
    console.error("TURNSTILE_SITE_KEY is set but TURNSTILE_SECRET is missing");
    throw new ApiError(503, "Online requests aren't available right now. Please message the venue.", "not_configured");
  }
  const failed = new ApiError(403, "We couldn't confirm you're not a robot. Please try again.", "bot_check");
  if (!token) throw failed;
  const response = await fetch(VERIFY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret: env.TURNSTILE_SECRET, response: token }),
  });
  const result = (await response.json().catch(() => null)) as { success?: boolean } | null;
  if (result?.success !== true) throw failed;
}
