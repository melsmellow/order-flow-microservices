import "dotenv/config";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

const jwtSecret = required("JWT_SECRET");
if (jwtSecret.length < 32) {
  throw new Error("JWT_SECRET must be at least 32 characters long");
}

export const env = {
  port: Number(process.env.PORT ?? 3002),
  dbHost: process.env.DB_HOST ?? "127.0.0.1",
  dbPort: Number(process.env.DB_PORT ?? 3306),
  dbName: process.env.DB_NAME ?? "orderflow_inventory",
  dbUser: required("DB_USER"),
  dbPassword: required("DB_PASSWORD"),
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "1h",
  awsRegion: process.env.AWS_REGION ?? "ap-southeast-1",
  inventoryRequestsQueueUrl: required("INVENTORY_REQUESTS_QUEUE_URL"),
  orderResultsQueueUrl: required("ORDER_RESULTS_QUEUE_URL"),
  s3Bucket: process.env.AWS_S3_BUCKET ?? "order-flow-microservice-bucket",
};
