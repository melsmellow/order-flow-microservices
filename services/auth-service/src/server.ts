import { app } from "./app.js";
import { env } from "./config/env.js";
import { pool } from "./db/pool.js";

const server = app.listen(env.port, "0.0.0.0", () => {
  console.log(`auth-service listening on port ${env.port}`);
});

function shutdown(signal: string): void {
  console.log(`${signal} received, shutting down auth-service`);
  server.close(() => {
    void pool.end().finally(() => process.exit(0));
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
