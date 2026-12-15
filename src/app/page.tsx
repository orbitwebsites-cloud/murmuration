"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "motion/react";
import { PanelLeftOpen, SquarePen, PanelRight, Lock } from "lucide-react";
import { toast } from "sonner";
import { api, sendMessage, AuthError, type Agent, type Room, type Message, type RoomState } from "@/lib/client";
import { Sidebar } from "@/components/Sidebar";
import { Composer, type ComposerHandle, type Target } from "@/components/Composer";
import { InsightsPanel } from "@/components/InsightsPanel";
import { FlockDialog } from "@/components/FlockDialog";
import { CommandMenu } from "@/components/CommandMenu";
import { HumanMessage, AgentMessage, LiveMessage, RouteLine, Welcome, TranscriptSkeleton, type Live } from "@/components/Messages";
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
  const [sidebarOpen, setSidebarOpen] = useState(true);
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
      const [r, a] = await Promise.all([api<Room[]>("/api/rooms"), api<Agent[]>("/api/agents")]);
      setRooms(r);
      setAgents(a);
    } catch (e) {
      fail(e);
    } finally {
      setListsLoading(false);
    }
  }, [fail]);

  const openRoom = useCallback((id: string | null) => {
    abortRef.current?.abort();
    setRoomId(id);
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
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [state?.messages.length, live]);

  const toggleSidebar = useCallback(() => (desktop ? setSidebarOpen((s) => !s) : setMobileNav((s) => !s)), [desktop]);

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

  async function send(text: string, tgt: Target) {
    if (busy) return;
    setRoute(null);
    setDraft("");
    setBusy(true);
    let id = roomId;
    // A target picked in the composer becomes a mention, unless the user already tagged someone.
    const content = tgt !== "auto" && !/@[a-z0-9_-]+/i.test(text) ? `@${tgt} ${text}` : text;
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
      for await (const ev of sendMessage({ roomId: id, content, authorName: "You" }, ac.signal)) {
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

  const sidebar = (collapsible: boolean) => (
    <Sidebar
      rooms={rooms}
      agents={agents}
      activeId={roomId}
      loading={listsLoading}
      onNew={() => openRoom(null)}
      onOpen={openRoom}
      onDelete={(r) => { setToDelete(r); setDeleteOpen(true); }}
      onCollapse={collapsible ? () => setSidebarOpen(false) : undefined}
      onAgents={() => { setMobileNav(false); setFlock(true); }}
      onSearch={() => { setMobileNav(false); setCmdk(true); }}
    />
  );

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
  const showSidebar = desktop && sidebarOpen;

  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      {/* Desktop sidebar: width animates so the chat panel slides rather than jumps. */}
      <AnimatePresence initial={false}>
        {showSidebar && (
          <motion.div
            key="sidebar"
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 264, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="h-full shrink-0 overflow-hidden"
          >
            {sidebar(true)}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile sidebar */}
      <Sheet open={!desktop && mobileNav} onOpenChange={setMobileNav}>
        <SheetContent side="left" className="w-[264px] gap-0 border-sidebar-border bg-sidebar p-0" showCloseButton={false}>
          <SheetTitle className="sr-only">Chats</SheetTitle>
          <SheetDescription className="sr-only">Your chats and agents</SheetDescription>
          {sidebar(false)}
        </SheetContent>
      </Sheet>

      <div className={cn("relative flex min-w-0 flex-1 overflow-hidden bg-panel", showSidebar && "mt-2 rounded-tl-xl border-t border-l")}>
        <main className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-14 shrink-0 items-center gap-1 px-3">
            {!showSidebar && (
              <>
                <IconTip label="Show sidebar" kbd="Ctrl B" onClick={toggleSidebar}><PanelLeftOpen /></IconTip>
                <IconTip label="New chat" kbd="Ctrl Shift O" onClick={() => openRoom(null)}><SquarePen /></IconTip>
              </>
            )}
            {state && <h2 className="ml-2 truncate text-sm text-muted-foreground">{state.room.title}</h2>}
            <div className="ml-auto flex items-center gap-1">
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
              <Welcome agents={members} onPick={(p) => { setDraft(p); setTimeout(() => composer.current?.focus(), 0); }} />
            ) : (
              <div className="mx-auto max-w-3xl space-y-8 pt-6 pb-10">
                {state!.messages.map((m) =>
                  m.authorType === "human"
                    ? <HumanMessage key={m.id} m={m} />
                    : <AgentMessage key={m.id} m={m} agent={m.authorId ? agentById.get(m.authorId) : undefined} />,
                )}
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
      />

      <CommandMenu
        open={cmdk}
        onOpenChange={setCmdk}
        rooms={rooms}
        agents={members}
        hasRoom={!!state}
        onNew={() => openRoom(null)}
        onOpenRoom={openRoom}
        onAsk={(h) => { setTarget(h); setTimeout(() => composer.current?.focus(), 0); }}
        onAgents={() => setFlock(true)}
        onToggleSidebar={toggleSidebar}
        onToggleInsights={() => setInsights((v) => !v)}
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
