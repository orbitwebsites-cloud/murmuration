"use client";

import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { ArrowUp, Square, ChevronDown, Users, Paperclip, X, FileText } from "lucide-react";
import { toast } from "sonner";
import type { Agent } from "@/lib/client";
import { ATTACH, type Attachment } from "@/lib/attachments";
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
  onSend: (text: string, target: Target, attachments: Attachment[]) => void;
  onStop: () => void;
};

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|ya?ml|toml|xml|html?|css|scss|js|jsx|ts|tsx|mjs|cjs|py|rb|go|rs|java|kt|swift|c|h|cpp|hpp|cs|php|sh|ps1|sql|log|env\.example|ini|cfg|conf)$/i;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const MAX_SIDE = 1600;

const readAs = (file: Blob, how: "text" | "url") =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    if (how === "text") r.readAsText(file);
    else r.readAsDataURL(file);
  });

/** Images over ~1 MB or wider than 1600px are re-encoded as JPEG so the message stays small enough to send. */
async function toImage(file: File): Promise<string> {
  const url = await readAs(file, "url");
  const img = new Image();
  await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
  const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  if (scale === 1 && url.length <= ATTACH.maxImageChars * 0.7) return url;
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85);
}

export async function filesToAttachments(files: File[], already: number): Promise<Attachment[]> {
  const out: Attachment[] = [];
  for (const file of files) {
    if (already + out.length >= ATTACH.maxFiles) { toast.error(`Up to ${ATTACH.maxFiles} files per message`); break; }
    try {
      if (IMAGE_TYPES.includes(file.type)) {
        const data = await toImage(file);
        if (data.length > ATTACH.maxImageChars) { toast.error(`${file.name} is too large`); continue; }
        out.push({ name: file.name || "pasted image", type: data.slice(5, data.indexOf(";")), size: file.size, data });
      } else if (file.type.startsWith("text/") || TEXT_EXT.test(file.name)) {
        const text = await readAs(file, "text");
        if (text.length > ATTACH.maxTextChars) { toast.error(`${file.name} is over ${ATTACH.maxTextChars.toLocaleString()} characters`); continue; }
        out.push({ name: file.name, type: file.type || "text/plain", size: file.size, text });
      } else {
        toast.error(`${file.name}: images and text or code files only. For PDFs and folders, add them to a project.`);
      }
    } catch {
      toast.error(`Couldn't read ${file.name}`);
    }
  }
  return out;
}

export function AttachmentChips({ items, onRemove }: { items: Attachment[]; onRemove?: (i: number) => void }) {
  if (!items.length) return null;
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Attachments">
      {items.map((a, i) => (
        <li key={i} className="group/att relative">
          {a.data ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={a.data} alt={a.name} className="size-16 rounded-lg border object-cover" />
          ) : (
            <div className="flex h-16 max-w-52 items-center gap-2 rounded-lg border bg-secondary/50 px-3">
              <FileText className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0">
                <span className="block truncate text-sm">{a.name}</span>
                <span className="block text-xs text-faint">{a.size < 1024 ? `${a.size} B` : `${Math.round(a.size / 1024)} KB`}</span>
              </span>
            </div>
          )}
          {onRemove && (
            <button
              type="button"
              onClick={() => onRemove(i)}
              aria-label={`Remove ${a.name}`}
              className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full border bg-popover text-muted-foreground hover:text-foreground pointer-coarse:size-8"
            >
              <X className="size-3" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

const short = (m: string) => (m === "default" ? "default model" : (m.replace(/^[^:]+:/, "").split("/").pop() ?? m));

export const Composer = forwardRef<ComposerHandle, Props>(function Composer(props, ref) {
  const [hi, setHi] = useState(0);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [dragging, setDragging] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  const addFiles = async (list: File[]) => {
    if (!list.length) return;
    const added = await filesToAttachments(list, files.length);
    if (added.length) setFiles((f) => [...f, ...added]);
  };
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
    if ((!text && !files.length) || props.busy) return;
    props.onSend(text, props.target, files);
    setFiles([]);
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

      <div
        className={cn("rounded-t-xl border border-b-0 bg-card p-2 transition-colors focus-within:border-[#333]", dragging && "border-foreground/40")}
        onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles([...e.dataTransfer.files]); }}
      >
        {files.length > 0 && <div className="px-2 pt-2 pb-1"><AttachmentChips items={files} onRemove={(i) => setFiles((f) => f.filter((_, j) => j !== i))} /></div>}
        <textarea
          ref={ta}
          id="composer"
          value={props.draft}
          onChange={(e) => { props.setDraft(e.target.value); setHi(0); }}
          onPaste={(e) => {
            const pasted = [...e.clipboardData.files];
            if (pasted.length) { e.preventDefault(); addFiles(pasted); }
          }}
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
          placeholder={dragging ? "Drop to attach" : "Message the flock. Type @ to ask one agent."}
          className="block field-sizing-content max-h-60 min-h-12 w-full resize-none bg-transparent px-2.5 pt-2 text-[15px] leading-relaxed outline-none placeholder:text-faint focus-visible:outline-none"
        />
        <div className="flex items-center gap-2 pt-1">
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            accept="image/png,image/jpeg,image/webp,image/gif,text/*,.md,.csv,.json,.yaml,.yml,.ts,.tsx,.js,.jsx,.py,.go,.rs,.java,.sql,.sh,.ps1,.html,.css"
            onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = ""; }}
          />
          <Button variant="ghost" size="icon" className="size-11 text-muted-foreground md:size-8" onClick={() => picker.current?.click()} aria-label="Attach images or files">
            <Paperclip />
          </Button>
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
              <Button size="icon" className="size-11 md:size-8" onClick={submit} disabled={!props.draft.trim() && !files.length} aria-label="Send message">
                <ArrowUp className="size-4" strokeWidth={2.5} />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});
