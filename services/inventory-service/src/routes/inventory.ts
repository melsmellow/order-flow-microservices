// create a new inventory item
import { Router } from "express";
import type { RequestHandler } from "express";
import type { RowDataPacket } from "mysql2";
import { pool } from "../db/pool.js";
import type { ResultSetHeader } from "mysql2";
import { randomUUID } from "node:crypto";
import multer, { MulterError } from "multer";
import { requireAuth } from "../middleware/auth.js";
import {
  allowedImageTypes,
  deleteImage,
  generateDownloadUrl,
  uploadImage,
} from "../services/s3.service.js";

const router = Router();

type InventoryQuantityRow = RowDataPacket & {
  quantity: number;
};

type InventoryImageRow = RowDataPacket & {
  image_key: string | null;
};

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_request, file, callback) => {
    if (!allowedImageTypes.has(file.mimetype)) {
      callback(new Error("Only JPEG, PNG, and WebP images are supported."));
      return;
    }
    callback(null, true);
  },
});

const parseImageUpload: RequestHandler = (request, response, next) => {
  imageUpload.single("file")(request, response, (error: unknown) => {
    if (!error) {
      next();
      return;
    }

    if (error instanceof MulterError && error.code === "LIMIT_FILE_SIZE") {
      response.status(413).json({ error: "Image must be 10 MB or smaller." });
      return;
    }
    response.status(400).json({
      error: error instanceof Error ? error.message : "Invalid image upload.",
    });
  });
};

router.post(
  "/create",
  requireAuth,
  parseImageUpload,
  async (request, response) => {
    const {
      sku,
      name,
      quantity: rawQuantity,
      price: rawPrice,
    } = request.body ?? {};
    const quantity =
      typeof rawQuantity === "string" ? Number(rawQuantity) : rawQuantity;
    const price = typeof rawPrice === "string" ? Number(rawPrice) : rawPrice;

    console.log("test");
    if (
      (typeof rawQuantity === "string" && rawQuantity.trim().length === 0) ||
      (typeof rawPrice === "string" && rawPrice.trim().length === 0) ||
      typeof sku !== "string" ||
      sku.trim().length === 0 ||
      typeof name !== "string" ||
      name.trim().length === 0 ||
      typeof quantity !== "number" ||
      !Number.isSafeInteger(quantity) ||
      quantity < 0 ||
      typeof price !== "number" ||
      !Number.isFinite(price) ||
      price < 0
    ) {
      response.status(400).json({
        error:
          "Provide SKU and name strings, a non-negative integer quantity, and a non-negative price.",
      });
      return;
    }
    if (!request.file) {
      response.status(400).json({
        error: "Attach an image using the multipart field named 'file'.",
      });
      return;
    }

    const imageName =
      request.file.originalname
        .replaceAll("\\", "/")
        .split("/")
        .pop()
        ?.trim() ?? "";

    console.log("imageName", imageName);
    if (!imageName || imageName.length > 128) {
      response.status(400).json({
        error: "Image filename must be between 1 and 128 characters.",
      });
      return;
    }

    try {
      const [existing] = await pool.query<RowDataPacket[]>(
        "SELECT id FROM inventory_items WHERE name = ? OR sku = ? LIMIT 1",
        [name.trim(), sku.trim()],
      );
      if (existing.length > 0) {
        response.status(409).json({
          error: "An inventory item with this name or SKU already exists.",
        });
        return;
      }
    } catch (error) {
      console.error("Failed to check for duplicate inventory item:", error);
      response.status(500).json({ error: "Failed to create inventory item." });
      return;
    }

    const id = randomUUID();
    let imageKey: string | undefined;
    try {
      imageKey = await uploadImage(request.file.buffer, request.file.mimetype);
      await pool.execute<ResultSetHeader>(
        "INSERT INTO inventory_items (id, sku, name, quantity, price, image_url, image_name) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [id, sku.trim(), name.trim(), quantity, price, imageKey, imageName],
      );

      response.status(201).json({
        inventory_item: {
          id,
          sku: sku.trim(),
          name: name.trim(),
          quantity,
          price,
          image_key: imageKey,
          image_name: imageName,
          status: quantity > 0 ? "in_stock" : "out_of_stock",
        },
      });
    } catch (error) {
      console.error("Error during inventory item creation:", error);
      if (imageKey) {
        try {
          await deleteImage(imageKey);
        } catch (cleanupError) {
          console.error(
            "Failed to remove S3 image after inventory creation failed:",
            cleanupError,
          );
        }
      }
      response.status(500).json({
        error: "Failed to upload the image or create inventory item.",
      });
    }
  },
);

router.get("/image-url/:sku", requireAuth, async (request, response) => {
  try {
    const [rows] = await pool.query<InventoryImageRow[]>(
      "SELECT image_url AS image_key FROM inventory_items WHERE sku = ?",
      [request.params.sku],
    );
    if (rows.length === 0) {
      response.status(404).json({ error: "Inventory item not found." });
      return;
    }
    if (!rows[0].image_key) {
      response.status(404).json({ error: "Inventory item has no image." });
      return;
    }

    const imageUrl = await generateDownloadUrl(rows[0].image_key);
    response.json({ imageUrl, expiresInSeconds: 300 });
  } catch (error) {
    console.error("Failed to generate S3 image URL:", error);
    response.status(500).json({ error: "Failed to get inventory image." });
  }
});

router.get("/list", requireAuth, async (_request, response) => {
  console.log("Fetching inventory items...");
  try {
    const [rows] = await pool.query(
      "SELECT id, sku, name, quantity, price, status, image_url AS image_key, image_name FROM inventory_items",
    );
    response.json({ inventory_items: rows });
  } catch (error) {
    console.log("Error fetching inventory items:", error);
    response.status(500).json({
      error: "Failed to fetch inventory items.",
    });
  }
});

router.put("/update/:sku", requireAuth, async (request, response) => {
  const { quantity } = request.body;

  try {
    const [rows] = await pool.query<InventoryQuantityRow[]>(
      "SELECT * FROM inventory_items WHERE sku = ?",
      [request.params.sku],
    );

    if (rows.length === 0) {
      response.status(404).json({ error: "Inventory item not found." });
      return;
    }

    if (typeof quantity !== "number" || quantity < 0) {
      response.status(400).json({
        error: "Invalid request body. Quantity must be a non-negative number.",
      });
      return;
    }
    await pool.execute(
      "UPDATE inventory_items SET quantity = ? WHERE sku = ?",
      [rows[0].quantity - quantity, request.params.sku],
    );
  } catch (error) {
    console.log("Failed to update inventory item:", error);
    response.status(500).json({
      error: "Failed to update inventory item.",
    });
  }
});

router.get("/lookup/:sku", requireAuth, async (request, response) => {
  const { sku } = request.params;

  try {
    const [rows] = await pool.query(
      "SELECT id, sku, name, quantity, price, status, image_url AS image_key, image_name FROM inventory_items WHERE sku = ?",
      [sku],
    );

    if ((rows as any[]).length === 0) {
      response.status(404).json({ error: "Inventory item not found." });
      return;
    }

    response.json({ inventory_item: (rows as any[])[0] });
  } catch (error) {
    console.log("Error looking up inventory item:", error);
    response.status(500).json({
      error: "Failed to look up inventory item.",
    });
  }
});

export default router;
