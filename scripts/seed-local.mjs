// Fills the local database with a demo venue for each product, through the admin site. Talks only to localhost.
import { APPS } from "./apps.mjs";

const TZ = "Asia/Kolkata";
const date = (days) => new Date(Date.now() + days * 86_400_000).toLocaleDateString("en-CA", { timeZone: TZ });
const minutes = (hour) => Math.round(hour * 60);

const VENUES = {
  badminton: {
    name: "Smash Arena", slug: "smash-arena", rate: 40_000, courts: ["Court 1", "Court 2", "Court 3"].map((name) => ({ name, ratePaise: 40_000, halves: null })), peak: 60_000,
  },
  turf: {
    name: "Green Park Turf", slug: "green-park-turf", rate: 160_000, courts: [{ name: "Main turf", ratePaise: 160_000, halves: { names: ["Half A", "Half B"], ratePaise: 90_000 } }], peak: 220_000,
  },
};
const PEOPLE = [["Aarav Mehta", "9812300001"], ["Priya Nair", "9812300002"], ["Rohan Gupta", "9812300003"], ["Sneha Iyer", "9812300004"], ["Kabir Singh", "9812300005"], ["Office League FC", "9812300006"]];

async function seed(product) {
  const origin = `http://localhost:${APPS[product].port}`;
  const venue = VENUES[product];
  const session = async (email, origin) => {
    const call = async (method, path, body, cookie) => {
      const response = await fetch(`${origin}/api${path}`, { method, headers: { Origin: origin, "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) }, ...(method === "GET" ? {} : { body: JSON.stringify(body) }) });
      const data = await response.json();
      if (!response.ok) throw new Error(`${product} ${method} ${path}: ${response.status} ${JSON.stringify(data)}`);
      return { data, response };
    };
    const { response } = await call("POST", "/auth/dev", { email });
    const cookie = response.headers.get("set-cookie").split(";")[0];
    return async (method, path, body) => (await call(method, path, body, cookie)).data;
  };
  const admin = await session("admin@demo.test", `http://localhost:${APPS.admin.port}`);
  if ((await admin("GET", "/platform/shops")).some((shop) => shop.product === product && shop.slug === venue.slug)) return console.log(`${product}: already filled`);
  const { id } = await admin("POST", "/platform/shops", { product, ownerEmail: `${product}@demo.test`, plan: { trialDays: 30 } });
  const owner = await session(`${product}@demo.test`, origin);
  const shop = `/shops/${id}`;
  await owner("PUT", `${shop}/profile`, { name: venue.name, phone: "9876543210", address: "Sector 21, near the metro station", about: "Free parking. Please bring non-marking shoes." });
  for (const court of venue.courts) await owner("POST", `${shop}/booking/resources`, court);
  await owner("PUT", `${shop}/booking/settings`, { slotMinutes: 60, holdMinutes: 15, daysAhead: 14, publicEnabled: true, hours: Array.from({ length: 7 }, () => ({ open: minutes(6), close: minutes(25), closed: false })) });
  await owner("PUT", `${shop}/booking/price-rules`, { rules: [{ label: "Evening peak", resourceId: null, weekdays: [0, 1, 2, 3, 4, 5, 6], start: minutes(18), end: minutes(22), ratePaise: venue.peak }] });
  await owner("POST", `${shop}/members`, { email: `${product}-staff@demo.test` });
  const { resources } = await owner("GET", `${shop}/booking/setup`);
  const slots = [[0, 0, 7, 1], [0, 1, 8, 1], [0, 2, 9, 2], [0, 0, 18, 1], [0, 1, 19, 1.5], [0, 2, 20, 1], [0, 0, 21, 2], [1, 0, 7, 1], [1, 1, 18, 2], [1, 2, 19, 1], [-1, 0, 18, 2], [-1, 1, 20, 1]];
  for (const [index, [day, place, start, hours]] of slots.entries()) {
    const [name, phone] = PEOPLE[index % PEOPLE.length];
    const booking = await owner("POST", `${shop}/booking/bookings`, { id: crypto.randomUUID(), resourceId: resources[place].id, date: date(day), start: minutes(start), end: minutes(start + hours), name, phone, note: "" });
    const paid = [1, 0.5, 0][index % 3] * booking.pricePaise;
    if (paid) await owner("POST", `${shop}/booking/bookings/${booking.id}/payments`, { id: crypto.randomUUID(), kind: "payment", amountPaise: paid, method: index % 2 ? "cash" : "upi" });
  }
  await owner("POST", `${shop}/booking/blocks`, { id: crypto.randomUUID(), resourceId: resources[0].id, date: date(0), start: minutes(13), end: minutes(15), note: "Cleaning" });
  const response = await fetch(`${origin}/api/public/booking/venues/${venue.slug}/requests`, { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ resourceId: resources[1].id, date: date(1), start: minutes(20), end: minutes(21), name: "Ishaan Rao", phone: "9812300009" }) });
  if (!response.ok) throw new Error(`Request: ${response.status}`);
  console.log(`${product}: ready at ${origin}/v/${venue.slug}`);
}

for (const product of Object.keys(VENUES)) await seed(product).catch((error) => { console.error(error.message); process.exitCode = 1; });
console.log(`Test sign-ins: badminton@demo.test or turf@demo.test (owner), badminton-staff@demo.test or turf-staff@demo.test, admin@demo.test on http://localhost:${APPS.admin.port}`);
