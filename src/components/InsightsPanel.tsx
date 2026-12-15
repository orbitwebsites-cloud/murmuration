"use client";

import { useState } from "react";
import { Moon, Plus, X, Wrench, Route, TriangleAlert, Coins } from "lucide-react";
import { usd, type Agent, type RoomState } from "@/lib/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AgentDot } from "./brand";

/** Memory, activity log and spend for the open chat. Desktop: docked column. Mobile: rendered inside a Sheet. */
export function InsightsPanel(props: {
  state: RoomState;
  agentById: Map<string, Agent>;
  onClose?: () => void;
  onDream: () => Promise<void>;
  onAddFact: (text: string) => Promise<void>;
  onForget: (id: string) => void;
}) {
  const [dreaming, setDreaming] = useState(false);
  const [fact, setFact] = useState("");
  const { state, agentById } = props;
  const total = Object.values(state.spend).reduce((a, b) => a + b, 0);
  const max = Math.max(...Object.values(state.spend), 0);

  return (
    <Tabs defaultValue="memory" className="flex h-full min-h-0 flex-col gap-0">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b px-3">
        <TabsList className="bg-transparent p-0">
          <TabsTrigger value="memory">Memory{state.memories.length > 0 && <span className="ml-1 text-faint">{state.memories.length}</span>}</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
          <TabsTrigger value="spend">Spend</TabsTrigger>
        </TabsList>
        {props.onClose && (
          <Button variant="ghost" size="icon-sm" className="ml-auto text-muted-foreground" aria-label="Close panel" onClick={props.onClose}>
            <X />
          </Button>
        )}
      </div>

      <TabsContent value="memory" className="min-h-0 flex-1 overflow-y-auto p-3">
        <div className="rounded-lg border p-3">
          <p className="text-sm font-medium">Dreaming</p>
          <p className="mt-0.5 text-xs text-muted-foreground">Reads this chat and saves the facts worth keeping, so every agent remembers them next time.</p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-3"
            disabled={dreaming}
            onClick={async () => { setDreaming(true); try { await props.onDream(); } finally { setDreaming(false); } }}
          >
            <Moon className={dreaming ? "animate-pulse" : ""} /> {dreaming ? "Dreaming…" : "Dream now"}
          </Button>
        </div>

        <form
          onSubmit={async (e) => { e.preventDefault(); if (fact.trim().length < 2) return; await props.onAddFact(fact.trim()); setFact(""); }}
          className="mt-3 flex gap-2"
        >
          <Input value={fact} onChange={(e) => setFact(e.target.value)} placeholder="Add a fact for every agent" aria-label="New fact" />
          <Button type="submit" variant="secondary" size="icon" aria-label="Save fact" disabled={fact.trim().length < 2}><Plus /></Button>
        </form>

        {state.memories.length === 0 ? (
          <p className="mt-6 px-1 text-sm text-faint">Nothing remembered yet. Agents save facts as they talk, and Dreaming adds the rest.</p>
        ) : (
          <ul className="mt-3 space-y-1">
            {state.memories.map((m) => (
              <li key={m.id} className="group rounded-md px-2 py-2 text-sm hover:bg-secondary/50">
                <p className="leading-relaxed">{m.content}</p>
                <div className="mt-1 flex items-center gap-2 text-xs text-faint">
                  <span>{m.source === "dream" ? "From dreaming" : m.source === "human" ? "Added by you" : `Saved by ${m.agentId ? (agentById.get(m.agentId)?.name ?? "an agent") : "an agent"}`}</span>
                  {!m.roomId && <span>· all chats</span>}
                  <button onClick={() => props.onForget(m.id)} className="ml-auto rounded px-1 opacity-0 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100">Forget</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </TabsContent>

      <TabsContent value="activity" className="min-h-0 flex-1 overflow-y-auto p-3">
        {state.activity.length === 0 ? (
          <p className="mt-3 px-1 text-sm text-faint">Routing, tool calls, dreams and spend show up here as they happen.</p>
        ) : (
          <ol className="space-y-3">
            {state.activity.map((a) => (
              <li key={a.id} className="flex gap-3">
                <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-secondary text-muted-foreground"><KindIcon kind={a.kind} /></span>
                <div className="min-w-0">
                  <p className={a.kind === "error" ? "text-sm text-destructive" : "text-sm"}>{a.detail}</p>
                  <p className="text-xs text-faint">
                    {a.agentId && agentById.get(a.agentId) ? `${agentById.get(a.agentId)!.name} · ` : ""}
                    {new Date(a.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                    {a.costUsd > 0 ? ` · ${usd(a.costUsd)}` : ""}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </TabsContent>

      <TabsContent value="spend" className="min-h-0 flex-1 overflow-y-auto p-3">
        <p className="text-xs text-muted-foreground">Spent in this chat</p>
        <p className="mt-0.5 text-2xl font-semibold tabular-nums">{usd(total)}</p>
        <ul className="mt-5 space-y-3">
          {state.agents.map((a) => {
            const v = state.spend[a.id] ?? 0;
            return (
              <li key={a.id}>
                <div className="flex items-center gap-2 text-sm">
                  <AgentDot color={a.color} /> {a.name}
                  <span className="ml-auto tabular-nums text-muted-foreground">{usd(v)}</span>
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-secondary">
                  <div className="h-full rounded-full transition-[width]" style={{ width: `${max ? (v / max) * 100 : 0}%`, background: a.color }} />
                </div>
              </li>
            );
          })}
        </ul>
        <p className="mt-6 text-xs leading-relaxed text-faint">Prices come from each agent&apos;s settings, or live from OpenRouter for OpenRouter models.</p>
      </TabsContent>
    </Tabs>
  );
}

function KindIcon({ kind }: { kind: string }) {
  const c = "size-3.5";
  if (kind === "tool") return <Wrench className={c} />;
  if (kind === "route") return <Route className={c} />;
  if (kind === "dream") return <Moon className={c} />;
  if (kind === "error") return <TriangleAlert className={`${c} text-destructive`} />;
  return <Coins className={c} />;
}
