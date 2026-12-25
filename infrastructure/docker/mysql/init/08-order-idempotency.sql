USE orderflow_orders;

ALTER TABLE orders
  ADD COLUMN idempotency_key VARCHAR(128) NULL,
  ADD COLUMN request_hash CHAR(64) NULL,
  ADD UNIQUE KEY orders_customer_idempotency_unique (customerId, idempotency_key);
