import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Encrypts provider keys saved in the app (AES-256-GCM).
 * The encryption key comes from MURMURATION_SECRET. Self-hosted installs without it get a random
 * key in ./data/secret.key, next to the database it protects. Hosted installs (DATABASE_URL set)
 * must set MURMURATION_SECRET: their filesystem is not durable, so a generated key would be lost.
 */
const g = globalThis as unknown as { __rtKey?: Buffer };

export class SecretUnavailableError extends Error {}

function masterKey(): Buffer {
  if (g.__rtKey) return g.__rtKey;
  const env = process.env.MURMURATION_SECRET;
  if (env) return (g.__rtKey = createHash("sha256").update(env).digest());
  if (process.env.DATABASE_URL) {
    throw new SecretUnavailableError("Set MURMURATION_SECRET to save API keys in the app on a hosted database, or put keys in environment variables.");
  }
  const dir = path.dirname(process.env.PGLITE_DIR ?? "./data/pglite");
  const file = path.join(dir, "secret.key");
  if (!existsSync(file)) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, randomBytes(32).toString("base64"), { mode: 0o600 });
  }
  return (g.__rtKey = Buffer.from(readFileSync(file, "utf8").trim(), "base64"));
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", masterKey(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), body.toString("base64")].join(".");
}

/** Returns null when the value cannot be decrypted (for example the secret changed). */
export function decrypt(token: string): string | null {
  try {
    const [v, iv, tag, body] = token.split(".");
    if (v !== "v1") return null;
    const d = createDecipheriv("aes-256-gcm", masterKey(), Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(body, "base64")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
