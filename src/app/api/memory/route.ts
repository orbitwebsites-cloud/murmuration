import { z } from "zod";
import { nanoid } from "nanoid";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { guard, bad } from "@/lib/api";

export const runtime = "nodejs";

/** A human adds a memory by hand. roomId omitted = global. */
export async function POST(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const parsed = z
    .object({ roomId: z.string().nullable().optional(), content: z.string().min(2).max(500) })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad("content required");
  const [row] = await db
    .insert(schema.memories)
    .values({ id: nanoid(12), roomId: parsed.data.roomId ?? null, content: parsed.data.content, source: "human" })
    .returning();
  return Response.json(row);
}

export async function DELETE(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return bad("id required");
  await db.delete(schema.memories).where(eq(schema.memories.id, id));
  return Response.json({ ok: true });
}
