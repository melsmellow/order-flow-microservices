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

export type InventoryItem = {
  sku: string;
  name: string;
  quantity: number;
  status: InventoryItemStatus;
};

type InventoryItemStatus = "in_stock" | "out_of_stock" | "discontinued";
