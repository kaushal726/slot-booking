/* Who helps run the SaaS, and with which role. Only the main admin gets here. */
import { Hono } from "hono";
import { z } from "zod";
import type { AdminMember } from "../shared/types.ts";
import { allowAdmin, isMainAdmin } from "./adminAccess.ts";
import type { AppEnv } from "./env.ts";
import { ApiError, badInput, notFound, readBody } from "./http.ts";
import { newId } from "./ids.ts";

const MAX_TEAM = 50;
const role = z.enum(["manager", "viewer"]);

export const adminTeamRoutes = new Hono<AppEnv>()
  .use("*", allowAdmin("team.manage"))
  .get("/", async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT m.id, m.email, m.role, (SELECT u.name FROM users u WHERE u.email = m.email ORDER BY u.last_login_at DESC LIMIT 1) AS name
       FROM platform_members m ORDER BY m.created_at`).all<AdminMember>();
    return c.json(results);
  })
  .post("/", async (c) => {
    const input = await readBody(c, z.strictObject({ email: z.string().trim().toLowerCase().pipe(z.email().max(120)), role }));
    if (isMainAdmin(c.env, input.email)) throw new ApiError(409, "This person already has full access.", "duplicate");
    const db = c.env.DB;
    const count = await db.prepare("SELECT COUNT(*) AS total FROM platform_members").first<{ total: number }>();
    if ((count?.total ?? 0) >= MAX_TEAM) throw badInput("The team is full. Remove someone first.");
    const result = await db.prepare("INSERT INTO platform_members (id, email, role, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (email) DO NOTHING")
      .bind(newId(), input.email, input.role, Date.now()).run();
    if (result.meta.changes === 0) throw new ApiError(409, "This person is already in the team.", "duplicate");
    return c.json({ ok: true }, 201);
  })
  .patch("/:id", async (c) => {
    const input = await readBody(c, z.strictObject({ role }));
    const result = await c.env.DB.prepare("UPDATE platform_members SET role = ?2 WHERE id = ?1").bind(c.req.param("id"), input.role).run();
    if (result.meta.changes === 0) throw notFound();
    return c.json({ ok: true });
  })
  .delete("/:id", async (c) => {
    const result = await c.env.DB.prepare("DELETE FROM platform_members WHERE id = ?1").bind(c.req.param("id")).run();
    if (result.meta.changes === 0) throw notFound();
    return c.json({ ok: true });
  });
