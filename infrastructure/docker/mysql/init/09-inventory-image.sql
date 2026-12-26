USE orderflow_inventory;

ALTER TABLE inventory_items
  ADD COLUMN image_name VARCHAR(128) NULL,
  ADD COLUMN image_url VARCHAR(255) NULL;

UPDATE inventory_items
SET image_name = NULL,
    image_url = NULL;
