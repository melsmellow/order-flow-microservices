import { RowDataPacket } from "mysql2";

export type Order = {
  orderId: string;
  customerId: string;
  items: OrderItem[];
  status:
    | "pending_inventory"
    | "pending_payment"
    | "confirmed"
    | "inventory_rejected"
    | "payment_failed"
    | "cancelled";
  totalAmount: number;
};

export type OrderItem = {
  sku: string;
  quantity: number;
  price: number;
  id: string;
};

export type InventoryItemRow = RowDataPacket & {
  id: string;
  sku: string;
  name: string;
  quantity: number;
  price: string;
  status: string;
};

// CREATE TABLE IF NOT EXISTS orders (
//   id CHAR(36) NOT NULL PRIMARY KEY,
//   customerId CHAR(36) NOT NULL,
//   status VARCHAR(255) NOT NULL,
//   total_amount DECIMAL(10, 2) NOT NULL,
//   created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
//   updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
// );

// CREATE TABLE IF NOT EXISTS order_items (
//   id CHAR(36) NOT NULL PRIMARY KEY,
//   orderId CHAR(36) NOT NULL,
//   productId CHAR(36) NOT NULL,
//   quantity INT NOT NULL,
//   price DECIMAL(10, 2) NOT NULL,
//   created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
//   updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
//   FOREIGN KEY (orderId) REFERENCES orders(id)
// );
