import { app } from "./app.js";
import { env } from "./config/env.js";
import { pool } from "./db/pool.js";
import { startInventoryOrderConsumer } from "./workers/order-consumer.js";

const server = app.listen(env.port, () => {
  console.log(`inventory-service listening on port ${env.port}`);
});

startInventoryOrderConsumer();

function shutdown(signal: string): void {
  console.log(`${signal} received, shutting down inventory-service`);
  server.close(() => {
    void pool.end().finally(() => process.exit(0));
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
