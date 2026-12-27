-- Orderflow schema bootstrap for MySQL 8.4.
-- Docker runs files in this directory only when it initializes an empty data volume.
-- This file creates the current schema for all four services and leaves existing rows intact.

CREATE DATABASE IF NOT EXISTS orderflow_auth
  CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE IF NOT EXISTS orderflow_inventory
  CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE IF NOT EXISTS orderflow_orders
  CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE IF NOT EXISTS orderflow_payments
  CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS orderflow_auth.users (
  id CHAR(36) NOT NULL PRIMARY KEY,
  email VARCHAR(254) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  display_name VARCHAR(120) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY users_email_unique (email)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS orderflow_inventory.inventory_items (
  id CHAR(36) NOT NULL PRIMARY KEY,
  sku VARCHAR(100) NOT NULL,
  name VARCHAR(255) NOT NULL,
  status VARCHAR(255) NOT NULL DEFAULT 'out_of_stock',
  quantity INT NOT NULL DEFAULT 0,
  price DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  image_name VARCHAR(128) NULL,
  image_url VARCHAR(255) NULL,
  image_key VARCHAR(512) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY inventory_items_sku_unique (sku),
  CONSTRAINT inventory_items_quantity_non_negative CHECK (quantity >= 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS orderflow_inventory.inventory_order_reservations (
  order_id CHAR(36) NOT NULL PRIMARY KEY,
  status VARCHAR(20) NOT NULL,
  result_json JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS orderflow_orders.orders (
  id CHAR(36) NOT NULL PRIMARY KEY,
  customerId CHAR(36) NOT NULL,
  status VARCHAR(255) NOT NULL,
  total_amount DECIMAL(10, 2) NOT NULL,
  idempotency_key VARCHAR(128) NULL,
  request_hash CHAR(64) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY orders_customer_idempotency_unique (customerId, idempotency_key),
  KEY orders_customer_created_idx (customerId, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS orderflow_orders.order_items (
  id CHAR(36) NOT NULL PRIMARY KEY,
  orderId CHAR(36) NOT NULL,
  productId CHAR(36) NULL,
  sku VARCHAR(100) NULL,
  quantity INT NOT NULL,
  price DECIMAL(10, 2) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY order_items_order_idx (orderId),
  KEY order_items_sku_idx (sku),
  CONSTRAINT order_items_order_fk FOREIGN KEY (orderId)
    REFERENCES orderflow_orders.orders (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS orderflow_orders.outbox_events (
  id CHAR(36) NOT NULL PRIMARY KEY,
  event_type VARCHAR(100) NOT NULL,
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  published_at TIMESTAMP NULL DEFAULT NULL,
  INDEX outbox_events_pending_idx (published_at, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS orderflow_payments.payments (
  id CHAR(36) NOT NULL PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  customer_id CHAR(36) NOT NULL,
  amount DECIMAL(10, 2) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'processing',
  idempotency_key VARCHAR(128) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  provider_reference VARCHAR(255) NULL,
  failure_reason TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY payments_customer_idempotency_unique (customer_id, idempotency_key),
  INDEX payments_order_idx (order_id),
  INDEX payments_status_created_idx (status, created_at)
) ENGINE=InnoDB;
