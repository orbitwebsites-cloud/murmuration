"use client";

import { useState } from "react";
import { Check, Copy, Wrench, Sparkles, Search, Swords, Hammer, Compass } from "lucide-react";
import { usd, type Agent, type Message } from "@/lib/client";
import { Markdown } from "./Markdown";
import { AgentAvatar, Logo } from "./ui";

export type Live = {
  tempId: string;
  agent: Pick<Agent, "id" | "name" | "handle" | "color">;
  text: string;
  tools: string[];
  error?: string;
};

function CopyBtn({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      aria-label="Copy message"
      onClick={() => { navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1400); }}
      className="flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-faint transition hover:bg-surface-2 hover:text-fg"
    >
      {ok ? <Check size={13} /> : <Copy size={13} />} {ok ? "Copied" : "Copy"}
    </button>
  );
}

const shortModel = (m: string) => (m === "default" ? "default" : m.replace(/^[^:]+:/, "").split("/").pop() ?? m);

export function HumanMessage({ m }: { m: Message }) {
  return (
    <div className="group rise flex flex-col items-end">
      <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md border border-line bg-surface-2 px-4 py-3 text-[15px] leading-relaxed">
        {m.content}
      </div>
      <div className="mt-1 flex items-center gap-1 opacity-0 transition group-hover:opacity-100">
        <span className="text-[11px] text-faint">{m.authorName}</span>
        <CopyBtn text={m.content} />
      </div>
    </div>
  );
}

export function AgentMessage({ m, agent }: { m: Message; agent?: Agent }) {
  return (
    <div className="group rise flex gap-3.5">
      <AgentAvatar name={m.authorName} color={agent?.color ?? "#64748b"} size={30} />
      <div className="min-w-0 flex-1">
        <AgentHeader name={m.authorName} handle={agent?.handle} model={agent?.model} />
        <div className="mt-1.5 break-words"><Markdown text={m.content} /></div>
        <div className="mt-1.5 flex items-center gap-1 opacity-0 transition group-hover:opacity-100">
          <CopyBtn text={m.content} />
          <span className="text-[11px] text-faint">
            {m.tokensIn + m.tokensOut > 0 && `${(m.tokensIn + m.tokensOut).toLocaleString()} tokens`}
            {m.costUsd > 0 && ` · ${usd(m.costUsd)}`}
          </span>
        </div>
      </div>
    </div>
  );
}

export function LiveMessage({ l }: { l: Live }) {
  return (
    <div className="rise flex gap-3.5">
      <AgentAvatar name={l.agent.name} color={l.agent.color} size={30} />
      <div className="min-w-0 flex-1">
        <AgentHeader name={l.agent.name} handle={l.agent.handle} />
        {l.tools.map((t, i) => (
          <div key={i} className="mt-2 inline-flex max-w-full items-center gap-1.5 truncate rounded-full border border-line bg-surface px-2.5 py-1 text-xs text-muted">
            <Wrench size={12} className="shrink-0 text-accent" /> <span className="truncate">{t}</span>
          </div>
        ))}
        {l.text ? (
          <div className="mt-1.5 break-words"><Markdown text={l.text} /></div>
        ) : !l.error ? (
          <div className="mt-3 flex gap-1" aria-label={`${l.agent.name} is thinking`}>
            {[0, 1, 2].map((i) => <span key={i} className="typing-dot size-1.5 rounded-full" style={{ background: l.agent.color }} />)}
          </div>
        ) : null}
        {l.error && (
          <div className="mt-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{l.error}</div>
        )}
      </div>
    </div>
  );
}

function AgentHeader({ name, handle, model }: { name: string; handle?: string; model?: string }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="font-semibold">{name}</span>
      {handle && <span className="text-faint">@{handle}</span>}
      {model && <span className="rounded-md border border-line px-1.5 py-px font-mono text-[10px] text-faint">{shortModel(model)}</span>}
    </div>
  );
}

export function RouteLine({ text }: { text: string }) {
  return (
    <div className="rise flex items-center gap-3 text-xs text-faint">
      <div className="h-px flex-1 bg-line" />
      <span className="flex items-center gap-1.5"><Sparkles size={12} className="text-accent" /> {text}</span>
      <div className="h-px flex-1 bg-line" />
    </div>
  );
}

const CATEGORIES = [
  { id: "research", label: "Research", icon: Search, prompts: [
    "What's actually new in AI agents this month?",
    "Compare the top 3 ways to add long-term memory to an app",
    "Summarize https://en.wikipedia.org/wiki/Flocking for me",
    "What are the risks of letting agents spend money?",
  ] },
  { id: "debate", label: "Debate", icon: Swords, prompts: [
    "Is it smarter to build on one model or many? Argue it out.",
    "Should a startup open-source its core product?",
    "Tabs vs spaces. Settle it, @all.",
    "Pressure-test this idea: a group chat where AIs hire each other",
  ] },
  { id: "build", label: "Build", icon: Hammer, prompts: [
    "Plan a weekend MVP for a habit tracker, then write the schema",
    "Write a TypeScript function that dedupes an array of objects by key",
    "Design a REST API for a booking app",
    "Review this plan for holes before I start coding",
  ] },
  { id: "plan", label: "Plan", icon: Compass, prompts: [
    "Make me a 30-day launch plan for a side project",
    "Help me decide between two job offers",
    "Plan a 3-day trip to Tokyo on a budget",
    "Turn my messy notes into a clear to-do list",
  ] },
] as const;

export function Welcome({ agents, onPick }: { agents: Agent[]; onPick: (text: string) => void }) {
  const [cat, setCat] = useState<(typeof CATEGORIES)[number]["id"]>("research");
  const active = CATEGORIES.find((c) => c.id === cat)!;
  return (
    <div className="rise mx-auto flex w-full max-w-2xl flex-col px-2 pt-[12vh]">
      <div className="mb-2 flex items-center gap-2 text-sm text-muted">
        <Logo size={18} />
        {agents.length ? (
          <span className="flex items-center gap-2">
            <span className="flex -space-x-1.5">{agents.slice(0, 5).map((a) => <AgentAvatar key={a.id} name={a.name} color={a.color} size={18} />)}</span>
            {agents.map((a) => a.name).join(", ")} {agents.length === 1 ? "is" : "are"} ready
          </span>
        ) : (
          <span>Add some agents to your flock to get started</span>
        )}
      </div>
      <h1 className="text-3xl font-semibold tracking-tight sm:text-[34px]">
        What should the <span className="ember-text">flock</span> work on?
      </h1>
      <div className="mt-6 flex flex-wrap gap-2">
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            onClick={() => setCat(c.id)}
            className={`flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition ${
              cat === c.id ? "ember border-transparent shadow-[0_6px_20px_-10px_var(--accent)]" : "border-line bg-surface text-muted hover:text-fg"
            }`}
          >
            <c.icon size={15} /> {c.label}
          </button>
        ))}
      </div>
      <div className="mt-5 divide-y divide-line">
        {active.prompts.map((p) => (
          <button key={p} onClick={() => onPick(p)} className="block w-full rounded-lg px-3 py-3 text-left text-[15px] text-muted transition hover:bg-surface hover:text-fg">
            {p}
          </button>
        ))}
      </div>
    </div>
  );
}
