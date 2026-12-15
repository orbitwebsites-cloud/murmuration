import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { guard, bad } from "@/lib/api";

export const runtime = "nodejs";

/** Add or remove an agent from a room. */
export async function POST(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const parsed = z
    .object({ roomId: z.string(), agentId: z.string(), action: z.enum(["add", "remove"]) })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad("roomId, agentId, action required");
  const { roomId, agentId, action } = parsed.data;
  if (action === "add") {
    await db.insert(schema.roomAgents).values({ roomId, agentId }).onConflictDoNothing();
  } else {
    await db.delete(schema.roomAgents).where(and(eq(schema.roomAgents.roomId, roomId), eq(schema.roomAgents.agentId, agentId)));
  }
  return Response.json({ ok: true });
}
