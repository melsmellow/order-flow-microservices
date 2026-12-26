USE orderflow_inventory;

ALTER TABLE inventory_items
  ADD COLUMN image_key VARCHAR(512) NULL;
