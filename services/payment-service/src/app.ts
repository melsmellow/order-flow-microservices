import cors from "cors";
import express from "express";
import helmet from "helmet";
import { pool } from "./db/pool.js";
export const app = express();
import { requireAuth } from "./middleware/auth.js";
import paymentRoutes from "./routes/payment.js";

app.use(helmet());
app.use(cors());
app.use(express.json());

app.get("/health", async (_request, response) => {
  try {
    await pool.query("SELECT 1");
    response.json({ status: "ok", service: "payment-service" });
  } catch {
    response
      .status(503)
      .json({ status: "unavailable", service: "payment-service" });
  }
});

app.use("/api/payments", requireAuth, paymentRoutes);
