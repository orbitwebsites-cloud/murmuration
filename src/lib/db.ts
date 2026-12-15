import "server-only";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import { PGlite } from "@electric-sql/pglite";
import postgres from "postgres";
import { sql } from "drizzle-orm";
import * as schema from "./schema";
import { DEFAULT_AGENTS } from "./defaults";
import { nanoid } from "nanoid";
import { mkdirSync } from "node:fs";

/**
 * Self-host: no DATABASE_URL → embedded Postgres (PGlite) stored in ./data/pglite. No Docker needed.
 * Hosted: set DATABASE_URL (Supabase, Neon, any Postgres).
 */
function makeDb() {
  const url = process.env.DATABASE_URL;
  if (url) return drizzlePostgres(postgres(url, { prepare: false }), { schema }) as unknown as ReturnType<typeof drizzlePglite<typeof schema>>;
  const dir = process.env.PGLITE_DIR ?? "./data/pglite";
  mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir);
  return drizzlePglite(client, { schema });
}

type Db = ReturnType<typeof makeDb>;
const g = globalThis as unknown as { __rtDb?: Db; __rtReady?: Promise<void>; __rtReadyFor?: number };

/** Opened on first use, not at import, so `next build` workers never touch the database. */
export const db: Db = new Proxy({} as Db, {
  get(_t, prop) {
    const real = g.__rtDb ?? (g.__rtDb = makeDb());
    const v = Reflect.get(real as object, prop, real);
    return typeof v === "function" ? v.bind(real) : v;
  },
});

const DDL = [
  `CREATE TABLE IF NOT EXISTS agents (
    id text PRIMARY KEY, name text NOT NULL, handle text NOT NULL UNIQUE, model text NOT NULL,
    persona text NOT NULL, color text NOT NULL DEFAULT '#F2440F',
    price_in_per_m double precision NOT NULL DEFAULT 0, price_out_per_m double precision NOT NULL DEFAULT 0,
    created_at timestamp NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS rooms (id text PRIMARY KEY, title text NOT NULL, created_at timestamp NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS room_agents (
    room_id text NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    agent_id text NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    PRIMARY KEY (room_id, agent_id))`,
  `CREATE TABLE IF NOT EXISTS messages (
    id text PRIMARY KEY, room_id text NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    author_type text NOT NULL, author_id text, author_name text NOT NULL, content text NOT NULL,
    tokens_in integer NOT NULL DEFAULT 0, tokens_out integer NOT NULL DEFAULT 0,
    cost_usd double precision NOT NULL DEFAULT 0, created_at timestamp NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS messages_room_idx ON messages(room_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS memories (
    id text PRIMARY KEY, room_id text, agent_id text, content text NOT NULL, source text NOT NULL,
    created_at timestamp NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS activity (
    id text PRIMARY KEY, room_id text, agent_id text, kind text NOT NULL, detail text NOT NULL,
    cost_usd double precision NOT NULL DEFAULT 0, created_at timestamp NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS projects (
    id text PRIMARY KEY, name text NOT NULL, instructions text NOT NULL DEFAULT '',
    created_at timestamp NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS project_files (
    id text PRIMARY KEY, project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name text NOT NULL, size integer NOT NULL DEFAULT 0, content text NOT NULL,
    created_at timestamp NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS project_files_project_idx ON project_files(project_id)`,
  `ALTER TABLE rooms ADD COLUMN IF NOT EXISTS project_id text`,
  `CREATE TABLE IF NOT EXISTS provider_settings (
    id text PRIMARY KEY, api_key_enc text, key_hint text, base_url text,
    updated_at timestamp NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS app_settings (key text PRIMARY KEY, value text NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS environments (
    id text PRIMARY KEY, name text NOT NULL, kind text NOT NULL, url text NOT NULL,
    token_enc text, token_hint text, policy text NOT NULL DEFAULT 'approve', allowlist text NOT NULL DEFAULT '',
    created_at timestamp NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS actions (
    id text PRIMARY KEY, room_id text NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    agent_id text, environment_id text NOT NULL, kind text NOT NULL, input text NOT NULL,
    status text NOT NULL DEFAULT 'pending', output text,
    created_at timestamp NOT NULL DEFAULT now(), decided_at timestamp)`,
  `CREATE INDEX IF NOT EXISTS actions_room_idx ON actions(room_id, created_at)`,
  `ALTER TABLE rooms ADD COLUMN IF NOT EXISTS environment_id text`,
  `ALTER TABLE projects ADD COLUMN IF NOT EXISTS environment_id text`,
  `ALTER TABLE messages ADD COLUMN IF NOT EXISTS attachments text NOT NULL DEFAULT '[]'`,
];

/**
 * Creates tables and seeds default agents once per process. Call at the top of every route.
 * Keyed by the number of DDL statements so a dev server picks up a newly added migration after hot reload.
 */
export function ready(): Promise<void> {
  if (!g.__rtReady || g.__rtReadyFor !== DDL.length) {
    g.__rtReadyFor = DDL.length;
    g.__rtReady = (async () => {
      for (const stmt of DDL) await db.execute(sql.raw(stmt));
      const existing = await db.select({ id: schema.agents.id }).from(schema.agents).limit(1);
      if (existing.length === 0) {
        await db.insert(schema.agents).values(DEFAULT_AGENTS.map((a) => ({ ...a, id: nanoid(10) })));
      }
    })().catch((e) => {
      g.__rtReady = undefined;
      throw e;
    });
  }
  return g.__rtReady;
}

export { schema };
