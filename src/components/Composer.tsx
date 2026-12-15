"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, Square, ChevronDown, Sparkles, Users, Check } from "lucide-react";
import type { Agent } from "@/lib/client";
import { AgentAvatar } from "./ui";

export type Target = "auto" | "all" | string; // string = agent handle

export function Composer(props: {
  agents: Agent[];
  busy: boolean;
  onSend: (text: string, target: Target) => void;
  onStop: () => void;
  draft: string;
  setDraft: (s: string) => void;
}) {
  const [target, setTarget] = useState<Target>("auto");
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const ta = useRef<HTMLTextAreaElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Grow with content.
  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = Math.min(el.scrollHeight, 240) + "px";
  }, [props.draft]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const mq = /(?:^|\s)@([a-z0-9_-]*)$/i.exec(props.draft)?.[1];
  const options: { handle: string; name: string; color: string }[] =
    mq === undefined
      ? []
      : [...props.agents.map((a) => ({ handle: a.handle, name: a.name, color: a.color })), { handle: "all", name: "Everyone", color: "#8f97ad" }]
          .filter((o) => o.handle.startsWith(mq.toLowerCase()))
          .slice(0, 6);
  const hiIdx = Math.min(hi, Math.max(options.length - 1, 0));

  const pick = (handle: string) => {
    props.setDraft(props.draft.replace(/@[a-z0-9_-]*$/i, `@${handle} `));
    setHi(0);
    ta.current?.focus();
  };

  const submit = () => {
    const text = props.draft.trim();
    if (!text || props.busy) return;
    props.onSend(text, target);
  };

  const current =
    target === "auto"
      ? { label: "Flock decides", icon: <Sparkles size={14} className="text-accent" /> }
      : target === "all"
        ? { label: "Everyone", icon: <Users size={14} /> }
        : (() => {
            const a = props.agents.find((x) => x.handle === target);
            return { label: a?.name ?? target, icon: a ? <AgentAvatar name={a.name} color={a.color} size={16} /> : null };
          })();

  return (
    <div className="relative mx-auto w-full max-w-3xl">
      {options.length > 0 && (
        <div className="rise absolute bottom-full left-0 mb-2 w-64 overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-xl">
          {options.map((o, i) => (
            <button
              key={o.handle}
              onMouseDown={(e) => { e.preventDefault(); pick(o.handle); }}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm ${i === hiIdx ? "bg-surface-2" : ""}`}
            >
              <AgentAvatar name={o.name} color={o.color} size={20} />
              <span>{o.name}</span>
              <span className="ml-auto text-xs text-faint">@{o.handle}</span>
            </button>
          ))}
        </div>
      )}

      <div className="rounded-t-2xl border border-b-0 border-line bg-surface/90 p-2 shadow-[0_-8px_40px_-20px_var(--accent)] backdrop-blur transition focus-within:border-line-strong">
        <textarea
          ref={ta}
          value={props.draft}
          onChange={(e) => { props.setDraft(e.target.value); setHi(0); }}
          onKeyDown={(e) => {
            if (options.length) {
              if (e.key === "ArrowDown") { e.preventDefault(); setHi((hiIdx + 1) % options.length); return; }
              if (e.key === "ArrowUp") { e.preventDefault(); setHi((hiIdx - 1 + options.length) % options.length); return; }
              if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); pick(options[hiIdx].handle); return; }
            }
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); }
          }}
          rows={1}
          id="composer"
          aria-label="Message input"
          placeholder="Message the flock…  (type @ to call one agent)"
          className="block max-h-60 min-h-[52px] w-full resize-none bg-transparent px-3 pt-3 text-[15px] leading-relaxed text-fg outline-none placeholder:text-faint"
        />
        <div className="flex items-center gap-2 px-1 pt-1">
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setOpen(!open)}
              className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-sm text-muted transition hover:bg-surface-2 hover:text-fg"
            >
              {current.icon}
              <span className="font-medium">{current.label}</span>
              <ChevronDown size={14} className={`transition ${open ? "rotate-180" : ""}`} />
            </button>
            {open && (
              <div className="rise absolute bottom-full left-0 mb-2 w-72 overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-xl">
                <MenuItem active={target === "auto"} onClick={() => { setTarget("auto"); setOpen(false); }}
                  icon={<Sparkles size={16} className="text-accent" />} title="Flock decides" sub="The router picks who should answer" />
                <MenuItem active={target === "all"} onClick={() => { setTarget("all"); setOpen(false); }}
                  icon={<Users size={16} />} title="Everyone" sub="Every agent answers, in turn" />
                <div className="my-1 h-px bg-line" />
                {props.agents.map((a) => (
                  <MenuItem key={a.id} active={target === a.handle} onClick={() => { setTarget(a.handle); setOpen(false); }}
                    icon={<AgentAvatar name={a.name} color={a.color} size={20} />} title={a.name}
                    sub={a.model === "default" ? "default model" : a.model.replace(/^[^:]+:/, "")} />
                ))}
                {props.agents.length === 0 && <p className="px-3 py-2 text-xs text-faint">No agents in this chat.</p>}
              </div>
            )}
          </div>
          <span className="hidden truncate text-xs text-faint xl:block">Enter to send · Shift+Enter for a new line</span>
          <div className="ml-auto">
            {props.busy ? (
              <button type="button" onClick={props.onStop} aria-label="Stop"
                className="grid size-9 place-items-center rounded-xl bg-surface-2 text-fg transition hover:bg-line-strong">
                <Square size={14} fill="currentColor" />
              </button>
            ) : (
              <button type="button" onClick={submit} disabled={!props.draft.trim()} aria-label="Send"
                className="ember grid size-9 place-items-center rounded-xl transition hover:brightness-110 disabled:opacity-35 disabled:hover:brightness-100">
                <ArrowUp size={18} strokeWidth={2.5} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function MenuItem({ active, onClick, icon, title, sub }: { active: boolean; onClick: () => void; icon: React.ReactNode; title: string; sub: string }) {
  return (
    <button onClick={onClick} className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition hover:bg-surface-2 ${active ? "bg-surface-2" : ""}`}>
      <span className="grid w-5 place-items-center">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block truncate text-xs text-faint">{sub}</span>
      </span>
      {active && <Check size={15} className="text-accent" />}
    </button>
  );
}
