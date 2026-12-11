import { z } from "zod";

const base = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).optional(),
  venue: z.string().trim().min(1).max(200),
  startsAt: z.coerce.date(),
  totalSeats: z.number().int().min(1).max(100000),
  price: z.number().min(0).max(1_000_000),
});

export const createEventSchema = base.extend({
  startsAt: z.coerce.date().refine((d) => d.getTime() > Date.now(), "startsAt must be in the future"),
  price: base.shape.price.default(0),
});

// Built from `base`, not `createEventSchema`, so defaults can't overwrite fields on PATCH
export const updateEventSchema = base
  .partial()
  .refine((obj) => Object.keys(obj).length > 0, "Provide at least one field to update");

export const eventIdSchema = z.coerce.number().int().positive();

export const listEventsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional(),
  from: z.coerce.date().default(() => new Date()),
  to: z.coerce.date().optional(),
});