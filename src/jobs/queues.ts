import { Queue } from "bullmq";
import { env } from "../config/env.js";
import { redisConnection } from "../config/redis.js";

export const bookingQueue = new Queue("booking-expiry", { connection: redisConnection });
export const emailQueue = new Queue("email", { connection: redisConnection });

// Never let a queue problem fail the user's request: the booking is already
// safely committed, and the sweeper will catch anything we miss here.
export async function scheduleExpiry(bookingId: number) {
  try {
    await bookingQueue.add(
      "expire-booking",
      { bookingId },
      {
        delay: (env.bookingHoldSeconds + 1) * 1000, // +1s so the DB clock has passed expires_at
        jobId: `expire-${bookingId}`,
        removeOnComplete: true,
        removeOnFail: 100,
      }
    );
  } catch (err) {
    console.error("Could not schedule expiry; the sweeper will handle it:", err);
  }
}

export async function enqueueConfirmationEmail(bookingId: number) {
  try {
    await emailQueue.add(
      "booking-confirmation",
      { bookingId },
      {
        jobId: `confirm-${bookingId}`, // same id = no duplicate email if pay is retried
        attempts: 3,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: { age: 86400 },
        removeOnFail: 100,
      }
    );
  } catch (err) {
    console.error("Could not enqueue confirmation email:", err);
  }
}

export async function registerSweeper() {
  await bookingQueue.upsertJobScheduler(
    "sweep-expired-bookings",
    { every: 60_000 },
    { name: "sweep", opts: { removeOnComplete: true, removeOnFail: 100 } }
  );
}