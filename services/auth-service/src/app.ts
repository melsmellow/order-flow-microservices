import cors from "cors";
import express from "express";
import helmet from "helmet";
import { readFileSync } from "node:fs";
import { pool } from "./db/pool.js";
import authRouter from "./routes/auth.js";

export const app = express();

const packageJson = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };

app.use(helmet());
app.use(cors());
app.use(express.json({ limit: "16kb" }));

app.get("/health", async (_request, response) => {
  try {
    await pool.query("SELECT 1");

    response.json({
      status: "ok",
      service: "auth-service",
      version: packageJson.version,
    });
  } catch (error) {
    console.error("Database health check failed:", error);

    response.status(503).json({
      status: "unavailable",
      service: "auth-service",
    });
  }
});

app.use("/api/auth", authRouter);

app.use(
  (
    error: unknown,
    _request: express.Request,
    response: express.Response,
    _next: express.NextFunction,
  ) => {
    console.error("Unhandled auth service error", error);
    response.status(500).json({ error: "Internal server error" });
  },
);
