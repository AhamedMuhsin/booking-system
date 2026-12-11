import { Router } from "express";
import { authenticate, requireRole } from "../../middleware/auth.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import {
  createEventSchema,
  eventIdSchema,
  listEventsQuerySchema,
  updateEventSchema,
} from "./events.schemas.js";
import * as eventsService from "./events.service.js";

export const eventsRouter = Router();

eventsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const query = listEventsQuerySchema.parse(req.query);
    res.json(await eventsService.listEvents(query));
  })
);

eventsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = eventIdSchema.parse(req.params.id);
    res.json(await eventsService.getEvent(id));
  })
);

eventsRouter.post(
  "/",
  authenticate,
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    const input = createEventSchema.parse(req.body);
    res.status(201).json(await eventsService.createEvent(input, req.user!.id));
  })
);

eventsRouter.patch(
  "/:id",
  authenticate,
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    const id = eventIdSchema.parse(req.params.id);
    const input = updateEventSchema.parse(req.body);
    res.json(await eventsService.updateEvent(id, input));
  })
);

eventsRouter.delete(
  "/:id",
  authenticate,
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    const id = eventIdSchema.parse(req.params.id);
    await eventsService.deleteEvent(id);
    res.status(204).send();
  })
);