/* This computer only: one API server for every site, so they share one database like they do on Cloudflare. Never deployed. */
import admin from "../../apps/admin/worker.ts";
import badminton from "../../apps/badminton/worker.ts";
import turf from "../../apps/turf/worker.ts";
import type { Env } from "../../packages/core/server/env.ts";

const BY_PORT: Record<string, ExportedHandler<Env>> = { 5301: badminton, 5302: turf, 5303: admin };

export default {
  fetch(request, env, ctx) {
    const site = BY_PORT[new URL(request.url).port];
    return site?.fetch?.(request, env, ctx) ?? new Response("Open one of the sites instead.", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
