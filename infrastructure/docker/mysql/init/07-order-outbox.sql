USE orderflow_orders;

ALTER TABLE order_items
  MODIFY COLUMN productId CHAR(36) NULL,
  ADD COLUMN sku VARCHAR(100) NULL AFTER productId;

CREATE TABLE IF NOT EXISTS outbox_events (
  id CHAR(36) NOT NULL PRIMARY KEY,
  event_type VARCHAR(100) NOT NULL,
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  published_at TIMESTAMP NULL DEFAULT NULL,
  INDEX outbox_events_pending_idx (published_at, created_at)
);

USE orderflow_inventory;

CREATE TABLE IF NOT EXISTS inventory_order_reservations (
  order_id CHAR(36) NOT NULL PRIMARY KEY,
  status VARCHAR(20) NOT NULL,
  result_json JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
