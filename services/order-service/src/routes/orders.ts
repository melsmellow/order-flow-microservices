import { createHash, randomUUID } from "node:crypto";
import { Router } from "express";
import type { RowDataPacket } from "mysql2";
import { pool } from "../db/pool.js";
import type { AuthenticatedRequest } from "../middleware/auth.js";

type OrderItemInput = {
  sku: string;
  quantity: number;
};

function isOrderItemInput(value: unknown): value is OrderItemInput {
  if (typeof value !== "object" || value === null) return false;

  const item = value as Record<string, unknown>;
  return (
    typeof item.sku === "string" &&
    item.sku.trim().length > 0 &&
    typeof item.quantity === "number" &&
    Number.isSafeInteger(item.quantity) &&
    item.quantity > 0
  );
}

const router = Router();

router.post("/create", async (request: AuthenticatedRequest, response) => {
  const customerId = request.authUserId;
  const idempotencyKey = request.get("Idempotency-Key")?.trim();
  const rawItems: unknown = request.body?.items;

  if (
    typeof customerId !== "string" ||
    !Array.isArray(rawItems) ||
    rawItems.length === 0 ||
    !rawItems.every(isOrderItemInput)
  ) {
    response.status(400).json({
      error:
        "Invalid request body. Provide at least one item with a non-empty SKU and a positive integer quantity.",
    });
    return;
  }

  if (!idempotencyKey || idempotencyKey.length > 128) {
    response.status(400).json({
      error: "Provide an Idempotency-Key header between 1 and 128 characters.",
    });
    return;
  }

  const quantitiesBySku = new Map<string, number>();
  for (const item of rawItems as OrderItemInput[]) {
    quantitiesBySku.set(
      item.sku,
      (quantitiesBySku.get(item.sku) ?? 0) + item.quantity,
    );
  }

  const items = [...quantitiesBySku].map(([sku, quantity]) => ({ sku, quantity }));
  const requestHash = createHash("sha256").update(JSON.stringify(items)).digest("hex");
  const orderId = randomUUID();
  const connection = await pool.getConnection();
  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;
    await connection.execute(
      "INSERT INTO orders (id, customerId, total_amount, status, idempotency_key, request_hash) VALUES (?, ?, 0, ?, ?, ?)",
      [orderId, customerId, "pending_inventory", idempotencyKey, requestHash],
    );

    for (const item of items) {
      await connection.execute(
        "INSERT INTO order_items (id, orderId, sku, quantity, price) VALUES (?, ?, ?, ?, 0)",
        [randomUUID(), orderId, item.sku, item.quantity],
      );
    }

    const event = {
      eventId: randomUUID(),
      eventType: "OrderCreated",
      occurredAt: new Date().toISOString(),
      orderId,
      items,
    };

    await connection.execute(
      "INSERT INTO outbox_events (id, event_type, payload) VALUES (?, ?, ?)",
      [event.eventId, event.eventType, JSON.stringify(event)],
    );
    await connection.commit();
    transactionStarted = false;

    response.status(202).json({
      message: "Order accepted and awaiting inventory reservation.",
      order: {
        orderId,
        customerId,
        items,
        status: "pending_inventory",
      },
    });
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Failed to roll back order creation:", rollbackError);
      }
    }
    if ((error as { code?: string }).code === "ER_DUP_ENTRY") {
      try {
        const [rows] = await pool.query<Array<RowDataPacket & { id: string; request_hash: string; status: string }>>(
          "SELECT id, request_hash, status FROM orders WHERE customerId = ? AND idempotency_key = ?",
          [customerId, idempotencyKey],
        );
        const existing = rows[0];
        if (existing) {
          if (existing.request_hash !== requestHash) {
            response.status(409).json({ error: "Idempotency-Key was already used with a different order payload." });
            return;
          }
          response.status(202).json({
            message: "Order accepted and awaiting inventory reservation.",
            order: { orderId: existing.id, customerId, items, status: existing.status },
          });
          return;
        }
      } catch (lookupError) {
        console.error("Error looking up idempotent order:", lookupError);
      }
    }
    console.error("Error creating order:", error);
    response.status(500).json({ error: "Failed to create order." });
  } finally {
    connection.release();
  }
});

export default router;
