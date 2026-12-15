import "server-only";
import { generateText, streamText, Output, isStepCount, type ModelMessage } from "ai";
import { z } from "zod";
import { nanoid } from "nanoid";
import { and, asc, desc, eq, gte, isNull, or } from "drizzle-orm";
import { db, schema } from "./db";
import type { Action, Agent, Message } from "./schema";
import { getModel, resolveSpec, priceFor, costOf } from "./models";
import { agentTools, type MachineContext } from "./tools";
import { environmentForRoom, platformHint } from "./environments";
import { parseAttachments, type Attachment } from "./attachments";

/** Images older than this many messages back are described by name only, to keep prompts small. */
const IMAGE_WINDOW = 8;

export type RoomEvent =
  | { type: "message"; message: Message }
  | { type: "route"; speakers: string[]; reason: string }
  | { type: "start"; tempId: string; agent: Pick<Agent, "id" | "name" | "handle" | "color"> }
  | { type: "delta"; tempId: string; text: string }
  | { type: "tool"; tempId: string; name: string; detail: string }
  | { type: "end"; tempId: string; message: Message }
  | { type: "action"; action: Action }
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

/** Deletes a human message and everything posted after it in the room (messages and machine actions). */
async function truncateFrom(roomId: string, messageId: string) {
  const [from] = await db
    .select({ createdAt: schema.messages.createdAt, authorType: schema.messages.authorType })
    .from(schema.messages)
    .where(and(eq(schema.messages.roomId, roomId), eq(schema.messages.id, messageId)));
  if (!from || from.authorType !== "human") throw new Error("That message can't be edited");
  await db.delete(schema.messages).where(and(eq(schema.messages.roomId, roomId), gte(schema.messages.createdAt, from.createdAt)));
  await db.delete(schema.actions).where(and(eq(schema.actions.roomId, roomId), gte(schema.actions.createdAt, from.createdAt)));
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

export type ProjectContext = { id: string; name: string; instructions: string; files: { name: string; content: string }[] };

const PROJECT_INLINE_CHARS = 60_000; // file text placed straight in the prompt; the rest is reachable through tools

async function projectFor(roomId: string): Promise<ProjectContext | null> {
  const [room] = await db.select({ projectId: schema.rooms.projectId }).from(schema.rooms).where(eq(schema.rooms.id, roomId));
  if (!room?.projectId) return null;
  const [p] = await db.select().from(schema.projects).where(eq(schema.projects.id, room.projectId));
  if (!p) return null;
  const files = await db
    .select({ name: schema.projectFiles.name, content: schema.projectFiles.content })
    .from(schema.projectFiles)
    .where(eq(schema.projectFiles.projectId, p.id))
    .orderBy(asc(schema.projectFiles.name));
  return { id: p.id, name: p.name, instructions: p.instructions, files };
}

function projectBlock(project: ProjectContext): string {
  const parts = [`This chat belongs to the project "${project.name}".`];
  if (project.instructions.trim()) parts.push(`Project instructions:\n${project.instructions.trim()}`);
  if (project.files.length) {
    let budget = PROJECT_INLINE_CHARS;
    const inline: string[] = [];
    const listed: string[] = [];
    // Small files first, so more of them fit whole.
    for (const f of [...project.files].sort((a, b) => a.content.length - b.content.length)) {
      if (f.content.length <= budget) {
        inline.push(`<file name="${f.name}">\n${f.content}\n</file>`);
        budget -= f.content.length;
      } else listed.push(`${f.name} (${f.content.length.toLocaleString()} characters)`);
    }
    parts.push(
      `Project files (${project.files.length}). Use them as your source of truth and name the file when you rely on one.`,
      ...inline,
      listed.length ? `Not shown above, read them with read_project_file or search_project:\n${listed.map((l) => "- " + l).join("\n")}` : "",
    );
  }
  return parts.filter(Boolean).join("\n\n");
}

/** Everything an agent turn needs that is the same for the whole room. */
type RoomCtx = { roomId: string; agents: Agent[]; project: ProjectContext | null; machine: MachineContext | null };

async function loadMachine(roomId: string): Promise<MachineContext | null> {
  const env = await environmentForRoom(roomId);
  if (!env) return null;
  return { ...env, platformHint: await platformHint(env) };
}

function machineBlock(m: MachineContext): string {
  const policy =
    m.policy === "auto"
      ? "Commands and writes run right away."
      : m.policy === "allowlist"
        ? "Allowed commands run right away; anything else waits for the user to approve it."
        : "Every command and file write waits for the user to approve it.";
  return [
    `This chat is attached to the machine "${m.name}"${m.platformHint ? ` (${m.platformHint})` : ""}.`,
    "You can work on it with machine_list, machine_read, machine_run and machine_write. Look before you change things, and keep commands small and safe.",
    policy,
  ].join(" ");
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

  const routerSpec = await resolveSpec(process.env.ROUTER_MODEL || "default");
  if (routerSpec.startsWith("mock:")) return { speakers: agents.map((a) => a.handle), reason: "mock router: everyone" };

  try {
    const { output } = await generateText({
      model: await getModel(routerSpec),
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

function buildPrompt(agent: Agent, roster: Agent[], history: Message[], memory: string[], project: ProjectContext | null, machine: MachineContext | null) {
  const others = roster.filter((a) => a.id !== agent.id);
  const instructions = [
    agent.persona,
    `You are in a group chat with humans and other AI agents. Your handle is @${agent.handle}.`,
    others.length ? `Other agents here: ${others.map((a) => `@${a.handle} (${a.name})`).join(", ")}.` : "",
    "Rules: reply as yourself only, never write lines for other participants, do not prefix your reply with your name. Read what the other agents said first and do not repeat them: add, correct, or challenge. Keep it tight. To hand a question to another agent, @mention them.",
    "Use the remember tool when a decision, preference, or durable fact comes up. Use recall to check memory before asking the user something they may have told you.",
    project ? projectBlock(project) : "",
    machine ? machineBlock(machine) : "",
    memory.length ? `Shared memory (facts this group has saved):\n${memory.map((m) => `- ${m}`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  // Own past turns are "assistant"; everyone else is a labelled "user" turn.
  const messages: ModelMessage[] = history.map((m, i) => {
    if (m.authorType === "agent" && m.authorId === agent.id) return { role: "assistant", content: m.content };
    const label = `[${m.authorName}${m.authorType === "agent" ? " (agent)" : ""}]: ${m.content}`;
    const atts = parseAttachments(m.attachments);
    if (!atts.length) return { role: "user", content: label };
    const recent = i >= history.length - IMAGE_WINDOW;
    const files = atts.filter((a) => a.text).map((a) => `\n\n--- attached file: ${a.name} ---\n${a.text}`).join("");
    const older = atts.filter((a) => a.data && !recent).map((a) => `\n[image ${a.name}, shared earlier]`).join("");
    return {
      role: "user",
      content: [
        { type: "text", text: label + files + older },
        ...atts.filter((a) => a.data && recent).map((a) => ({
          type: "file" as const,
          mediaType: a.type || "image",
          filename: a.name,
          data: { type: "data" as const, data: a.data!.slice(a.data!.indexOf(",") + 1) },
        })),
      ],
    };
  });
  return { instructions, messages };
}

/** Runs one human message through the room and emits events as agents stream their replies. */
export async function runRoomTurn(opts: {
  roomId: string;
  authorName: string;
  content: string;
  attachments?: Attachment[];
  /** Edit or retry: this message and everything after it are removed before the new one is posted. */
  replaceFrom?: string;
  humansInRoom?: number;
  emit: (e: RoomEvent) => void;
  signal?: AbortSignal;
}) {
  const { roomId, emit } = opts;
  if (opts.replaceFrom) await truncateFrom(roomId, opts.replaceFrom);
  const [human] = await db
    .insert(schema.messages)
    .values({
      id: nanoid(12), roomId, authorType: "human", authorName: opts.authorName, content: opts.content,
      attachments: JSON.stringify(opts.attachments ?? []),
    })
    .returning();
  emit({ type: "message", message: human });

  const agents = await roomAgents(roomId);
  if (agents.length === 0) return emit({ type: "done" });

  const [project, machine] = await Promise.all([projectFor(roomId), loadMachine(roomId)]);
  const history = await recentMessages(roomId);
  const route = await pickSpeakers(agents, history, opts.content, opts.humansInRoom ?? 1);
  emit({ type: "route", ...route });
  await db.insert(schema.activity).values({
    id: nanoid(12), roomId, kind: "route",
    detail: `${route.speakers.map((s) => "@" + s).join(", ") || "nobody"}: ${route.reason}`.slice(0, 500),
  });

  await runQueue({ roomId, agents, project, machine }, route.speakers, history, emit, opts.signal);
  emit({ type: "done" });
}

/**
 * After the user decides on an action, the agent that asked picks up again with the result in
 * its history, unless it still has other actions waiting.
 */
export async function continueAfterAction(roomId: string, agentId: string | null, emit: (e: RoomEvent) => void, signal?: AbortSignal) {
  const agents = await roomAgents(roomId);
  const agent = agents.find((a) => a.id === agentId);
  if (!agent) return emit({ type: "done" });
  const waiting = await db
    .select({ id: schema.actions.id })
    .from(schema.actions)
    .where(and(eq(schema.actions.roomId, roomId), eq(schema.actions.agentId, agent.id), eq(schema.actions.status, "pending")));
  if (waiting.length) return emit({ type: "done" });
  const [project, machine] = await Promise.all([projectFor(roomId), loadMachine(roomId)]);
  await runQueue({ roomId, agents, project, machine }, [agent.handle], await recentMessages(roomId), emit, signal);
  emit({ type: "done" });
}

async function runQueue(ctx: RoomCtx, speakers: string[], startHistory: Message[], emit: (e: RoomEvent) => void, signal?: AbortSignal) {
  const { agents } = ctx;
  let history = startHistory;
  const queue = [...speakers];
  const spoken: string[] = [];
  while (queue.length && spoken.length < MAX_TURNS && !signal?.aborted) {
    const handle = queue.shift()!;
    const agent = agents.find((a) => a.handle === handle);
    if (!agent) continue;
    const memory = await sharedMemory(ctx.roomId);
    const msg = await runAgent(agent, ctx, history, memory, emit, signal);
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
}

async function runAgent(
  agent: Agent, ctx: RoomCtx, history: Message[], memory: string[],
  emit: (e: RoomEvent) => void, signal?: AbortSignal,
): Promise<Message | null> {
  const { roomId, project, machine } = ctx;
  const tempId = nanoid(8);
  emit({ type: "start", tempId, agent: { id: agent.id, name: agent.name, handle: agent.handle, color: agent.color } });
  const { instructions, messages } = buildPrompt(agent, ctx.agents, history, memory, project, machine);
  let text = "";
  try {
    const result = streamText({
      model: await getModel(agent.model),
      instructions,
      messages,
      tools: agentTools({
        roomId, agentId: agent.id, project, machine,
        onTool: (name, detail) => emit({ type: "tool", tempId, name, detail }),
        onAction: (action) => emit({ type: "action", action }),
      }),
      stopWhen: isStepCount(machine ? 10 : 4),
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
