import { asc, desc, eq, isNull, or } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { guard, bad } from "@/lib/api";
import { roomAgents, roomSpend } from "@/lib/orchestrator";

export const runtime = "nodejs";

/** Everything the room screen needs in one call: transcript, members, memory, activity, spend. */
export async function GET(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const roomId = new URL(req.url).searchParams.get("roomId");
  if (!roomId) return bad("roomId required");
  const [room] = await db.select().from(schema.rooms).where(eq(schema.rooms.id, roomId));
  if (!room) return bad("room not found", 404);
  const [messages, agents, memories, activity, spend, actions] = await Promise.all([
    db.select().from(schema.messages).where(eq(schema.messages.roomId, roomId)).orderBy(asc(schema.messages.createdAt)).limit(500),
    roomAgents(roomId),
    db.select().from(schema.memories)
      .where(or(eq(schema.memories.roomId, roomId), isNull(schema.memories.roomId)))
      .orderBy(desc(schema.memories.createdAt)).limit(100),
    db.select().from(schema.activity).where(eq(schema.activity.roomId, roomId)).orderBy(desc(schema.activity.createdAt)).limit(60),
    roomSpend(roomId),
    db.select().from(schema.actions).where(eq(schema.actions.roomId, roomId)).orderBy(asc(schema.actions.createdAt)).limit(300),
  ]);
  return Response.json({ room, messages, agents, memories, activity, spend, actions });
}
