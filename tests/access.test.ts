import { afterAll, beforeAll, expect, test } from "vitest";
import { DAY_MS } from "../packages/core/shared/time.ts";
import { bookingModule } from "../modules/booking/server/index.ts";
import { createApi, createWorker } from "../packages/core/server/app.ts";
import { networkOf } from "../packages/core/server/rateLimit.ts";
import { TenantDb } from "../packages/core/server/tenantDb.ts";
import { at, inDays, ORIGIN, startWorld, type Client, type World } from "./harness.ts";

let world: World;
let a: Awaited<ReturnType<World["makeShop"]>>;
let b: Awaited<ReturnType<World["makeShop"]>>;
let staff: Client;
const UUID = "11111111-1111-4111-8111-111111111111";
const PUBLIC = [/^\/api\/auth\/(config|google|dev|logout)$/, /^\/api\/public\/booking\//];

beforeAll(async () => {
  world = await startWorld();
  a = await world.makeShop("alpha");
  b = await world.makeShop("bravo");
  await a.owner.post(`${a.base}/members`, { email: "staff@alpha.test" });
  staff = await world.login("staff@alpha.test");
});
afterAll(() => world.stop());

/** Every real endpoint registered in the app, so a route added later is covered without editing this test. */
function endpoints(api: { routes: { method: string; path: string }[] } = world.api) {
  const seen = new Map<string, { method: string; path: string }>();
  for (const route of api.routes) if (route.method !== "ALL") seen.set(`${route.method} ${route.path}`, { method: route.method, path: route.path });
  return [...seen.values()];
}
const fill = (path: string, shopId: string) => path.replace(/^\/api/, "").replace(":shopId", shopId).replace(":what", "customers").replace(/:\w+/g, UUID);
const shopEndpoints = () => endpoints().filter((route) => route.path.includes(":shopId"));

test("the route list is the real one", () => {
  expect(shopEndpoints().length).toBeGreaterThan(22);
});

test("every route outside the public list refuses a visitor", async () => {
  for (const [api, visitor] of [[world.api, world.client()], [world.adminApi, world.client("", "10.0.0.2", world.adminApi)]] as const) for (const { method, path } of endpoints(api)) {
    if (PUBLIC.some((pattern) => pattern.test(path))) continue;
    expect((await visitor.send(method, fill(path, a.id))).status, `${method} ${path}`).toBe(401);
  }
});

test("the owner of one venue is refused on every route of another", async () => {
  for (const { method, path } of shopEndpoints()) expect((await a.owner.send(method, fill(path, b.id))).status, `${method} ${path}`).toBe(403);
});

test("another venue's records can't be reached through your own venue", async () => {
  const theirs = await world.book(b.owner, b.base, b.full, at(9), at(10));
  expect(theirs.status).toBe(201);
  const id = theirs.body.id;
  const mine = `${a.base}/booking/bookings/${id}`;
  expect((await a.owner.get(mine)).status).toBe(404);
  for (const [action, body] of [["confirm", { version: 1 }], ["cancel", { version: 1 }], ["no-show", { version: 1 }], ["move", { version: 1, resourceId: a.full, date: inDays(3), start: at(9), end: at(10) }],
    ["payments", { id: crypto.randomUUID(), kind: "payment", amountPaise: 100, method: "cash" }]] as const) {
    expect((await a.owner.post(`${mine}/${action}`, body)).status, action).toBe(404);
  }
  expect((await world.book(a.owner, a.base, b.full, at(9), at(10))).status).toBe(404);
  // Reusing another venue's booking id must not reveal or overwrite it.
  const clash = await world.book(a.owner, a.base, a.full, at(9), at(10), { id });
  expect(clash.status).toBeGreaterThanOrEqual(400);
  expect(JSON.stringify(clash.body)).not.toContain("Test Player");
  expect((await b.owner.get(`${b.base}/booking/bookings/${id}`)).body.status).toBe("confirmed");
});

test("staff can't use owner-only routes", async () => {
  const p = a.base;
  const denied: [string, string][] = [
    ["GET", `${p}/members`], ["POST", `${p}/members`], ["DELETE", `${p}/members/${UUID}`], ["PUT", `${p}/profile`], ["GET", `${p}/audit`], ["GET", `${p}/account/export/customers`],
    ["PUT", `${p}/booking/settings`], ["PUT", `${p}/booking/price-rules`], ["POST", `${p}/booking/resources`], ["PATCH", `${p}/booking/resources/${UUID}`],
    ["GET", `${p}/booking/reports?from=${inDays(0)}&to=${inDays(0)}`], ["POST", `${p}/booking/bookings/${UUID}/payments/${UUID}/reverse`],
  ];
  for (const [method, path] of denied) expect((await staff.send(method, path)).status, `${method} ${path}`).toBe(403);
  const booking = await world.book(staff, p, a.full, at(12), at(13));
  expect(booking.status).toBe(201);
  expect((await world.book(staff, p, a.full, at(13), at(14), { pricePaise: 100 })).status).toBe(403);
  expect((await staff.post(`${p}/booking/bookings/${booking.body.id}/payments`, { id: crypto.randomUUID(), kind: "refund", amountPaise: 100, method: "cash" })).status).toBe(403);
});

test("product sites have no admin routes, and the admin site refuses venue owners", async () => {
  expect(endpoints().filter((route) => route.path.includes("platform"))).toEqual([]);
  const owner = await world.login("alpha@owner.test", world.adminApi);
  const adminRoutes = endpoints(world.adminApi).filter((route) => !route.path.startsWith("/api/auth"));
  expect(adminRoutes.length).toBeGreaterThan(8);
  for (const { method, path } of adminRoutes) expect((await owner.send(method, fill(path, a.id))).status, `${method} ${path}`).toBe(403);
  expect((await (await world.login("admin@slot.test")).get(`${a.base}/booking/setup`)).status).toBe(403);
});

test("removing someone locks them out at once", async () => {
  await a.owner.post(`${a.base}/members`, { email: "temp@alpha.test" });
  const temp = await world.login("temp@alpha.test");
  expect((await temp.get(`${a.base}/booking/setup`)).status).toBe(200);
  const member = (await a.owner.get(`${a.base}/members`)).body.find((item: { email: string }) => item.email === "temp@alpha.test");
  expect((await a.owner.send("DELETE", `${a.base}/members/${member.id}`)).status).toBe(200);
  expect((await temp.get(`${a.base}/booking/setup`)).status).toBe(403);
});

test("an owner can't remove the owner", async () => {
  const owner = (await a.owner.get(`${a.base}/members`)).body.find((item: { role: string }) => item.role === "owner");
  expect((await a.owner.send("DELETE", `${a.base}/members/${owner.id}`)).status).toBe(404);
});

test("when the plan ends every paid route and the public page close, but account and export stay", async () => {
  const c = await world.makeShop("charlie");
  const setPaidUntil = (ms: number) => world.db.prepare("UPDATE subscriptions SET paid_until = ?1 WHERE shop_id = ?2").bind(ms, c.id).run();
  await setPaidUntil(Date.now() - 4 * DAY_MS);
  expect((await c.owner.get(`${c.base}/booking/setup`)).status, "grace").toBe(200);
  await setPaidUntil(Date.now() - 6 * DAY_MS);
  for (const { method, path } of shopEndpoints()) {
    if (path.includes("/account")) continue;
    expect((await c.owner.send(method, fill(path, c.id))).status, `${method} ${path}`).toBe(402);
  }
  expect((await c.owner.get(`${c.base}/account`)).body.status).toBe("expired");
  expect((await c.owner.get(`${c.base}/account/export/bookings`)).status).toBe(200);
  const visitor = world.client();
  expect((await visitor.get("/public/booking/venues/charlie")).status).toBe(404);
  expect((await visitor.get(`/public/booking/venues/charlie/slots?date=${inDays(1)}`)).status).toBe(404);
  expect((await visitor.post("/public/booking/venues/charlie/requests", { resourceId: c.full, date: inDays(1), start: at(9), end: at(10), name: "Some One", phone: "9812345678" })).status).toBe(404);

  const payment = { id: crypto.randomUUID(), months: 1, amountPaise: 49_900 };
  await Promise.all([world.admin.post(`/platform/shops/${c.id}/payments`, payment), world.admin.post(`/platform/shops/${c.id}/payments`, payment)]);
  const account = (await c.owner.get(`${c.base}/account`)).body;
  expect(account.status).toBe("active");
  expect(account.paidUntil - Date.now()).toBeLessThan(32 * DAY_MS);
  await world.admin.post(`/platform/shops/${c.id}/suspend`, { suspended: true });
  expect((await c.owner.get(`${c.base}/booking/setup`)).status).toBe(402);
});

test("a product never serves another product's venues", async () => {
  const badminton = createApi({ product: "badminton", modules: [bookingModule] });
  const owner = await world.login("alpha@owner.test", badminton);
  expect((await owner.get("/me")).body.shops).toEqual([]);
  expect((await owner.get(`${a.base}/account`)).status).toBe(403);
  expect((await world.client("", "10.1.1.1", badminton).get("/public/booking/venues/alpha")).status).toBe(404);
});

test("writes from another site, or without JSON, are refused", async () => {
  const body = { id: crypto.randomUUID() };
  expect((await a.owner.send("POST", `${a.base}/members`, body, { Origin: "https://evil.example" })).status).toBe(403);
  expect((await a.owner.send("POST", `${a.base}/members`, body, { Origin: "" })).status).toBe(403);
  expect((await a.owner.send("POST", `${a.base}/members`, body, { "Content-Type": "text/plain" })).status).toBe(415);
  expect((await a.owner.send("POST", `${a.base}/members`, { email: "x".repeat(40_000) })).status).toBe(413);
});

test("dev sign-in only exists on this computer, for .test emails, when switched on", async () => {
  const request = (url: string, env: object, email = "x@y.test") =>
    world.api.request(`${url}/api/auth/dev`, { method: "POST", headers: { Origin: url, "Content-Type": "application/json" }, body: JSON.stringify({ email }) }, { ...world.env, ...env });
  expect((await request("https://slots.example", {})).status).toBe(404);
  expect((await request(ORIGIN, { DEV_AUTH: "" })).status).toBe(404);
  expect((await request(ORIGIN, {}, "real@gmail.com")).status).toBe(400);
});

test("a forged Google token is refused", async () => {
  const encode = (value: object) => btoa(JSON.stringify(value)).replaceAll("=", "");
  const claims = { iss: "https://accounts.google.com", aud: "client", sub: "1", email: "admin@slot.test", email_verified: true, exp: 9_999_999_999 };
  const reply = await world.api.request(`${ORIGIN}/api/auth/google`, {
    method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify({ credential: `${encode({ alg: "none" })}.${encode(claims)}.` }),
  }, { ...world.env, GOOGLE_CLIENT_ID: "client" });
  expect(reply.status).toBe(401);
});

test("sign-out ends the session on the server", async () => {
  const user = await world.login("leaver@x.test");
  expect((await user.get("/me")).status).toBe(200);
  await user.post("/auth/logout");
  expect((await user.get("/me")).status).toBe(401);
});

test("the tenant database refuses a query with no shop filter", () => {
  const tenant = new TenantDb(world.db, a.id);
  expect(() => tenant.sql("SELECT * FROM customers")).toThrow();
  expect(() => tenant.sql("SELECT * FROM customers WHERE shop_id = ?2", b.id)).toThrow();
});

test("text that looks like SQL or HTML is stored as plain text", async () => {
  const name = `Robert'); DROP TABLE users;-- <script>`;
  const booking = await world.book(a.owner, a.base, a.full, at(20), at(21), { name, phone: "9800000001" });
  expect(booking.body.name).toBe(name);
  expect((await a.owner.get(`${a.base}/customers?q=${encodeURIComponent("%")}`)).body).toEqual([]);
  expect((await a.owner.get(`${a.base}/customers?q=${encodeURIComponent("Robert')")}`)).body).toHaveLength(1);
});

test("exports can't carry spreadsheet formulas", async () => {
  await world.book(a.owner, a.base, a.full, at(21), at(22), { name: "=HYPERLINK(1)", phone: "9800000002" });
  expect((await a.owner.get(`${a.base}/account/export/customers`)).body).toContain(`"'=HYPERLINK(1)"`);
});

test("pages carry the security headers and other hosts are redirected", async () => {
  const worker = createWorker(createApi({ product: "turf", modules: [bookingModule] }));
  const env = { ...world.env, PUBLIC_URL: "https://slots.example", ASSETS: { fetch: async () => new Response("<html>") } } as never;
  const run = (url: string) => worker.fetch!(new Request(url) as never, env, {} as never);
  const page = await run("https://slots.example/");
  expect(page.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
  expect(page.headers.get("Strict-Transport-Security")).toBeTruthy();
  expect((await run("https://preview.other.dev/v/alpha")).headers.get("Location")).toBe("https://slots.example/v/alpha");
});

test("a half-finished bot check refuses requests instead of skipping the check", async () => {
  const send = (env: object) => world.api.request(`${ORIGIN}/api/public/booking/venues/alpha/requests`, {
    method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json", "CF-Connecting-IP": crypto.randomUUID() },
    body: JSON.stringify({ resourceId: a.full, date: inDays(9), start: at(9), end: at(10), name: "Bot", phone: "9812345678" }),
  }, { ...world.env, ...env });
  expect((await send({ TURNSTILE_SITE_KEY: "site" })).status).toBe(503);
  expect((await send({ TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET: "secret" })).status).toBe(403);
});

test("addresses from one IPv6 network count as one visitor", () => {
  expect(networkOf("2405:0201:a:b:1:2:3:4")).toBe(networkOf("2405:201:A:B::9"));
  expect(networkOf("2405:201::1")).toBe("2405:201:0:0");
  expect(networkOf("2405:201:a:b::1")).not.toBe(networkOf("2405:201:a:c::1"));
  expect(networkOf("49.36.1.2")).toBe("49.36.1.2");
});

test("the admin site runs the venues of every product", async () => {
  const badminton = createApi({ product: "badminton", modules: [bookingModule] });
  const venue = { product: "badminton", ownerEmail: "courts@owner.test", plan: { trialDays: 14 } };
  const created = await world.admin.post<{ id: string }>("/platform/shops", venue);
  expect(created.status).toBe(201);
  const base = `/shops/${created.body.id}`;
  const listed = (await world.admin.get("/platform/shops")).body as { id: string; product: string }[];
  expect(listed.find((shop) => shop.id === created.body.id)?.product).toBe("badminton");
  expect(listed.find((shop) => shop.id === a.id)?.product).toBe("turf");

  // The owner gets in only on their own product's site.
  const owner = await world.login("courts@owner.test", badminton);
  expect((await owner.get(`${base}/booking/setup`)).status).toBe(200);
  expect((await (await world.login("courts@owner.test")).get(`${base}/account`)).status).toBe(403);
  await world.admin.post(`/platform/shops/${created.body.id}/suspend`, { suspended: true });
  expect((await owner.get(`${base}/booking/setup`)).status).toBe(402);
  expect((await world.admin.post("/platform/shops", { ...venue, ownerEmail: "nobody@owner.test", product: "cricket" })).status).toBe(400);
});

test("each admin role can do only its own work, and only the main admin runs the team", async () => {
  const TEAM = "/platform/team";
  const manager = await world.login("manager@slot.test", world.adminApi);
  expect((await manager.get("/me")).status, "before being added").toBe(403);
  expect((await world.admin.post(TEAM, { email: "Manager@slot.test", role: "manager" })).status).toBe(201);
  await world.admin.post(TEAM, { email: "viewer@slot.test", role: "viewer" });
  const viewer = await world.login("viewer@slot.test", world.adminApi);
  expect((await manager.get("/me")).body.role).toBe("manager");
  const team = (await world.admin.get(TEAM)).body as { id: string; email: string }[];
  const managerId = team.find((member) => member.email === "manager@slot.test")!.id;

  for (const helper of [manager, viewer]) {
    expect((await helper.get(TEAM)).status).toBe(403);
    expect((await helper.post(TEAM, { email: "friend@slot.test", role: "manager" })).status).toBe(403);
    expect((await helper.send("PATCH", `${TEAM}/${managerId}`, { role: "manager" })).status).toBe(403);
    expect((await helper.send("DELETE", `${TEAM}/${managerId}`)).status).toBe(403);
    expect((await helper.get("/platform/shops")).status).toBe(200);
  }
  const payment = () => ({ id: crypto.randomUUID(), months: 1, amountPaise: 49_900 });
  const venue = { product: "turf", ownerEmail: "roles@owner.test", plan: { trialDays: 14 } };
  expect((await viewer.post("/platform/shops", venue)).status).toBe(403);
  expect((await viewer.post(`/platform/shops/${b.id}/payments`, payment())).status).toBe(403);
  expect((await viewer.post(`/platform/shops/${b.id}/suspend`, { suspended: true })).status).toBe(403);
  expect((await manager.post("/platform/shops", venue)).status).toBe(201);
  expect((await manager.post(`/platform/shops/${b.id}/payments`, payment())).status).toBe(200);

  // Nobody can make a main admin from the app, and changes apply to people already signed in.
  expect((await world.admin.post(TEAM, { email: "x@slot.test", role: "main" })).status).toBe(400);
  expect((await world.admin.post(TEAM, { email: "admin@slot.test", role: "viewer" })).status).toBe(409);
  await world.admin.send("PATCH", `${TEAM}/${managerId}`, { role: "viewer" });
  expect((await manager.post(`/platform/shops/${b.id}/payments`, payment())).status).toBe(403);
  await world.admin.send("DELETE", `${TEAM}/${managerId}`);
  expect((await manager.get("/platform/shops")).status).toBe(403);
});

test("an account needs only a Gmail and a plan, and the owner sets up the venue once", async () => {
  const LIST = "/public/booking/venues";
  const names = async () => ((await world.client().get(LIST)).body as { name: string }[]).map((venue) => venue.name);
  const create = (ownerEmail: string, plan: object) => world.admin.post<{ id: string }>("/platform/shops", { product: "turf", ownerEmail, plan });
  const { body: { id }, status } = await create("New.Owner@owner.test", { months: 3, amountPaise: 149_700 });
  expect(status).toBe(201);
  const paid = await world.db.prepare("SELECT amount_paise, months FROM subscription_payments WHERE shop_id = ?1").bind(id).all();
  expect(paid.results).toEqual([{ amount_paise: 149_700, months: 3 }]);

  const owner = await world.login("new.owner@owner.test");
  const account = async () => (await owner.get(`/shops/${id}/account`)).body;
  expect((await owner.get("/me")).body.shops).toHaveLength(1);
  expect((await account()).status).toBe("active");
  expect((await account()).paidUntil - Date.now()).toBeGreaterThan(85 * 86_400_000);

  // Hidden from customers until the owner has filled in the details.
  expect(await names()).not.toContain("");
  expect((await world.client().get(`${LIST}/${id}`)).status).toBe(404);
  const save = (name: string) => owner.send("PUT", `/shops/${id}/profile`, { name, phone: "9876543211", address: "Sector 9", about: "" });
  expect((await save("Alpha!")).status).toBe(200);
  const { slug } = (await account()).shop;
  expect(slug, "alpha is taken, so it gets an ending").toMatch(/^alpha-[0-9a-f]{4}$/);
  expect((await world.client().get(`${LIST}/${slug}`)).body.name).toBe("Alpha!");
  await save("Renamed Arena");
  expect((await account()).shop.slug, "a shared link never changes").toBe(slug);
  expect(await names()).toContain("Renamed Arena");
  const [listed] = ((await world.client().get(LIST)).body as object[]);
  expect(Object.keys(listed!).sort(), "nothing private in the public list").toEqual(["address", "name", "slug"]);
  await world.admin.post(`/platform/shops/${id}/suspend`, { suspended: true });
  expect(await names()).not.toContain("Renamed Arena");

  // A name with no Latin letters still gets a working link.
  const hindi = (await create("hindi@owner.test", { trialDays: 14 })).body.id;
  const hindiOwner = await world.login("hindi@owner.test");
  await hindiOwner.send("PUT", `/shops/${hindi}/profile`, { name: "खेल मैदान", phone: "9876543212", address: "", about: "" });
  expect((await hindiOwner.get(`/shops/${hindi}/account`)).body.shop.slug).toBe("venue");

  for (const plan of [{}, { months: 0, amountPaise: 0 }, { months: 1 }, { trialDays: 14, months: 1, amountPaise: 0 }]) expect((await create("bad@owner.test", plan)).status).toBe(400);
});

test("one Gmail works for only one account, in every product and role", async () => {
  const create = (product: string, ownerEmail: string) => world.admin.post("/platform/shops", { product, ownerEmail, plan: { trialDays: 14 } });
  expect((await create("turf", "single@owner.test")).status).toBe(201);
  for (const [product, email] of [["turf", "single@owner.test"], ["badminton", "SINGLE@owner.test"], ["badminton", "staff@alpha.test"]] as const) {
    const again = await create(product, email);
    expect([again.status, again.body.code]).toEqual([409, "duplicate"]);
  }
  expect((await a.owner.post(`${a.base}/members`, { email: "single@owner.test" })).status, "as staff elsewhere").toBe(409);
  // A refused account leaves nothing behind.
  const left = await world.db.prepare("SELECT COUNT(*) AS total FROM shops s WHERE NOT EXISTS (SELECT 1 FROM shop_members m WHERE m.shop_id = s.id)").first<{ total: number }>();
  expect(left?.total).toBe(0);
  const race = await Promise.all([create("turf", "race@owner.test"), create("badminton", "race@owner.test")]);
  expect(race.map((reply) => reply.status).sort()).toEqual([201, 409]);
});
