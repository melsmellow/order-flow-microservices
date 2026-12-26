import {
  DeleteMessageCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  SQSClient,
} from "@aws-sdk/client-sqs";
import type { RowDataPacket } from "mysql2";
import { env } from "../config/env.js";
import { pool } from "../db/pool.js";

type OutboxRow = RowDataPacket & {
  id: string;
  payload: string | object;
};

type InventoryReservationResult = {
  eventType: "InventoryReservationResult";
  orderId: string;
  status: "reserved" | "rejected";
  totalAmount?: number;
  items?: Array<{ productId: string; sku: string; price: string }>;
  reason?: string;
};

const sqs = new SQSClient({ region: env.awsRegion });
const delay = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

async function publishOutboxLoop(): Promise<void> {
  while (true) {
    try {
      const [events] = await pool.query<OutboxRow[]>(
        "SELECT id, payload FROM outbox_events WHERE published_at IS NULL ORDER BY created_at LIMIT 10",
      );

      for (const event of events) {
        await sqs.send(
          new SendMessageCommand({
            QueueUrl: env.inventoryRequestsQueueUrl,
            MessageBody:
              typeof event.payload === "string"
                ? event.payload
                : JSON.stringify(event.payload),
          }),
        );
        await pool.execute(
          "UPDATE outbox_events SET published_at = CURRENT_TIMESTAMP WHERE id = ? AND published_at IS NULL",
          [event.id],
        );
      }

      if (events.length === 0) await delay(1000);
    } catch (error) {
      console.error("Failed to publish order outbox event:", error);
      await delay(3000);
    }
  }
}

function isInventoryResult(value: unknown): value is InventoryReservationResult {
  if (typeof value !== "object" || value === null) return false;
  const result = value as Record<string, unknown>;
  return (
    result.eventType === "InventoryReservationResult" &&
    typeof result.orderId === "string" &&
    (result.status === "reserved" || result.status === "rejected")
  );
}

async function applyInventoryResult(
  result: InventoryReservationResult,
): Promise<void> {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [orders] = await connection.query<RowDataPacket[]>(
      "SELECT id FROM orders WHERE id = ? FOR UPDATE",
      [result.orderId],
    );
    if (orders.length === 0) {
      throw new Error(`Order ${result.orderId} was not found`);
    }

    if (result.status === "reserved") {
      if (!Array.isArray(result.items) || typeof result.totalAmount !== "number") {
        throw new Error(`Invalid reservation result for order ${result.orderId}`);
      }
    }

    for (const item of result.items ?? []) {
      if (
        typeof item.productId !== "string" ||
        typeof item.sku !== "string" ||
        typeof item.price !== "string"
      ) {
        throw new Error(`Invalid item in reservation result for order ${result.orderId}`);
      }

      await connection.execute(
        "UPDATE order_items SET productId = ?, price = ? WHERE orderId = ? AND sku = ?",
        [item.productId, item.price, result.orderId, item.sku],
      );
    }

    if (result.status === "reserved") {
      const totalAmount = result.totalAmount;
      if (typeof totalAmount !== "number") {
        throw new Error(`Invalid total in reservation result for order ${result.orderId}`);
      }
      await connection.execute(
        "UPDATE orders SET status = ?, total_amount = ? WHERE id = ?",
        ["pending_payment", totalAmount, result.orderId],
      );
    } else {
      await connection.execute(
        "UPDATE orders SET status = ?, total_amount = 0 WHERE id = ?",
        ["inventory_rejected", result.orderId],
      );
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function consumeResultsLoop(): Promise<void> {
  while (true) {
    try {
      const response = await sqs.send(
        new ReceiveMessageCommand({
          QueueUrl: env.orderResultsQueueUrl,
          MaxNumberOfMessages: 10,
          WaitTimeSeconds: 20,
          VisibilityTimeout: 60,
        }),
      );

      for (const message of response.Messages ?? []) {
        if (!message.Body || !message.ReceiptHandle) continue;
        const parsed: unknown = JSON.parse(message.Body);
        if (!isInventoryResult(parsed)) {
          throw new Error("Invalid inventory result message");
        }

        await applyInventoryResult(parsed);
        await sqs.send(
          new DeleteMessageCommand({
            QueueUrl: env.orderResultsQueueUrl,
            ReceiptHandle: message.ReceiptHandle,
          }),
        );
      }
    } catch (error) {
      console.error("Failed to consume inventory result:", error);
      await delay(3000);
    }
  }
}

export function startOrderEventWorkers(): void {
  void publishOutboxLoop();
  void consumeResultsLoop();
}
