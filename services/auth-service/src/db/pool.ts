import mysql from "mysql2/promise";
import fs from "node:fs";
import path from "node:path";
import { env } from "../config/env.js";

const isLocalDatabase = ["127.0.0.1", "localhost", "::1", "mysql"].includes(
  env.dbHost,
);

export const pool = mysql.createPool({
  host: env.dbHost,
  port: env.dbPort,
  database: env.dbName,
  user: env.dbUser,
  password: env.dbPassword,

  ...(isLocalDatabase
    ? {
        allowPublicKeyRetrieval: true,
      }
    : {
        ssl: {
          ca: fs.readFileSync(path.resolve("certs/global-bundle.pem"), "utf8"),
          rejectUnauthorized: true,
        },
      }),

  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});
