"use client";

import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { ArrowUp, Square, ChevronDown, Users } from "lucide-react";
import type { Agent } from "@/lib/client";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AgentAvatar, Logo } from "./brand";
import { cn } from "@/lib/utils";

export type Target = "auto" | "all" | string; // string = agent handle

export type ComposerHandle = { focus: () => void };

type Props = {
  agents: Agent[];
  busy: boolean;
  draft: string;
  setDraft: (s: string) => void;
  target: Target;
  setTarget: (t: Target) => void;
  onSend: (text: string, target: Target) => void;
  onStop: () => void;
};

const short = (m: string) => (m === "default" ? "default model" : (m.replace(/^[^:]+:/, "").split("/").pop() ?? m));

export const Composer = forwardRef<ComposerHandle, Props>(function Composer(props, ref) {
  const [hi, setHi] = useState(0);
  const ta = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => ta.current?.focus() }));

  // @mention suggestions for the word being typed at the end of the draft.
  const mq = /(?:^|\s)@([a-z0-9_-]*)$/i.exec(props.draft)?.[1];
  const options =
    mq === undefined
      ? []
      : [...props.agents.map((a) => ({ handle: a.handle, name: a.name, color: a.color })), { handle: "all", name: "Everyone", color: "#525252" }]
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
    props.onSend(text, props.target);
  };

  const picked = props.agents.find((a) => a.handle === props.target);
  const label = props.target === "auto" ? "Flock decides" : props.target === "all" ? "Everyone" : (picked?.name ?? props.target);

  return (
    <div className="relative mx-auto w-full max-w-3xl">
      {options.length > 0 && (
        <div role="listbox" aria-label="Mention an agent" className="absolute bottom-full left-2 mb-2 w-64 overflow-hidden rounded-lg border bg-popover p-1 shadow-lg">
          {options.map((o, i) => (
            <button
              key={o.handle}
              role="option"
              aria-selected={i === hiIdx}
              onMouseDown={(e) => { e.preventDefault(); pick(o.handle); }}
              className={cn("flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm", i === hiIdx && "bg-accent")}
            >
              <AgentAvatar name={o.name} color={o.color} size={20} />
              {o.name}
              <span className="ml-auto font-mono text-xs text-faint">@{o.handle}</span>
            </button>
          ))}
        </div>
      )}

      <div className="rounded-t-xl border border-b-0 bg-card p-2 transition-colors focus-within:border-[#333]">
        <textarea
          ref={ta}
          id="composer"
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
          aria-label="Message"
          placeholder="Message the flock. Type @ to ask one agent."
          className="block field-sizing-content max-h-60 min-h-12 w-full resize-none bg-transparent px-2.5 pt-2 text-[15px] leading-relaxed outline-none placeholder:text-faint focus-visible:outline-none"
        />
        <div className="flex items-center gap-2 pt-1">
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="h-11 gap-1.5 px-2 text-muted-foreground md:h-8" aria-label={`Who answers: ${label}`} />}>
              {props.target === "auto" ? <Logo size={15} /> : props.target === "all" ? <Users /> : picked ? <AgentAvatar name={picked.name} color={picked.color} size={16} /> : null}
              <span className="text-[13px] font-medium">{label}</span>
              <ChevronDown className="opacity-60" />
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" className="w-72">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Who answers</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={props.target} onValueChange={(v) => props.setTarget(v as Target)}>
                  <DropdownMenuRadioItem value="auto" className="py-2">
                    <Logo size={16} />
                    <span className="flex flex-col"><span>Flock decides</span><span className="text-xs text-faint">A router picks who should reply</span></span>
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="all" className="py-2">
                    <Users />
                    <span className="flex flex-col"><span>Everyone</span><span className="text-xs text-faint">Every agent replies, in turn</span></span>
                  </DropdownMenuRadioItem>
                  {props.agents.length > 0 && <DropdownMenuSeparator />}
                  {props.agents.map((a) => (
                    <DropdownMenuRadioItem key={a.id} value={a.handle} className="py-2">
                      <AgentAvatar name={a.name} color={a.color} size={18} />
                      <span className="flex min-w-0 flex-col"><span>{a.name}</span><span className="truncate font-mono text-xs text-faint">{short(a.model)}</span></span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          <span className="hidden truncate text-xs text-faint lg:block">Enter to send, Shift Enter for a new line</span>

          <div className="ml-auto">
            {props.busy ? (
              <Button size="icon" variant="secondary" className="size-11 md:size-8" onClick={props.onStop} aria-label="Stop replies">
                <Square className="size-3.5 fill-current" />
              </Button>
            ) : (
              <Button size="icon" className="size-11 md:size-8" onClick={submit} disabled={!props.draft.trim()} aria-label="Send message">
                <ArrowUp className="size-4" strokeWidth={2.5} />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});
