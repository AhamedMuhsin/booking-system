import { app } from "./app.js";
import { env } from "./config/env.js";
import { registerSweeper } from "./jobs/queues.js";
import { startWorkers } from "./jobs/workers.js";

const server = app.listen(env.port, () => {
  console.log(`Server running on port ${env.port}`);

  // Free hosting has no separate worker service, so optionally run the
  // queue workers inside this process. Locally and in Docker they stay separate.
  if (env.runWorkersInApi) {
    registerSweeper()
      .then(() => {
        startWorkers();
        console.log("Background workers running inside the API process");
      })
      .catch((err) => console.error("Could not start workers:", err));
  }
});

// Render sends SIGTERM on every deploy: stop accepting requests, then exit
process.on("SIGTERM", () => {
  server.close(() => process.exit(0));
});