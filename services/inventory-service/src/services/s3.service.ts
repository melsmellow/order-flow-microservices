import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "node:crypto";
import type { Buffer } from "node:buffer";
import { env } from "../config/env.js";
import { s3 } from "../config/s3.js";

export const allowedImageTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const downloadUrlLifetimeSeconds = 300;

export async function uploadImage(
  body: Buffer,
  contentType: string,
): Promise<string> {
  const key = `products/${randomUUID()}`;
  await s3.send(
    new PutObjectCommand({
      Bucket: env.s3Bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    }),
  );
  return key;
}

export async function deleteImage(key: string): Promise<void> {
  await s3.send(new DeleteObjectCommand({ Bucket: env.s3Bucket, Key: key }));
}

export async function generateDownloadUrl(key: string) {
  return getSignedUrl(
    s3,
    new GetObjectCommand({ Bucket: env.s3Bucket, Key: key }),
    { expiresIn: downloadUrlLifetimeSeconds },
  );
}
