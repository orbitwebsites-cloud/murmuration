"use client";

import { FolderPlus, MessageSquare, PanelLeft, PanelRight, Plug, Server, SquarePen, Users } from "lucide-react";
import type { Agent, Room } from "@/lib/client";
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
  onAsk: (handle: string) => void;
  onAgents: () => void;
  onProviders: () => void;
  onEnvironments: () => void;
  onNewProject: () => void;
  onToggleSidebar: () => void;
  onToggleInsights: () => void;
}) {
  const run = (fn: () => void) => () => { props.onOpenChange(false); fn(); };
  return (
    <CommandDialog open={props.open} onOpenChange={props.onOpenChange} title="Search" description="Search chats and actions">
      <Command>
        <CommandInput autoFocus placeholder="Search chats, agents and actions" />
        <CommandList>
          <CommandEmpty>Nothing matches.</CommandEmpty>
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
