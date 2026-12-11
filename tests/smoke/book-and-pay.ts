const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "test@example.com";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "password123";

async function api(
  path: string,
  opts: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}
) {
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
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) {
    throw new Error(`${opts.method ?? "GET"} ${path} -> ${res.status} ${JSON.stringify(body)}`);
  }
  return body;
}

async function main() {
  const admin = await api("/auth/login", {
    method: "POST",
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });

  const event = await api("/events", {
    method: "POST",
    token: admin.token,
    body: {
      title: "Smoke test event",
      venue: "Smoke Arena",
      startsAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
      totalSeats: 5,
      price: 250,
    },
  });

  const email = `smoke-${Date.now()}@example.com`;
  const buyer = await api("/auth/register", {
    method: "POST",
    body: { name: "Smoke Buyer", email, password: "password123" },
  });

  const booking = await api(`/events/${event.id}/bookings`, {
    method: "POST",
    token: buyer.token,
    headers: { "Idempotency-Key": `smoke-${Date.now()}` },
    body: { seatCount: 2 },
  });
  console.log(`Booked: id=${booking.id} status=${booking.status}`);

  const paid = await api(`/bookings/${booking.id}/pay`, { method: "POST", token: buyer.token });
  console.log(`Paid:   id=${paid.id} status=${paid.status}`);

  const after = await api(`/events/${event.id}`);
  console.log(`Seats:  ${after.availableSeats} of ${after.totalSeats} available (expected 3 of 5)`);
  console.log(`Now check the worker terminal for an [email] line for ${email}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});