"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { Check, Copy, Wrench } from "lucide-react";
import { usd, type Agent, type Message } from "@/lib/client";
import { Button } from "@/components/ui/button";
import { Markdown } from "./Markdown";
import { AgentAvatar } from "./brand";
import { cn } from "@/lib/utils";

export type Live = {
  tempId: string;
  agent: Pick<Agent, "id" | "name" | "handle" | "color">;
  text: string;
  tools: string[];
  error?: string;
};

// Purpose of this motion: a new message slides in 6px so the eye catches where the conversation grew.
const enter = { initial: { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.2, ease: "easeOut" as const } };

function CopyButton({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return (
    <Button
      variant="ghost"
      size="xs"
      className="text-faint hover:text-foreground"
      aria-label="Copy message"
      onClick={() => { navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1400); }}
    >
      {ok ? <Check /> : <Copy />} {ok ? "Copied" : "Copy"}
    </Button>
  );
}

const shortModel = (m: string) => (m === "default" ? null : (m.replace(/^[^:]+:/, "").split("/").pop() ?? m));

export function HumanMessage({ m }: { m: Message }) {
  return (
    <motion.div {...enter} className="group flex flex-col items-end">
      <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-secondary px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap break-words">
        {m.content}
      </div>
      <div className="mt-1 flex h-7 items-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        <CopyButton text={m.content} />
      </div>
    </motion.div>
  );
}

function AgentHeader({ name, handle, model, color }: { name: string; handle?: string; model?: string; color: string }) {
  const sm = model ? shortModel(model) : null;
  return (
    <div className="flex items-center gap-2 text-sm">
      <AgentAvatar name={name} color={color} size={22} />
      <span className="font-medium">{name}</span>
      {handle && <span className="font-mono text-xs text-faint">@{handle}</span>}
      {sm && <span className="font-mono text-xs text-faint">· {sm}</span>}
    </div>
  );
}

export function AgentMessage({ m, agent }: { m: Message; agent?: Agent }) {
  const color = agent?.color ?? "#525252";
  return (
    <motion.article {...enter} className="group" aria-label={`${m.authorName} said`}>
      <AgentHeader name={m.authorName} handle={agent?.handle} model={agent?.model} color={color} />
      {/* The agent's color runs down the left edge: in a multi-agent thread it shows who is talking at a glance. */}
      <div className="mt-2 border-l-2 pl-4" style={{ borderColor: `${color}66` }}>
        <Markdown text={m.content} />
      </div>
      <div className="mt-1 flex h-7 items-center gap-2 pl-4 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        <CopyButton text={m.content} />
        {(m.tokensIn + m.tokensOut > 0 || m.costUsd > 0) && (
          <span className="text-xs text-faint">
            {(m.tokensIn + m.tokensOut).toLocaleString()} tokens{m.costUsd > 0 ? ` · ${usd(m.costUsd)}` : ""}
          </span>
        )}
      </div>
    </motion.article>
  );
}

export function LiveMessage({ l }: { l: Live }) {
  return (
    <motion.article {...enter} aria-live="polite" aria-busy={!l.error}>
      <AgentHeader name={l.agent.name} handle={l.agent.handle} color={l.agent.color} />
      <div className="mt-2 border-l-2 pl-4" style={{ borderColor: `${l.agent.color}66` }}>
        {l.tools.map((t, i) => (
          <div key={i} className="mb-2 flex max-w-full items-center gap-2 text-xs text-muted-foreground">
            <Wrench className="size-3.5 shrink-0" /> <span className="truncate font-mono">{t}</span>
          </div>
        ))}
        {l.text ? (
          <Markdown text={l.text} streaming />
        ) : !l.error ? (
          <div className="flex h-6 items-center gap-1" aria-label={`${l.agent.name} is thinking`}>
            {[0, 1, 2].map((i) => <span key={i} className="typing-dot size-1.5 rounded-full" style={{ background: l.agent.color }} />)}
          </div>
        ) : null}
        {l.error && <p role="alert" className="mt-1 text-sm text-destructive">{l.error}</p>}
      </div>
    </motion.article>
  );
}

