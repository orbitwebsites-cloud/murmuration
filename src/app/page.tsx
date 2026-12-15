"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PanelLeftOpen, SquarePen, PanelRight, Users, Lock } from "lucide-react";
import { api, sendMessage, AuthError, type Agent, type Room, type Message, type RoomState } from "@/lib/client";
import { Sidebar } from "@/components/Sidebar";
import { Composer, type Target } from "@/components/Composer";
import { InsightsPanel } from "@/components/InsightsPanel";
import { FlockDialog } from "@/components/FlockDialog";
import { HumanMessage, AgentMessage, LiveMessage, RouteLine, Welcome, type Live } from "@/components/Messages";
import { IconButton, Dialog, AgentAvatar, inputCls } from "@/components/ui";

export default function Home() {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [state, setState] = useState<RoomState | null>(null);
  const [live, setLive] = useState<Live[]>([]);
  const [route, setRoute] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [err, setErr] = useState("");
  const [name, setName] = useState("You");
  const [theme, setTheme] = useState("dusk");
  const [sidebar, setSidebar] = useState(true);
  const [insights, setInsights] = useState(false);
  const [flock, setFlock] = useState(false);
  const [needPw, setNeedPw] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const fail = useCallback((e: unknown) => {
    if (e instanceof AuthError) setNeedPw(true);
    else setErr((e as Error).message);
  }, []);

  const loadRoom = useCallback(async (id: string) => {
    try {
      setState(await api<RoomState>(`/api/rooms/state?roomId=${encodeURIComponent(id)}`));
    } catch (e) {
      fail(e);
    }
  }, [fail]);

  const loadLists = useCallback(async () => {
    try {
      const [r, a] = await Promise.all([api<Room[]>("/api/rooms"), api<Agent[]>("/api/agents")]);
      setRooms(r);
      setAgents(a);
    } catch (e) {
      fail(e);
    }
  }, [fail]);

  const openRoom = useCallback((id: string | null) => {
    abortRef.current?.abort();
    setRoomId(id);
    setLive([]);
    setRoute("");
    setErr("");
    setState(null);
    if (id) loadRoom(id);
    if (window.innerWidth < 768) setSidebar(false);
  }, [loadRoom]);

  useEffect(() => {
    const t = setTimeout(() => {
      setName(localStorage.getItem("m_name") || "You");
      setTheme(document.documentElement.dataset.theme || "dusk");
      if (window.innerWidth < 768) setSidebar(false);
      loadLists();
    }, 0);
    return () => clearTimeout(t);
  }, [loadLists]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [state?.messages.length, live]);

  // Keyboard: Ctrl/Cmd+Shift+O new chat, Ctrl/Cmd+B sidebar.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.shiftKey && e.key.toLowerCase() === "o") { e.preventDefault(); openRoom(null); }
      if (mod && !e.shiftKey && e.key.toLowerCase() === "b") { e.preventDefault(); setSidebar((s) => !s); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openRoom]);

  function toggleTheme() {
    const next = theme === "dusk" ? "dawn" : "dusk";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    localStorage.setItem("m_theme", next);
  }

  async function send(text: string, target: Target) {
    if (busy) return;
    setErr("");
    setRoute("");
    setDraft("");
    setBusy(true);
    let id = roomId;
    // Explicit target from the picker → prefix a mention, unless the user already tagged someone.
    const content = target !== "auto" && !/@[a-z0-9_-]+/i.test(text) ? `@${target} ${text}` : text;
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      if (!id) {
        const title = text.replace(/\s+/g, " ").slice(0, 48) + (text.length > 48 ? "…" : "");
        const room = await api<Room>("/api/rooms", { method: "POST", body: { title } });
        id = room.id;
        setRooms((r) => [room, ...r]);
        setRoomId(room.id);
        setState({ room, messages: [], agents, memories: [], activity: [], spend: {} });
      }
      for await (const ev of sendMessage({ roomId: id, content, authorName: name }, ac.signal)) {
        switch (ev.type) {
          case "message":
            setState((s) => (s ? { ...s, messages: [...s.messages, ev.message as Message] } : s));
            break;
          case "route":
            setRoute(ev.speakers.length ? `${ev.speakers.map((h: string) => agents.find((a) => a.handle === h)?.name ?? h).join(" → ")}` : "No one needed to answer");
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
      if ((e as Error).name !== "AbortError") fail(e);
    } finally {
      setBusy(false);
      abortRef.current = null;
      setLive((l) => l.filter((x) => x.error));
      if (id) loadRoom(id);
    }
  }

  async function deleteRoom(r: Room) {
    if (!confirm(`Delete “${r.title}”? Its messages and room memories are removed.`)) return;
    try {
      await api(`/api/rooms?id=${encodeURIComponent(r.id)}`, { method: "DELETE" });
      setRooms((list) => list.filter((x) => x.id !== r.id));
      if (r.id === roomId) openRoom(null);
    } catch (e) {
      fail(e);
    }
  }

  async function toggleMember(agent: Agent, inRoom: boolean) {
    if (!roomId) return;
    try {
      await api("/api/rooms/members", { method: "POST", body: { roomId, agentId: agent.id, action: inRoom ? "remove" : "add" } });
      loadRoom(roomId);
    } catch (e) {
      fail(e);
    }
  }

  const agentById = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);
  const members = useMemo(() => state?.agents ?? (roomId ? [] : agents), [state?.agents, roomId, agents]); // new chat: everyone joins
  const memberIds = useMemo(() => new Set(members.map((a) => a.id)), [members]);
  const empty = !state || (state.messages.length === 0 && live.length === 0);

  return (
    <div className="flex h-dvh overflow-hidden bg-bg text-fg">
      {/* Sidebar: overlay on mobile, docked on desktop */}
      {sidebar && (
        <>
          <div className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={() => setSidebar(false)} />
          <div className="fixed inset-y-0 left-0 z-40 bg-bg md:static md:z-auto">
            <Sidebar
              rooms={rooms}
              agents={agents}
              activeId={roomId}
              theme={theme}
              onNew={() => openRoom(null)}
              onOpen={openRoom}
              onDelete={deleteRoom}
              onCollapse={() => setSidebar(false)}
              onAgents={() => setFlock(true)}
              onTheme={toggleTheme}
            />
          </div>
        </>
      )}

      {/* Main panel, inset like a card on the night sky */}
      <div className={`relative flex min-w-0 flex-1 overflow-hidden border-line bg-panel ${sidebar ? "md:mt-2 md:rounded-tl-2xl md:border-l md:border-t" : ""}`}>
        <div className="pointer-events-none absolute inset-0 horizon" />
        <main className="relative flex min-w-0 flex-1 flex-col">
          {/* Top bar */}
          <div className="flex h-14 shrink-0 items-center gap-1 px-3">
            {!sidebar && (
              <div className="flex items-center gap-1 rounded-xl border border-line bg-surface/80 p-1 backdrop-blur">
                <IconButton label="Show sidebar (Ctrl+B)" onClick={() => setSidebar(true)}><PanelLeftOpen size={17} /></IconButton>
                <IconButton label="New chat (Ctrl+Shift+O)" onClick={() => openRoom(null)}><SquarePen size={16} /></IconButton>
              </div>
            )}
            {state && <h2 className="ml-2 truncate text-sm font-medium text-muted">{state.room.title}</h2>}
            <div className="ml-auto flex items-center gap-1">
              <button onClick={() => setFlock(true)} className="flex items-center gap-2 rounded-xl px-2 py-1.5 transition hover:bg-surface" title="Who's in this chat">
                <span className="flex -space-x-2">
                  {members.slice(0, 4).map((a) => <AgentAvatar key={a.id} name={a.name} color={a.color} size={22} />)}
                </span>
                {members.length === 0 && <Users size={16} className="text-muted" />}
                <span className="hidden text-xs text-muted sm:inline">{members.length} in chat</span>
              </button>
              {state && (
                <IconButton label="Memory, activity & spend" active={insights} onClick={() => setInsights(!insights)}><PanelRight size={17} /></IconButton>
              )}
            </div>
          </div>

          {/* Transcript */}
          <div className="flex-1 overflow-y-auto px-4">
            {empty ? (
              <Welcome agents={members} onPick={(p) => { setDraft(p); requestAnimationFrame(() => document.getElementById("composer")?.focus()); }} />
            ) : (
              <div className="mx-auto max-w-3xl space-y-7 pb-10 pt-4">
                {state!.messages.map((m) =>
                  m.authorType === "human" ? <HumanMessage key={m.id} m={m} /> : <AgentMessage key={m.id} m={m} agent={m.authorId ? agentById.get(m.authorId) : undefined} />,
                )}
                {route && busy && <RouteLine text={route} />}
                {live.map((l) => <LiveMessage key={l.tempId} l={l} />)}
                <div ref={endRef} />
              </div>
            )}
          </div>

          {/* Composer */}
          <div className="shrink-0 px-4">
            {err && (
              <div className="mx-auto mb-2 max-w-3xl rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{err}</div>
            )}
            <Composer agents={members} busy={busy} draft={draft} setDraft={setDraft} onSend={send} onStop={() => abortRef.current?.abort()} />
          </div>
        </main>

        {insights && state && (
          <div className="fixed inset-y-0 right-0 z-40 lg:static lg:z-auto">
            <InsightsPanel
              state={state}
              agentById={agentById}
              onClose={() => setInsights(false)}
              onDream={async () => {
                try {
                  const r = await api<{ added: string[]; note?: string }>("/api/dream", { method: "POST", body: { roomId: state.room.id } });
                  if (r.note) setErr(r.note);
                  await loadRoom(state.room.id);
                } catch (e) {
                  fail(e);
                }
              }}
              onAddFact={async (content) => {
                try {
                  await api("/api/memory", { method: "POST", body: { roomId: state.room.id, content } });
                  await loadRoom(state.room.id);
                } catch (e) {
                  fail(e);
                }
              }}
              onForget={async (id) => {
                try {
                  await api(`/api/memory?id=${encodeURIComponent(id)}`, { method: "DELETE" });
                  loadRoom(state.room.id);
                } catch (e) {
                  fail(e);
                }
              }}
            />
          </div>
        )}
      </div>

      {flock && (
        <FlockDialog
          agents={agents}
          memberIds={memberIds}
          roomId={roomId}
          onClose={() => setFlock(false)}
          onChanged={() => { loadLists(); if (roomId) loadRoom(roomId); }}
          onToggleMember={toggleMember}
        />
      )}

      {needPw && (
        <Dialog title="This Murmuration is private" onClose={() => setNeedPw(false)}>
          <form
            className="p-5"
            onSubmit={(e) => {
              e.preventDefault();
              localStorage.setItem("rt_pw", String(new FormData(e.currentTarget).get("pw") ?? ""));
              setNeedPw(false);
              loadLists();
            }}
          >
            <div className="mb-3 flex items-center gap-2 text-sm text-muted"><Lock size={15} /> Enter the password to continue.</div>
            <input name="pw" type="password" autoFocus className={inputCls} />
            <button className="ember mt-4 w-full rounded-lg py-2 text-sm font-semibold">Unlock</button>
          </form>
        </Dialog>
      )}
    </div>
  );
}
