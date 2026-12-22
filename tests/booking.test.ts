import { afterAll, beforeAll, expect, test } from "vitest";
import type { BookingDetail } from "../modules/booking/shared/types.ts";
import { at, inDays, startWorld, type World } from "./harness.ts";

let world: World;
let shop: Awaited<ReturnType<World["makeShop"]>>;
beforeAll(async () => {
  world = await startWorld();
  shop = await world.makeShop("arena");
});
afterAll(() => world.stop());

const book = (resource: string, start: number, end: number, extra: object = {}) => world.book(shop.owner, shop.base, resource, start, end, extra);
const act = (id: string, action: string, body: object) => shop.owner.post<BookingDetail & { code?: string }>(`${shop.base}/booking/bookings/${id}/${action}`, body);
const units = async (id: string) => (await world.db.prepare("SELECT COUNT(*) AS n FROM bk_units WHERE booking_id = ?1").bind(id).first<{ n: number }>())!.n;
const expireHold = (phone: string) => world.db.prepare("UPDATE bk_bookings SET hold_expires_at = ?1 WHERE contact_phone = ?2").bind(Date.now() - 1000, `91${phone}`).run();
const request = (ip: string, body: object) => world.client("", ip).post("/public/booking/venues/arena/requests", { resourceId: shop.full, name: "Web Player", phone: "9700000001", ...body });

test("ten people booking one slot at once: exactly one gets it", async () => {
  const replies = await Promise.all(Array.from({ length: 10 }, () => book(shop.full, at(7), at(8))));
  expect(replies.filter((reply) => reply.status === 201)).toHaveLength(1);
  expect(replies.filter((reply) => reply.body.code === "slot_taken")).toHaveLength(9);
});

test("the full turf clashes with either half; the halves don't clash with each other", async () => {
  expect((await book(shop.halfA, at(9), at(10))).status).toBe(201);
  expect((await book(shop.halfB, at(9), at(10))).status).toBe(201);
  expect((await book(shop.full, at(9), at(10))).body.code).toBe("slot_taken");
  expect((await book(shop.full, at(10), at(11))).status).toBe(201);
  expect((await book(shop.halfB, at(10), at(11))).body.code).toBe("slot_taken");
});

test("partly overlapping bookings of other lengths clash, touching ones don't", async () => {
  expect((await book(shop.full, at(12), at(13, 30))).status).toBe(201);
  expect((await book(shop.full, at(13, 15), at(14))).body.code).toBe("slot_taken");
  expect((await book(shop.full, at(13, 30), at(14))).status).toBe(201);
});

test("a booking across midnight keeps its business day and blocks the hours after", async () => {
  const late = await book(shop.full, at(23), at(25));
  expect(late.body.businessDate).toBe(inDays(2));
  expect(late.body.endAt - late.body.startAt).toBe(2 * 3_600_000);
  expect((await book(shop.full, at(24), at(25))).body.code).toBe("slot_taken");
  expect((await book(shop.full, at(25), at(27))).status).toBe(400);
});

test("a retry with the same id saves one booking", async () => {
  const id = crypto.randomUUID();
  const [first, second] = await Promise.all([book(shop.full, at(15), at(16), { id }), book(shop.full, at(15), at(16), { id })]);
  expect([first.status, second.status]).toEqual([201, 201]);
  expect(await units(id)).toBe(8);
});

test("a public request holds the slot, then lets it go when time runs out", async () => {
  const date = inDays(3);
  const held = await request("1.1.1.1", { date, start: at(9), end: at(10) });
  expect(held.status).toBe(201);
  const slot = async () => (await world.client().get(`/public/booking/venues/arena/slots?date=${date}`)).body.resources.find((item: { id: string }) => item.id === shop.full).slots.find((item: { start: number }) => item.start === at(9));
  expect((await slot()).free).toBe(false);
  expect((await request("1.1.1.2", { date, start: at(9), end: at(10), phone: "9700000002" })).body.code).toBe("slot_taken");
  await expireHold("9700000001");
  expect((await slot()).free).toBe(true);
  expect((await world.client().get(`/public/booking/requests/${held.body.token}`)).body.status).toBe("expired");
  expect((await request("1.1.1.3", { date, start: at(9), end: at(10), phone: "9700000003" })).status).toBe(201);
  // The first request can no longer be confirmed: someone else has the slot.
  const requests = (await shop.owner.get(`${shop.base}/booking/requests`)).body as BookingDetail[];
  const lost = requests.find((item) => item.phone === "919700000001")!;
  expect((await act(lost.id, "confirm", { version: lost.version })).body.code).toBe("slot_taken");
  expect((await world.client().get(`/public/booking/requests/${held.body.token}`)).body.status).toBe("expired");
});

