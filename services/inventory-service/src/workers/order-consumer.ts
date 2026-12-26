import {
  DeleteMessageCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  SQSClient,
} from "@aws-sdk/client-sqs";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import { env } from "../config/env.js";
import { pool } from "../db/pool.js";

type OrderCreatedEvent = {
  eventType: "OrderCreated";
  orderId: string;
  items: Array<{ sku: string; quantity: number }>;
};

type InventoryReleaseRequested = {
  eventType: "InventoryReleaseRequested";
  orderId: string;
};

type InventoryRow = RowDataPacket & {
  id: string;
  sku: string;
  price: string;
};

type StoredResultRow = RowDataPacket & {
  result_json: string | object | null;
};

type ReservationResult = {
  eventId: string;
  eventType: "InventoryReservationResult";
  orderId: string;
  status: "reserved" | "rejected";
  items?: Array<{ productId: string; sku: string; quantity: number; price: string }>;
  totalAmount?: number;
  reason?: string;
};

const sqs = new SQSClient({ region: env.awsRegion });
const delay = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

function isOrderCreatedEvent(value: unknown): value is OrderCreatedEvent {
  if (typeof value !== "object" || value === null) return false;
  const event = value as Record<string, unknown>;
  return (
    event.eventType === "OrderCreated" &&
    typeof event.orderId === "string" &&
    Array.isArray(event.items) &&
    event.items.every(
      (item) =>
        typeof item === "object" &&
        item !== null &&
        typeof item.sku === "string" &&
        typeof item.quantity === "number" &&
        Number.isSafeInteger(item.quantity) &&
        item.quantity > 0,
    )
  );
}

function isInventoryReleaseRequested(
  value: unknown,
): value is InventoryReleaseRequested {
  if (typeof value !== "object" || value === null) return false;
  const event = value as Record<string, unknown>;
  return (
    event.eventType === "InventoryReleaseRequested" &&
    typeof event.orderId === "string"
  );
}

function decodeStoredResult(value: string | object | null): ReservationResult | null {
  if (value === null) return null;
  return (typeof value === "string" ? JSON.parse(value) : value) as ReservationResult;
}

async function getExistingResult(orderId: string): Promise<ReservationResult> {
  const [rows] = await pool.query<StoredResultRow[]>(
    "SELECT result_json FROM inventory_order_reservations WHERE order_id = ?",
    [orderId],
  );
  const result = rows[0] ? decodeStoredResult(rows[0].result_json) : null;
  if (!result) throw new Error(`Reservation result for order ${orderId} is missing`);
  return result;
}

