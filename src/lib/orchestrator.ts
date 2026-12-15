import "server-only";
import { generateText, streamText, Output, isStepCount, type ModelMessage } from "ai";
import { z } from "zod";
import { nanoid } from "nanoid";
import { and, asc, desc, eq, isNull, or } from "drizzle-orm";
import { db, schema } from "./db";
import type { Agent, Message } from "./schema";
import { getModel, resolveSpec, priceFor, costOf } from "./models";
import { agentTools } from "./tools";

export type RoomEvent =
  | { type: "message"; message: Message }
  | { type: "route"; speakers: string[]; reason: string }
  | { type: "start"; tempId: string; agent: Pick<Agent, "id" | "name" | "handle" | "color"> }
  | { type: "delta"; tempId: string; text: string }
  | { type: "tool"; tempId: string; name: string; detail: string }
  | { type: "end"; tempId: string; message: Message }
  | { type: "error"; tempId?: string; error: string }
  | { type: "done" };

const MAX_TURNS = 6; // agent replies per human message, including agent→agent hand-offs
const HISTORY = 40;

const mentionRe = /@([a-z0-9_-]+)/gi;
const mentionsIn = (text: string) => [...text.matchAll(mentionRe)].map((m) => m[1].toLowerCase());

export async function roomAgents(roomId: string): Promise<Agent[]> {
  const rows = await db
    .select({ a: schema.agents })
    .from(schema.roomAgents)
    .innerJoin(schema.agents, eq(schema.roomAgents.agentId, schema.agents.id))
    .where(eq(schema.roomAgents.roomId, roomId));
  return rows.map((r) => r.a);
}

async function recentMessages(roomId: string): Promise<Message[]> {
  const rows = await db
    .select()
    .from(schema.messages)
    .where(eq(schema.messages.roomId, roomId))
    .orderBy(desc(schema.messages.createdAt))
    .limit(HISTORY);
  return rows.reverse();
}

async function sharedMemory(roomId: string): Promise<string[]> {
  const rows = await db
    .select({ content: schema.memories.content })
    .from(schema.memories)
    .where(or(eq(schema.memories.roomId, roomId), isNull(schema.memories.roomId)))
    .orderBy(asc(schema.memories.createdAt))
    .limit(40);
  return rows.map((r) => r.content);
}

/**
 * Floor manager. Explicit @mentions win (@all = everyone). Otherwise a cheap router model picks
 * who should speak, in order. It may pick nobody when the message isn't for the agents
 * (chat between humans), the way ChatGPT group chat stays quiet until it's relevant.
 */
async function pickSpeakers(agents: Agent[], history: Message[], text: string, humansInRoom: number) {
  const handles = new Set(agents.map((a) => a.handle));
  const tagged = mentionsIn(text);
  if (tagged.includes("all")) return { speakers: agents.map((a) => a.handle), reason: "@all" };
  const explicit = [...new Set(tagged.filter((h) => handles.has(h)))];
  if (explicit.length) return { speakers: explicit, reason: "mentioned" };

  const routerSpec = resolveSpec(process.env.ROUTER_MODEL || "default");
  if (routerSpec.startsWith("mock:")) return { speakers: agents.map((a) => a.handle), reason: "mock router: everyone" };

  try {
    const { output } = await generateText({
      model: getModel(routerSpec),
      output: Output.object({
        schema: z.object({
          speakers: z.array(z.string()).describe("agent handles that should reply, in speaking order; [] if none"),
          reason: z.string(),
        }),
      }),
      instructions:
        "You route messages in a group chat with AI agents. Pick which agents should answer the newest message, in order, so each adds something different. Pick at most 3. Pick none if the message is small talk between humans that no agent needs to answer.",
      prompt: [
        `Agents:\n${agents.map((a) => `- ${a.handle}: ${a.persona.slice(0, 200)}`).join("\n")}`,
        `Recent chat:\n${history.slice(-10).map((m) => `${m.authorName}: ${m.content.slice(0, 400)}`).join("\n")}`,
        `Newest message: ${text}`,
      ].join("\n\n"),
    });
    let speakers = (output?.speakers ?? []).map((s) => s.replace(/^@/, "").toLowerCase()).filter((h) => handles.has(h));
    speakers = [...new Set(speakers)].slice(0, 3);
    // Solo human: never leave them on read.
    if (speakers.length === 0 && humansInRoom <= 1) speakers = [agents[0].handle];
    return { speakers, reason: output?.reason ?? "" };
  } catch (e) {
    return { speakers: [agents[0].handle], reason: `router failed (${(e as Error).message}); defaulting` };
  }
}

