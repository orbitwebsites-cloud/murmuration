"use client";
import type { Agent, Room, Message, Memory, Activity } from "./schema";

export type { Agent, Room, Message, Memory, Activity };
export type RoomState = {
  room: Room;
  messages: Message[];
  agents: Agent[];
  memories: Memory[];
  activity: Activity[];
  spend: Record<string, number>;
};

export class AuthError extends Error {
  name = "AuthError";
}

function headers(): HeadersInit {
  const pw = typeof window !== "undefined" ? localStorage.getItem("rt_pw") : null;
  return { "content-type": "application/json", ...(pw ? { "x-app-password": pw } : {}) };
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
export async function* sendMessage(body: { roomId: string; content: string; authorName: string }, signal?: AbortSignal) {
  const res = await fetch("/api/rooms/send", { method: "POST", headers: headers(), body: JSON.stringify(body), signal });
  if (res.status === 401) throw new AuthError("password required");
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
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
