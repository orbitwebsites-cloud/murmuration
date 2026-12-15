import { z } from "zod";
import { db, schema, ready } from "@/lib/db";
import { guard, bad } from "@/lib/api";
import { dream } from "@/lib/dream";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * POST {roomId}: dream one room (UI button).
 * GET with "Authorization: Bearer $CRON_SECRET": dream every room (Vercel Cron, nightly).
 */
export async function POST(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const parsed = z.object({ roomId: z.string() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad("roomId required");
  try {
    return Response.json(await dream(parsed.data.roomId));
  } catch (e) {
    return bad((e as Error).message, 500);
  }
}

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return bad("unauthorized", 401);
  await ready();
  const rooms = await db.select({ id: schema.rooms.id }).from(schema.rooms);
  const results: Record<string, number | string> = {};
  for (const r of rooms) {
    try {
      results[r.id] = (await dream(r.id)).added.length;
    } catch (e) {
      results[r.id] = (e as Error).message;
    }
  }
  return Response.json(results);
}
