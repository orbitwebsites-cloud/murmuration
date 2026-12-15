import { z } from "zod";
import { nanoid } from "nanoid";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { guard, bad } from "@/lib/api";

export const runtime = "nodejs";

const AgentInput = z.object({
  name: z.string().min(1).max(40),
  handle: z.string().regex(/^[a-z0-9_-]{2,24}$/, "handle: 2-24 chars, a-z 0-9 _ -"),
  model: z.string().min(3).max(200),
  persona: z.string().min(10).max(4000),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  priceInPerM: z.number().min(0).max(1000).optional(),
  priceOutPerM: z.number().min(0).max(1000).optional(),
});

export async function GET(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  return Response.json(await db.select().from(schema.agents).orderBy(asc(schema.agents.createdAt)));
}

export async function POST(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const parsed = AgentInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad(parsed.error.issues.map((i) => i.message).join("; "));
  if (parsed.data.handle === "all") return bad('"all" is reserved');
  try {
    const [row] = await db.insert(schema.agents).values({ id: nanoid(10), ...parsed.data }).returning();
    return Response.json(row);
  } catch {
    return bad("that handle is taken");
  }
}

export async function PATCH(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const body = await req.json().catch(() => null);
  const parsed = AgentInput.partial().extend({ id: z.string() }).safeParse(body);
  if (!parsed.success) return bad(parsed.error.issues.map((i) => i.message).join("; "));
  const { id, ...rest } = parsed.data;
  const [row] = await db.update(schema.agents).set(rest).where(eq(schema.agents.id, id)).returning();
  return row ? Response.json(row) : bad("not found", 404);
}

export async function DELETE(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return bad("id required");
  await db.delete(schema.agents).where(eq(schema.agents.id, id));
  return Response.json({ ok: true });
}
