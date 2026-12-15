"use client";

import { useMemo } from "react";
import { AnimatePresence, motion } from "motion/react";
import { PanelLeftClose, Search, Trash2, SquarePen } from "lucide-react";
import type { Agent, Room } from "@/lib/client";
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

export function Sidebar(props: {
  rooms: Room[];
  agents: Agent[];
  activeId: string | null;
  loading: boolean;
  onNew: () => void;
  onOpen: (id: string) => void;
  onDelete: (room: Room) => void;
  onCollapse?: () => void;
  onAgents: () => void;
  onSearch: () => void;
}) {
  const groups = useMemo(() => groupByDate(props.rooms), [props.rooms]);

  return (
    <aside className="flex h-full w-[264px] shrink-0 flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-14 items-center gap-1 px-3">
        <Wordmark />
        {props.onCollapse && (
          <Tooltip>
            <TooltipTrigger render={<Button variant="ghost" size="icon-sm" className="ml-auto text-muted-foreground" aria-label="Hide sidebar" onClick={props.onCollapse} />}>
              <PanelLeftClose />
            </TooltipTrigger>
            <TooltipContent side="right">Hide sidebar <Kbd>Ctrl B</Kbd></TooltipContent>
          </Tooltip>
        )}
      </div>

      <div className="space-y-1.5 px-3 pb-2">
        <Button onClick={props.onNew} className="h-9 w-full justify-start gap-2">
          <SquarePen /> New chat
          <Kbd className="ml-auto bg-primary-foreground/10 text-primary-foreground/70">Ctrl Shift O</Kbd>
        </Button>
        <Button variant="ghost" onClick={props.onSearch} className="h-9 w-full justify-start gap-2 text-muted-foreground">
          <Search /> Search chats
          <Kbd className="ml-auto">Ctrl K</Kbd>
        </Button>
      </div>

      <nav aria-label="Chats" className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {props.loading ? (
          <div className="space-y-2 px-2 pt-4" aria-label="Loading chats">
            {[70, 90, 55, 80].map((w, i) => <Skeleton key={i} className="h-4" style={{ width: `${w}%` }} />)}
          </div>
        ) : props.rooms.length === 0 ? (
          <p className="px-3 pt-4 text-sm text-faint">No chats yet. Your first message starts one.</p>
        ) : (
          groups.map(([label, list]) => (
            <section key={label} className="mt-4 first:mt-2">
              <h3 className="px-2.5 pb-1 text-xs font-medium text-faint">{label}</h3>
              <ul>
                <AnimatePresence initial={false}>
                  {list.map((r) => (
                    <motion.li
                      key={r.id}
                      layout
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.18 }}
                      className={cn(
                        "group relative flex items-center rounded-md text-sm transition-colors",
                        r.id === props.activeId ? "bg-sidebar-accent text-foreground" : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
                      )}
                    >
                      <button
                        onClick={() => props.onOpen(r.id)}
                        aria-current={r.id === props.activeId ? "page" : undefined}
                        className="min-w-0 flex-1 truncate rounded-md px-2.5 py-2 text-left"
                      >
                        {r.title}
                      </button>
                      <button
                        aria-label={`Delete ${r.title}`}
                        onClick={() => props.onDelete(r)}
                        className="mr-1 grid size-7 shrink-0 place-items-center rounded-md text-faint opacity-0 transition hover:bg-background hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            </section>
          ))
        )}
      </nav>

      <div className="border-t border-sidebar-border p-2">
        <button onClick={props.onAgents} className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-sidebar-accent">
          <span className="flex -space-x-1.5">
            {props.agents.slice(0, 4).map((a) => <AgentAvatar key={a.id} name={a.name} color={a.color} size={22} className="ring-2 ring-sidebar" />)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">Agents</span>
            <span className="block text-xs text-faint">{props.agents.length} in your flock</span>
          </span>
        </button>
      </div>
    </aside>
  );
}
