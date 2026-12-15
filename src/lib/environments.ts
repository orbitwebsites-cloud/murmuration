import "server-only";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import { decrypt, encrypt } from "./secrets";
import type { Environment } from "./schema";

/** What the browser learns about an environment. Never contains the token. */
export type EnvironmentInfo = Omit<Environment, "tokenEnc"> & { tailscale: boolean };

/** True for Tailscale addresses: 100.64.0.0/10, the Tailscale IPv6 range, or MagicDNS names. */
export function isTailscaleUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (host.endsWith(".ts.net")) return true;
    if (host.startsWith("fd7a:115c:a1e0:")) return true;
    const m = host.match(/^(\d+)\.(\d+)\.\d+\.\d+$/);
    return !!m && Number(m[1]) === 100 && Number(m[2]) >= 64 && Number(m[2]) <= 127;
  } catch {
    return false;
  }
}

export const toInfo = (env: Environment): EnvironmentInfo => {
  const { tokenEnc, ...e } = env;
  void tokenEnc; // never sent to the browser
  return { ...e, tailscale: isTailscaleUrl(e.url) };
};

export const newRunnerToken = () => "mrt_" + randomBytes(24).toString("base64url");

export async function getEnvironment(id: string | null | undefined): Promise<(Environment & { token: string | null }) | null> {
  if (!id) return null;
  const [e] = await db.select().from(schema.environments).where(eq(schema.environments.id, id));
  if (!e) return null;
  return { ...e, token: e.tokenEnc ? decrypt(e.tokenEnc) : null };
}

export const sealToken = (token: string | null) => (token ? { tokenEnc: encrypt(token), tokenHint: token.slice(-4) } : { tokenEnc: null, tokenHint: null });

/** The environment a chat works in: its own, else its project's. */
export async function environmentForRoom(roomId: string) {
  const [room] = await db.select({ env: schema.rooms.environmentId, projectId: schema.rooms.projectId }).from(schema.rooms).where(eq(schema.rooms.id, roomId));
  if (!room) return null;
  let id = room.env;
  if (!id && room.projectId) {
    const [p] = await db.select({ env: schema.projects.environmentId }).from(schema.projects).where(eq(schema.projects.id, room.projectId));
    id = p?.env ?? null;
  }
  const env = await getEnvironment(id);
  return env?.kind === "machine" ? env : null;
}

/** Calls the runner on a machine. Throws with a readable message when it can't be reached. */
export async function runnerCall<T = Record<string, unknown>>(env: { url: string; token: string | null; name: string }, route: string, body?: unknown, timeoutMs = 20_000): Promise<T> {
  const url = env.url.replace(/\/+$/, "") + route;
  let res: Response;
  try {
    res = await fetch(url, {
      method: body === undefined ? "GET" : "POST",
      headers: { authorization: `Bearer ${env.token ?? ""}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (e) {
    const err = e as Error;
    throw new Error(
      err.name === "TimeoutError"
        ? `${env.name} did not answer in time.`
        : `Could not reach ${env.name} at ${env.url}. Is the runner running, and is this server on the same tailnet?`,
    );
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ? `${env.name}: ${data.error}` : `${env.name} answered ${res.status}`);
  return data;
}

export type Health = { ok: boolean; ms: number; error?: string; detail?: Record<string, unknown> };

/** Pings a machine's runner, or lists a model server's models. */
export async function checkHealth(env: Environment & { token: string | null }): Promise<Health> {
  const started = Date.now();
  try {
    if (env.kind === "machine") {
      const detail = await runnerCall(env, "/health", undefined, 8000);
      return { ok: true, ms: Date.now() - started, detail };
    }
    const res = await fetch(env.url.replace(/\/+$/, "") + "/models", {
      headers: env.token ? { authorization: `Bearer ${env.token}` } : {},
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`answered ${res.status}`);
    const j = (await res.json().catch(() => ({}))) as { data?: unknown[] };
    return { ok: true, ms: Date.now() - started, detail: { models: j.data?.length ?? 0 } };
  } catch (e) {
    const msg = (e as Error).message;
    return { ok: false, ms: Date.now() - started, error: /fetch failed|ECONNREFUSED|ENOTFOUND|EHOSTUNREACH/i.test(msg) ? `Could not reach ${env.url}` : msg };
  }
}

/**
 * Allowlist mode: a command runs without approval only when it starts with an allowed prefix
 * (one per line, e.g. "git status", "npm test") and contains no shell chaining, redirection or
 * substitution that could tack on another command.
 */
export function allowedByList(command: string, allowlist: string): boolean {
  const cmd = command.trim();
  if (!cmd || /[;&|`<>$\n\\]/.test(cmd)) return false;
  return allowlist
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .some((prefix) => cmd === prefix || cmd.startsWith(prefix + " "));
}

export type ActionInput = { command: string; cwd?: string } | { path: string; content: string };
type ExecResult = { exitCode: number | null; timedOut: boolean; output: string; ms: number };

/** Runs an approved (or auto-allowed) action and returns a short text result for the chat and the agent. */
export async function executeAction(
  env: { url: string; token: string | null; name: string },
  kind: "exec" | "write",
  input: ActionInput,
): Promise<{ ok: boolean; output: string }> {
  try {
    if (kind === "exec" && "command" in input) {
      const r = await runnerCall<ExecResult>(env, "/exec", { command: input.command, cwd: input.cwd ?? ".", timeoutMs: 120_000 }, 130_000);
      const head = r.timedOut ? "Timed out after 120s" : `Exit code ${r.exitCode} in ${(r.ms / 1000).toFixed(1)}s`;
      return { ok: !r.timedOut && r.exitCode === 0, output: `${head}\n${r.output.trim() || "(no output)"}` };
    }
    if (kind === "write" && "path" in input) {
      const r = await runnerCall<{ path: string; bytes: number }>(env, "/write", { path: input.path, content: input.content });
      return { ok: true, output: `Wrote ${r.bytes.toLocaleString()} bytes to ${r.path}` };
    }
    return { ok: false, output: "Unknown action" };
  } catch (e) {
    return { ok: false, output: (e as Error).message };
  }
}

export const describeAction = (kind: string, input: ActionInput) =>
  kind === "exec" && "command" in input ? `$ ${input.command}${input.cwd && input.cwd !== "." ? `  (in ${input.cwd})` : ""}` : "path" in input ? `write ${input.path}` : kind;

const g = globalThis as unknown as { __rtPlat?: Map<string, { at: number; hint: string }> };
/** "Windows (PowerShell)" or "linux (sh)", cached for 5 minutes, so agents write commands for the right shell. */
export async function platformHint(env: { id: string; url: string; token: string | null; name: string }): Promise<string | undefined> {
  g.__rtPlat ??= new Map();
  const hit = g.__rtPlat.get(env.id);
  if (hit && Date.now() - hit.at < 300_000) return hit.hint;
  try {
    const h = await runnerCall<{ platform?: string; root?: string }>(env, "/health", undefined, 4000);
    const hint = `${h.platform === "win32" ? "Windows, PowerShell" : `${h.platform}, sh`}; workspace ${h.root}`;
    g.__rtPlat.set(env.id, { at: Date.now(), hint });
    return hint;
  } catch {
    return undefined;
  }
}
