import pg from "pg";
import { env } from "./env.js";

export const pool = new pg.Pool({
  connectionString: env.databaseUrl,
  connectionTimeoutMillis: 15_000, // Neon may need a moment to wake up
});

// Neon suspends idle databases and drops connections. Without this handler,
// an idle connection error crashes the whole Node process.
pool.on("error", (err) => {
  console.error("Idle database connection error:", err.message);
});