async function reserveInventory(event: OrderCreatedEvent): Promise<ReservationResult> {
  const connection = await pool.getConnection();
  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;

    try {
      await connection.execute(
        "INSERT INTO inventory_order_reservations (order_id, status) VALUES (?, 'processing')",
        [event.orderId],
      );
    } catch (error) {
      if ((error as { code?: string }).code !== "ER_DUP_ENTRY") throw error;
      await connection.rollback();
      transactionStarted = false;
      return await getExistingResult(event.orderId);
    }

    await connection.query("SAVEPOINT inventory_changes");
    const resolvedItems: NonNullable<ReservationResult["items"]> = [];
    let totalCents = 0;
    let rejectionReason: string | undefined;

    for (const item of event.items) {
      const [rows] = await connection.query<InventoryRow[]>(
        "SELECT id, sku, price FROM inventory_items WHERE sku = ?",
        [item.sku],
      );
      const inventoryItem = rows[0];

      if (!inventoryItem) {
        rejectionReason = `Inventory item with SKU ${item.sku} was not found.`;
        break;
      }

      resolvedItems.push({
        productId: inventoryItem.id,
        sku: inventoryItem.sku,
        quantity: item.quantity,
        price: inventoryItem.price,
      });
    }

    if (!rejectionReason) {
      for (const item of resolvedItems) {
        const [updateResult] = await connection.execute<ResultSetHeader>(
          "UPDATE inventory_items SET quantity = quantity - ? WHERE sku = ? AND quantity >= ?",
          [item.quantity, item.sku, item.quantity],
        );
        if (updateResult.affectedRows !== 1) {
          rejectionReason = `Insufficient stock for SKU ${item.sku}.`;
          break;
        }

        const priceCents = Math.round(Number(item.price) * 100);
        if (!Number.isSafeInteger(priceCents) || priceCents < 0) {
          throw new Error(`Invalid inventory price for SKU ${item.sku}`);
        }
        totalCents += priceCents * item.quantity;
      }
    }

    /* The savepoint rolls back any earlier SKU decrements if a later SKU fails. */
    let result: ReservationResult;
    if (rejectionReason) {
      await connection.query("ROLLBACK TO SAVEPOINT inventory_changes");
      result = {
        eventId: `inventory-result:${event.orderId}`,
        eventType: "InventoryReservationResult",
        orderId: event.orderId,
        status: "rejected",
        items: resolvedItems,
        reason: rejectionReason,
      };
    } else {
      result = {
        eventId: `inventory-result:${event.orderId}`,
        eventType: "InventoryReservationResult",
        orderId: event.orderId,
        status: "reserved",
        items: resolvedItems,
        totalAmount: totalCents / 100,
      };
    }

    /*
     * Persist the result with the inventory update so redelivered SQS messages
     * can return the same result without decrementing stock again.
     */
    await connection.execute(
      "UPDATE inventory_order_reservations SET status = ?, result_json = ? WHERE order_id = ?",
      [result.status, JSON.stringify(result), event.orderId],
    );
    await connection.commit();
    transactionStarted = false;
    return result;
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function processMessage(body: string): Promise<ReservationResult> {
  const parsed: unknown = JSON.parse(body);
  if (!isOrderCreatedEvent(parsed)) throw new Error("Invalid OrderCreated message");

  const quantities = new Map<string, number>();
  for (const item of parsed.items) {
    quantities.set(item.sku, (quantities.get(item.sku) ?? 0) + item.quantity);
  }
  const event = {
    ...parsed,
    items: [...quantities].map(([sku, quantity]) => ({ sku, quantity })),
  };
  return reserveInventory(event);
}

async function releaseInventory(event: InventoryReleaseRequested): Promise<void> {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query<
      Array<RowDataPacket & { status: string; result_json: string | object | null }>
    >(
      "SELECT status, result_json FROM inventory_order_reservations WHERE order_id = ? FOR UPDATE",
      [event.orderId],
    );
    const reservation = rows[0];
    if (!reservation) {
      throw new Error(`Reservation for order ${event.orderId} was not found`);
    }

    if (reservation.status === "released") {
      await connection.commit();
      return;
    }
    if (reservation.status !== "reserved") {
      throw new Error(
        `Cannot release inventory for order ${event.orderId} in reservation status ${reservation.status}`,
      );
    }

    const result = decodeStoredResult(reservation.result_json);
    if (!result || result.status !== "reserved" || !Array.isArray(result.items)) {
      throw new Error(`Reserved inventory details for order ${event.orderId} are missing`);
    }

    for (const item of result.items) {
      if (
        typeof item.productId !== "string" ||
        typeof item.quantity !== "number" ||
        !Number.isSafeInteger(item.quantity) ||
        item.quantity <= 0
      ) {
        throw new Error(`Invalid reserved item for order ${event.orderId}`);
      }
      const [update] = await connection.execute<ResultSetHeader>(
        "UPDATE inventory_items SET quantity = quantity + ? WHERE id = ?",
        [item.quantity, item.productId],
      );
      if (update.affectedRows !== 1) {
        throw new Error(`Inventory item ${item.productId} was not found`);
      }
    }

    await connection.execute(
      "UPDATE inventory_order_reservations SET status = 'released' WHERE order_id = ?",
      [event.orderId],
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function consumeOrderEventsLoop(): Promise<void> {
  while (true) {
    try {
      const response = await sqs.send(
        new ReceiveMessageCommand({
          QueueUrl: env.inventoryRequestsQueueUrl,
          MaxNumberOfMessages: 10,
          WaitTimeSeconds: 20,
          VisibilityTimeout: 60,
        }),
      );

      for (const message of response.Messages ?? []) {
        if (!message.Body || !message.ReceiptHandle) continue;
        const parsed: unknown = JSON.parse(message.Body);
        let result: ReservationResult | null = null;
        if (isInventoryReleaseRequested(parsed)) {
          await releaseInventory(parsed);
        } else {
          result = await processMessage(message.Body);
        }

        if (result) {
          await sqs.send(
            new SendMessageCommand({
              QueueUrl: env.orderResultsQueueUrl,
              MessageBody: JSON.stringify(result),
            }),
          );
        }
        await sqs.send(
          new DeleteMessageCommand({
            QueueUrl: env.inventoryRequestsQueueUrl,
            ReceiptHandle: message.ReceiptHandle,
          }),
        );
      }
    } catch (error) {
      console.error("Failed to process order inventory message:", error);
      await delay(3000);
    }
  }
}

export function startInventoryOrderConsumer(): void {
  void consumeOrderEventsLoop();
}
