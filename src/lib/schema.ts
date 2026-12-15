import { pgTable, text, timestamp, integer, doublePrecision, primaryKey } from "drizzle-orm/pg-core";

/** An AI agent: one persona bound to one model. Agents are shared across rooms. */
export const agents = pgTable("agents", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  handle: text("handle").notNull().unique(), // what you @mention, e.g. "skeptic"
  model: text("model").notNull(), // "<provider>:<model id>", e.g. "openrouter:anthropic/claude-sonnet-4.5"
  persona: text("persona").notNull(),
  color: text("color").notNull().default("#F2440F"),
  priceInPerM: doublePrecision("price_in_per_m").notNull().default(0), // USD per 1M input tokens
  priceOutPerM: doublePrecision("price_out_per_m").notNull().default(0), // USD per 1M output tokens
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** A project groups chats and gives every agent in them the same instructions and knowledge files. */
export const projects = pgTable("projects", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  instructions: text("instructions").notNull().default(""),
  environmentId: text("environment_id"), // new chats in the project use this environment
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Knowledge file. Text is extracted at upload (PDF and zip entries too), so agents read plain text. */
export const projectFiles = pgTable("project_files", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(), // relative path for folder and zip imports
  size: integer("size").notNull().default(0), // characters of extracted text
  content: text("content").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Per-provider settings saved in the app. The API key is AES-256-GCM encrypted (see secrets.ts). */
export const providerSettings = pgTable("provider_settings", {
  id: text("id").primaryKey(), // provider id from providers.ts
  apiKeyEnc: text("api_key_enc"),
  keyHint: text("key_hint"), // last 4 characters, safe to show
  baseUrl: text("base_url"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/** Small key/value store for app settings, such as the default model. */
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

/**
 * A place outside the app, usually reached over Tailscale.
 *   machine: runs murmuration-runner; agents list, read and write files and run commands there.
 *   models:  an OpenAI-compatible model server (Ollama, LM Studio, vLLM), usable as provider "env_<id>".
 */
export const environments = pgTable("environments", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind").notNull(), // "machine" | "models"
  url: text("url").notNull(), // e.g. http://100.101.102.103:7717 or http://box.tail1234.ts.net:7717
  tokenEnc: text("token_enc"), // runner token or model server key, AES-256-GCM
  tokenHint: text("token_hint"),
  policy: text("policy").notNull().default("approve"), // "approve" | "allowlist" | "auto"
  allowlist: text("allowlist").notNull().default(""), // one command prefix per line
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Something an agent asked to do on a machine that waits for a human: run a command or write a file. */
export const actions = pgTable("actions", {
  id: text("id").primaryKey(),
  roomId: text("room_id").notNull().references(() => rooms.id, { onDelete: "cascade" }),
  agentId: text("agent_id"),
  environmentId: text("environment_id").notNull(),
  kind: text("kind").notNull(), // "exec" | "write"
  input: text("input").notNull(), // JSON: { command, cwd } or { path, content }
  status: text("status").notNull().default("pending"), // pending | denied | done | failed
  output: text("output"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  decidedAt: timestamp("decided_at"),
});

export const rooms = pgTable("rooms", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  projectId: text("project_id"),
  environmentId: text("environment_id"), // machine the agents in this chat work on
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const roomAgents = pgTable(
  "room_agents",
  {
    roomId: text("room_id").notNull().references(() => rooms.id, { onDelete: "cascade" }),
    agentId: text("agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.agentId] })],
);

export const messages = pgTable("messages", {
  id: text("id").primaryKey(),
  roomId: text("room_id").notNull().references(() => rooms.id, { onDelete: "cascade" }),
  authorType: text("author_type").notNull(), // "human" | "agent" | "system"
  authorId: text("author_id"),
  authorName: text("author_name").notNull(),
  content: text("content").notNull(),
  tokensIn: integer("tokens_in").notNull().default(0),
  tokensOut: integer("tokens_out").notNull().default(0),
  costUsd: doublePrecision("cost_usd").notNull().default(0),
  /** JSON array of Attachment (lib/attachments.ts): images as data URLs, text files as text. */
  attachments: text("attachments").notNull().default("[]"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Shared memory. roomId null = global (every room). Written by agents (remember tool) or by Dreaming. */
export const memories = pgTable("memories", {
  id: text("id").primaryKey(),
  roomId: text("room_id"),
  agentId: text("agent_id"),
  content: text("content").notNull(),
  source: text("source").notNull(), // "agent" | "dream" | "human"
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Everything agents did: tool calls, dreams, routing decisions. Feeds the Activity panel. */
export const activity = pgTable("activity", {
  id: text("id").primaryKey(),
  roomId: text("room_id"),
  agentId: text("agent_id"),
  kind: text("kind").notNull(), // "route" | "tool" | "dream" | "spend" | "error"
  detail: text("detail").notNull(),
  costUsd: doublePrecision("cost_usd").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type Agent = typeof agents.$inferSelect;
export type Room = typeof rooms.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type ProjectFile = typeof projectFiles.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Memory = typeof memories.$inferSelect;
export type Activity = typeof activity.$inferSelect;
export type Environment = typeof environments.$inferSelect;
export type Action = typeof actions.$inferSelect;
