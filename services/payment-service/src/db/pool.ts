import mysql from "mysql2/promise";
import { env } from "../config/env.js";

export const pool = mysql.createPool({
  host: env.dbHost,
  port: env.dbPort,
  database: env.dbName,
  user: env.dbUser,
  password: env.dbPassword,
  // Allow trusted local MySQL endpoints (host loopback or the Compose service).
  // Remote hosts must use TLS or a configured trusted server key instead.
  allowPublicKeyRetrieval: ["127.0.0.1", "localhost", "::1", "mysql"].includes(
    env.dbHost,
  ),
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

export const orderPool = mysql.createPool({
  host: env.dbHost,
  port: env.dbPort,
  database: env.orderDbName,
  user: env.dbUser,
  password: env.dbPassword,
  // Allow trusted local MySQL endpoints (host loopback or the Compose service).
  // Remote hosts must use TLS or a configured trusted server key instead.
  allowPublicKeyRetrieval: ["127.0.0.1", "localhost", "::1", "mysql"].includes(
    env.dbHost,
  ),
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});
