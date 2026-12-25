import { app } from "./app.js";
import { env } from "./config/env.js";
import { pool } from "./db/pool.js";
import { startOrderEventWorkers } from "./workers/order-events.js";

const server = app.listen(env.port, () => {
  console.log(`order-service listening on port ${env.port}`);
});

startOrderEventWorkers();

function shutdown(signal: string): void {
  console.log(`${signal} received, shutting down order-service`);
  server.close(() => {
    void pool.end().finally(() => process.exit(0));
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
