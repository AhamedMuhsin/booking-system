import express from "express";
import { env } from "./config/env.js";
import { pool } from "./config/db.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { eventsRouter } from "./modules/events/events.routes.js";
import { bookingsRouter } from "./modules/bookings/bookings.routes.js";
import { globalLimiter } from "./middleware/rateLimit.js";

export const app = express();
// Behind Render's proxy, req.ip would otherwise be the proxy's address,
// and every user would share one rate-limit bucket
if (env.trustProxy > 0) app.set("trust proxy", env.trustProxy);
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