// create a new inventory item
import { Router } from "express";
import type { RowDataPacket } from "mysql2";
import { pool } from "../db/pool.js";
import { ResultSetHeader } from "mysql2";
import { randomUUID } from "node:crypto";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

type InventoryQuantityRow = RowDataPacket & {
  quantity: number;
};

router.post("/create", requireAuth, async (request, response) => {
  const { sku, name, quantity, price } = request.body;

  // Validate the request body
  if (
    typeof sku !== "string" ||
    typeof name !== "string" ||
    typeof quantity !== "number" ||
    quantity < 0 ||
    typeof price !== "number" ||
    price < 0
  ) {
    response.status(400).json({
      error:
        "Invalid request body. Ensure SKU and name are strings and quantity and price are non-negative numbers.",
    });
    return;
  }

  console.log("Checking for duplicate name or SKU:", name, sku);
  const isDuplicateNameOrSku: any[] = await pool.query(
    "SELECT COUNT(*) AS count FROM inventory_items WHERE name = ? OR sku = ?",
    [name, sku],
  );

  if (isDuplicateNameOrSku[0][0].count > 0) {
    response.status(400).json({
      error: "An inventory item with this name or SKU already exists.",
    });
    return;
  }

  const id = randomUUID();
  try {
    await pool.execute<ResultSetHeader>(
      "INSERT INTO inventory_items (id, sku, name, quantity, price) VALUES (?, ?, ?, ?, ?)",
      [id, sku, name, quantity, price],
    );

    response.status(201).json({
      inventory_item: {
        id,
        sku,
        name,
        quantity,
        price,
        status: quantity > 0 ? "in_stock" : "out_of_stock",
      },
    });
  } catch (error) {
    console.log("Error during inventory item creation:", error);
    response.status(500).json({
      error: "Failed to create inventory item.",
    });
  }
});

router.get("/list", requireAuth, async (_request, response) => {
  try {
    const [rows] = await pool.query(
      "SELECT id, sku, name, quantity, status FROM inventory_items",
    );
    response.json({ inventory_items: rows });
  } catch (error) {
    console.log("Error fetching inventory items:", error);
    response.status(500).json({
      error: "Failed to fetch inventory items.",
    });
  }
});

router.put("/update/:sku", requireAuth, async (request, response) => {
  const { quantity } = request.body;

  try {
    const [rows] = await pool.query<InventoryQuantityRow[]>(
      "SELECT * FROM inventory_items WHERE sku = ?",
      [request.params.sku],
    );

    if (rows.length === 0) {
      response.status(404).json({ error: "Inventory item not found." });
      return;
    }

    if (typeof quantity !== "number" || quantity < 0) {
      response.status(400).json({
        error: "Invalid request body. Quantity must be a non-negative number.",
      });
      return;
    }
    await pool.execute(
      "UPDATE inventory_items SET quantity = ? WHERE sku = ?",
      [rows[0].quantity - quantity, request.params.sku],
    );
  } catch (error) {
    console.log("Failed to update inventory item:", error);
    response.status(500).json({
      error: "Failed to update inventory item.",
    });
  }
});

router.get("/lookup/:sku", requireAuth, async (request, response) => {
  const { sku } = request.params;

  try {
    const [rows] = await pool.query(
      "SELECT id, sku, name, quantity, price, status FROM inventory_items WHERE sku = ?",
      [sku],
    );

    if ((rows as any[]).length === 0) {
      response.status(404).json({ error: "Inventory item not found." });
      return;
    }

    response.json({ inventory_item: (rows as any[])[0] });
  } catch (error) {
    console.log("Error looking up inventory item:", error);
    response.status(500).json({
      error: "Failed to look up inventory item.",
    });
  }
});

export default router;
