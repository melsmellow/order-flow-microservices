USE orderflow_inventory;

ALTER TABLE inventory_items
  ADD COLUMN status VARCHAR(255) NULL;

UPDATE inventory_items
SET status = CASE
  WHEN quantity > 0 THEN 'in_stock'
  ELSE 'out_of_stock'
END;

ALTER TABLE inventory_items
  MODIFY COLUMN status VARCHAR(255) NOT NULL DEFAULT 'out_of_stock';