test("a late confirm still works while the slot is free, and creates the customer only then", async () => {
  await request("2.1.1.1", { date: inDays(3), start: at(12), end: at(13), phone: "9700000010" });
  await expireHold("9700000010");
  expect((await shop.owner.get(`${shop.base}/customers?q=9700000010`)).body).toHaveLength(0);
  const item = ((await shop.owner.get(`${shop.base}/booking/requests`)).body as BookingDetail[]).find((row) => row.phone === "919700000010")!;
  const replies = await Promise.all([act(item.id, "confirm", { version: item.version }), act(item.id, "confirm", { version: item.version })]);
  expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
  expect(await units(item.id)).toBe(8);
  expect((await shop.owner.get(`${shop.base}/customers?q=9700000010`)).body).toHaveLength(1);
});

test("public requests are limited per phone and per connection, and must fit the slot grid", async () => {
  const date = inDays(4);
  const phone = "9700000020";
  expect((await request("3.1.1.1", { date, start: at(9), end: at(10), phone })).status).toBe(201);
  expect((await request("3.1.1.1", { date, start: at(10), end: at(11), phone })).status).toBe(201);
  expect((await request("3.1.1.1", { date, start: at(11), end: at(12), phone })).body.code).toBe("too_many_holds");
  expect((await request("3.1.1.1", { date, start: at(12, 15), end: at(13, 15), phone: "9700000021" })).status).toBe(400);
  expect((await request("3.1.1.1", { date, start: at(12), end: at(20), phone: "9700000021" })).status).toBe(400);
  expect((await request("3.1.1.1", { date: inDays(40), start: at(12), end: at(13), phone: "9700000021" })).status).toBe(400);
  expect((await request("3.1.1.1", { date, start: at(12), end: at(13), phone: "9700000021" })).status).toBe(429);
});

test("public answers never contain a customer's details", async () => {
  await book(shop.full, at(9), at(10), { date: inDays(5), name: "Secret Person", phone: "9811111111" });
  const text = JSON.stringify([(await world.client().get("/public/booking/venues/arena")).body, (await world.client().get(`/public/booking/venues/arena/slots?date=${inDays(5)}`)).body]);
  expect(text).not.toMatch(/Secret|9811111111/);
});

test("a move to a taken slot fails and keeps the original", async () => {
  const date = inDays(6);
  const first = (await book(shop.full, at(9), at(10), { date })).body;
  await book(shop.full, at(11), at(12), { date });
  expect((await act(first.id, "move", { version: 1, resourceId: shop.full, date, start: at(11), end: at(12) })).body.code).toBe("slot_taken");
  const after = (await shop.owner.get<BookingDetail>(`${shop.base}/booking/bookings/${first.id}`)).body;
  expect([after.startAt, after.version, await units(first.id)]).toEqual([first.startAt, 1, 8]);
  // Overlapping its own old time is fine.
  expect((await act(first.id, "move", { version: 1, resourceId: shop.full, date, start: at(9, 30), end: at(10, 30) })).status).toBe(200);
  expect((await book(shop.full, at(8, 30), at(9, 30), { date })).status).toBe(201);
});

