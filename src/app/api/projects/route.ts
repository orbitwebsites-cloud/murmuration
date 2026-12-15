import { z } from "zod";
import { nanoid } from "nanoid";
import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { guard, bad } from "@/lib/api";

export const runtime = "nodejs";

/** Projects with their file count and total characters, newest first. */
export async function GET(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const rows = await db
    .select({
      id: schema.projects.id,
      name: schema.projects.name,
      instructions: schema.projects.instructions,
      createdAt: schema.projects.createdAt,
      fileCount: sql<number>`(select count(*)::int from project_files f where f.project_id = "projects"."id")`,
      chars: sql<number>`(select coalesce(sum(size), 0)::int from project_files f where f.project_id = "projects"."id")`,
    })
    .from(schema.projects)
    .orderBy(desc(schema.projects.createdAt));
  return Response.json(rows);
}

const Input = z.object({ name: z.string().trim().min(1).max(60), instructions: z.string().max(8000).optional(), environmentId: z.string().nullable().optional() });

export async function POST(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const parsed = Input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad("name required (1-60 characters)");
  const [p] = await db
    .insert(schema.projects)
    .values({ id: nanoid(10), name: parsed.data.name, instructions: parsed.data.instructions ?? "", environmentId: parsed.data.environmentId ?? null })
    .returning();
  return Response.json(p);
}

export async function PATCH(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const parsed = Input.partial().extend({ id: z.string() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad("invalid project");
  const { id, ...patch } = parsed.data;
  const [p] = await db.update(schema.projects).set(patch).where(eq(schema.projects.id, id)).returning();
  if (!p) return bad("project not found", 404);
  return Response.json(p);
}

/** Deletes the project and its files. Its chats are kept and move out of the project. */
export async function DELETE(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return bad("id required");
  await db.update(schema.rooms).set({ projectId: null }).where(eq(schema.rooms.projectId, id));
  await db.delete(schema.projects).where(eq(schema.projects.id, id));
  return Response.json({ ok: true });
}
