"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "motion/react";
import { PanelLeftOpen, SquarePen, PanelRight, Lock, Folder, Server } from "lucide-react";
import { toast } from "sonner";
import { api, sendMessage, decideAction, AuthError, type Agent, type Room, type Message, type RoomState, type ProjectSummary, type ProvidersState, type EnvironmentInfo, type Action, type Attachment } from "@/lib/client";
import { parseAttachments } from "@/lib/attachments";
import { Sidebar, SidebarRail, type SidebarProps } from "@/components/Sidebar";
import { ProjectDialog } from "@/components/ProjectDialog";
import { ProvidersDialog } from "@/components/ProvidersDialog";
import { EnvironmentsDialog } from "@/components/EnvironmentsDialog";
import { Composer, type ComposerHandle, type Target } from "@/components/Composer";
import { InsightsPanel } from "@/components/InsightsPanel";
import { FlockDialog } from "@/components/FlockDialog";
import { CommandMenu } from "@/components/CommandMenu";
import { HumanMessage, AgentMessage, LiveMessage, RouteLine, Welcome, TranscriptSkeleton, ActionCard, type Live } from "@/components/Messages";
import { AgentAvatar } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";

function useMedia(query: string) {
  return useSyncExternalStore(
    (cb) => { const m = window.matchMedia(query); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); },
    () => window.matchMedia(query).matches,
    () => true,
  );
}

const SIDEBAR = { min: 200, max: 400, initial: 240, rail: 56, snap: 150 };

function useStoredState<T>(key: string, initial: T) {
  const [v, setV] = useState<T>(initial);
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const raw = localStorage.getItem(key);
        if (raw !== null) setV(JSON.parse(raw) as T);
      } catch {}
    }, 0);
    return () => clearTimeout(t);
  }, [key]);
  const set = useCallback((next: T | ((p: T) => T)) => {
    setV((p) => {
      const val = typeof next === "function" ? (next as (p: T) => T)(p) : next;
      try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
      return val;
    });
  }, [key]);
  return [v, set] as const;
}

function IconTip({ label, kbd, onClick, children, active }: { label: string; kbd?: string; onClick: () => void; children: React.ReactNode; active?: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon" aria-label={label} aria-pressed={active} onClick={onClick} className={cn("size-11 text-muted-foreground md:size-8", active && "bg-secondary text-foreground")} />}>
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}{kbd && <Kbd>{kbd}</Kbd>}</TooltipContent>
    </Tooltip>
  );
}