export function RouteLine({ names }: { names: string[] }) {
  return (
    <motion.p {...enter} className="text-center text-xs text-faint">
      {names.length ? `Replying: ${names.join(", then ")}` : "No one needed to reply"}
    </motion.p>
  );
}

/** Starter prompts are grouped by the kind of thing a group of agents is good at. */
const CATEGORIES = [
  { id: "debate", label: "Debate", prompts: [
    "@all Is it smarter to build on one model or many? Argue it out.",
    "Pressure-test this idea: a group chat where AIs hire each other.",
    "Should a solo founder open-source their core product?",
  ] },
  { id: "research", label: "Research", prompts: [
    "Compare three ways to give an app long-term memory.",
    "Summarize https://en.wikipedia.org/wiki/Flocking_(behavior) for me.",
    "What are the real risks of letting agents spend money?",
  ] },
  { id: "build", label: "Build", prompts: [
    "Plan a weekend MVP for a habit tracker, then write the schema.",
    "Write a TypeScript function that dedupes objects by key.",
    "Review this plan for holes before I start coding.",
  ] },
  { id: "plan", label: "Plan", prompts: [
    "Make a 30-day launch plan for a side project.",
    "Help me decide between two job offers.",
    "Turn my messy notes into a clear to-do list.",
  ] },
] as const;

export function Welcome({ agents, onPick, project }: { agents: Agent[]; onPick: (text: string) => void; project?: string }) {
  const [cat, setCat] = useState<(typeof CATEGORIES)[number]["id"]>("debate");
  const active = CATEGORIES.find((c) => c.id === cat)!;
  return (
    <motion.div {...enter} className="mx-auto flex w-full max-w-2xl flex-col px-1 pt-[14vh]">
      {project && <p className="mb-2 text-sm text-faint">New chat in {project}</p>}
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Ask the room.</h1>
      <p className="mt-2 text-[15px] text-muted-foreground">
        {agents.length
          ? <>Several agents read every message and answer in turn. In this chat: {agents.map((a, i) => (
              <span key={a.id}>{i > 0 && (i === agents.length - 1 ? " and " : ", ")}<span className="font-medium" style={{ color: a.color }}>{a.name}</span></span>
            ))}.</>
          : "No agents in this chat yet. Open Agents in the sidebar to add some."}
      </p>

      <div role="tablist" aria-label="Prompt ideas" className="mt-8 flex flex-wrap gap-1.5">
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            role="tab"
            aria-selected={cat === c.id}
            onClick={() => setCat(c.id)}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm transition-colors",
              cat === c.id ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
            )}
          >
            {c.label}
          </button>
        ))}
      </div>
      <ul className="mt-3 divide-y border-y">
        {active.prompts.map((p) => (
          <li key={p}>
            <button onClick={() => onPick(p)} className="w-full px-1 py-3 text-left text-[15px] text-muted-foreground transition-colors hover:text-foreground">
              {p}
            </button>
          </li>
        ))}
      </ul>
    </motion.div>
  );
}

export function TranscriptSkeleton() {
  return (
    <div className="mx-auto max-w-3xl space-y-8 pt-8" aria-label="Loading chat">
      <div className="ml-auto h-10 w-2/5 animate-pulse rounded-2xl bg-secondary" />
      {[0, 1].map((i) => (
        <div key={i} className="space-y-2.5">
          <div className="h-5 w-32 animate-pulse rounded bg-secondary" />
          <div className="h-4 w-full animate-pulse rounded bg-secondary/70" />
          <div className="h-4 w-4/5 animate-pulse rounded bg-secondary/70" />
        </div>
      ))}
    </div>
  );
}
