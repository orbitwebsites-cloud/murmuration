"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, sendMessage, usd, AuthError, type Agent, type Room, type Message, type RoomState } from "@/lib/client";

type Live = { tempId: string; agent: Pick<Agent, "id" | "name" | "handle" | "color">; text: string; tools: string[]; error?: string };
type Panel = "memory" | "activity" | "spend";

export default function Home() {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [state, setState] = useState<RoomState | null>(null);
  const [live, setLive] = useState<Live[]>([]);
  const [route, setRoute] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [panel, setPanel] = useState<Panel>("memory");
  const [editing, setEditing] = useState<Partial<Agent> | null>(null);
  const [needPw, setNeedPw] = useState(false);
  const [err, setErr] = useState("");
  const [name, setName] = useState("You");
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const handle = useCallback((e: unknown) => {
    if (e instanceof AuthError) setNeedPw(true);
    else setErr((e as Error).message);
  }, []);

  const loadRoom = useCallback(async (id: string) => {
    try {
      setState(await api<RoomState>(`/api/rooms/state?roomId=${encodeURIComponent(id)}`));
    } catch (e) {
      handle(e);
    }
  }, [handle]);

  const openRoom = useCallback((id: string) => {
    setRoomId(id);
    setLive([]);
    setRoute("");
    loadRoom(id);
  }, [loadRoom]);

  const loadLists = useCallback(async (select?: string) => {
    try {
      const [r, a] = await Promise.all([api<Room[]>("/api/rooms"), api<Agent[]>("/api/agents")]);
      setRooms(r);
      setAgents(a);
      const target = select ?? r[0]?.id;
      if (target) openRoom(target);
    } catch (e) {
      handle(e);
    }
  }, [handle, openRoom]);

  // Initial load: external data fetch + localStorage read, deferred out of the effect body.
  useEffect(() => {
    const t = setTimeout(() => {
      setName(localStorage.getItem("rt_name") || "You");
      loadLists();
    }, 0);
    return () => clearTimeout(t);
  }, [loadLists]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [state?.messages.length, live]);

  async function newRoom() {
    const title = prompt("Room name?", "New room");
    if (!title) return;
    try {
      const room = await api<Room>("/api/rooms", { method: "POST", body: { title } });
      await loadLists(room.id);
    } catch (e) {
      handle(e);
    }
  }

  async function send() {
    const content = draft.trim();
    if (!content || !roomId || busy) return;
    setDraft("");
    setBusy(true);
    setErr("");
    setRoute("");
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      for await (const ev of sendMessage({ roomId, content, authorName: name }, ac.signal)) {
        switch (ev.type) {
          case "message":
            setState((s) => (s ? { ...s, messages: [...s.messages, ev.message as Message] } : s));
            break;
          case "route":
            setRoute(ev.speakers.length ? `${ev.speakers.map((s: string) => "@" + s).join(" → ")} · ${ev.reason}` : `nobody needs to answer · ${ev.reason}`);
            break;
          case "start":
            setLive((l) => [...l, { tempId: ev.tempId, agent: ev.agent, text: "", tools: [] }]);
            break;
          case "delta":
            setLive((l) => l.map((x) => (x.tempId === ev.tempId ? { ...x, text: x.text + ev.text } : x)));
            break;
          case "tool":
            setLive((l) => l.map((x) => (x.tempId === ev.tempId ? { ...x, tools: [...x.tools, `${ev.name}: ${ev.detail}`] } : x)));
            break;
          case "end":
            setLive((l) => l.filter((x) => x.tempId !== ev.tempId));
            setState((s) => (s ? { ...s, messages: [...s.messages, ev.message as Message] } : s));
            break;
          case "error":
            if (ev.tempId) setLive((l) => l.map((x) => (x.tempId === ev.tempId ? { ...x, error: ev.error } : x)));
            else setErr(ev.error);
            break;
        }
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") handle(e);
    } finally {
      setBusy(false);
      abortRef.current = null;
      setLive((l) => l.filter((x) => x.error));
      if (roomId) loadRoom(roomId);
    }
  }

  async function toggleMember(agent: Agent, inRoom: boolean) {
    if (!roomId) return;
    try {
      await api("/api/rooms/members", { method: "POST", body: { roomId, agentId: agent.id, action: inRoom ? "remove" : "add" } });
      loadRoom(roomId);
    } catch (e) {
      handle(e);
    }
  }

  async function runDream() {
    if (!roomId) return;
    try {
      const r = await api<{ added: string[]; note?: string }>("/api/dream", { method: "POST", body: { roomId } });
      setPanel("memory");
      setErr(r.note ?? (r.added.length ? "" : "Dream found nothing new worth remembering."));
      loadRoom(roomId);
    } catch (e) {
      handle(e);
    }
  }

  async function addMemory() {
    const content = prompt("Fact for every agent in this room to remember:");
    if (!content || !roomId) return;
    try {
      await api("/api/memory", { method: "POST", body: { roomId, content } });
      loadRoom(roomId);
    } catch (e) {
      handle(e);
    }
  }

  async function forget(id: string) {
    try {
      await api(`/api/memory?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (roomId) loadRoom(roomId);
    } catch (e) {
      handle(e);
    }
  }

  const memberIds = useMemo(() => new Set(state?.agents.map((a) => a.id)), [state?.agents]);
  const agentById = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);
  const totalSpend = Object.values(state?.spend ?? {}).reduce((a, b) => a + b, 0);

  // @mention autocomplete: suggest handles while typing "@pa..."
  const mentionQuery = /@([a-z0-9_-]*)$/i.exec(draft)?.[1];
  const suggestions =
    mentionQuery !== undefined
      ? [...(state?.agents ?? []).map((a) => a.handle), "all"].filter((h) => h.startsWith(mentionQuery.toLowerCase())).slice(0, 5)
      : [];

  return (
    <div className="flex h-dvh bg-neutral-950 text-neutral-100">
      {/* Sidebar */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-neutral-800 bg-neutral-900/60">
        <div className="flex items-center gap-2 px-4 py-4">
          <div className="grid size-7 place-items-center rounded-full bg-[#F2440F] text-sm font-bold">M</div>
          <span className="font-semibold tracking-tight">Murmuration</span>
        </div>
        <button onClick={newRoom} className="mx-3 mb-3 rounded-lg bg-neutral-100 px-3 py-2 text-sm font-medium text-neutral-900 hover:bg-white">
          + New room
        </button>
        <div className="px-4 pb-1 text-[11px] font-medium uppercase tracking-wider text-neutral-500">Rooms</div>
        <nav className="flex-1 overflow-y-auto px-2">
          {rooms.map((r) => (
            <button
              key={r.id}
              onClick={() => openRoom(r.id)}
              className={`block w-full truncate rounded-md px-3 py-2 text-left text-sm ${r.id === roomId ? "bg-neutral-800 text-white" : "text-neutral-400 hover:bg-neutral-800/60"}`}
            >
              {r.title}
            </button>
          ))}
          {rooms.length === 0 && <p className="px-3 py-2 text-sm text-neutral-500">No rooms yet.</p>}
        </nav>
        <div className="border-t border-neutral-800 p-2">
          <div className="flex items-center justify-between px-2 pb-1">
            <span className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">Agents</span>
            <button onClick={() => setEditing({ color: "#8B5CF6", model: "default" })} className="text-xs text-neutral-400 hover:text-white">
              + new
            </button>
          </div>
          <div className="max-h-56 overflow-y-auto">
            {agents.map((a) => (
              <button key={a.id} onClick={() => setEditing(a)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-neutral-800/60">
                <span className="size-2.5 shrink-0 rounded-full" style={{ background: a.color }} />
                <span className="truncate text-sm">{a.name}</span>
                <span className="ml-auto truncate text-[11px] text-neutral-500">{a.model === "default" ? "default" : a.model.split(":")[0]}</span>
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Room */}
      <main className="flex min-w-0 flex-1 flex-col">
        {state ? (
          <>
            <header className="flex flex-wrap items-center gap-2 border-b border-neutral-800 px-5 py-3">
              <h1 className="mr-2 truncate font-semibold">{state.room.title}</h1>
              {agents.map((a) => {
                const inRoom = memberIds.has(a.id);
                return (
                  <button
                    key={a.id}
                    onClick={() => toggleMember(a, inRoom)}
                    title={inRoom ? "Remove from room" : "Add to room"}
                    className={`flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs ${inRoom ? "border-neutral-600 text-neutral-200" : "border-dashed border-neutral-700 text-neutral-500"}`}
                  >
                    <span className="size-2 rounded-full" style={{ background: inRoom ? a.color : "transparent", border: `1px solid ${a.color}` }} />@{a.handle}
                  </button>
                );
              })}
            </header>

            <div className="flex-1 overflow-y-auto px-5 py-4">
              <div className="mx-auto max-w-3xl space-y-4">
                {state.messages.length === 0 && live.length === 0 && (
                  <div className="mt-16 text-center text-neutral-500">
                    <p className="text-lg text-neutral-300">Ask the room anything.</p>
                    <p className="mt-1 text-sm">The router picks who answers. Tag <code>@handle</code> to pick yourself, or <code>@all</code> for everyone.</p>
                  </div>
                )}
                {state.messages.map((m) => (
                  <Bubble key={m.id} m={m} agent={m.authorId ? agentById.get(m.authorId) : undefined} />
                ))}
                {live.map((l) => (
                  <div key={l.tempId} className="flex gap-3">
                    <Avatar color={l.agent.color} label={l.agent.name} />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs text-neutral-400">
                        {l.agent.name} <span className="text-neutral-600">@{l.agent.handle}</span> {!l.error && <span className="animate-pulse">· typing</span>}
                      </div>
                      {l.tools.map((t, i) => (
                        <div key={i} className="mt-1 truncate font-mono text-[11px] text-amber-400/80">⚙ {t}</div>
                      ))}
                      <div className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed">{l.text}</div>
                      {l.error && <div className="mt-1 text-sm text-red-400">Error: {l.error}</div>}
                    </div>
                  </div>
                ))}
                <div ref={endRef} />
              </div>
            </div>

            <div className="border-t border-neutral-800 px-5 py-3">
              <div className="mx-auto max-w-3xl">
                {route && <div className="mb-2 truncate text-xs text-neutral-500">Router: {route}</div>}
                {err && <div className="mb-2 text-xs text-red-400">{err}</div>}
                {suggestions.length > 0 && (
                  <div className="mb-2 flex gap-1">
                    {suggestions.map((h) => (
                      <button key={h} onClick={() => setDraft(draft.replace(/@[a-z0-9_-]*$/i, `@${h} `))} className="rounded bg-neutral-800 px-2 py-0.5 text-xs hover:bg-neutral-700">
                        @{h}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex items-end gap-2 rounded-xl border border-neutral-700 bg-neutral-900 p-2 focus-within:border-neutral-500">
                  <textarea
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        send();
                      }
                    }}
                    rows={1}
                    placeholder="Message the room… (@ to tag an agent)"
                    className="max-h-48 min-h-[40px] flex-1 resize-none bg-transparent px-2 py-2 text-[15px] outline-none placeholder:text-neutral-500"
                  />
                  {busy ? (
                    <button onClick={() => abortRef.current?.abort()} className="rounded-lg bg-neutral-700 px-4 py-2 text-sm">Stop</button>
                  ) : (
                    <button onClick={send} disabled={!draft.trim()} className="rounded-lg bg-[#F2440F] px-4 py-2 text-sm font-medium disabled:opacity-40">Send</button>
                  )}
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="grid flex-1 place-items-center text-neutral-500">
            <button onClick={newRoom} className="rounded-lg border border-neutral-700 px-4 py-2 hover:bg-neutral-900">Create your first room</button>
          </div>
        )}
      </main>

      {/* Right panel */}
      {state && (
        <aside className="hidden w-80 shrink-0 flex-col border-l border-neutral-800 lg:flex">
          <div className="flex border-b border-neutral-800 text-sm">
            {(["memory", "activity", "spend"] as Panel[]).map((p) => (
              <button key={p} onClick={() => setPanel(p)} className={`flex-1 py-3 capitalize ${panel === p ? "border-b-2 border-[#F2440F] text-white" : "text-neutral-500"}`}>
                {p}
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto p-4 text-sm">
            {panel === "memory" && (
              <>
                <div className="mb-3 flex gap-2">
                  <button onClick={runDream} className="flex-1 rounded-md bg-neutral-800 px-3 py-1.5 hover:bg-neutral-700" title="Review recent chat and save durable memories">
                    ☾ Dream now
                  </button>
                  <button onClick={addMemory} className="rounded-md bg-neutral-800 px-3 py-1.5 hover:bg-neutral-700">+ Fact</button>
                </div>
                {state.memories.length === 0 && <p className="text-neutral-500">No shared memories yet. Agents save facts with their remember tool, and Dreaming consolidates the chat.</p>}
                <ul className="space-y-2">
                  {state.memories.map((m) => (
                    <li key={m.id} className="group rounded-md border border-neutral-800 p-2">
                      <div>{m.content}</div>
                      <div className="mt-1 flex text-[11px] text-neutral-500">
                        <span>{m.source}{m.roomId ? "" : " · global"}{m.agentId && agentById.get(m.agentId) ? ` · ${agentById.get(m.agentId)!.name}` : ""}</span>
                        <button onClick={() => forget(m.id)} className="ml-auto opacity-0 hover:text-red-400 group-hover:opacity-100">forget</button>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {panel === "activity" && (
              <ul className="space-y-2">
                {state.activity.length === 0 && <p className="text-neutral-500">Nothing yet.</p>}
                {state.activity.map((a) => (
                  <li key={a.id} className="border-l-2 border-neutral-700 pl-2">
                    <div className="text-[11px] uppercase tracking-wide text-neutral-500">
                      {a.kind}{a.agentId && agentById.get(a.agentId) ? ` · ${agentById.get(a.agentId)!.name}` : ""} · {new Date(a.createdAt).toLocaleTimeString()}
                    </div>
                    <div className={a.kind === "error" ? "text-red-400" : "text-neutral-300"}>{a.detail}</div>
                    {a.costUsd > 0 && <div className="text-[11px] text-neutral-500">{usd(a.costUsd)}</div>}
                  </li>
                ))}
              </ul>
            )}
            {panel === "spend" && (
              <div>
                <div className="mb-4 text-2xl font-semibold">{usd(totalSpend)}</div>
                <ul className="space-y-2">
                  {state.agents.map((a) => {
                    const v = state.spend[a.id] ?? 0;
                    return (
                      <li key={a.id}>
                        <div className="flex justify-between"><span>{a.name}</span><span className="text-neutral-400">{usd(v)}</span></div>
                        <div className="mt-1 h-1.5 rounded bg-neutral-800">
                          <div className="h-1.5 rounded" style={{ width: `${totalSpend ? (v / totalSpend) * 100 : 0}%`, background: a.color }} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-4 text-[11px] text-neutral-500">Uses each agent&apos;s own price, or OpenRouter&apos;s live price list for openrouter: models.</p>
              </div>
            )}
          </div>
          <div className="border-t border-neutral-800 p-3 text-xs text-neutral-500">
            Your name:{" "}
            <input
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                localStorage.setItem("rt_name", e.target.value);
              }}
              className="ml-1 w-32 rounded bg-neutral-900 px-2 py-1 text-neutral-200 outline-none"
            />
          </div>
        </aside>
      )}

      {editing && (
        <AgentEditor
          agent={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            loadLists(roomId ?? undefined);
          }}
          onError={handle}
        />
      )}
      {needPw && (
        <Modal onClose={() => setNeedPw(false)}>
          <h2 className="mb-2 font-semibold">Password required</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              localStorage.setItem("rt_pw", String(new FormData(e.currentTarget).get("pw") ?? ""));
              setNeedPw(false);
              loadLists();
            }}
          >
            <input name="pw" type="password" autoFocus className="w-full rounded-md bg-neutral-800 px-3 py-2 outline-none" />
            <button className="mt-3 w-full rounded-md bg-[#F2440F] py-2 text-sm font-medium">Unlock</button>
          </form>
        </Modal>
      )}
    </div>
  );
}

function Avatar({ color, label }: { color: string; label: string }) {
  return (
    <div className="grid size-8 shrink-0 place-items-center rounded-full text-sm font-semibold text-white" style={{ background: color }}>
      {label.slice(0, 1).toUpperCase()}
    </div>
  );
}

function Bubble({ m, agent }: { m: Message; agent?: Agent }) {
  if (m.authorType === "human") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%]">
          <div className="mb-1 text-right text-xs text-neutral-500">{m.authorName}</div>
          <div className="whitespace-pre-wrap rounded-2xl rounded-tr-sm bg-neutral-800 px-4 py-2.5 text-[15px] leading-relaxed">{m.content}</div>
        </div>
      </div>
    );
  }
  return (
    <div className="flex gap-3">
      <Avatar color={agent?.color ?? "#666"} label={m.authorName} />
      <div className="min-w-0 flex-1">
        <div className="text-xs text-neutral-400">
          {m.authorName} {agent && <span className="text-neutral-600">@{agent.handle}</span>}
          {m.costUsd > 0 && <span className="ml-2 text-neutral-600">{usd(m.costUsd)}</span>}
        </div>
        <div className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed">{m.content}</div>
      </div>
    </div>
  );
}

function Modal({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onMouseDown={onClose}>
      <div className="w-full max-w-md rounded-xl border border-neutral-700 bg-neutral-900 p-5" onMouseDown={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

function AgentEditor({ agent, onClose, onSaved, onError }: { agent: Partial<Agent>; onClose: () => void; onSaved: () => void; onError: (e: unknown) => void }) {
  const [f, setF] = useState({
    name: agent.name ?? "",
    handle: agent.handle ?? "",
    model: agent.model ?? "default",
    persona: agent.persona ?? "",
    color: agent.color ?? "#8B5CF6",
    priceInPerM: agent.priceInPerM ?? 0,
    priceOutPerM: agent.priceOutPerM ?? 0,
  });
  const [msg, setMsg] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setF({ ...f, [k]: k.startsWith("price") ? Number(e.target.value) : e.target.value });

  async function save() {
    try {
      if (agent.id) await api("/api/agents", { method: "PATCH", body: { id: agent.id, ...f } });
      else await api("/api/agents", { method: "POST", body: f });
      onSaved();
    } catch (e) {
      if ((e as Error).name === "AuthError") onError(e);
      else setMsg((e as Error).message);
    }
  }
  async function remove() {
    if (!agent.id || !confirm(`Delete ${agent.name}? It leaves every room.`)) return;
    try {
      await api(`/api/agents?id=${agent.id}`, { method: "DELETE" });
      onSaved();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  const input = "w-full rounded-md bg-neutral-800 px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-neutral-500";
  return (
    <Modal onClose={onClose}>
      <h2 className="mb-4 font-semibold">{agent.id ? `Edit ${agent.name}` : "New agent"}</h2>
      <div className="space-y-3">
        <div className="flex gap-2">
          <input className={input} placeholder="Name" value={f.name} onChange={set("name")} />
          <input className={input} placeholder="handle" value={f.handle} onChange={set("handle")} />
          <input type="color" value={f.color} onChange={set("color")} className="h-9 w-12 shrink-0 rounded bg-transparent" />
        </div>
        <div>
          <input className={input} placeholder="openrouter:anthropic/claude-…" value={f.model} onChange={set("model")} />
          <p className="mt-1 text-[11px] text-neutral-500">
            provider:model, e.g. <code>openrouter:…</code>, <code>openai:…</code>, <code>anthropic:…</code>, <code>google:…</code>, <code>compat:llama3</code> (Ollama), <code>mock:demo</code>, or <code>default</code>.
          </p>
        </div>
        <textarea className={`${input} h-32`} placeholder="Persona: who is this agent, how should it behave?" value={f.persona} onChange={set("persona")} />
        <div className="flex gap-2 text-xs text-neutral-400">
          <label className="flex-1">$ / 1M in<input type="number" step="0.01" className={input} value={f.priceInPerM} onChange={set("priceInPerM")} /></label>
          <label className="flex-1">$ / 1M out<input type="number" step="0.01" className={input} value={f.priceOutPerM} onChange={set("priceOutPerM")} /></label>
        </div>
        {msg && <p className="text-sm text-red-400">{msg}</p>}
        <div className="flex gap-2 pt-1">
          {agent.id && <button onClick={remove} className="rounded-md px-3 py-2 text-sm text-red-400 hover:bg-neutral-800">Delete</button>}
          <button onClick={onClose} className="ml-auto rounded-md px-3 py-2 text-sm hover:bg-neutral-800">Cancel</button>
          <button onClick={save} className="rounded-md bg-[#F2440F] px-4 py-2 text-sm font-medium">Save</button>
        </div>
      </div>
    </Modal>
  );
}
