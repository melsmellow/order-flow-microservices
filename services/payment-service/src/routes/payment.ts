import { createHash, randomUUID } from "node:crypto";
import { SendMessageCommand, SQSClient } from "@aws-sdk/client-sqs";
import { Router } from "express";
import type { RowDataPacket } from "mysql2";
import { env } from "../config/env.js";
import { orderPool, pool } from "../db/pool.js";
import type { AuthenticatedRequest } from "../middleware/auth.js";

const router = Router();
const sqs = new SQSClient({ region: env.awsRegion });

type StoredPayment = RowDataPacket & {
  id: string;
  order_id: string;
  request_hash: string;
  status: "processing" | "success" | "failure";
  failure_reason: string | null;
};

async function publishPaymentResult(payment: StoredPayment): Promise<void> {
  if (payment.status === "processing") return;

  await sqs.send(
    new SendMessageCommand({
      QueueUrl: env.orderResultsQueueUrl,
      MessageBody: JSON.stringify({
        eventId: `payment-result:${payment.id}`,
        eventType: "PaymentResult",
        orderId: payment.order_id,
        status: payment.status,
        ...(payment.failure_reason ? { error: payment.failure_reason } : {}),
      }),
    }),
  );
}

router.post(
  "/pay/:orderId",
  async (request: AuthenticatedRequest, response) => {
    const customerId = request.authUserId;
    const orderId = request.params.orderId;
    const idempotencyKey = request.get("Idempotency-Key")?.trim();
    const amount: unknown = request.body?.amount;

    if (
      typeof customerId !== "string" ||
      typeof orderId !== "string" ||
      typeof amount !== "number" ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      Math.round(amount * 100) / 100 !== amount
    ) {
      response.status(400).json({
        error:
          "Invalid request. Provide a valid order ID and a positive amount with at most two decimal places.",
      });
      return;
    }

    if (!idempotencyKey || idempotencyKey.length > 128) {
      response.status(400).json({
        error:
          "Provide an Idempotency-Key header between 1 and 128 characters.",
      });
      return;
    }

    const [orderRows] = await orderPool.query<
      Array<
        RowDataPacket & {
          id: string;
          status: string;
          total_amount: string | number;
        }
      >
    >(
      "SELECT id, status, total_amount FROM orders WHERE id = ? AND customerId = ? LIMIT 1",
      [orderId, customerId],
    );

    if (!orderRows[0]) {
      response.status(404).json({ error: "Order not found." });
      return;
    }

    if (
      orderRows[0].status !== "pending_payment" &&
      orderRows[0].status !== "payment_failed"
    ) {
      response.status(409).json({ error: "Order is not awaiting payment." });
      return;
    }

    if (
      Math.round(Number(orderRows[0].total_amount) * 100) !==
      Math.round(amount * 100)
    ) {
      response
        .status(400)
        .json({ error: "Payment amount does not match the order total." });
      return;
    }

    const requestHash = createHash("sha256")
      .update(JSON.stringify({ orderId, amount: amount.toFixed(2) }))
      .digest("hex");
    const paymentId = randomUUID();

    try {
      let payment: StoredPayment;
      try {
        await pool.execute(
          "INSERT INTO payments (id, order_id, customer_id, amount, status, idempotency_key, request_hash) VALUES (?, ?, ?, ?, 'processing', ?, ?)",
          [paymentId, orderId, customerId, amount, idempotencyKey, requestHash],
        );
        payment = {
          id: paymentId,
          order_id: orderId,
          request_hash: requestHash,
          status: "processing",
          failure_reason: null,
        } as StoredPayment;
      } catch (error) {
        if ((error as { code?: string }).code !== "ER_DUP_ENTRY") throw error;
        const [rows] = await pool.query<StoredPayment[]>(
          "SELECT id, order_id, request_hash, status, failure_reason FROM payments WHERE customer_id = ? AND idempotency_key = ?",
          [customerId, idempotencyKey],
        );
        payment = rows[0];
        if (!payment) throw error;
        if (payment.request_hash !== requestHash) {
          response.status(409).json({
            error:
              "Idempotency-Key was already used with a different payment request.",
          });
          return;
        }
        if (payment.status === "processing") {
          response.status(202).json({
            message: "Payment is already being processed.",
            paymentId: payment.id,
            status: payment.status,
          });
          return;
        }
      }

      if (payment.status === "processing") {
        // Simulate payment processing logic here.
        const succeeded = Math.random() < 0.5;
        const failureReason = succeeded
          ? null
          : "Payment failed. Start a new payment attempt to try again.";
        await pool.execute(
          "UPDATE payments SET status = ?, failure_reason = ? WHERE id = ? AND status = 'processing'",
          [succeeded ? "success" : "failure", failureReason, payment.id],
        );
        payment = {
          ...payment,
          status: succeeded ? "success" : "failure",
          failure_reason: failureReason,
        };
      }

      await publishPaymentResult(payment);

      if (payment.status === "failure") {
        response
          .status(402)
          .json({ error: payment.failure_reason ?? "Payment failed." });
        return;
      }

      response.status(200).json({
        message: "Payment successful.",
        paymentId: payment.id,
        status: payment.status,
      });
    } catch (error) {
      console.error("Payment processing error:", error);
      response.status(500).json({ error: "Payment processing failed." });
    }
  },
);

export default router;
