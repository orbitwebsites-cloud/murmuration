"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronRight, Folder, FolderOpen, FolderPlus, PanelLeftClose, PanelLeftOpen, Plug, Plus, Search, Server, Settings2, SquarePen, Trash2, Users } from "lucide-react";
import type { Agent, ProjectSummary, Room } from "@/lib/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Wordmark, AgentAvatar } from "./brand";
import { cn } from "@/lib/utils";

function groupByDate(rooms: Room[]) {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const today = startOfDay(new Date());
  const day = 86_400_000;
  const groups: [string, Room[]][] = [["Today", []], ["Yesterday", []], ["Last 7 days", []], ["Last 30 days", []], ["Older", []]];
  for (const r of rooms) {
    const t = startOfDay(new Date(r.createdAt));
    const i = t >= today ? 0 : t >= today - day ? 1 : t >= today - 7 * day ? 2 : t >= today - 30 * day ? 3 : 4;
    groups[i][1].push(r);
  }
  return groups.filter(([, list]) => list.length);
}

export type SidebarProps = {
  rooms: Room[];
  projects: ProjectSummary[];
  agents: Agent[];
  connectedProviders: number;
  activeId: string | null;
  loading: boolean;
  onNew: (projectId?: string) => void;
  onOpen: (id: string) => void;
  onDelete: (room: Room) => void;
  onAgents: () => void;
  onSearch: () => void;
  onProviders: () => void;
  onEnvironments: () => void;
  machineCount: number;
  onNewProject: () => void;
  onEditProject: (p: ProjectSummary) => void;
  /** Desktop only: switch between the full sidebar and the icon rail. */
  onToggleRail?: () => void;
};

function RailButton({ label, kbd, onClick, children }: { label: string; kbd?: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon" aria-label={label} onClick={onClick} className="size-9 text-muted-foreground hover:text-foreground" />}>
        {children}
      </TooltipTrigger>
      <TooltipContent side="right">{label}{kbd && <Kbd>{kbd}</Kbd>}</TooltipContent>
    </Tooltip>
  );
}

/** 56px icon rail: every action stays one click away while the chat gets the width. */
export function SidebarRail(props: SidebarProps) {
  return (
    <aside className="flex h-full w-14 flex-col items-center gap-1 bg-sidebar py-3 text-sidebar-foreground" aria-label="Sidebar, collapsed">
      <RailButton label="Expand sidebar" kbd="Ctrl B" onClick={props.onToggleRail!}><PanelLeftOpen /></RailButton>
      <div className="my-1 h-px w-6 bg-sidebar-border" />
      <RailButton label="New chat" kbd="Ctrl Shift O" onClick={() => props.onNew()}><SquarePen /></RailButton>
      <RailButton label="Search chats" kbd="Ctrl K" onClick={props.onSearch}><Search /></RailButton>
      <RailButton label="New project" onClick={props.onNewProject}><FolderPlus /></RailButton>
      <div className="mt-auto flex flex-col items-center gap-1">
        <RailButton label="Environments" onClick={props.onEnvironments}><Server /></RailButton>
        <RailButton label="Providers" onClick={props.onProviders}><Plug /></RailButton>
        <RailButton label="Agents" onClick={props.onAgents}><Users /></RailButton>
      </div>
    </aside>
  );
}

function ChatRow(props: { room: Room; active: boolean; nested?: boolean; onOpen: () => void; onDelete: () => void }) {
  return (
    <motion.li
      layout
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.16 }}
      className={cn(
        "group relative flex items-center rounded-md text-[13px] transition-colors",
        props.active ? "bg-sidebar-accent text-foreground" : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
      )}
    >
      <button
        onClick={props.onOpen}
        aria-current={props.active ? "page" : undefined}
        className={cn("min-w-0 flex-1 truncate rounded-md py-1.5 pr-1 text-left pointer-coarse:min-h-11", props.nested ? "pl-7" : "pl-2.5")}
      >
        {props.room.title}
      </button>
      <button
        aria-label={`Delete ${props.room.title}`}
        onClick={props.onDelete}
        className="mr-0.5 grid size-6 shrink-0 place-items-center rounded text-faint opacity-0 transition hover:bg-background hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:size-11 pointer-coarse:opacity-100"
      >
        <Trash2 className="size-3.5" />
      </button>
    </motion.li>
  );
}

