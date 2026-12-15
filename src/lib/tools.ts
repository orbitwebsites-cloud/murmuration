import "server-only";
import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { nanoid } from "nanoid";
import { and, desc, eq, ilike, isNull, or } from "drizzle-orm";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { db, schema } from "./db";
import type { Action, Environment } from "./schema";
import { allowedByList, executeAction, runnerCall, describeAction, type ActionInput } from "./environments";

export type MachineContext = Environment & { token: string | null; platformHint?: string };

export type ToolEvent = (name: string, detail: string) => void;

/** Tools every agent gets. Each call is logged to the activity feed and surfaced live in the room. */
export function agentTools(ctx: {
  roomId: string;
  agentId: string;
  project?: { name: string; files: { name: string; content: string }[] } | null;
  machine?: MachineContext | null;
  onTool: ToolEvent;
  onAction?: (a: Action) => void;
}) {
  const log = async (name: string, detail: string) => {
    ctx.onTool(name, detail);
    await db.insert(schema.activity).values({
      id: nanoid(12),
      roomId: ctx.roomId,
      agentId: ctx.agentId,
      kind: "tool",
      detail: `${name}: ${detail}`.slice(0, 500),
    });
  };

  const files = ctx.project?.files ?? [];
  const projectTools: ToolSet = files.length
    ? {
        read_project_file: tool({
          description: "Read a file from this chat's project. Long files come in 20,000-character pages: pass offset to continue.",
          inputSchema: z.object({ name: z.string().min(1), offset: z.number().int().min(0).optional() }),
          execute: async ({ name, offset = 0 }) => {
            const f = files.find((x) => x.name === name) ?? files.find((x) => x.name.endsWith("/" + name) || x.name.toLowerCase() === name.toLowerCase());
            if (!f) return { error: "No such file", files: files.map((x) => x.name).slice(0, 200) };
            await log("read_project_file", f.name);
            const page = f.content.slice(offset, offset + 20_000);
            return { name: f.name, offset, text: page, nextOffset: offset + page.length < f.content.length ? offset + page.length : null };
          },
        }),
        search_project: tool({
          description: "Search every file in this chat's project for a word or phrase (case-insensitive). Returns matching lines with file and line number.",
          inputSchema: z.object({ query: z.string().min(2).max(200) }),
          execute: async ({ query }) => {
            await log("search_project", query);
            const q = query.toLowerCase();
            const hits: string[] = [];
            for (const f of files) {
              const lines = f.content.split("\n");
              for (let i = 0; i < lines.length && hits.length < 40; i++) {
                if (lines[i].toLowerCase().includes(q)) hits.push(`${f.name}:${i + 1}: ${lines[i].trim().slice(0, 240)}`);
              }
              if (hits.length >= 40) break;
            }
            return { matches: hits, more: hits.length >= 40 };
          },
        }),
      }
    : {};

  const machine = ctx.machine;
  /**
   * Commands and writes go through the environment policy: auto runs them, allowlist runs
   * matching commands, anything else becomes an action card the user approves in the chat.
   */
  const gated = async (kind: "exec" | "write", input: ActionInput) => {
    if (!machine) return { error: "No machine attached to this chat" };
    const autoOk =
      machine.policy === "auto" ||
      (machine.policy === "allowlist" && kind === "exec" && "command" in input && allowedByList(input.command, machine.allowlist));
    const [action] = await db
      .insert(schema.actions)
      .values({
        id: nanoid(12), roomId: ctx.roomId, agentId: ctx.agentId, environmentId: machine.id, kind,
        input: JSON.stringify(input), status: autoOk ? "running" : "pending",
      })
      .returning();
    await log(kind === "exec" ? "machine_run" : "machine_write", `${machine.name}: ${describeAction(kind, input)}${autoOk ? "" : " (waiting for approval)"}`);
    if (!autoOk) {
      ctx.onAction?.(action);
      return {
        status: "waiting_for_approval",
        note: "The user has to approve this in the chat. Stop calling tools now and tell them in one short line what you want to do and why. The result is sent to you when it runs.",
      };
    }
    const r = await executeAction(machine, kind, input);
    const [done] = await db
      .update(schema.actions)
      .set({ status: r.ok ? "done" : "failed", output: r.output, decidedAt: new Date() })
      .where(eq(schema.actions.id, action.id))
      .returning();
    ctx.onAction?.(done);
    return { ok: r.ok, result: r.output };
  };

  const machineTools: ToolSet = machine
    ? {
        machine_list: tool({
          description: `List a folder on the machine "${machine.name}". Paths are relative to its workspace folder.`,
          inputSchema: z.object({ path: z.string().default(".") }),
          execute: async ({ path }) => {
            await log("machine_list", `${machine.name}: ${path}`);
            try { return await runnerCall(machine, "/list", { path }); } catch (e) { return { error: (e as Error).message }; }
          },
        }),
        machine_read: tool({
          description: `Read a text file on "${machine.name}". Long files come in pages: pass offset to continue.`,
          inputSchema: z.object({ path: z.string().min(1), offset: z.number().int().min(0).optional() }),
          execute: async ({ path, offset }) => {
            await log("machine_read", `${machine.name}: ${path}`);
            try { return await runnerCall(machine, "/read", { path, offset: offset ?? 0 }); } catch (e) { return { error: (e as Error).message }; }
          },
        }),
        machine_run: tool({
          description: `Run a shell command on "${machine.name}" (${machine.platformHint ?? "shell"}). ${machine.policy === "auto" ? "It runs right away." : "The user may have to approve it first."} Returns the exit code and output. Prefer one clear command over long chains.`,
          inputSchema: z.object({ command: z.string().min(1).max(4000), cwd: z.string().optional().describe("folder relative to the workspace folder") }),
          execute: async ({ command, cwd }) => gated("exec", { command, cwd }),
        }),
        machine_write: tool({
          description: `Create or overwrite a text file on "${machine.name}".${machine.policy === "auto" ? "" : " The user approves it first."}`,
          inputSchema: z.object({ path: z.string().min(1), content: z.string().max(2_000_000) }),
          execute: async ({ path, content }) => gated("write", { path, content }),
        }),
      }
    : {};

  return {
    ...projectTools,
    ...machineTools,
    remember: tool({
      description:
        "Save a durable fact to the room's shared memory, visible to every agent. Use for decisions, preferences, and facts worth keeping. One fact per call.",
      inputSchema: z.object({
        fact: z.string().min(3).max(500),
        global: z.boolean().optional().describe("true = remember across all rooms"),
      }),
      execute: async ({ fact, global }) => {
        await db.insert(schema.memories).values({
          id: nanoid(12),
          roomId: global ? null : ctx.roomId,
          agentId: ctx.agentId,
          content: fact,
          source: "agent",
        });
        await log("remember", fact);
        return { saved: true };
      },
    }),

    recall: tool({
      description: "Search shared memory (this room and global) by keyword.",
      inputSchema: z.object({ query: z.string().min(2).max(100) }),
      execute: async ({ query }) => {
        const rows = await db
          .select({ content: schema.memories.content, createdAt: schema.memories.createdAt })
          .from(schema.memories)
          .where(
            and(
              or(eq(schema.memories.roomId, ctx.roomId), isNull(schema.memories.roomId)),
              ilike(schema.memories.content, `%${query.replace(/[%_]/g, "")}%`),
            ),
          )
          .orderBy(desc(schema.memories.createdAt))
          .limit(10);
        await log("recall", `${query} → ${rows.length} hit(s)`);
        return rows.map((r) => r.content);
      },
    }),

    web_fetch: tool({
      description: "Fetch a public web page and return its readable text (truncated).",
      inputSchema: z.object({ url: z.string().url() }),
      execute: async ({ url }) => {
        await log("web_fetch", url);
        try {
          return { url, text: await fetchPublicText(url) };
        } catch (e) {
          return { url, error: (e as Error).message };
        }
      },
    }),
  };
}

/** Blocks localhost / private ranges so a hosted deployment can't be used to probe internal networks. */
async function assertPublicUrl(raw: string): Promise<URL> {
  const u = new URL(raw);
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("only http(s) URLs");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  for (const { address } of addrs) {
    if (isPrivate(address)) throw new Error("private or local addresses are not allowed");
  }
  return u;
}

function isPrivate(ip: string): boolean {
  if (ip.includes(":")) {
    const v = ip.toLowerCase();
    if (v.startsWith("::ffff:")) return isPrivate(v.slice(7));
    return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
  }
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
  );
}

async function fetchPublicText(raw: string): Promise<string> {
  let url = await assertPublicUrl(raw);
  // Follow redirects by hand so every hop is checked.
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      headers: { "user-agent": "MurmurationBot/0.1 (+https://github.com)" },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = await assertPublicUrl(new URL(res.headers.get("location")!, url).toString());
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = (await res.text()).slice(0, 2_000_000);
    return html
      .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 12_000);
  }
  throw new Error("too many redirects");
}
