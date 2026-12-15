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
    .object({ title: z.string().min(1).max(80), agentIds: z.array(z.string()).optional(), projectId: z.string().nullable().optional(), environmentId: z.string().nullable().optional() })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad("title required");
  // A new chat in a project starts on the project's machine.
  let environmentId = parsed.data.environmentId ?? null;
  if (environmentId === null && parsed.data.projectId) {
    const [p] = await db.select({ env: schema.projects.environmentId }).from(schema.projects).where(eq(schema.projects.id, parsed.data.projectId));
    environmentId = p?.env ?? null;
  }
  const [room] = await db.insert(schema.rooms).values({ id: nanoid(10), title: parsed.data.title, projectId: parsed.data.projectId ?? null, environmentId }).returning();
  const ids = parsed.data.agentIds ?? (await db.select({ id: schema.agents.id }).from(schema.agents)).map((a) => a.id);
  if (ids.length) await db.insert(schema.roomAgents).values(ids.map((agentId) => ({ roomId: room.id, agentId })));
  return Response.json(room);
}

/** Rename a chat or attach it to a machine (environmentId null = none). */
export async function PATCH(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const parsed = z
    .object({ id: z.string(), title: z.string().trim().min(1).max(80).optional(), environmentId: z.string().nullable().optional() })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad("id required");
  const { id, ...patch } = parsed.data;
  if (patch.environmentId) {
    const [env] = await db.select({ kind: schema.environments.kind }).from(schema.environments).where(eq(schema.environments.id, patch.environmentId));
    if (env?.kind !== "machine") return bad("Pick a machine environment");
  }
  const [room] = await db.update(schema.rooms).set(patch).where(eq(schema.rooms.id, id)).returning();
  if (!room) return bad("room not found", 404);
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
