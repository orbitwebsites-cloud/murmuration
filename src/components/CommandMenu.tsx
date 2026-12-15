"use client";

import { useEffect, useState } from "react";
import { FolderPlus, Loader2, MessageSquare, PanelLeft, PanelRight, Plug, Server, SquarePen, TextSearch, Users } from "lucide-react";
import { api, type Agent, type Room, type SearchHit } from "@/lib/client";
import {
  CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut,
} from "@/components/ui/command";
import { Command } from "@/components/ui/command";
import { AgentAvatar } from "./brand";

/** Ctrl+K: jump to any chat, start one, or ask a specific agent. */
export function CommandMenu(props: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  rooms: Room[];
  agents: Agent[];
  hasRoom: boolean;
  onNew: () => void;
  onOpenRoom: (id: string) => void;
  onOpenMessage: (roomId: string, messageId: string) => void;
  onAsk: (handle: string) => void;
  onAgents: () => void;
  onProviders: () => void;
  onEnvironments: () => void;
  onNewProject: () => void;
  onToggleSidebar: () => void;
  onToggleInsights: () => void;
}) {
  const run = (fn: () => void) => () => { props.onOpenChange(false); fn(); };
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);

  // Message search runs on the server, 250 ms after typing stops.
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { const t = setTimeout(() => setHits([]), 0); return () => clearTimeout(t); }
    let live = true;
    const t = setTimeout(async () => {
      setSearching(true);
      try { const r = await api<SearchHit[]>(`/api/search?q=${encodeURIComponent(term)}`); if (live) setHits(r); }
      catch { if (live) setHits([]); }
      finally { if (live) setSearching(false); }
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [q]);

  useEffect(() => { if (!props.open) { const t = setTimeout(() => setQ(""), 150); return () => clearTimeout(t); } }, [props.open]);

  return (
    <CommandDialog open={props.open} onOpenChange={props.onOpenChange} title="Search" description="Search chats and actions">
      <Command>
        <CommandInput autoFocus value={q} onValueChange={setQ} placeholder="Search messages, chats and actions" />
        <CommandList>
          <CommandEmpty>{searching ? "Searching messages…" : "Nothing matches."}</CommandEmpty>
          {hits.length > 0 && (
            <>
              <CommandGroup heading={<span className="flex items-center gap-2">Messages {searching && <Loader2 className="size-3 animate-spin" />}</span>}>
                {hits.map((h) => (
                  // The typed text is part of the value so cmdk's own filter never hides a server match.
                  <CommandItem key={h.id} value={`${q} message ${h.id}`} onSelect={run(() => props.onOpenMessage(h.roomId, h.id))}>
                    <TextSearch />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate">{h.snippet}</span>
                      <span className="truncate text-xs text-faint">{h.authorName} in {h.roomTitle}</span>
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
              <CommandSeparator />
            </>
          )}
          <CommandGroup heading="Actions">
            <CommandItem onSelect={run(props.onNew)}><SquarePen /> New chat <CommandShortcut>Ctrl Shift O</CommandShortcut></CommandItem>
            <CommandItem onSelect={run(props.onAgents)}><Users /> Manage agents</CommandItem>
            <CommandItem onSelect={run(props.onNewProject)}><FolderPlus /> New project or import files</CommandItem>
            <CommandItem onSelect={run(props.onProviders)}><Plug /> Providers and API keys</CommandItem>
            <CommandItem onSelect={run(props.onEnvironments)}><Server /> Environments: machines and model servers</CommandItem>
            <CommandItem onSelect={run(props.onToggleSidebar)}><PanelLeft /> Toggle sidebar <CommandShortcut>Ctrl B</CommandShortcut></CommandItem>
            {props.hasRoom && <CommandItem onSelect={run(props.onToggleInsights)}><PanelRight /> Toggle memory panel</CommandItem>}
          </CommandGroup>
          {props.agents.length > 0 && (
            <>
              <CommandSeparator />
              <CommandGroup heading="Ask one agent">
                {props.agents.map((a) => (
                  <CommandItem key={a.id} value={`ask ${a.name} ${a.handle}`} onSelect={run(() => props.onAsk(a.handle))}>
                    <AgentAvatar name={a.name} color={a.color} size={18} /> Ask {a.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          )}
          {props.rooms.length > 0 && (
            <>
              <CommandSeparator />
              <CommandGroup heading="Chats">
                {props.rooms.map((r) => (
                  <CommandItem key={r.id} value={`${r.title} ${r.id}`} onSelect={run(() => props.onOpenRoom(r.id))}>
                    <MessageSquare /> <span className="truncate">{r.title}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          )}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
