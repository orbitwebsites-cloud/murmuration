import { z } from "zod";
import { nanoid } from "nanoid";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { guard, bad } from "@/lib/api";
import { continueAfterAction, type RoomEvent } from "@/lib/orchestrator";
import { describeAction, executeAction, getEnvironment, type ActionInput } from "@/lib/environments";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Approve or deny an action an agent queued. Approve runs it on the machine; either way the
 * outcome is posted to the chat, and on approve the agent continues. Streams NDJSON room events.
 */
export async function POST(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const parsed = z.object({ id: z.string(), decision: z.enum(["approve", "deny"]) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad("id and decision required");
  const { id, decision } = parsed.data;

  // Claim it atomically so a double click cannot run a command twice.
  const [action] = await db
    .update(schema.actions)
    .set({ status: decision === "approve" ? "running" : "denied", decidedAt: new Date() })
    .where(and(eq(schema.actions.id, id), eq(schema.actions.status, "pending")))
    .returning();
  if (!action) return bad("This action was already handled.", 409);

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (e: RoomEvent) => {
        try { controller.enqueue(enc.encode(JSON.stringify(e) + "\n")); } catch {}
      };
      try {
        const env = await getEnvironment(action.environmentId);
        const input = JSON.parse(action.input) as ActionInput;
        let final = action;
        let note: string;
        if (decision === "deny") {
          note = `The user denied: ${describeAction(action.kind, input)}`;
        } else if (!env) {
          [final] = await db.update(schema.actions).set({ status: "failed", output: "The machine was removed." }).where(eq(schema.actions.id, id)).returning();
          note = `Could not run ${describeAction(action.kind, input)}: the machine was removed.`;
        } else {
          emit({ type: "action", action });
          const r = await executeAction(env, action.kind as "exec" | "write", input);
          [final] = await db
            .update(schema.actions)
            .set({ status: r.ok ? "done" : "failed", output: r.output })
            .where(eq(schema.actions.id, id))
            .returning();
          note = `${describeAction(action.kind, input)}\n${r.output.slice(0, 20_000)}`;
        }
        emit({ type: "action", action: final });
        // The result goes into the transcript so the agent sees it; the UI shows it on the action card instead.
        await db.insert(schema.messages).values({
          id: nanoid(12), roomId: action.roomId, authorType: "system", authorId: `action:${id}`,
          authorName: env?.name ?? "Machine", content: note,
        });
        if (decision === "approve") await continueAfterAction(action.roomId, action.agentId, emit, req.signal);
        else emit({ type: "done" });
      } catch (e) {
        emit({ type: "error", error: (e as Error).message });
        emit({ type: "done" });
      } finally {
        try { controller.close(); } catch {}
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" } });
}
