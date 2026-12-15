import "server-only";
import { generateText, Output } from "ai";
import { z } from "zod";
import { nanoid } from "nanoid";
import { and, desc, eq, gt, isNull, or } from "drizzle-orm";
import { db, schema } from "./db";
import { getModel, resolveSpec, priceFor, costOf } from "./models";

/**
 * "Dreaming": reads what happened in a room since the last dream and consolidates it into
 * durable shared memories (decisions, preferences, facts), skipping anything already remembered.
 * Run it from the UI button, a cron (POST /api/dream with CRON_SECRET), or after N messages.
 */
export async function dream(roomId: string) {
  const [lastDream] = await db
    .select({ at: schema.activity.createdAt })
    .from(schema.activity)
    .where(and(eq(schema.activity.roomId, roomId), eq(schema.activity.kind, "dream")))
    .orderBy(desc(schema.activity.createdAt))
    .limit(1);

  const fresh = await db
    .select()
    .from(schema.messages)
    .where(lastDream ? and(eq(schema.messages.roomId, roomId), gt(schema.messages.createdAt, lastDream.at)) : eq(schema.messages.roomId, roomId))
    .orderBy(schema.messages.createdAt)
    .limit(200);
  if (fresh.length < 2) return { added: [], note: "nothing new to dream about" };

  const known = await db
    .select({ content: schema.memories.content })
    .from(schema.memories)
    .where(or(eq(schema.memories.roomId, roomId), isNull(schema.memories.roomId)));

  const spec = await resolveSpec(process.env.DREAM_MODEL || process.env.ROUTER_MODEL || "default");
  let facts: string[];
  let costUsd = 0;
  if (spec.startsWith("mock:")) {
    facts = [`(mock dream) ${fresh.length} messages reviewed; set a real model to extract memories.`];
  } else {
    const res = await generateText({
      model: await getModel(spec),
      output: Output.object({
        schema: z.object({ memories: z.array(z.string().max(300)).max(12) }),
      }),
      instructions:
        "You consolidate a group chat into long-term memory. Extract only durable, reusable facts: decisions made, user preferences, constraints, names, numbers, open tasks. One fact per item, self-contained, no fluff. Skip anything already in the known list. Return [] if nothing is worth keeping.",
      prompt: [
        `Known memories:\n${known.map((k) => `- ${k.content}`).join("\n") || "(none)"}`,
        `New messages:\n${fresh.map((m) => `${m.authorName}: ${m.content.slice(0, 800)}`).join("\n")}`,
      ].join("\n\n"),
    });
    facts = res.output?.memories ?? [];
    const price = await priceFor(spec, { inPerM: 0, outPerM: 0 });
    costUsd = costOf(price, res.usage.inputTokens ?? 0, res.usage.outputTokens ?? 0);
  }

  if (facts.length) {
    await db.insert(schema.memories).values(
      facts.map((content) => ({ id: nanoid(12), roomId, agentId: null, content, source: "dream" })),
    );
  }
  await db.insert(schema.activity).values({
    id: nanoid(12), roomId, kind: "dream",
    detail: `reviewed ${fresh.length} messages, saved ${facts.length} ${facts.length === 1 ? "memory" : "memories"}`, costUsd,
  });
  return { added: facts };
}