test("cancel and move at the same moment never leave stray time blocked", async () => {
  const date = inDays(7);
  for (let round = 0; round < 8; round++) {
    const booking = (await book(shop.full, at(9), at(10), { date })).body;
    const replies = await Promise.all([act(booking.id, "cancel", { version: 1 }), act(booking.id, "move", { version: 1, resourceId: shop.halfA, date, start: at(14), end: at(15) })]);
    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
    const now = (await shop.owner.get<BookingDetail>(`${shop.base}/booking/bookings/${booking.id}`)).body;
    expect(await units(booking.id)).toBe(now.status === "cancelled" ? 0 : 4);
    if (now.status !== "cancelled") await act(booking.id, "cancel", { version: now.version });
  }
});

test("a regular booking shows clashes, saves the rest, and cancels only what's ahead", async () => {
  const date = inDays(8);
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const slot = { resourceId: shop.halfB, date, start: at(18), end: at(19), weekdays: [weekday], weeks: 4 };
  await book(shop.full, at(18), at(19), { date: inDays(15) });
  const preview = (await shop.owner.post(`${shop.base}/booking/series/preview`, slot)).body;
  expect(preview.dates.map((item: { free: boolean }) => item.free)).toEqual([true, false, true, true]);
  const body = { ...slot, id: crypto.randomUUID(), name: "Monday Club", phone: "9822222222", skipDates: [] as string[] };
  expect((await shop.owner.post(`${shop.base}/booking/series`, body)).body.code).toBe("slot_taken");
  const rows = () => world.db.prepare("SELECT status, COUNT(*) AS n FROM bk_bookings WHERE series_id = ?1 GROUP BY status").bind(body.id).all();
  expect((await rows()).results).toEqual([]);
  expect((await shop.owner.post(`${shop.base}/booking/series`, { ...body, skipDates: [inDays(15)] })).status).toBe(201);
  expect((await rows()).results).toEqual([{ status: "confirmed", n: 3 }]);
  expect((await shop.owner.post(`${shop.base}/booking/series/${body.id}/cancel`)).body.cancelled).toBe(3);
  expect((await book(shop.halfB, at(18), at(19), { date })).status).toBe(201);
});

test("after a burst of random activity, blocked time matches the live bookings exactly", async () => {
  const date = inDays(10);
  let seed = 42;
  const random = (max: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * max); };
  const resources = [shop.full, shop.halfA, shop.halfB];
  const slot = () => { const start = at(6) + random(16) * 30; return { resourceId: resources[random(3)]!, date, start, end: start + (1 + random(4)) * 30 }; };
  const known: { id: string; version: number }[] = [];
  for (let round = 0; round < 25; round++) {
    await Promise.all(Array.from({ length: 4 }, async () => {
      const target = known[random(known.length)];
      const kind = random(3);
      if (kind === 0 || !target) {
        const s = slot();
        const reply = await book(s.resourceId, s.start, s.end, { date });
        if (reply.status === 201) known.push(reply.body);
        return;
      }
      const reply = kind === 1 ? await act(target.id, "cancel", { version: target.version }) : await act(target.id, "move", { version: target.version, ...slot() });
      if (reply.status === 200) target.version = reply.body.version;
      expect(reply.status).toBeLessThan(500);
    }));
  }
  const mismatch = await world.db.prepare(
    `SELECT b.id FROM bk_bookings b WHERE b.business_date = ?1 AND (SELECT COUNT(*) FROM bk_units u WHERE u.booking_id = b.id) <>
       CASE WHEN b.status = 'confirmed' THEN ((b.end_at - b.start_at) / 900000) * (SELECT COUNT(*) FROM bk_resource_spaces s WHERE s.resource_id = b.resource_id) ELSE 0 END`).bind(date).all();
  expect(mismatch.results).toEqual([]);
  expect(known.length).toBeGreaterThan(5);
});

test("times that have already gone are not offered or shown as booked", async () => {
  const { body } = await world.client().get(`/public/booking/venues/arena/slots?date=${inDays(-1)}`);
  const starts = body.resources.flatMap((item: { slots: { start: number }[] }) => item.slots.map((slot) => slot.start));
  expect(starts.every((start: number) => start >= at(24))).toBe(true);
  expect((await request("4.1.1.1", { date: inDays(-1), start: at(9), end: at(10), phone: "9700000030" })).status).toBe(400);
});
