import { z } from "zod";

export const createBookingSchema = z.object({
  seatCount: z.number().int().min(1).max(10),
});

export const idempotencyKeySchema = z.string().trim().min(8).max(100);

export const bookingIdSchema = z.coerce.number().int().positive();