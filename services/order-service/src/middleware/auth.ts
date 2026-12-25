import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

export type AuthenticatedRequest = Request & { authUserId?: string };

export function requireAuth(
  request: AuthenticatedRequest,
  response: Response,
  next: NextFunction,
): void {
  const authorization = request.header("authorization");
  const [scheme, token] = authorization?.split(" ") ?? [];

  if (scheme !== "Bearer" || !token) {
    response.status(401).json({ error: "A bearer token is required" });
    return;
  }

  try {
    const claims = jwt.verify(token, env.jwtSecret);
    if (typeof claims === "string" || typeof claims.sub !== "string") {
      response.status(401).json({ error: "Invalid or expired token" });
      return;
    }
    request.authUserId = claims.sub;
    next();
  } catch {
    response.status(401).json({ error: "Invalid or expired token" });
  }
}

export function getAuthUserId(
  request: AuthenticatedRequest,
): string | undefined {
  return request.authUserId;
}
