import crypto from "crypto";
import { FastifyReply, FastifyRequest } from "fastify";

export type UserRole = "super_admin" | "owner" | "employee";

export interface AuthTokenPayload {
  userId: number;
  email: string;
  role: UserRole;
  ownerId: number;
  shopId: number | null;
  exp: number;
}

function getJwtSecret(): string {
  return process.env.JWT_SECRET || "dev_insecure_change_in_production";
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(":");
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function signJwt(
  payload: Omit<AuthTokenPayload, "exp">,
  ttlSeconds = 60 * 60 * 24 * 7
): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const fullPayload: AuthTokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const body = Buffer.from(JSON.stringify(fullPayload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getJwtSecret())
    .update(`${header}.${body}`)
    .digest("base64url");
  return `${header}.${body}.${sig}`;
}

export function verifyJwt(token: string): AuthTokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto
    .createHmac("sha256", getJwtSecret())
    .update(`${header}.${body}`)
    .digest("base64url");
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;

  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as AuthTokenPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function requireAuth(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<AuthTokenPayload | null> {
  const header = request.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const payload = token ? verifyJwt(token) : null;
  if (!payload) {
    reply.status(401).send({ success: false, error: "Unauthorized: valid Bearer token required" });
    return null;
  }
  return payload;
}

export async function requireRole(
  request: FastifyRequest,
  reply: FastifyReply,
  allowedRoles: UserRole[]
): Promise<AuthTokenPayload | null> {
  const payload = await requireAuth(request, reply);
  if (!payload) return null;
  if (!allowedRoles.includes(payload.role)) {
    reply.status(403).send({ success: false, error: "Forbidden: insufficient permissions" });
    return null;
  }
  return payload;
}
