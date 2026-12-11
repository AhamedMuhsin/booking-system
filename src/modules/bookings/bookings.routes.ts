import { Router } from "express";
import { authenticate } from "../../middleware/auth.js";
import { AppError } from "../../utils/AppError.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { eventIdSchema } from "../events/events.schemas.js";
import {
  bookingIdSchema,
  createBookingSchema,
  idempotencyKeySchema,
} from "./bookings.schemas.js";
import { bookingLimiter } from "../../middleware/rateLimit.js";
import * as bookingsService from "./bookings.service.js";

export const bookingsRouter = Router();

bookingsRouter.post(
  "/events/:id/bookings",
  authenticate,
  bookingLimiter,
  asyncHandler(async (req, res) => {
    const eventId = eventIdSchema.parse(req.params.id);
    const { seatCount } = createBookingSchema.parse(req.body);

    const rawKey = req.header("Idempotency-Key");
    if (!rawKey) throw new AppError(400, "Idempotency-Key header is required");
    const key = idempotencyKeySchema.parse(rawKey);

    const { booking, created } = await bookingsService.createBooking(
      req.user!.id,
      eventId,
      seatCount,
      key
    );
    res.status(created ? 201 : 200).json(booking);
  })
);

bookingsRouter.get(
  "/bookings",
  authenticate,
  asyncHandler(async (req, res) => {
    res.json(await bookingsService.listMyBookings(req.user!.id));
  })
);

bookingsRouter.post(
  "/bookings/:id/pay",
  authenticate,
  asyncHandler(async (req, res) => {
    const id = bookingIdSchema.parse(req.params.id);
    res.json(await bookingsService.payBooking(req.user!.id, id));
  })
);

bookingsRouter.post(
  "/bookings/:id/cancel",
  authenticate,
  asyncHandler(async (req, res) => {
    const id = bookingIdSchema.parse(req.params.id);
    res.json(await bookingsService.cancelBooking(req.user!.id, id));
  })
);