import { pool } from "../../config/db.js";
import { withTransaction } from "../../db/withTransaction.js";
import { AppError } from "../../utils/AppError.js";
import { randomUUID } from "node:crypto";
import { env } from "../../config/env.js";
import { enqueueConfirmationEmail, scheduleExpiry } from "../../jobs/queues.js";

function toDto(r: Record<string, any>) {
  return {
    id: Number(r.id),
    userId: Number(r.user_id),
    eventId: Number(r.event_id),
    seatCount: r.seat_count,
    status: r.status as "PENDING" | "CONFIRMED" | "CANCELLED" | "EXPIRED",
    unitPrice: Number(r.unit_price),
    expiresAt: r.expires_at,
    createdAt: r.created_at,
  };
}

async function findByIdempotencyKey(userId: number, key: string) {
  const { rows } = await pool.query(
    "SELECT * FROM bookings WHERE user_id = $1 AND idempotency_key = $2",
    [userId, key]
  );
  return rows[0] ? toDto(rows[0]) : null;
}

export async function createBooking(
  userId: number,
  eventId: number,
  seatCount: number,
  idempotencyKey: string
) {
  // A retry with the same key must return the original booking, even if the
  // event has since sold out, so check this BEFORE touching any seats.
  const existing = await findByIdempotencyKey(userId, idempotencyKey);
  if (existing) return { booking: existing, created: false };

  try {
    const booking = await withTransaction(async (client) => {
      // The atomic seat grab: only succeeds if enough seats remain right now
      const seat = await client.query(
        `UPDATE events
            SET available_seats = available_seats - $1
          WHERE id = $2 AND available_seats >= $1 AND starts_at > now()
      RETURNING price`,
        [seatCount, eventId]
      );

      if (seat.rowCount === 0) {
        const ev = await client.query("SELECT starts_at FROM events WHERE id = $1", [eventId]);
        if (!ev.rows[0]) throw new AppError(404, "Event not found");
        if (ev.rows[0].starts_at <= new Date()) throw new AppError(409, "Event has already started");
        throw new AppError(409, "Not enough seats available");
      }

      const { rows } = await client.query(
        `INSERT INTO bookings
           (user_id, event_id, seat_count, unit_price, expires_at, idempotency_key)
         VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5::int), $6)
         RETURNING *`,
        [userId, eventId, seatCount, seat.rows[0].price, env.bookingHoldSeconds, idempotencyKey]
      );
      return toDto(rows[0]);
    });
    await scheduleExpiry(booking.id);
    return { booking, created: true };
  } catch (err) {
    // Same-key requests that raced: the loser either hit the unique constraint (23505)
    // or found the seats already taken by the winner (409). Either way, if a booking
    // already exists for this key, return it instead of an error.
    const isDuplicateKey = (err as { code?: string }).code === "23505";
    const isConflict = err instanceof AppError && err.status === 409;
    if (isDuplicateKey || isConflict) {
      const winner = await findByIdempotencyKey(userId, idempotencyKey);
      if (winner) return { booking: winner, created: false };
    }
    throw err;
  }
}

export async function payBooking(userId: number, bookingId: number) {
  const booking = await withTransaction(async (client) => {
    // FOR UPDATE locks this booking row so a cancel or double-pay must wait
    const { rows } = await client.query(
      `SELECT *, (expires_at <= now()) AS is_expired
         FROM bookings WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [bookingId, userId]
    );
    const b = rows[0];
    if (!b) throw new AppError(404, "Booking not found");
    if (b.status === "CONFIRMED") return toDto(b); // paying twice is harmless
    if (b.status !== "PENDING") throw new AppError(409, `Booking is ${b.status.toLowerCase()}`);
    if (b.is_expired) throw new AppError(409, "Booking hold has expired");

    // Amount computed in SQL with NUMERIC math, avoiding floating-point money errors
    await client.query(
      `INSERT INTO payments (booking_id, amount, status, provider_ref)
       SELECT id, unit_price * seat_count, 'SUCCESS', $2 FROM bookings WHERE id = $1`,
      [bookingId, `SIM-${randomUUID()}`]
    );

    const updated = await client.query(
      "UPDATE bookings SET status = 'CONFIRMED' WHERE id = $1 RETURNING *",
      [bookingId]
    );
    return toDto(updated.rows[0]);
  });
  await enqueueConfirmationEmail(booking.id);
  return booking;
}

export async function cancelBooking(userId: number, bookingId: number) {
  return withTransaction(async (client) => {
    const { rows } = await client.query(
      "SELECT * FROM bookings WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [bookingId, userId]
    );
    const b = rows[0];
    if (!b) throw new AppError(404, "Booking not found");
    if (b.status === "CANCELLED") return toDto(b); // cancelling twice is harmless
    if (b.status === "EXPIRED") throw new AppError(409, "Booking has already expired");

    // Release the seats. Because the status change happens under the row lock,
    // seats can only ever be released once per booking.
    await client.query(
      "UPDATE events SET available_seats = available_seats + $1 WHERE id = $2",
      [b.seat_count, b.event_id]
    );
    const updated = await client.query(
      "UPDATE bookings SET status = 'CANCELLED' WHERE id = $1 RETURNING *",
      [bookingId]
    );
    return toDto(updated.rows[0]);
  });
}

export async function listMyBookings(userId: number) {
  const { rows } = await pool.query(
    `SELECT b.*, e.title AS event_title, e.starts_at AS event_starts_at
       FROM bookings b JOIN events e ON e.id = b.event_id
      WHERE b.user_id = $1
      ORDER BY b.created_at DESC
      LIMIT 100`,
    [userId]
  );
  return rows.map((r) => ({
    ...toDto(r),
    event: { title: r.event_title, startsAt: r.event_starts_at },
  }));
}

// Releases one expired hold. Safe to call repeatedly and concurrently.
export async function expireBooking(bookingId: number): Promise<boolean> {
  return withTransaction(async (client) => {
    // The row lock makes this safe against a payment landing at the same moment:
    // if pay commits first, the row is no longer PENDING and we do nothing.
    const { rows } = await client.query(
      `SELECT * FROM bookings
        WHERE id = $1 AND status = 'PENDING' AND expires_at <= now()
          FOR UPDATE`,
      [bookingId]
    );
    const b = rows[0];
    if (!b) return false;

    await client.query(
      "UPDATE events SET available_seats = available_seats + $1 WHERE id = $2",
      [b.seat_count, b.event_id]
    );
    await client.query("UPDATE bookings SET status = 'EXPIRED' WHERE id = $1", [bookingId]);
    return true;
  });
}

// The safety net: finds any expired holds the delayed jobs missed
export async function sweepExpiredBookings(): Promise<number> {
  const { rows } = await pool.query(
    `SELECT id FROM bookings
      WHERE status = 'PENDING' AND expires_at <= now()
      ORDER BY expires_at
      LIMIT 100`
  );
  let released = 0;
  for (const r of rows) {
    if (await expireBooking(Number(r.id))) released++;
  }
  return released;
}