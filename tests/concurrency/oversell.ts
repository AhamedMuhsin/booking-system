import { pool } from "../../src/config/db.js";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "test@example.com";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "password123";
const runId = Date.now();

type ApiResult = { status: number; body: any };

async function api(
  path: string,
  opts: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}
): Promise<ApiResult> {
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...opts.headers,
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function loginAdmin(): Promise<string> {
  const res = await api("/auth/login", {
    method: "POST",
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  if (res.status !== 200 || res.body.user.role !== "admin") {
    throw new Error("Admin login failed. Set ADMIN_EMAIL / ADMIN_PASSWORD for an admin user.");
  }
  return res.body.token;
}

async function registerUsers(count: number, label: string): Promise<string[]> {
  const tokens: string[] = [];
  for (let start = 0; start < count; start += 10) {
    const size = Math.min(10, count - start);
    const batch = Array.from({ length: size }, (_, k) => start + k);
    const results = await Promise.all(
      batch.map((i) =>
        api("/auth/register", {
          method: "POST",
          body: {
            name: `Load ${i}`,
            email: `load-${runId}-${label}-${i}@example.com`,
            password: "password123",
          },
        })
      )
    );
    for (const r of results) {
      if (r.status !== 201) throw new Error(`Register failed: ${JSON.stringify(r.body)}`);
      tokens.push(r.body.token);
    }
  }
  return tokens;
}

async function createEvent(adminToken: string, title: string, totalSeats: number): Promise<number> {
  const res = await api("/events", {
    method: "POST",
    token: adminToken,
    body: {
      title,
      venue: "Load Test Arena",
      startsAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
      totalSeats,
      price: 100,
    },
  });
  if (res.status !== 201) throw new Error(`Create event failed: ${JSON.stringify(res.body)}`);
  return res.body.id;
}

function tally(results: ApiResult[]): Record<number, number> {
  const counts: Record<number, number> = {};
  for (const r of results) counts[r.status] = (counts[r.status] ?? 0) + 1;
  return counts;
}

// Ground truth comes straight from the database, not from API responses
async function dbState(eventId: number) {
  const ev = await pool.query(
    "SELECT total_seats, available_seats FROM events WHERE id = $1",
    [eventId]
  );
  const bk = await pool.query(
    `SELECT COUNT(*) AS n, COALESCE(SUM(seat_count), 0) AS seats
       FROM bookings WHERE event_id = $1 AND status IN ('PENDING', 'CONFIRMED')`,
    [eventId]
  );
  return {
    total: ev.rows[0].total_seats as number,
    available: ev.rows[0].available_seats as number,
    bookings: Number(bk.rows[0].n),
    seatsBooked: Number(bk.rows[0].seats),
  };
}

function check(label: string, ok: boolean, detail: string): boolean {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label} (${detail})`);
  return ok;
}

async function oversellScenario(
  adminToken: string,
  name: string,
  cfg: { totalSeats: number; users: number; seatsPerBooking: number }
): Promise<boolean> {
  const { totalSeats, users, seatsPerBooking } = cfg;
  console.log(
    `\nScenario ${name}: ${users} users each want ${seatsPerBooking} seat(s), event has ${totalSeats}`
  );

  const eventId = await createEvent(adminToken, `Load test ${name}`, totalSeats);
  const tokens = await registerUsers(users, name.toLowerCase());

  const started = Date.now();
  const results = await Promise.all(
    tokens.map((token, i) =>
      api(`/events/${eventId}/bookings`, {
        method: "POST",
        token,
        headers: { "Idempotency-Key": `load-${runId}-${i}` },
        body: { seatCount: seatsPerBooking },
      })
    )
  );
  const elapsed = Date.now() - started;

  const counts = tally(results);
  const state = await dbState(eventId);
  const expected = Math.floor(totalSeats / seatsPerBooking);
  console.log(`  ${users} simultaneous requests finished in ${elapsed} ms: ${JSON.stringify(counts)}`);

  return [
    check("expected number of bookings succeeded", (counts[201] ?? 0) === expected,
      `expected ${expected}, got ${counts[201] ?? 0}`),
    check("every other request was cleanly rejected (409)", (counts[409] ?? 0) === users - expected,
      `expected ${users - expected}, got ${counts[409] ?? 0}`),
    check("seats booked never exceed total seats", state.seatsBooked <= state.total,
      `${state.seatsBooked} booked of ${state.total}`),
    check("available seats = total - booked", state.available === state.total - state.seatsBooked,
      `available ${state.available}`),
  ].every(Boolean);
}

async function idempotencyScenario(adminToken: string): Promise<boolean> {
  console.log("\nScenario C: one user sends the SAME request 20 times at once (event has 1 seat)");

  const eventId = await createEvent(adminToken, "Load test C", 1);
  const [token] = await registerUsers(1, "c");
  const key = `load-${runId}-same-key`;

  const results = await Promise.all(
    Array.from({ length: 20 }, () =>
      api(`/events/${eventId}/bookings`, {
        method: "POST",
        token,
        headers: { "Idempotency-Key": key },
        body: { seatCount: 1 },
      })
    )
  );

  const counts = tally(results);
  const ids = new Set(results.filter((r) => r.status < 300).map((r) => r.body.id));
  const state = await dbState(eventId);
  console.log(`  responses: ${JSON.stringify(counts)}`);

  return [
    check("exactly one request created the booking (201)", (counts[201] ?? 0) === 1, JSON.stringify(counts)),
    check("all other requests got the original back (200)", (counts[200] ?? 0) === 19, JSON.stringify(counts)),
    check("all responses point to the same booking", ids.size === 1, `${ids.size} distinct booking id(s)`),
    check("one booking row, one seat taken", state.bookings === 1 && state.available === 0,
      `${state.bookings} booking(s), ${state.available} seats left`),
  ].every(Boolean);
}

async function main() {
  const adminToken = await loginAdmin();

  const outcomes = [
    await oversellScenario(adminToken, "A", { totalSeats: 10, users: 100, seatsPerBooking: 1 }),
    await oversellScenario(adminToken, "B", { totalSeats: 15, users: 40, seatsPerBooking: 2 }),
    await idempotencyScenario(adminToken),
  ];

  const allPassed = outcomes.every(Boolean);
  console.log(allPassed ? "\nAll concurrency checks passed." : "\nSome checks FAILED.");
  process.exitCode = allPassed ? 0 : 1;
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());