function buildPrompt(agent: Agent, roster: Agent[], history: Message[], memory: string[]) {
  const others = roster.filter((a) => a.id !== agent.id);
  const instructions = [
    agent.persona,
    `You are in a group chat with humans and other AI agents. Your handle is @${agent.handle}.`,
    others.length ? `Other agents here: ${others.map((a) => `@${a.handle} (${a.name})`).join(", ")}.` : "",
    "Rules: reply as yourself only, never write lines for other participants, do not prefix your reply with your name. Read what the other agents said first and do not repeat them: add, correct, or challenge. Keep it tight. To hand a question to another agent, @mention them.",
    "Use the remember tool when a decision, preference, or durable fact comes up. Use recall to check memory before asking the user something they may have told you.",
    memory.length ? `Shared memory (facts this group has saved):\n${memory.map((m) => `- ${m}`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  // Own past turns are "assistant"; everyone else is a labelled "user" turn.
  const messages: ModelMessage[] = history.map((m) =>
    m.authorType === "agent" && m.authorId === agent.id
      ? { role: "assistant", content: m.content }
      : { role: "user", content: `[${m.authorName}${m.authorType === "agent" ? " (agent)" : ""}]: ${m.content}` },
  );
  return { instructions, messages };
}

/** Runs one human message through the room and emits events as agents stream their replies. */
export async function runRoomTurn(opts: {
  roomId: string;
  authorName: string;
  content: string;
  humansInRoom?: number;
  emit: (e: RoomEvent) => void;
  signal?: AbortSignal;
}) {
  const { roomId, emit } = opts;
  const [human] = await db
    .insert(schema.messages)
    .values({ id: nanoid(12), roomId, authorType: "human", authorName: opts.authorName, content: opts.content })
    .returning();
  emit({ type: "message", message: human });

  const agents = await roomAgents(roomId);
  if (agents.length === 0) return emit({ type: "done" });

  let history = await recentMessages(roomId);
  const route = await pickSpeakers(agents, history, opts.content, opts.humansInRoom ?? 1);
  emit({ type: "route", ...route });
  await db.insert(schema.activity).values({
    id: nanoid(12), roomId, kind: "route",
    detail: `${route.speakers.map((s) => "@" + s).join(", ") || "nobody"}: ${route.reason}`.slice(0, 500),
  });

  const queue = [...route.speakers];
  const spoken: string[] = [];
  while (queue.length && spoken.length < MAX_TURNS && !opts.signal?.aborted) {
    const handle = queue.shift()!;
    const agent = agents.find((a) => a.handle === handle);
    if (!agent) continue;
    const memory = await sharedMemory(roomId);
    const msg = await runAgent(agent, agents, history, memory, roomId, emit, opts.signal);
    spoken.push(handle);
    if (!msg) continue;
    history = [...history, msg].slice(-HISTORY);
    // Agent → agent hand-off: an agent that @mentions another queues them (once per round, no self-loops).
    for (const h of mentionsIn(msg.content)) {
      if (h !== handle && agents.some((a) => a.handle === h) && !queue.includes(h) && spoken.filter((s) => s === h).length < 2) {
        queue.push(h);
      }
    }
  }
  emit({ type: "done" });
}

async function runAgent(
  agent: Agent, roster: Agent[], history: Message[], memory: string[], roomId: string,
  emit: (e: RoomEvent) => void, signal?: AbortSignal,
): Promise<Message | null> {
  const tempId = nanoid(8);
  emit({ type: "start", tempId, agent: { id: agent.id, name: agent.name, handle: agent.handle, color: agent.color } });
  const { instructions, messages } = buildPrompt(agent, roster, history, memory);
  let text = "";
  try {
    const result = streamText({
      model: getModel(agent.model),
      instructions,
      messages,
      tools: agentTools({ roomId, agentId: agent.id, onTool: (name, detail) => emit({ type: "tool", tempId, name, detail }) }),
      stopWhen: isStepCount(4),
      abortSignal: signal,
    });
    for await (const delta of result.textStream) {
      text += delta;
      emit({ type: "delta", tempId, text: delta });
    }
    const usage = await result.usage;
    const tokensIn = usage.inputTokens ?? 0;
    const tokensOut = usage.outputTokens ?? 0;
    const price = await priceFor(agent.model, { inPerM: agent.priceInPerM, outPerM: agent.priceOutPerM });
    const costUsd = costOf(price, tokensIn, tokensOut);
    const [saved] = await db
      .insert(schema.messages)
      .values({
        id: nanoid(12), roomId, authorType: "agent", authorId: agent.id, authorName: agent.name,
        content: text.trim() || "(no reply)", tokensIn, tokensOut, costUsd,
      })
      .returning();
    await db.insert(schema.activity).values({
      id: nanoid(12), roomId, agentId: agent.id, kind: "spend",
      detail: `${tokensIn} in / ${tokensOut} out`, costUsd,
    });
    emit({ type: "end", tempId, message: saved });
    return saved;
  } catch (e) {
    const error = (e as Error).message;
    await db.insert(schema.activity).values({ id: nanoid(12), roomId, agentId: agent.id, kind: "error", detail: error.slice(0, 500) });
    emit({ type: "error", tempId, error });
    return null;
  }
}

export async function roomSpend(roomId: string) {
  const rows = await db
    .select({ agentId: schema.activity.agentId, costUsd: schema.activity.costUsd })
    .from(schema.activity)
    .where(and(eq(schema.activity.roomId, roomId), eq(schema.activity.kind, "spend")));
  const by = new Map<string, number>();
  for (const r of rows) if (r.agentId) by.set(r.agentId, (by.get(r.agentId) ?? 0) + r.costUsd);
  return Object.fromEntries(by);
}
