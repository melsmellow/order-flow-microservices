import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import { Router } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { pool } from "../db/pool.js";
import {
  requireAuth,
  type AuthenticatedRequest,
} from "../middleware/require-auth.js";
import { toPublicUser, type User } from "../types/user.js";

const router = Router();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function issueToken(userId: string): string {
  return jwt.sign({}, env.jwtSecret, {
    subject: userId,
    expiresIn: env.jwtExpiresIn as jwt.SignOptions["expiresIn"],
  });
}

router.post("/register", async (request, response, next) => {
  const { email, password, displayName } = request.body ?? {};
  if (
    typeof email !== "string" ||
    !emailPattern.test(email.trim()) ||
    typeof password !== "string" ||
    password.length < 8 ||
    password.length > 72 ||
    (displayName !== undefined && typeof displayName !== "string")
  ) {
    response.status(400).json({
      error:
        "Provide a valid email, a 12–72 character password, and an optional displayName",
    });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(password, 12);
  const id = randomUUID();

  try {
    await pool.execute<ResultSetHeader>(
      "INSERT INTO users (id, email, password_hash, display_name) VALUES (?, ?, ?, ?)",
      [id, normalizedEmail, passwordHash, displayName?.trim() || null],
    );

    response.status(201).json({
      user: {
        id,
        email: normalizedEmail,
        display_name: displayName?.trim() || null,
        created_at: new Date(),
      },
      token: issueToken(id),
    });
  } catch (error) {
    console.log("Error during user registration:", error);
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ER_DUP_ENTRY"
    ) {
      response
        .status(409)
        .json({ error: "An account with this email already exists" });
      return;
    }
    next(error);
  }
});

router.post("/login", async (request, response, next) => {
  const { email, password } = request.body ?? {};
  if (typeof email !== "string" || typeof password !== "string") {
    response.status(400).json({ error: "Email and password are required" });
    return;
  }

  try {
    const [rows] = await pool.execute<(User & RowDataPacket)[]>(
      "SELECT id, email, password_hash, display_name, created_at FROM users WHERE email = ? LIMIT 1",
      [email.trim().toLowerCase()],
    );
    const user = rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      response.status(401).json({ error: "Invalid email or password" });
      return;
    }

    response.json({ user: toPublicUser(user), token: issueToken(user.id) });
  } catch (error) {
    next(error);
  }
});

router.get(
  "/me",
  requireAuth,
  async (request: AuthenticatedRequest, response, next) => {
    try {
      const [rows] = await pool.execute<
        (RowDataPacket & Omit<User, "password_hash">)[]
      >(
        "SELECT id, email, display_name, created_at FROM users WHERE id = ? LIMIT 1",
        [request.authUserId!],
      );
      const user = rows[0];
      if (!user) {
        response.status(404).json({ error: "User not found" });
        return;
      }
      response.json({ user: toPublicUser(user) });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
