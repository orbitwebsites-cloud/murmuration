"use client";

import { useState } from "react";
import { Brain, Activity as ActivityIcon, Wallet, MoonStar, Plus, X, Wrench, Route, AlertTriangle, Coins } from "lucide-react";
import { usd, type Agent, type RoomState } from "@/lib/client";
import { IconButton } from "./ui";

type Tab = "memory" | "activity" | "spend";

export function InsightsPanel(props: {
  state: RoomState;
  agentById: Map<string, Agent>;
  onClose: () => void;
  onDream: () => Promise<void>;
  onAddFact: (text: string) => Promise<void>;
  onForget: (id: string) => void;
}) {
  const [tab, setTab] = useState<Tab>("memory");
  const [dreaming, setDreaming] = useState(false);
  const [fact, setFact] = useState("");
  const { state, agentById } = props;
  const total = Object.values(state.spend).reduce((a, b) => a + b, 0);

  const tabs: { id: Tab; label: string; icon: React.ReactNode; count?: number }[] = [
    { id: "memory", label: "Memory", icon: <Brain size={14} />, count: state.memories.length },
    { id: "activity", label: "Activity", icon: <ActivityIcon size={14} /> },
    { id: "spend", label: "Spend", icon: <Wallet size={14} /> },
  ];

  return (
    <aside className="rise flex h-full w-[320px] shrink-0 flex-col border-l border-line bg-panel">
      <div className="flex h-14 items-center justify-between border-b border-line px-3">
        <div className="flex gap-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm transition ${tab === t.id ? "bg-surface-2 text-fg" : "text-muted hover:text-fg"}`}
            >
              {t.icon} {t.label}
              {!!t.count && <span className="rounded-full bg-surface px-1.5 text-[10px] text-muted">{t.count}</span>}
            </button>
          ))}
        </div>
        <IconButton label="Close panel" onClick={props.onClose}><X size={16} /></IconButton>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {tab === "memory" && (
          <div className="space-y-3">
            <button
              disabled={dreaming}
              onClick={async () => { setDreaming(true); try { await props.onDream(); } finally { setDreaming(false); } }}
              className="group flex w-full items-center gap-3 rounded-xl border border-line bg-surface p-3 text-left transition hover:border-line-strong disabled:opacity-60"
            >
              <span className="grid size-9 place-items-center rounded-lg bg-[var(--glow)] text-accent">
                <MoonStar size={17} className={dreaming ? "animate-pulse" : ""} />
              </span>
              <span>
                <span className="block text-sm font-medium">{dreaming ? "Dreaming…" : "Dream now"}</span>
                <span className="block text-xs text-faint">Turn this chat into lasting memories</span>
              </span>
            </button>

            <form
              onSubmit={async (e) => { e.preventDefault(); if (fact.trim().length < 2) return; await props.onAddFact(fact.trim()); setFact(""); }}
              className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-1.5 focus-within:border-line-strong"
            >
              <input value={fact} onChange={(e) => setFact(e.target.value)} placeholder="Teach the flock a fact…"
                className="flex-1 bg-transparent py-1 text-sm outline-none placeholder:text-faint" />
              <button aria-label="Add fact" className="text-muted hover:text-accent"><Plus size={16} /></button>
            </form>

            {state.memories.length === 0 ? (
              <Empty icon={<Brain size={18} />} text="Nothing remembered yet. Agents save facts as they talk, and Dreaming tidies the rest." />
            ) : (
              <ul className="space-y-2">
                {state.memories.map((m) => (
                  <li key={m.id} className="group rounded-xl border border-line bg-surface p-3 text-sm">
                    <p className="leading-relaxed">{m.content}</p>
                    <div className="mt-2 flex items-center gap-2 text-[11px] text-faint">
                      <SourceTag source={m.source} />
                      {m.agentId && agentById.get(m.agentId) && <span>by {agentById.get(m.agentId)!.name}</span>}
                      {!m.roomId && <span className="rounded bg-surface-2 px-1.5">global</span>}
                      <button onClick={() => props.onForget(m.id)} className="ml-auto opacity-0 transition hover:text-red-400 group-hover:opacity-100">Forget</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {tab === "activity" && (
          state.activity.length === 0 ? (
            <Empty icon={<ActivityIcon size={18} />} text="Routing decisions, tool calls, dreams and spend will appear here." />
          ) : (
            <ol className="relative ml-2 space-y-4 border-l border-line pl-4">
              {state.activity.map((a) => (
                <li key={a.id} className="relative">
                  <span className="absolute -left-[25px] grid size-[18px] place-items-center rounded-full border border-line bg-panel text-muted">
                    <KindIcon kind={a.kind} />
                  </span>
                  <div className="text-[11px] text-faint">
                    <span className="font-medium uppercase tracking-wide">{a.kind}</span>
                    {a.agentId && agentById.get(a.agentId) ? ` · ${agentById.get(a.agentId)!.name}` : ""} · {new Date(a.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                  </div>
                  <div className={`mt-0.5 text-sm ${a.kind === "error" ? "text-red-400" : "text-fg/90"}`}>{a.detail}</div>
                  {a.costUsd > 0 && <div className="text-[11px] text-faint">{usd(a.costUsd)}</div>}
                </li>
              ))}
            </ol>
          )
        )}

        {tab === "spend" && (
          <div>
            <div className="rounded-xl border border-line bg-surface p-4">
              <div className="text-xs text-faint">This chat</div>
              <div className="mt-1 text-3xl font-semibold tracking-tight">{usd(total)}</div>
            </div>
            <ul className="mt-4 space-y-3">
              {state.agents.map((a) => {
                const v = state.spend[a.id] ?? 0;
                return (
                  <li key={a.id}>
                    <div className="flex justify-between text-sm"><span>{a.name}</span><span className="text-muted">{usd(v)}</span></div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
                      <div className="h-full rounded-full transition-all" style={{ width: `${total ? (v / total) * 100 : 0}%`, background: a.color }} />
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="mt-5 text-xs leading-relaxed text-faint">Prices come from each agent&apos;s settings, or live from OpenRouter for openrouter models.</p>
          </div>
        )}
      </div>
    </aside>
  );
}

function SourceTag({ source }: { source: string }) {
  const map: Record<string, string> = { dream: "☾ dream", agent: "agent", human: "you" };
  return <span className="rounded bg-surface-2 px-1.5 py-0.5">{map[source] ?? source}</span>;
}

function KindIcon({ kind }: { kind: string }) {
  const s = 10;
  if (kind === "tool") return <Wrench size={s} />;
  if (kind === "route") return <Route size={s} />;
  if (kind === "dream") return <MoonStar size={s} />;
  if (kind === "error") return <AlertTriangle size={s} className="text-red-400" />;
  return <Coins size={s} />;
}

function Empty({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="mt-6 flex flex-col items-center gap-2 px-4 text-center text-sm text-faint">
      <span className="grid size-10 place-items-center rounded-full bg-surface">{icon}</span>
      {text}
    </div>
  );
}
