"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ChevronDown, Copy, Cpu, Plus, Server, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, type EnvironmentInfo, type Health } from "@/lib/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { selectClass } from "./ModelPicker";
import { cn } from "@/lib/utils";

type Kind = "machine" | "models";
type Draft = { name: string; url: string; token: string; policy: string; allowlist: string };
const emptyDraft = (kind: Kind): Draft => ({ name: "", url: kind === "machine" ? "http://" : "http://", token: "", policy: "approve", allowlist: "ls\ngit status\ngit diff\npwd" });

const POLICIES = [
  { id: "approve", label: "Ask before every command and file write" },
  { id: "allowlist", label: "Run listed commands, ask for the rest" },
  { id: "auto", label: "Run everything (throwaway machines only)" },
];

function CopyLine({ text, label }: { text: string; label: string }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="flex items-start gap-2 rounded-md border bg-black/40 px-2.5 py-2">
      <code className="min-w-0 flex-1 font-mono text-xs break-all">{text}</code>
      <button
        type="button"
        aria-label={`Copy ${label}`}
        onClick={() => { navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1400); }}
        className="grid size-7 shrink-0 place-items-center rounded text-faint hover:bg-secondary hover:text-foreground"
      >
        {ok ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      </button>
    </div>
  );
}

/** The three steps to put the runner on a machine. The token is only known right after create or rotate. */
function SetupSteps({ token, url }: { token: string; url: string }) {
  const [os, setOs] = useState<"unix" | "win">("unix");
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const port = (() => { try { return new URL(url).port || "7717"; } catch { return "7717"; } })();
  const portFlag = port === "7717" ? "" : ` --port ${port}`;
  return (
    <div className="grid gap-2.5 rounded-lg border p-3">
      <div className="flex items-center gap-2">
        <p className="flex-1 text-sm font-medium">Set up the machine</p>
        <div role="tablist" aria-label="Machine type" className="flex gap-1">
          {(["unix", "win"] as const).map((o) => (
            <button key={o} role="tab" aria-selected={os === o} type="button" onClick={() => setOs(o)}
              className={cn("rounded px-2 py-1 text-xs", os === o ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}>
              {o === "unix" ? "macOS / Linux" : "Windows"}
            </button>
          ))}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        1. Install <a className="underline underline-offset-2 hover:text-foreground" href="https://tailscale.com/download" target="_blank" rel="noreferrer">Tailscale</a> on
        the machine and on the computer running Murmuration, then sign both in to the same tailnet. Node 18 or newer is needed too.
      </p>
      <p className="text-xs text-muted-foreground">2. Download the runner:</p>
      <CopyLine label="download command" text={os === "unix" ? `curl -fsSL ${origin}/murmuration-runner.mjs -o murmuration-runner.mjs` : `iwr ${origin}/murmuration-runner.mjs -OutFile murmuration-runner.mjs`} />
      <p className="text-xs text-muted-foreground">3. Start it in the folder agents should work in. It prints the address to use above:</p>
      <CopyLine
        label="start command"
        text={os === "unix" ? `MURMURATION_TOKEN=${token} node murmuration-runner.mjs --root ~/work${portFlag}` : `$env:MURMURATION_TOKEN="${token}"; node murmuration-runner.mjs --root $HOME\\work${portFlag}`}
      />
      <p className="text-xs text-faint">This token is shown once. Keep it private: with approvals off it lets someone run commands on that machine.</p>
    </div>
  );
}

function EnvForm(props: { kind: Kind; initial: Draft; editing: boolean; onSubmit: (d: Draft) => Promise<void>; onCancel: () => void }) {
  const [d, setD] = useState(props.initial);
  const [busy, setBusy] = useState(false);
  const isMachine = props.kind === "machine";
  return (
    <form
      className="grid gap-3 rounded-lg border p-3"
      onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await props.onSubmit(d); } finally { setBusy(false); } }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="env-name">Name</Label>
          <Input id="env-name" autoFocus value={d.name} maxLength={60} placeholder={isMachine ? "Home server" : "GPU box"} onChange={(e) => setD({ ...d, name: e.target.value })} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="env-url">Address</Label>
          <Input id="env-url" className="font-mono" value={d.url} placeholder={isMachine ? "http://100.101.102.103:7717" : "http://gpu-box.tail1234.ts.net:11434/v1"} onChange={(e) => setD({ ...d, url: e.target.value })} />
        </div>
      </div>
      <p className="-mt-1 text-xs text-faint">
        {isMachine
          ? "The runner prints this when it starts. A Tailscale IP (100.x) or MagicDNS name (machine.tailnet.ts.net) works from anywhere on your tailnet."
          : "Any OpenAI-compatible server: Ollama (port 11434, add /v1), LM Studio (1234/v1), vLLM or llama.cpp."}
      </p>
      {isMachine ? (
        <>
          <div className="grid gap-1.5">
            <Label htmlFor="env-policy">When agents want to change something</Label>
            <select id="env-policy" className={selectClass} value={d.policy} onChange={(e) => setD({ ...d, policy: e.target.value })}>
              {POLICIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </div>
          {d.policy === "allowlist" && (
            <div className="grid gap-1.5">
              <Label htmlFor="env-allow">Commands that run without asking, one per line</Label>
              <Textarea id="env-allow" rows={4} className="font-mono text-xs" value={d.allowlist} onChange={(e) => setD({ ...d, allowlist: e.target.value })} />
              <p className="text-xs text-faint">A command matches when it starts with a line. Anything with ; &amp;&amp; | &gt; or $ always asks first. Listing and reading files never asks.</p>
            </div>
          )}
        </>
      ) : (
        <div className="grid gap-1.5">
          <Label htmlFor="env-key">API key <span className="font-normal text-faint">(optional{props.editing ? ", leave empty to keep" : ""})</span></Label>
          <Input id="env-key" type="password" autoComplete="off" value={d.token} onChange={(e) => setD({ ...d, token: e.target.value })} />
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={props.onCancel}>Cancel</Button>
        <Button type="submit" disabled={busy || !d.name.trim() || d.url.trim().length < 10}>
          {props.editing ? "Save" : isMachine ? "Add machine" : "Add model server"}
        </Button>
      </div>
    </form>
  );
}

function EnvRow(props: { env: EnvironmentInfo; onChanged: () => void }) {
  const { env } = props;
  const [health, setHealth] = useState<Health | null>(null);
  const [checking, setChecking] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const isMachine = env.kind === "machine";

  const check = useCallback(async () => {
    setChecking(true);
    try { setHealth(await api<Health>(`/api/environments/health?id=${encodeURIComponent(env.id)}`)); }
    catch (e) { setHealth({ ok: false, ms: 0, error: (e as Error).message }); }
    finally { setChecking(false); }
  }, [env.id]);

  useEffect(() => { const t = setTimeout(check, 0); return () => clearTimeout(t); }, [check]);

  const detail = health?.detail as { platform?: string; root?: string; models?: number; tailscale?: { dnsName?: string | null } } | undefined;
  const status = checking && !health ? "Checking…" : health?.ok
    ? isMachine ? `Online · ${detail?.platform === "win32" ? "Windows" : detail?.platform ?? ""} · ${detail?.root ?? ""} · ${health.ms} ms` : `Online · ${detail?.models ?? 0} models · ${health.ms} ms`
    : health?.error ?? "";

  return (
    <li className="flex min-w-0 flex-col gap-2 py-3">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-secondary">
          {isMachine ? <Server className="size-4" /> : <Cpu className="size-4" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2">
            <span className="font-medium">{env.name}</span>
            <span className={cn("size-1.5 rounded-full", health?.ok ? "bg-foreground" : "border border-faint")} aria-hidden />
            {env.tailscale && <span className="text-xs text-faint">Tailscale</span>}
          </div>
          <p className="truncate font-mono text-xs text-muted-foreground">{env.url}</p>
          <p role="status" className={cn("mt-0.5 truncate text-xs", health && !health.ok ? "text-destructive" : "text-faint")}>{status}</p>
          {isMachine && <p className="text-xs text-faint">{POLICIES.find((p) => p.id === env.policy)?.label}</p>}
        </div>
        <div className="flex shrink-0 gap-1">
          <Button variant="ghost" size="sm" onClick={check} disabled={checking}>Test</Button>
          <Button variant="ghost" size="sm" onClick={() => setEditing((v) => !v)} aria-expanded={editing}>
            Edit <ChevronDown className={cn("transition-transform", editing && "rotate-180")} />
          </Button>
        </div>
      </div>
      {editing && (
        <div className="grid gap-2 sm:pl-11">
          <EnvForm
            kind={env.kind as Kind}
            editing
            initial={{ name: env.name, url: env.url, token: "", policy: env.policy, allowlist: env.allowlist }}
            onCancel={() => setEditing(false)}
            onSubmit={async (d) => {
              try {
                await api("/api/environments", {
                  method: "PATCH",
                  body: { id: env.id, name: d.name, url: d.url, policy: d.policy, allowlist: d.allowlist, ...(d.token ? { token: d.token } : {}) },
                });
                toast.success("Saved");
                setEditing(false);
                props.onChanged();
              } catch (e) { toast.error((e as Error).message); }
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            {isMachine && (
              <Button variant="secondary" size="sm" onClick={async () => {
                try {
                  const r = await api<{ token: string }>("/api/environments", { method: "PATCH", body: { id: env.id, rotateToken: true } });
                  setToken(r.token);
                  toast.success("New token made. Restart the runner with it.");
                } catch (e) { toast.error((e as Error).message); }
              }}>New runner token</Button>
            )}
            {confirmDelete ? (
              <span className="flex items-center gap-2 text-sm">
                Remove {env.name}?
                <Button size="sm" variant="destructive" onClick={async () => {
                  try { await api(`/api/environments?id=${encodeURIComponent(env.id)}`, { method: "DELETE" }); toast.success("Removed"); props.onChanged(); }
                  catch (e) { toast.error((e as Error).message); }
                }}>Remove</Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>Keep</Button>
              </span>
            ) : (
              <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setConfirmDelete(true)}><Trash2 /> Remove</Button>
            )}
          </div>
        </div>
      )}
      {token && <div className="sm:pl-11"><SetupSteps token={token} url={env.url} /></div>}
    </li>
  );
}

export function EnvironmentsDialog(props: { open: boolean; onOpenChange: (o: boolean) => void; envs: EnvironmentInfo[] | null; onChanged: () => void }) {
  const [adding, setAdding] = useState<Kind | null>(null);
  const [created, setCreated] = useState<{ token: string; url: string } | null>(null);

  useEffect(() => {
    if (props.open) return;
    const t = setTimeout(() => { setAdding(null); setCreated(null); }, 200);
    return () => clearTimeout(t);
  }, [props.open]);

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-x-hidden overflow-y-auto sm:max-w-2xl [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle>Environments</DialogTitle>
          <DialogDescription>
            Machines your agents can work on, and model servers they can run on. Connect them over Tailscale so they stay off the public internet.
          </DialogDescription>
        </DialogHeader>

        <p className="rounded-md bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
          The computer running Murmuration has to be on the same tailnet as the machines. A copy hosted on Vercel cannot reach 100.x addresses; run Murmuration on a machine in your tailnet instead.
        </p>

        {props.envs === null ? (
          <p className="py-4 text-sm text-faint">Loading…</p>
        ) : props.envs.length === 0 && !adding ? (
          <p className="py-4 text-sm text-muted-foreground">Nothing added yet. Add a machine to let agents run commands and edit files on it, or a model server to use your own GPU.</p>
        ) : (
          <ul className="min-w-0 divide-y">{props.envs.map((e) => <EnvRow key={e.id} env={e} onChanged={props.onChanged} />)}</ul>
        )}

        {created && <SetupSteps token={created.token} url={created.url} />}

        {adding ? (
          <EnvForm
            kind={adding}
            editing={false}
            initial={emptyDraft(adding)}
            onCancel={() => setAdding(null)}
            onSubmit={async (d) => {
              try {
                const r = await api<{ token: string | null }>("/api/environments", {
                  method: "POST",
                  body: { kind: adding, name: d.name, url: d.url, policy: d.policy, allowlist: d.allowlist, ...(d.token ? { token: d.token } : {}) },
                });
                if (r.token) setCreated({ token: r.token, url: d.url });
                toast.success(adding === "machine" ? "Machine added. Start the runner to connect it." : "Model server added. Pick it in an agent's model.");
                setAdding(null);
                props.onChanged();
              } catch (e) { toast.error((e as Error).message); }
            }}
          />
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => { setCreated(null); setAdding("machine"); }}><Plus /> Add machine</Button>
            <Button variant="secondary" onClick={() => { setCreated(null); setAdding("models"); }}><Plus /> Add model server</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
