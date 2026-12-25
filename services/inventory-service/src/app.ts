import cors from "cors";
import express from "express";
import helmet from "helmet";
import inventoryRoutes from "./routes/inventory.js";
import { pool } from "./db/pool.js";
export const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json());

app.get("/health", async (_request, response) => {
  try {
    await pool.query("SELECT 1");
    response.json({ status: "ok", service: "inventory-service" });
  } catch {
    response
      .status(503)
      .json({ status: "unavailable", service: "inventory-service" });
  }
});

/*
 * Your next steps:
 * 1. Decide what an inventory item needs (for example SKU, name, and quantity).
 * 2. Create the table in orderflow_inventory, including a unique SKU and a
 *    constraint that prevents quantity from going below zero.
 * 3. Add routes for listing, creating, updating, and looking up items by SKU.
 * 4. Validate request bodies and return useful 400, 404, and 409 responses.
 * 5. Add a MySQL pool and move SQL out of the route handlers into a small
 *    repository module. Think about how stock updates avoid lost updates.
 * 6. Add a few tests for validation and the stock update rules.
 */

app.use("/api/inventory", inventoryRoutes);
