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

export const rooms = pgTable("rooms", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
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
export type Message = typeof messages.$inferSelect;
export type Memory = typeof memories.$inferSelect;
export type Activity = typeof activity.$inferSelect;
