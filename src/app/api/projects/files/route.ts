import { nanoid } from "nanoid";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { guard, bad } from "@/lib/api";
import { extractFile, type Skipped } from "@/lib/extract";

export const runtime = "nodejs";

const MAX_PROJECT_CHARS = 5_000_000;
const MAX_UPLOAD_BYTES = 50_000_000;

/** File list without contents. */
export async function GET(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const projectId = new URL(req.url).searchParams.get("projectId");
  if (!projectId) return bad("projectId required");
  const files = await db
    .select({ id: schema.projectFiles.id, name: schema.projectFiles.name, size: schema.projectFiles.size, createdAt: schema.projectFiles.createdAt })
    .from(schema.projectFiles)
    .where(eq(schema.projectFiles.projectId, projectId))
    .orderBy(asc(schema.projectFiles.name));
  return Response.json(files);
}

/**
 * Multipart upload: projectId + one or more "files". Each part's filename may be a relative path
 * (folder imports send them). A file with the same name replaces the old one.
 */
export async function POST(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_UPLOAD_BYTES) return bad("Upload is too large (50 MB per batch).", 413);
  const form = await req.formData().catch(() => null);
  if (!form) return bad("expected multipart form data");
  const projectId = String(form.get("projectId") ?? "");
  const [project] = await db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.id, projectId));
  if (!project) return bad("project not found", 404);

  const [{ used }] = await db
    .select({ used: sql<number>`coalesce(sum(size), 0)::int` })
    .from(schema.projectFiles)
    .where(eq(schema.projectFiles.projectId, projectId));
  let budget = MAX_PROJECT_CHARS - used;

  const added: { name: string; size: number; truncated: boolean }[] = [];
  const skipped: Skipped[] = [];
  for (const part of form.getAll("files")) {
    if (!(part instanceof File)) continue;
    const name = (part.name || "file").replace(/\\/g, "/").replace(/^\/+/, "").slice(0, 300);
    const out = await extractFile(name, new Uint8Array(await part.arrayBuffer()));
    skipped.push(...out.skipped);
    for (const f of out.files) {
      if (f.content.length > budget) {
        skipped.push({ name: f.name, reason: "project is full (5M characters)" });
        continue;
      }
      await db.delete(schema.projectFiles).where(and(eq(schema.projectFiles.projectId, projectId), eq(schema.projectFiles.name, f.name)));
      await db.insert(schema.projectFiles).values({ id: nanoid(12), projectId, name: f.name, size: f.content.length, content: f.content });
      budget -= f.content.length;
      added.push({ name: f.name, size: f.content.length, truncated: f.truncated });
    }
  }
  return Response.json({ added, skipped });
}

export async function DELETE(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return bad("id required");
  await db.delete(schema.projectFiles).where(eq(schema.projectFiles.id, id));
  return Response.json({ ok: true });
}
