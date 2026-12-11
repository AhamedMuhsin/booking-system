import express from "express";
import { pool } from "./config/db.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { eventsRouter } from "./modules/events/events.routes.js";
import { bookingsRouter } from "./modules/bookings/bookings.routes.js";
import { globalLimiter } from "./middleware/rateLimit.js";

export const app = express();
app.use(express.json());

app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", db: "up" });
  } catch {
    res.status(503).json({ status: "error", db: "down" });
  }
});

app.use(globalLimiter);
app.use("/auth", authRouter);
app.use("/events", eventsRouter);
app.use(bookingsRouter);
app.use(errorHandler);