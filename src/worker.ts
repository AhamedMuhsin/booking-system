import { pool } from "./config/db.js";
import { bookingQueue, emailQueue, registerSweeper } from "./jobs/queues.js";
import { startWorkers } from "./jobs/workers.js";

async function main() {
  await registerSweeper();
  const workers = startWorkers();
  console.log("Worker running: booking-expiry and email queues");

  const shutdown = async () => {
    console.log("Shutting down worker...");
    await Promise.all(workers.map((w) => w.close()));
    await Promise.all([bookingQueue.close(), emailQueue.close()]);
    await pool.end();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});