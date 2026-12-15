"use client";
import type { Agent, Room, Message, Memory, Activity, Project, Environment, Action } from "./schema";
import type { ProviderStatus } from "./providers";

export type { Agent, Room, Message, Memory, Activity, ProviderStatus, Action };
export type ProjectSummary = Project & { fileCount: number; chars: number };
export type EnvironmentInfo = Omit<Environment, "tokenEnc"> & { tailscale: boolean };
export type Health = { ok: boolean; ms: number; error?: string; detail?: Record<string, unknown> };
export type ProjectFileInfo = { id: string; name: string; size: number; createdAt: string };
export type ProvidersState = { providers: ProviderStatus[]; defaultModel: string; envDefaultModel: string };
export type RoomState = {
  room: Room;
  messages: Message[];
  agents: Agent[];
  memories: Memory[];
  activity: Activity[];
  spend: Record<string, number>;
  actions: Action[];
};

export class AuthError extends Error {
  name = "AuthError";
}

function authHeader(): Record<string, string> {
  const pw = typeof window !== "undefined" ? localStorage.getItem("rt_pw") : null;
  return pw ? { "x-app-password": pw } : {};
}

function headers(): HeadersInit {
  return { "content-type": "application/json", ...authHeader() };
}

export type UploadResult = { added: { name: string; size: number; truncated: boolean }[]; skipped: { name: string; reason: string }[] };

/**
 * Uploads files to a project in batches of about 4 MB, so each request stays under
 * serverless body limits. "path" keeps folder structure for folder imports.
 */
export async function uploadProjectFiles(
  projectId: string,
  files: { file: File; path: string }[],
  onProgress?: (done: number, total: number) => void,
): Promise<UploadResult> {
  const LIMIT = 4_000_000;
  const batches: { file: File; path: string }[][] = [];
  let cur: { file: File; path: string }[] = [];
  let size = 0;
  for (const f of files) {
    if (cur.length && size + f.file.size > LIMIT) { batches.push(cur); cur = []; size = 0; }
    cur.push(f);
    size += f.file.size;
  }
  if (cur.length) batches.push(cur);
  const out: UploadResult = { added: [], skipped: [] };
  let done = 0;
  for (const batch of batches) {
    const form = new FormData();
    form.set("projectId", projectId);
    for (const f of batch) form.append("files", f.file, f.path);
    const res = await fetch("/api/projects/files", { method: "POST", headers: authHeader(), body: form });
    if (res.status === 401) throw new AuthError("password required");
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
    out.added.push(...(data as UploadResult).added);
    out.skipped.push(...(data as UploadResult).skipped);
    done += batch.length;
    onProgress?.(done, files.length);
  }
  return out;
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? "GET",
    headers: headers(),
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (res.status === 401) throw new AuthError("password required");
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  return data as T;
}

/** POST a message and yield the room's NDJSON events as they arrive. */
export type { Attachment } from "./attachments";
export type SearchHit = { id: string; roomId: string; roomTitle: string; authorName: string; snippet: string; createdAt: string };

export function sendMessage(
  body: { roomId: string; content: string; authorName: string; attachments?: import("./attachments").Attachment[]; replaceFrom?: string },
  signal?: AbortSignal,
) {
  return roomEvents("/api/rooms/send", body, signal);
}

/** Approve or deny an action an agent queued; on approve the agent's follow-up streams back. */
export function decideAction(id: string, decision: "approve" | "deny", signal?: AbortSignal) {
  return roomEvents("/api/actions", { id, decision }, signal);
}

async function* roomEvents(path: string, body: unknown, signal?: AbortSignal) {
  const res = await fetch(path, { method: "POST", headers: headers(), body: JSON.stringify(body), signal });
  if (res.status === 401) throw new AuthError("password required");
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) yield JSON.parse(line);
    }
  }
}

export const usd = (n: number) => (n === 0 ? "$0" : n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);
