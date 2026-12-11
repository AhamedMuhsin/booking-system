import { Worker } from "bullmq";
import { pool } from "../config/db.js";
import { redisConnection } from "../config/redis.js";
import {
  expireBooking,
  sweepExpiredBookings,
} from "../modules/bookings/bookings.service.js";

export function startWorkers() {
  const expiryWorker = new Worker(
    "booking-expiry",
    async (job) => {
      if (job.name === "expire-booking") {
        const released = await expireBooking(job.data.bookingId);
        console.log(
          released
            ? `Expired booking ${job.data.bookingId}, seats released`
            : `Booking ${job.data.bookingId} is no longer pending, nothing to do`
        );
      } else if (job.name === "sweep") {
        const count = await sweepExpiredBookings();
        if (count > 0) console.log(`Sweeper released ${count} expired booking(s)`);
      }
    },
    { connection: redisConnection, concurrency: 5 }
  );

  const emailWorker = new Worker(
    "email",
    async (job) => {
      const { rows } = await pool.query(
        `SELECT u.email, u.name, e.title, b.seat_count
           FROM bookings b
           JOIN users u ON u.id = b.user_id
           JOIN events e ON e.id = b.event_id
          WHERE b.id = $1`,
        [job.data.bookingId]
      );
      const r = rows[0];
      if (!r) return;
      // Simulated send. Swap in Nodemailer or an email API here later.
      console.log(
        `[email] To: ${r.email} | Hi ${r.name}, your booking for "${r.title}" (${r.seat_count} seat(s)) is confirmed.`
      );
    },
    { connection: redisConnection, concurrency: 5 }
  );

  for (const worker of [expiryWorker, emailWorker]) {
    worker.on("failed", (job, err) =>
      console.error(`Job ${job?.name} (${job?.id}) failed:`, err.message)
    );
  }
  return [expiryWorker, emailWorker];
}