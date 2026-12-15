import { z } from "zod";
import { nanoid } from "nanoid";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { guard, bad } from "@/lib/api";
import { newRunnerToken, sealToken, toInfo } from "@/lib/environments";
import { SecretUnavailableError } from "@/lib/secrets";

export const runtime = "nodejs";

const httpUrl = z
  .string()
  .trim()
  .max(500)
  .refine((u) => /^https?:\/\/[^\s/]+/i.test(u), "Use an http:// or https:// address")
  .transform((u) => u.replace(/\/+$/, ""));
const policy = z.enum(["approve", "allowlist", "auto"]);

export async function GET(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const rows = await db.select().from(schema.environments).orderBy(asc(schema.environments.createdAt));
  return Response.json(rows.map(toInfo));
}

/** Create. For a machine with no token given, a runner token is generated and returned once. */
export async function POST(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const parsed = z
    .object({
      name: z.string().trim().min(1).max(60),
      kind: z.enum(["machine", "models"]),
      url: httpUrl,
      token: z.string().trim().max(500).optional(),
      policy: policy.default("approve"),
      allowlist: z.string().max(4000).default(""),
    })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad(parsed.error.issues[0]?.message ?? "invalid environment");
  const d = parsed.data;
  const token = d.token || (d.kind === "machine" ? newRunnerToken() : null);
  try {
    const [row] = await db
      .insert(schema.environments)
      .values({ id: nanoid(10), name: d.name, kind: d.kind, url: d.url, policy: d.policy, allowlist: d.allowlist, ...sealToken(token) })
      .returning();
    // The generated token is shown once so it can be pasted into the runner command.
    return Response.json({ environment: toInfo(row), token: d.token ? null : token });
  } catch (e) {
    if (e instanceof SecretUnavailableError) return bad(e.message, 409);
    throw e;
  }
}

export async function PATCH(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const parsed = z
    .object({
      id: z.string(),
      name: z.string().trim().min(1).max(60).optional(),
      url: httpUrl.optional(),
      policy: policy.optional(),
      allowlist: z.string().max(4000).optional(),
      token: z.string().trim().max(500).nullable().optional(), // string = set, null = clear
      rotateToken: z.boolean().optional(),
    })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad(parsed.error.issues[0]?.message ?? "invalid update");
  const { id, token, rotateToken, ...rest } = parsed.data;
  const fresh = rotateToken ? newRunnerToken() : undefined;
  try {
    const patch = { ...rest, ...(fresh ? sealToken(fresh) : token !== undefined ? sealToken(token || null) : {}) };
    const [row] = await db.update(schema.environments).set(patch).where(eq(schema.environments.id, id)).returning();
    if (!row) return bad("not found", 404);
    return Response.json({ environment: toInfo(row), token: fresh ?? null });
  } catch (e) {
    if (e instanceof SecretUnavailableError) return bad(e.message, 409);
    throw e;
  }
}

/** Delete. Chats and projects that used it keep working, just without a machine. */
export async function DELETE(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return bad("id required");
  await db.update(schema.rooms).set({ environmentId: null }).where(eq(schema.rooms.environmentId, id));
  await db.update(schema.projects).set({ environmentId: null }).where(eq(schema.projects.environmentId, id));
  await db.delete(schema.environments).where(eq(schema.environments.id, id));
  return Response.json({ ok: true });
}
