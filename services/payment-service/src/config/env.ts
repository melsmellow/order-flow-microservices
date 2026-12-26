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
  port: Number(process.env.PORT ?? 3004),
  dbHost: process.env.DB_HOST ?? "127.0.0.1",
  dbPort: Number(process.env.DB_PORT ?? 3306),
  dbName: process.env.DB_NAME ?? "orderflow_payments",
  orderDbName: process.env.ORDER_DB_NAME ?? "orderflow_orders",
  dbUser: required("DB_USER"),
  dbPassword: required("DB_PASSWORD"),
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "1h",
  awsRegion: process.env.AWS_REGION ?? "ap-southeast-1",
  orderResultsQueueUrl:
    process.env.ORDER_RESULTS_QUEUE_URL ?? required("ORDER_RESULTS_QUEUE_URL"),
};