export default function Home() {
  const desktop = useMedia("(min-width: 768px)");
  const wide = useMedia("(min-width: 1024px)");

  const [rooms, setRooms] = useState<Room[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [listsLoading, setListsLoading] = useState(true);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [state, setState] = useState<RoomState | null>(null);
  const [roomLoading, setRoomLoading] = useState(false);
  const [live, setLive] = useState<Live[]>([]);
  const [route, setRoute] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [target, setTarget] = useState<Target>("auto");
  const [rail, setRail] = useStoredState("mm_rail", false);
  const [sidebarWidth, setSidebarWidth] = useStoredState("mm_sidebar_w", SIDEBAR.initial);
  const [resizing, setResizing] = useState(false);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [providers, setProviders] = useState<ProvidersState | null>(null);
  const [providersOpen, setProvidersOpen] = useState(false);
  const [projectDialog, setProjectDialog] = useState<{ open: boolean; project: ProjectSummary | null }>({ open: false, project: null });
  const [pendingProject, setPendingProject] = useState<string | null>(null);
  const [envs, setEnvs] = useState<EnvironmentInfo[] | null>(null);
  const [envOpen, setEnvOpen] = useState(false);
  const [focusMsg, setFocusMsg] = useState<string | null>(null);
  const [mobileNav, setMobileNav] = useState(false);
  const [insights, setInsights] = useState(false);
  const [flock, setFlock] = useState(false);
  const [cmdk, setCmdk] = useState(false);
  const [toDelete, setToDelete] = useState<Room | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [needPw, setNeedPw] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const composer = useRef<ComposerHandle>(null);

  const fail = useCallback((e: unknown) => {
    if (e instanceof AuthError) setNeedPw(true);
    else toast.error((e as Error).message || "Something went wrong");
  }, []);

  const loadRoom = useCallback(async (id: string) => {
    try {
      setState(await api<RoomState>(`/api/rooms/state?roomId=${encodeURIComponent(id)}`));
    } catch (e) {
      fail(e);
    } finally {
      setRoomLoading(false);
    }
  }, [fail]);

  const loadLists = useCallback(async () => {
    try {
      const [r, a, p, pv, ev] = await Promise.all([
        api<Room[]>("/api/rooms"),
        api<Agent[]>("/api/agents"),
        api<ProjectSummary[]>("/api/projects"),
        api<ProvidersState>("/api/providers"),
        api<EnvironmentInfo[]>("/api/environments"),
      ]);
      setRooms(r);
      setAgents(a);
      setProjects(p);
      setProviders(pv);
      setEnvs(ev);
    } catch (e) {
      fail(e);
    } finally {
      setListsLoading(false);
    }
  }, [fail]);

  const loadProjects = useCallback(async () => {
    try { setProjects(await api<ProjectSummary[]>("/api/projects")); } catch (e) { fail(e); }
  }, [fail]);

  const loadEnvironments = useCallback(async () => {
    try {
      const [ev, pv] = await Promise.all([api<EnvironmentInfo[]>("/api/environments"), api<ProvidersState>("/api/providers")]);
      setEnvs(ev);
      setProviders(pv);
    } catch (e) { fail(e); }
  }, [fail]);

  const loadProviders = useCallback(async () => {
    try { setProviders(await api<ProvidersState>("/api/providers")); } catch (e) { fail(e); }
  }, [fail]);

  const openRoom = useCallback((id: string | null, projectId: string | null = null) => {
    abortRef.current?.abort();
    setRoomId(id);
    setPendingProject(id ? null : projectId);
    setLive([]);
    setRoute(null);
    setState(null);
    setMobileNav(false);
    if (id) { setRoomLoading(true); loadRoom(id); }
    setTimeout(() => composer.current?.focus(), 0);
  }, [loadRoom]);

  useEffect(() => {
    const t = setTimeout(loadLists, 0);
    return () => clearTimeout(t);
  }, [loadLists]);

  useEffect(() => {
    if (focusMsg) return; // a search result is being shown; don't jump to the bottom
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [state?.messages.length, live, focusMsg]);

  // Opened from search: scroll to the message once it's on screen, then fade the highlight.
  useEffect(() => {
    if (!focusMsg || roomLoading) return;
    const el = document.getElementById(`msg-${focusMsg}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    const t = setTimeout(() => setFocusMsg(null), 2500);
    return () => clearTimeout(t);
  }, [focusMsg, roomLoading, state]);

  const toggleSidebar = useCallback(() => (desktop ? setRail((r) => !r) : setMobileNav((s) => !s)), [desktop, setRail]);

  /** Drag the sidebar edge to resize; dragging past the snap point collapses it to the rail. */
  const startResize = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    setResizing(true);
    const startWidth = sidebarWidth;
    const move = (ev: PointerEvent) => {
      const w = ev.clientX;
      if (w < SIDEBAR.snap) {
        // Collapsing keeps the width it had, so expanding again restores it.
        setRail(true);
        setSidebarWidth(startWidth);
      } else {
        setRail(false);
        setSidebarWidth(Math.min(SIDEBAR.max, Math.max(SIDEBAR.min, Math.round(w))));
      }
    };
    const up = () => {
      setResizing(false);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }, [setRail, setSidebarWidth, sidebarWidth]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === "k") { e.preventDefault(); setCmdk((o) => !o); }
      else if (mod && e.shiftKey && k === "o") { e.preventDefault(); openRoom(null); }
      else if (mod && !e.shiftKey && k === "b") { e.preventDefault(); toggleSidebar(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openRoom, toggleSidebar]);

  const agentById = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);
  const members = useMemo(() => state?.agents ?? (roomId ? [] : agents), [state?.agents, roomId, agents]);
  const memberIds = useMemo(() => new Set(members.map((a) => a.id)), [members]);
  const machines = useMemo(() => (envs ?? []).filter((e) => e.kind === "machine"), [envs]);

  /** Messages and machine actions in time order. Action results live on their card, not as messages. */
  const transcript = useMemo(() => {
    if (!state) return [];
    const items: ({ type: "message"; at: number; message: Message } | { type: "action"; at: number; action: Action })[] = [
      ...state.messages.filter((m) => !m.authorId?.startsWith("action:")).map((m) => ({ type: "message" as const, at: new Date(m.createdAt).getTime(), message: m })),
      ...state.actions.map((a) => ({ type: "action" as const, at: new Date(a.createdAt).getTime(), action: a })),
    ];
    return items.sort((x, y) => x.at - y.at);
  }, [state]);

  /** Applies a stream of room events (a reply round, or an approved action and the agent's follow-up). */
  async function consume(events: AsyncGenerator<Record<string, unknown> & { type: string }>) {
    for await (const raw of events) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ev = raw as any;
      switch (ev.type) {
        case "message":
          setState((s) => (s ? { ...s, messages: [...s.messages, ev.message as Message] } : s));
          break;
        case "route":
          setRoute((ev.speakers as string[]).map((h) => agents.find((a) => a.handle === h)?.name ?? h));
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
        case "action": {
          const a = ev.action as Action;
          setState((s) => (s ? { ...s, actions: s.actions.some((x) => x.id === a.id) ? s.actions.map((x) => (x.id === a.id ? a : x)) : [...s.actions, a] } : s));
          break;
        }
        case "end":
          setLive((l) => l.filter((x) => x.tempId !== ev.tempId));
          setState((s) => (s ? { ...s, messages: [...s.messages, ev.message as Message] } : s));
          break;
        case "error":
          if (ev.tempId) setLive((l) => l.map((x) => (x.tempId === ev.tempId ? { ...x, error: ev.error } : x)));
          else toast.error(ev.error);
          break;
      }
    }
  }

  async function decide(actionId: string, decision: "approve" | "deny") {
    if (busy || !roomId) return;
    setBusy(true);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      await consume(decideAction(actionId, decision, ac.signal));
    } catch (e) {
      if ((e as Error).name !== "AbortError") fail(e);
    } finally {
      setBusy(false);
      abortRef.current = null;
      setLive((l) => l.filter((x) => x.error));
      loadRoom(roomId);
    }
  }

  async function setRoomMachine(environmentId: string | null) {
    if (!state) return;
    try {
      const room = await api<Room>("/api/rooms", { method: "PATCH", body: { id: state.room.id, environmentId } });
      setState((s) => (s ? { ...s, room } : s));
      setRooms((list) => list.map((r) => (r.id === room.id ? room : r)));
      toast.success(environmentId ? `Agents in this chat now work on ${envs?.find((e) => e.id === environmentId)?.name}` : "Machine detached from this chat");
    } catch (e) { fail(e); }
  }

  async function send(text: string, tgt: Target, attachments: Attachment[] = [], replaceFrom?: string) {
    if (busy) return;
    setRoute(null);
    if (!replaceFrom) setDraft("");
    setBusy(true);
    let id = roomId;
    // A target picked in the composer becomes a mention, unless the user already tagged someone.
    const content = text && tgt !== "auto" && !/@[a-z0-9_-]+/i.test(text) ? `@${tgt} ${text}` : text;
    if (replaceFrom) {
      // Drop the edited message and everything after it right away; the server does the same.
      setState((s) => {
        if (!s) return s;
        const at = s.messages.find((m) => m.id === replaceFrom)?.createdAt;
        if (!at) return s;
        const t = new Date(at).getTime();
        return {
          ...s,
          messages: s.messages.filter((m) => new Date(m.createdAt).getTime() < t),
          actions: s.actions.filter((a) => new Date(a.createdAt).getTime() < t),
        };
      });
    }
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      if (!id) {
        const title = text.replace(/\s+/g, " ").slice(0, 48) + (text.length > 48 ? "…" : "");
        const room = await api<Room>("/api/rooms", { method: "POST", body: { title, projectId: pendingProject } });
        setPendingProject(null);
        id = room.id;
        setRooms((r) => [room, ...r]);
        setRoomId(room.id);
        setState({ room, messages: [], agents, memories: [], activity: [], spend: {}, actions: [] });
      }
      await consume(sendMessage({ roomId: id, content, authorName: "You", attachments, replaceFrom }, ac.signal));
    } catch (e) {
      if ((e as Error).name !== "AbortError") fail(e);
    } finally {
      setBusy(false);
      abortRef.current = null;
      setLive((l) => l.filter((x) => x.error));
      if (id) loadRoom(id);
    }
  }

  async function confirmDelete() {
    const r = toDelete;
    if (!r) return;
    setDeleteOpen(false);
    try {
      await api(`/api/rooms?id=${encodeURIComponent(r.id)}`, { method: "DELETE" });
      setRooms((list) => list.filter((x) => x.id !== r.id));
      if (r.id === roomId) openRoom(null);
      toast.success("Chat deleted");
    } catch (e) {
      fail(e);
    }
  }

  async function toggleMember(agent: Agent, inRoom: boolean) {
    if (!roomId) return;
    try {
      await api("/api/rooms/members", { method: "POST", body: { roomId, agentId: agent.id, action: inRoom ? "remove" : "add" } });
      await loadRoom(roomId);
    } catch (e) {
      fail(e);
    }
  }

  const sidebarProps: SidebarProps = {
    rooms,
    projects,
    agents,
    connectedProviders: providers?.providers.filter((p) => p.source === "app" || p.source === "env").length ?? 0,
    activeId: roomId,
    loading: listsLoading,
    onNew: (projectId) => openRoom(null, projectId ?? null),
    onOpen: (id) => openRoom(id),
    onDelete: (r) => { setToDelete(r); setDeleteOpen(true); },
    onAgents: () => { setMobileNav(false); setFlock(true); },
    onSearch: () => { setMobileNav(false); setCmdk(true); },
    onProviders: () => { setMobileNav(false); setProvidersOpen(true); },
    onEnvironments: () => { setMobileNav(false); setEnvOpen(true); },
    machineCount: machines.length,
    onNewProject: () => { setMobileNav(false); setProjectDialog({ open: true, project: null }); },
    onEditProject: (p) => { setMobileNav(false); setProjectDialog({ open: true, project: p }); },
  };
  const currentProjectId = state?.room.projectId ?? pendingProject;
  const currentProject = projects.find((p) => p.id === currentProjectId) ?? null;

  const insightsPanel = state && (
    <InsightsPanel
      state={state}
      agentById={agentById}
      onClose={() => setInsights(false)}
      onDream={async () => {
        try {
          const r = await api<{ added: string[]; note?: string }>("/api/dream", { method: "POST", body: { roomId: state.room.id } });
          if (r.note) toast(r.note);
          else toast.success(r.added.length ? `Saved ${r.added.length} new ${r.added.length === 1 ? "memory" : "memories"}` : "Nothing new to remember");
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
          await loadRoom(state.room.id);
        } catch (e) {
          fail(e);
        }
      }}
    />
  );

  const empty = !roomLoading && (!state || (state.messages.length === 0 && live.length === 0));
  const showSidebar = desktop;
  const width = rail ? SIDEBAR.rail : sidebarWidth;

  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      {/* Desktop sidebar: full width or a 56px icon rail. Width animates on toggle, follows the pointer while resizing. */}
      {showSidebar && (
        <motion.div
          initial={false}
          animate={{ width }}
          transition={resizing ? { duration: 0 } : { duration: 0.2, ease: "easeOut" }}
          className="relative h-full shrink-0 overflow-hidden"
        >
          {rail ? <SidebarRail {...sidebarProps} onToggleRail={() => setRail(false)} /> : (
            <div className="h-full" style={{ width: sidebarWidth }}>
              <Sidebar {...sidebarProps} onToggleRail={() => setRail(true)} />
            </div>
          )}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            aria-valuemin={SIDEBAR.min}
            aria-valuemax={SIDEBAR.max}
            aria-valuenow={rail ? SIDEBAR.rail : sidebarWidth}
            tabIndex={0}
            onPointerDown={startResize}
            onDoubleClick={() => { setRail(false); setSidebarWidth(SIDEBAR.initial); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") { e.preventDefault(); if (!rail && sidebarWidth - 16 < SIDEBAR.min) setRail(true); else setSidebarWidth((w) => Math.max(SIDEBAR.min, w - 16)); }
              if (e.key === "ArrowRight") { e.preventDefault(); if (rail) setRail(false); else setSidebarWidth((w) => Math.min(SIDEBAR.max, w + 16)); }
            }}
            className="group/resize absolute inset-y-0 right-0 z-10 flex w-2.5 cursor-col-resize justify-end focus-visible:outline-none"
          >
            {/* 10px grab area, 2px visible line. */}
            <span className={cn("h-full w-0.5 transition-colors group-hover/resize:bg-ring/50 group-focus-visible/resize:bg-ring", resizing && "bg-ring")} />
          </div>
        </motion.div>
      )}

      {/* Mobile sidebar */}
      <Sheet open={!desktop && mobileNav} onOpenChange={setMobileNav}>
        <SheetContent side="left" className="w-[264px] gap-0 border-sidebar-border bg-sidebar p-0" showCloseButton={false}>
          <SheetTitle className="sr-only">Chats</SheetTitle>
          <SheetDescription className="sr-only">Your chats and agents</SheetDescription>
          <Sidebar {...sidebarProps} />
        </SheetContent>
      </Sheet>

      <div className={cn("relative flex min-w-0 flex-1 overflow-hidden bg-panel", showSidebar && "mt-2 rounded-tl-xl border-t border-l", resizing && "select-none")}>
        <main className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-14 shrink-0 items-center gap-1 px-3">
            {!showSidebar && (
              <>
                <IconTip label="Show sidebar" kbd="Ctrl B" onClick={toggleSidebar}><PanelLeftOpen /></IconTip>
                <IconTip label="New chat" kbd="Ctrl Shift O" onClick={() => openRoom(null)}><SquarePen /></IconTip>
              </>
            )}
            {currentProject && (
              <button
                onClick={() => setProjectDialog({ open: true, project: currentProject })}
                className="ml-1 flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                aria-label={`Project ${currentProject.name}. Open settings and files`}
              >
                <Folder className="size-3.5" /> {currentProject.name}
              </button>
            )}
            {currentProject && state && <span className="text-faint" aria-hidden>/</span>}
            {state && <h2 className={cn("truncate text-sm text-muted-foreground", !currentProject && "ml-2")}>{state.room.title}</h2>}
            <div className="ml-auto flex items-center gap-1">
              {state && machines.length > 0 && (
                <label className="flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted-foreground transition-colors focus-within:ring-2 focus-within:ring-ring/50 hover:bg-secondary hover:text-foreground">
                  <Server className="size-3.5 shrink-0" />
                  <span className="sr-only">Machine for this chat</span>
                  <select
                    value={state.room.environmentId ?? ""}
                    onChange={(e) => setRoomMachine(e.target.value || null)}
                    className="max-w-32 cursor-pointer appearance-none truncate bg-transparent outline-none sm:max-w-44 [&>option]:bg-popover"
                  >
                    <option value="">No machine</option>
                    {machines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </label>
              )}
              <button onClick={() => setFlock(true)} className="flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-secondary" aria-label={`${members.length} agents in this chat. Manage agents`}>
                <span className="flex -space-x-1.5">
                  {members.slice(0, 4).map((a) => <AgentAvatar key={a.id} name={a.name} color={a.color} size={22} className="ring-2 ring-panel" />)}
                </span>
                <span className="hidden text-xs text-muted-foreground sm:inline">{members.length} in chat</span>
              </button>
              {state && <IconTip label="Memory, activity and spend" onClick={() => setInsights((v) => !v)} active={insights}><PanelRight /></IconTip>}
            </div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto px-4">
            {roomLoading ? (
              <TranscriptSkeleton />
            ) : empty ? (
              <Welcome agents={members} project={currentProject?.name} onPick={(p) => { setDraft(p); setTimeout(() => composer.current?.focus(), 0); }} />
            ) : (
              <div className="mx-auto max-w-3xl space-y-8 pt-6 pb-10">
                {transcript.map((item) => {
                  if (item.type === "action") {
                    const a = item.action;
                    const ag = a.agentId ? agentById.get(a.agentId) : undefined;
                    return (
                      <ActionCard
                        key={a.id}
                        action={a}
                        envName={envs?.find((e) => e.id === a.environmentId)?.name ?? "machine"}
                        agentName={ag?.name}
                        agentColor={ag?.color}
                        disabled={busy}
                        onDecide={(d) => decide(a.id, d)}
                      />
                    );
                  }
                  const m = item.message;
                  return m.authorType === "human"
                    ? (
                      <HumanMessage
                        key={m.id}
                        m={m}
                        disabled={busy}
                        highlight={focusMsg === m.id}
                        onEdit={(t) => send(t, "auto", parseAttachments(m.attachments), m.id)}
                        onRetry={() => send(m.content, "auto", parseAttachments(m.attachments), m.id)}
                      />
                    )
                    : <AgentMessage key={m.id} m={m} highlight={focusMsg === m.id} agent={m.authorId ? agentById.get(m.authorId) : undefined} />;
                })}
                {route && busy && <RouteLine names={route} />}
                {live.map((l) => <LiveMessage key={l.tempId} l={l} />)}
                <div ref={endRef} />
              </div>
            )}
          </div>

          <div className="shrink-0 px-3 sm:px-4">
            <Composer
              ref={composer}
              agents={members}
              busy={busy}
              draft={draft}
              setDraft={setDraft}
              target={target}
              setTarget={setTarget}
              onSend={send}
              onStop={() => abortRef.current?.abort()}
            />
          </div>
        </main>

        {/* Insights: docked column on wide screens, a sheet below that. */}
        <AnimatePresence initial={false}>
          {wide && insights && state && (
            <motion.aside
              key="insights"
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 320, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
              className="h-full shrink-0 overflow-hidden border-l"
              aria-label="Chat insights"
            >
              <div className="h-full w-[320px]">{insightsPanel}</div>
            </motion.aside>
          )}
        </AnimatePresence>
      </div>

      <Sheet open={!wide && insights && !!state} onOpenChange={setInsights}>
        <SheetContent side="right" className="w-[320px] p-0" showCloseButton={false}>
          <SheetTitle className="sr-only">Chat insights</SheetTitle>
          <SheetDescription className="sr-only">Memory, activity and spend</SheetDescription>
          {insightsPanel}
        </SheetContent>
      </Sheet>

      <FlockDialog
        open={flock}
        onOpenChange={setFlock}
        agents={agents}
        memberIds={memberIds}
        roomId={roomId}
        onChanged={() => { loadLists(); if (roomId) loadRoom(roomId); }}
        onToggleMember={toggleMember}
        statuses={providers?.providers ?? []}
        onProviders={() => setProvidersOpen(true)}
      />

      <CommandMenu
        open={cmdk}
        onOpenChange={setCmdk}
        rooms={rooms}
        agents={members}
        hasRoom={!!state}
        onNew={() => openRoom(null)}
        onOpenRoom={openRoom}
        onOpenMessage={(rid, mid) => { setFocusMsg(mid); if (rid !== roomId) openRoom(rid); }}
        onAsk={(h) => { setTarget(h); setTimeout(() => composer.current?.focus(), 0); }}
        onAgents={() => setFlock(true)}
        onProviders={() => setProvidersOpen(true)}
        onEnvironments={() => setEnvOpen(true)}
        onNewProject={() => setProjectDialog({ open: true, project: null })}
        onToggleSidebar={toggleSidebar}
        onToggleInsights={() => setInsights((v) => !v)}
      />

      <ProvidersDialog
        open={providersOpen}
        onOpenChange={setProvidersOpen}
        state={providers}
        loading={listsLoading}
        onChanged={loadProviders}
      />

      <EnvironmentsDialog open={envOpen} onOpenChange={setEnvOpen} envs={envs} onChanged={loadEnvironments} />

      <ProjectDialog
        machines={machines}
        open={projectDialog.open}
        onOpenChange={(o) => setProjectDialog((d) => ({ ...d, open: o }))}
        project={projectDialog.project}
        onSaved={(p, opts) => {
          loadProjects();
          if (p === null) loadLists();
          if (opts?.created && p) openRoom(null, p.id);
        }}
      />

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this chat?</DialogTitle>
            <DialogDescription>
              “{toDelete?.title}” and its messages and chat-only memories will be removed. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteOpen(false)}>Keep it</Button>
            <Button variant="destructive" onClick={confirmDelete}>Delete chat</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={needPw} onOpenChange={setNeedPw}>
        <DialogContent className="sm:max-w-sm">
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              localStorage.setItem("rt_pw", String(new FormData(e.currentTarget).get("pw") ?? ""));
              setNeedPw(false);
              loadLists();
            }}
          >
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2"><Lock className="size-4" /> Password required</DialogTitle>
              <DialogDescription>This Murmuration is private. Enter the password its owner set.</DialogDescription>
            </DialogHeader>
            <Input name="pw" type="password" autoFocus aria-label="Password" />
            <Button type="submit">Unlock</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
