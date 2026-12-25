USE orderflow_inventory;

ALTER TABLE inventory_items
  ADD COLUMN price DECIMAL(10, 2) NULL;

UPDATE inventory_items
SET price = CASE
  WHEN quantity > 0 THEN 10.99
  ELSE 0.00
END;

ALTER TABLE inventory_items
  MODIFY COLUMN price DECIMAL(10, 2) NOT NULL DEFAULT 0.00;