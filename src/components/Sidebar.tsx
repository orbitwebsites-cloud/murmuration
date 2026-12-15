"use client";

import { useMemo, useState } from "react";
import { PanelLeftClose, Search, Trash2, Users, Moon, Sun, Plus } from "lucide-react";
import type { Agent, Room } from "@/lib/client";
import { Wordmark, IconButton, AgentAvatar } from "./ui";

function groupByDate(rooms: Room[]) {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const today = startOfDay(new Date());
  const day = 86_400_000;
  const groups: [string, Room[]][] = [["Today", []], ["Yesterday", []], ["Previous 7 days", []], ["Previous 30 days", []], ["Older", []]];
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
  theme: string;
  onNew: () => void;
  onOpen: (id: string) => void;
  onDelete: (room: Room) => void;
  onCollapse: () => void;
  onAgents: () => void;
  onTheme: () => void;
}) {
  const [q, setQ] = useState("");
  const groups = useMemo(
    () => groupByDate(props.rooms.filter((r) => r.title.toLowerCase().includes(q.toLowerCase()))),
    [props.rooms, q],
  );

  return (
    <aside className="flex h-full w-[260px] shrink-0 flex-col">
      <div className="flex h-14 items-center justify-between px-3">
        <IconButton label="Hide sidebar" onClick={props.onCollapse}><PanelLeftClose size={17} /></IconButton>
        <Wordmark />
        <div className="w-8" />
      </div>

      <div className="px-3">
        <button
          onClick={props.onNew}
          className="ember flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold shadow-[0_6px_24px_-8px_var(--accent)] transition hover:brightness-110 active:scale-[0.99]"
        >
          <Plus size={16} strokeWidth={2.5} /> New Chat
        </button>
        <label className="mt-3 flex items-center gap-2 border-b border-line px-1 pb-2.5 text-sm text-muted focus-within:border-line-strong">
          <Search size={15} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search your chats…"
            className="w-full bg-transparent text-fg outline-none placeholder:text-faint"
          />
        </label>
      </div>

      <nav className="mt-2 flex-1 overflow-y-auto px-2 pb-2">
        {groups.map(([label, list]) => (
          <div key={label} className="mt-3">
            <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-accent/90">{label}</div>
            {list.map((r) => (
              <div
                key={r.id}
                className={`group relative flex items-center rounded-lg transition ${r.id === props.activeId ? "bg-surface-2 text-fg" : "text-muted hover:bg-surface hover:text-fg"}`}
              >
                <button onClick={() => props.onOpen(r.id)} className="min-w-0 flex-1 truncate px-2.5 py-2 text-left text-sm">
                  {r.title}
                </button>
                <button
                  aria-label={`Delete ${r.title}`}
                  onClick={() => props.onDelete(r)}
                  className="mr-1 hidden size-7 place-items-center rounded-md text-faint hover:bg-surface-2 hover:text-red-400 group-hover:grid"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        ))}
        {props.rooms.length === 0 && <p className="px-3 pt-4 text-sm text-faint">Your chats will show up here.</p>}
        {props.rooms.length > 0 && groups.length === 0 && <p className="px-3 pt-4 text-sm text-faint">No chats match “{q}”.</p>}
      </nav>

      <div className="border-t border-line p-2">
        <button onClick={props.onAgents} className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition hover:bg-surface">
          <div className="flex -space-x-2">
            {props.agents.slice(0, 4).map((a) => <AgentAvatar key={a.id} name={a.name} color={a.color} size={24} />)}
            {props.agents.length === 0 && <div className="grid size-6 place-items-center rounded-full bg-surface-2"><Users size={13} /></div>}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">Your flock</div>
            <div className="text-xs text-faint">{props.agents.length} agent{props.agents.length === 1 ? "" : "s"} · manage</div>
          </div>
        </button>
        <div className="mt-1 flex items-center justify-between px-1">
          <span className="text-[11px] text-faint">Open source · MIT</span>
          <IconButton label={props.theme === "dusk" ? "Switch to light (Dawn)" : "Switch to dark (Dusk)"} onClick={props.onTheme}>
            {props.theme === "dusk" ? <Sun size={15} /> : <Moon size={15} />}
          </IconButton>
        </div>
      </div>
    </aside>
  );
}
