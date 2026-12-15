"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { Check, ChevronRight, Copy, FilePen, Loader2, Pencil, RotateCcw, TerminalSquare, Wrench, X } from "lucide-react";
import { usd, type Agent, type Message } from "@/lib/client";
import { parseAttachments } from "@/lib/attachments";
import { AttachmentChips } from "./Composer";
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

export function HumanMessage({ m, disabled, highlight, onEdit, onRetry }: {
  m: Message;
  disabled?: boolean;
  highlight?: boolean;
  onEdit?: (text: string) => void;
  onRetry?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(m.content);
  const atts = parseAttachments(m.attachments);
  const images = atts.filter((a) => a.data);
  const files = atts.filter((a) => a.text);

  const save = () => {
    const t = text.trim();
    if (!t && !atts.length) return;
    setEditing(false);
    if (t !== m.content) onEdit?.(t);
  };

  return (
    <motion.div {...enter} id={`msg-${m.id}`} className={cn("group flex scroll-mt-24 flex-col items-end gap-2 rounded-xl transition-colors", highlight && "bg-secondary/40")}>
      {images.length > 0 && (
        <div className="flex max-w-[85%] flex-wrap justify-end gap-2">
          {images.map((a, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={a.data} alt={a.name} className="max-h-60 max-w-full rounded-xl border object-contain" />
          ))}
        </div>
      )}
      {files.length > 0 && <AttachmentChips items={files} />}
      {editing ? (
        <div className="w-full max-w-[85%] rounded-2xl border bg-card p-2">
          <textarea
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") { setEditing(false); setText(m.content); }
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); save(); }
            }}
            aria-label="Edit message"
            className="block field-sizing-content max-h-60 min-h-12 w-full resize-none bg-transparent px-2 py-1 text-[15px] leading-relaxed outline-none"
          />
          <div className="flex items-center justify-end gap-2 pt-1">
            <span className="mr-auto px-2 text-xs text-faint">Replies after this message are replaced.</span>
            <Button size="sm" variant="ghost" onClick={() => { setEditing(false); setText(m.content); }}>Cancel</Button>
            <Button size="sm" onClick={save} disabled={!text.trim() && !atts.length}>Send</Button>
          </div>
        </div>
      ) : (
        m.content && (
          <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-secondary px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap break-words">
            {m.content}
          </div>
        )
      )}
      {!editing && (
        <div className="-mt-1 flex h-7 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100">
          {onRetry && (
            <Button variant="ghost" size="xs" className="text-faint hover:text-foreground" onClick={onRetry} disabled={disabled} aria-label="Ask again: replace the replies to this message">
              <RotateCcw /> Retry
            </Button>
          )}
          {onEdit && (
            <Button variant="ghost" size="xs" className="text-faint hover:text-foreground" onClick={() => { setText(m.content); setEditing(true); }} disabled={disabled} aria-label="Edit message">
              <Pencil /> Edit
            </Button>
          )}
          {m.content && <CopyButton text={m.content} />}
        </div>
      )}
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

export function AgentMessage({ m, agent, highlight }: { m: Message; agent?: Agent; highlight?: boolean }) {
  const color = agent?.color ?? "#525252";
  return (
    <motion.article {...enter} id={`msg-${m.id}`} className={cn("group scroll-mt-24 rounded-xl transition-colors", highlight && "bg-secondary/40")} aria-label={`${m.authorName} said`}>
      <AgentHeader name={m.authorName} handle={agent?.handle} model={agent?.model} color={color} />
      {/* The agent's color runs down the left edge: in a multi-agent thread it shows who is talking at a glance. */}
      <div className="mt-2 border-l-2 pl-4" style={{ borderColor: `${color}66` }}>
        <Markdown text={m.content} />
      </div>
      <div className="mt-1 flex h-7 items-center gap-2 pl-4 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100">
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

type ActionView = { id: string; kind: string; input: string; status: string; output: string | null };

/**
 * A command or file write an agent wants to make on a machine. Pending ones wait for the user;
 * the card then turns into the result, so the transcript reads like a terminal log.
 */
export function ActionCard(props: {
  action: ActionView;
  envName: string;
  agentName?: string;
  agentColor?: string;
  disabled?: boolean;
  onDecide: (decision: "approve" | "deny") => void;
}) {
  const { action } = props;
  const input = (() => {
    try { return JSON.parse(action.input) as { command?: string; cwd?: string; path?: string; content?: string }; } catch { return {}; }
  })();
  const isExec = action.kind === "exec";
  const [open, setOpen] = useState(action.status === "pending" || action.status === "failed");
  const Icon = isExec ? TerminalSquare : FilePen;
  const state = {
    pending: { label: "Waiting for you", cls: "text-foreground" },
    running: { label: `Running on ${props.envName}`, cls: "text-muted-foreground" },
    done: { label: isExec ? "Ran" : "Written", cls: "text-muted-foreground" },
    failed: { label: "Failed", cls: "text-destructive" },
    denied: { label: "Denied", cls: "text-faint" },
  }[action.status] ?? { label: action.status, cls: "text-faint" };

  return (
    <motion.div {...enter} className={cn("overflow-hidden rounded-lg border bg-background/40", action.status === "pending" && "border-ring/60")}>
      <div className="flex items-center gap-2 px-3 py-2 text-xs">
        <Icon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="text-muted-foreground">
          {props.agentName ? <span style={{ color: props.agentColor }}>{props.agentName}</span> : "An agent"}
          {isExec ? " wants to run on " : " wants to write a file on "}
          <span className="text-foreground">{props.envName}</span>
        </span>
        <span className={cn("ml-auto flex items-center gap-1.5", state.cls)}>
          {action.status === "running" && <Loader2 className="size-3 animate-spin" />}
          {action.status === "done" && <Check className="size-3" />}
          {action.status === "failed" && <X className="size-3" />}
          {state.label}
        </span>
      </div>
      <div className="border-t bg-black/40 px-3 py-2 font-mono text-[13px] break-all whitespace-pre-wrap">
        {isExec ? (
          <>
            <span className="text-faint select-none">$ </span>{input.command}
            {input.cwd && input.cwd !== "." && <span className="text-faint">{`  # in ${input.cwd}`}</span>}
          </>
        ) : (
          <>
            {input.path}
            <span className="text-faint">{`  (${(input.content ?? "").split("\n").length} lines)`}</span>
          </>
        )}
      </div>
      {!isExec && action.status === "pending" && input.content && (
        <pre className="max-h-56 overflow-auto border-t px-3 py-2 font-mono text-xs text-muted-foreground">{input.content.slice(0, 6000)}</pre>
      )}
      {action.output && (
        <div className="border-t">
          <button
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-xs text-muted-foreground hover:text-foreground"
          >
            <ChevronRight className={cn("size-3 transition-transform", open && "rotate-90")} /> Output
          </button>
          {open && <pre className="max-h-72 overflow-auto px-3 pb-2 font-mono text-xs whitespace-pre-wrap text-muted-foreground">{action.output}</pre>}
        </div>
      )}
      {action.status === "pending" && (
        <div className="flex flex-wrap items-center gap-2 border-t px-3 py-2">
          <Button size="sm" disabled={props.disabled} onClick={() => props.onDecide("approve")}>
            {isExec ? "Run it" : "Write file"}
          </Button>
          <Button size="sm" variant="ghost" disabled={props.disabled} onClick={() => props.onDecide("deny")}>Deny</Button>
          <span className="text-xs text-faint">Only approve what you understand.</span>
        </div>
      )}
    </motion.div>
  );
}
