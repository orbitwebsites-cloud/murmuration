import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { guard, bad } from "@/lib/api";
import { runRoomTurn, type RoomEvent } from "@/lib/orchestrator";
import { attachmentsSchema } from "@/lib/attachments";

export const runtime = "nodejs";
export const maxDuration = 300;

/** Post a human message; streams the room's reaction as newline-delimited JSON events. */
export async function POST(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const parsed = z
    .object({
      roomId: z.string(),
      content: z.string().max(20_000).default(""),
      authorName: z.string().min(1).max(40).default("You"),
      attachments: attachmentsSchema.default([]),
      replaceFrom: z.string().max(40).optional(),
    })
    .refine((b) => b.content.trim() || b.attachments.length, "Write a message or attach a file")
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad(parsed.error.issues[0]?.message ?? "roomId and content required");
  const [room] = await db.select({ id: schema.rooms.id }).from(schema.rooms).where(eq(schema.rooms.id, parsed.data.roomId));
  if (!room) return bad("room not found", 404);

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (e: RoomEvent) => {
        try {
          controller.enqueue(enc.encode(JSON.stringify(e) + "\n"));
        } catch {
          /* client went away */
        }
      };
      try {
        await runRoomTurn({ ...parsed.data, emit, signal: req.signal });
      } catch (e) {
        emit({ type: "error", error: (e as Error).message });
        emit({ type: "done" });
      } finally {
        try {
          controller.close();
        } catch {}
      }
    },
  });
  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" },
  });
}
