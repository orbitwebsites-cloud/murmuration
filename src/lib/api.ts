import "server-only";
import { timingSafeEqual } from "node:crypto";
import { ready } from "./db";

/**
 * Optional shared-password gate. Set APP_PASSWORD on any public deployment, otherwise anyone
 * with the URL can spend your API keys. The UI sends it as the x-app-password header.
 */
export async function guard(req: Request): Promise<Response | null> {
  await ready();
  const pw = process.env.APP_PASSWORD;
  if (!pw) return null;
  const got = req.headers.get("x-app-password") ?? "";
  const a = Buffer.from(got);
  const b = Buffer.from(pw);
  if (a.length === b.length && timingSafeEqual(a, b)) return null;
  return Response.json({ error: "password required" }, { status: 401 });
}

export const bad = (error: string, status = 400) => Response.json({ error }, { status });