export function Sidebar(props: SidebarProps) {
  const looseRooms = useMemo(() => props.rooms.filter((r) => !r.projectId || !props.projects.some((p) => p.id === r.projectId)), [props.rooms, props.projects]);
  const groups = useMemo(() => groupByDate(looseRooms), [looseRooms]);
  const activeProject = props.rooms.find((r) => r.id === props.activeId)?.projectId ?? null;
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const isOpen = (id: string) => open.has(id) || id === activeProject;
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (isOpen(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <aside className="flex h-full w-full min-w-0 flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-12 shrink-0 items-center gap-1 pr-2 pl-3">
        <Wordmark />
        {props.onToggleRail && (
          <Tooltip>
            <TooltipTrigger render={<Button variant="ghost" size="icon-sm" className="ml-auto text-muted-foreground" aria-label="Collapse sidebar" onClick={props.onToggleRail} />}>
              <PanelLeftClose />
            </TooltipTrigger>
            <TooltipContent side="right">Collapse sidebar <Kbd>Ctrl B</Kbd></TooltipContent>
          </Tooltip>
        )}
      </div>

      <div className="flex shrink-0 gap-1 px-2 pb-2">
        <Tooltip>
          <TooltipTrigger render={<Button onClick={() => props.onNew()} className="h-8 min-w-0 flex-1 justify-start gap-2 text-[13px] pointer-coarse:h-11" />}>
            <SquarePen className="size-3.5" /> New chat
          </TooltipTrigger>
          <TooltipContent side="bottom">New chat <Kbd>Ctrl Shift O</Kbd></TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger render={<Button variant="ghost" size="icon" onClick={props.onSearch} aria-label="Search chats" className="size-8 text-muted-foreground pointer-coarse:size-11" />}>
            <Search />
          </TooltipTrigger>
          <TooltipContent side="bottom">Search <Kbd>Ctrl K</Kbd></TooltipContent>
        </Tooltip>
      </div>

      <nav aria-label="Chats and projects" className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <section className="mt-1">
          <div className="flex items-center pr-0.5 pl-2.5">
            <h3 className="flex-1 py-1 text-xs font-medium text-faint">Projects</h3>
            <Tooltip>
              <TooltipTrigger render={<button onClick={props.onNewProject} aria-label="New project" className="grid size-6 place-items-center rounded text-faint hover:bg-sidebar-accent hover:text-foreground pointer-coarse:size-11" />}>
                <Plus className="size-3.5" />
              </TooltipTrigger>
              <TooltipContent side="right">New project or import</TooltipContent>
            </Tooltip>
          </div>
          {props.loading ? null : props.projects.length === 0 ? (
            <button onClick={props.onNewProject} className="w-full rounded-md px-2.5 py-1.5 text-left text-[13px] text-faint hover:bg-sidebar-accent/60 hover:text-muted-foreground pointer-coarse:min-h-11">
              Group chats and share files with your agents
            </button>
          ) : (
            <ul>
              {props.projects.map((p) => {
                const chats = props.rooms.filter((r) => r.projectId === p.id);
                const expanded = isOpen(p.id);
                return (
                  <li key={p.id}>
                    <div className="group flex items-center rounded-md text-[13px] text-muted-foreground transition-colors hover:bg-sidebar-accent/60 hover:text-foreground">
                      <button onClick={() => toggle(p.id)} aria-expanded={expanded} className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md py-1.5 pl-2 text-left pointer-coarse:min-h-11">
                        <ChevronRight className={cn("size-3 shrink-0 text-faint transition-transform", expanded && "rotate-90")} />
                        {expanded ? <FolderOpen className="size-3.5 shrink-0" /> : <Folder className="size-3.5 shrink-0" />}
                        <span className="truncate">{p.name}</span>
                        {p.fileCount > 0 && <span className="shrink-0 text-xs text-faint">{p.fileCount}</span>}
                      </button>
                      <button onClick={() => props.onNew(p.id)} aria-label={`New chat in ${p.name}`} className="grid size-6 shrink-0 place-items-center rounded text-faint opacity-0 hover:bg-background hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:size-11 pointer-coarse:opacity-100">
                        <Plus className="size-3.5" />
                      </button>
                      <button onClick={() => props.onEditProject(p)} aria-label={`${p.name} settings and files`} className="mr-0.5 grid size-6 shrink-0 place-items-center rounded text-faint opacity-0 hover:bg-background hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:size-11 pointer-coarse:opacity-100">
                        <Settings2 className="size-3.5" />
                      </button>
                    </div>
                    {expanded && (
                      <ul>
                        {chats.length === 0 ? (
                          <li><button onClick={() => props.onNew(p.id)} className="w-full rounded-md py-1.5 pl-7 text-left text-[13px] text-faint hover:text-muted-foreground pointer-coarse:min-h-11">No chats yet. Start one</button></li>
                        ) : (
                          <AnimatePresence initial={false}>
                            {chats.map((r) => (
                              <ChatRow key={r.id} room={r} nested active={r.id === props.activeId} onOpen={() => props.onOpen(r.id)} onDelete={() => props.onDelete(r)} />
                            ))}
                          </AnimatePresence>
                        )}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {props.loading ? (
          <div className="space-y-2 px-2.5 pt-5" aria-label="Loading chats">
            {[70, 90, 55, 80].map((w, i) => <Skeleton key={i} className="h-3.5" style={{ width: `${w}%` }} />)}
          </div>
        ) : looseRooms.length === 0 ? (
          <p className="px-2.5 pt-5 text-[13px] text-faint">No chats yet. Your first message starts one.</p>
        ) : (
          groups.map(([label, list]) => (
            <section key={label} className="mt-4">
              <h3 className="px-2.5 py-1 text-xs font-medium text-faint">{label}</h3>
              <ul>
                <AnimatePresence initial={false}>
                  {list.map((r) => (
                    <ChatRow key={r.id} room={r} active={r.id === props.activeId} onOpen={() => props.onOpen(r.id)} onDelete={() => props.onDelete(r)} />
                  ))}
                </AnimatePresence>
              </ul>
            </section>
          ))
        )}
      </nav>

      <div className="grid shrink-0 gap-0.5 border-t border-sidebar-border p-2">
        <button onClick={props.onEnvironments} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground pointer-coarse:min-h-11">
          <Server className="size-3.5 shrink-0" />
          <span className="flex-1">Environments</span>
          <span className="text-xs text-faint">{props.machineCount ? `${props.machineCount} ${props.machineCount === 1 ? "machine" : "machines"}` : "Add a machine"}</span>
        </button>
        <button onClick={props.onProviders} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground pointer-coarse:min-h-11">
          <Plug className="size-3.5 shrink-0" />
          <span className="flex-1">Providers</span>
          <span className="text-xs text-faint">{props.connectedProviders ? `${props.connectedProviders} connected` : "Add a key"}</span>
        </button>
        <button onClick={props.onAgents} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground pointer-coarse:min-h-11">
          <Users className="size-3.5 shrink-0" />
          <span className="flex-1">Agents</span>
          <span className="flex -space-x-1">
            {props.agents.slice(0, 4).map((a) => <AgentAvatar key={a.id} name={a.name} color={a.color} size={16} className="ring-1 ring-sidebar" />)}
          </span>
        </button>
      </div>
    </aside>
  );
}

