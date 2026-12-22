import { afterAll, beforeAll, expect, test } from "vitest";
import { quote, type PriceRule } from "../modules/booking/shared/rules.ts";
import type { BookingDetail } from "../modules/booking/shared/types.ts";
import { subscriptionStatus } from "../packages/core/shared/access.ts";
import { normalisePhone } from "../packages/core/shared/format.ts";
import { addMonths, toBusinessMinute, toUtcMs } from "../packages/core/shared/time.ts";
import { at, inDays, startWorld, today, type World } from "./harness.ts";

let world: World;
let shop: Awaited<ReturnType<World["makeShop"]>>;
beforeAll(async () => {
  world = await startWorld();
  shop = await world.makeShop("ledger");
});
afterAll(() => world.stop());

const pay = (id: string, body: object) => shop.owner.post<BookingDetail>(`${shop.base}/booking/bookings/${id}/payments`, { id: crypto.randomUUID(), kind: "payment", method: "cash", ...body });

test("a payment sent three times is recorded once; the same id with another amount is refused", async () => {
  const { body } = await world.book(shop.owner, shop.base, shop.full, at(7), at(8));
  const id = crypto.randomUUID();
  await Promise.all([1, 2, 3].map(() => pay(body.id, { id, amountPaise: 50_000 })));
  const after = (await shop.owner.get<BookingDetail>(`${shop.base}/booking/bookings/${body.id}`)).body;
  expect([after.paidPaise, after.payments.length]).toEqual([50_000, 1]);
  expect((await pay(body.id, { id, amountPaise: 60_000 })).status).toBe(409);
});

test("two people taking the full amount at once can't collect it twice", async () => {
  const { body } = await world.book(shop.owner, shop.base, shop.full, at(8), at(9));
  const replies = await Promise.all([pay(body.id, { amountPaise: 200_000 }), pay(body.id, { amountPaise: 200_000 })]);
  expect(replies.map((reply) => reply.status).sort()).toEqual([201, 400]);
});

test("random payments, refunds and corrections always add up", async () => {
  let seed = 7;
  const random = (max: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * max); };
  let total = 0;
  for (let n = 0; n < 4; n++) {
    const booking = (await world.book(shop.owner, shop.base, shop.full, at(10 + n), at(11 + n))).body;
    const entries: { id: string; effect: number; reversed: boolean }[] = [];
    const net = () => entries.reduce((sum, entry) => sum + (entry.reversed ? 0 : entry.effect), 0);
    for (let step = 0; step < 30; step++) {
      const kind = random(3);
      const target = entries[random(entries.length)];
      if (kind === 2 && target) {
        const expected = target.reversed ? 200 : net() - target.effect >= 0 ? 200 : 400;
        const reply = await shop.owner.post(`${shop.base}/booking/bookings/${booking.id}/payments/${target.id}/reverse`, { id: crypto.randomUUID() });
        expect(reply.status).toBe(expected);
        if (reply.status === 200) target.reversed = true;
      } else {
        const id = crypto.randomUUID();
        const amountPaise = (1 + random(80)) * 1000;
        const effect = kind === 1 ? -amountPaise : amountPaise;
        const ok = net() + effect >= 0 && (effect < 0 || net() + effect <= booking.pricePaise);
        const reply = await pay(booking.id, { id, amountPaise, kind: kind === 1 ? "refund" : "payment" });
        expect(reply.status).toBe(ok ? 201 : 400);
        if (ok) entries.push({ id, effect, reversed: false });
      }
      const seen = (await shop.owner.get<BookingDetail>(`${shop.base}/booking/bookings/${booking.id}`)).body.paidPaise;
      expect(seen).toBe(net());
    }
    total += net();
  }
  const { body: report } = await shop.owner.get(`${shop.base}/booking/reports?from=${today()}&to=${today()}`);
  expect(report.collected.total).toBe(total + 50_000 + 200_000);
  expect(report.byDay.reduce((sum: number, day: { paise: number }) => sum + day.paise, 0)).toBe(report.collected.total);
});

test("the ledger can't be edited or deleted, even by a direct query", async () => {
  await expect(world.db.prepare("UPDATE payments SET effect_paise = 1").run()).rejects.toThrow(/append-only/);
  await expect(world.db.prepare("DELETE FROM payments").run()).rejects.toThrow(/append-only/);
});

test("new prices don't change bookings already made", async () => {
  const before = (await world.book(shop.owner, shop.base, shop.full, at(18), at(19), { date: inDays(3) })).body;
  await shop.owner.send("PUT", `${shop.base}/booking/price-rules`, { rules: [{ label: "Peak", resourceId: null, weekdays: [0, 1, 2, 3, 4, 5, 6], start: at(18), end: at(22), ratePaise: 300_000 }] });
  expect((await shop.owner.get<BookingDetail>(`${shop.base}/booking/bookings/${before.id}`)).body.pricePaise).toBe(200_000);
  expect((await world.book(shop.owner, shop.base, shop.full, at(19), at(20), { date: inDays(3) })).body.pricePaise).toBe(300_000);
});

test("prices split where a rule starts, and follow a rule past midnight", () => {
  const rules: PriceRule[] = [
    { label: "Night", resourceId: null, weekdays: [6], start: at(22), end: at(26), ratePaise: 90_000 },
    { label: "Early", resourceId: "x", weekdays: [6], start: at(0), end: at(8), ratePaise: 40_000 },
  ];
  const price = (start: number, end: number, resourceId = "x", date = "2026-12-26") => quote({ date, start, end, resourceId, ratePaise: 60_000, rules }).totalPaise;
  expect(price(at(21, 30), at(22, 30))).toBe(30_000 + 45_000);
  expect(price(at(25), at(26))).toBe(90_000);
  expect(price(at(7), at(9))).toBe(40_000 + 60_000);
  expect(price(at(7), at(9), "y")).toBe(120_000);
  expect(price(at(22), at(23), "x", "2026-12-25")).toBe(60_000);
});

test("dates, months, phones and grace days", () => {
  expect(new Date(toUtcMs("2026-12-26", at(25), "Asia/Kolkata")).toISOString()).toBe("2026-12-26T19:30:00.000Z");
  expect(toBusinessMinute(toUtcMs("2026-12-26", at(25), "Asia/Kolkata"), "2026-12-26", "Asia/Kolkata")).toBe(at(25));
  expect(new Date(addMonths(Date.parse("2027-01-31T10:00:00Z"), 1)).toISOString()).toBe("2027-02-28T10:00:00.000Z");
  expect(["+91 98765 43210", "09876543210", "9876543210"].map(normalisePhone)).toEqual(Array(3).fill("919876543210"));
  expect(["12345", "5876543210", "98765432101"].map(normalisePhone)).toEqual([null, null, null]);
  const day = 86_400_000;
  expect([1, -1, -5, -6].map((days) => subscriptionStatus(days * day + 1, null, 0))).toEqual(["active", "grace", "grace", "expired"]);
});
