import { z } from "zod";
import { nanoid } from "nanoid";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { guard, bad } from "@/lib/api";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  return Response.json(await db.select().from(schema.rooms).orderBy(desc(schema.rooms.createdAt)));
}

/** Create a room. With no agentIds, every agent joins. */
export async function POST(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const parsed = z
    .object({ title: z.string().min(1).max(80), agentIds: z.array(z.string()).optional(), projectId: z.string().nullable().optional() })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad("title required");
  const [room] = await db.insert(schema.rooms).values({ id: nanoid(10), title: parsed.data.title, projectId: parsed.data.projectId ?? null }).returning();
  const ids = parsed.data.agentIds ?? (await db.select({ id: schema.agents.id }).from(schema.agents)).map((a) => a.id);
  if (ids.length) await db.insert(schema.roomAgents).values(ids.map((agentId) => ({ roomId: room.id, agentId })));
  return Response.json(room);
}

export async function DELETE(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return bad("id required");
  await db.delete(schema.rooms).where(eq(schema.rooms.id, id));
  await db.delete(schema.memories).where(eq(schema.memories.roomId, id));
  await db.delete(schema.activity).where(eq(schema.activity.roomId, id));
  return Response.json({ ok: true });
}
