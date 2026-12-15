import { and, desc, eq, ilike, ne } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { guard } from "@/lib/api";

export const runtime = "nodejs";

/** GET ?q= : messages across every chat whose text contains q, newest first. */
export async function GET(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  if (q.length < 2) return Response.json([]);
  const pattern = `%${q.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
  const rows = await db
    .select({
      id: schema.messages.id,
      roomId: schema.messages.roomId,
      roomTitle: schema.rooms.title,
      authorName: schema.messages.authorName,
      content: schema.messages.content,
      createdAt: schema.messages.createdAt,
    })
    .from(schema.messages)
    .innerJoin(schema.rooms, eq(schema.rooms.id, schema.messages.roomId))
    // Action results are stored as system messages and shown on their action card, so they stay out of search.
    .where(and(ilike(schema.messages.content, pattern), ne(schema.messages.authorType, "system")))
    .orderBy(desc(schema.messages.createdAt))
    .limit(30);
  return Response.json(
    rows.map((r) => {
      const at = r.content.toLowerCase().indexOf(q.toLowerCase());
      const start = Math.max(0, at - 40);
      return { ...r, snippet: (start > 0 ? "…" : "") + r.content.slice(start, start + 140).replace(/\s+/g, " ") };
    }),
  );
}
