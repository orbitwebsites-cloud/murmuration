"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ExternalLink, Search } from "lucide-react";
import { toast } from "sonner";
import { api, type ProviderStatus, type ProvidersState } from "@/lib/client";
import { PROVIDERS, type ProviderDef } from "@/lib/providers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ModelPicker, clearModelCache } from "./ModelPicker";
import { cn } from "@/lib/utils";

function statusText(s?: ProviderStatus) {
  if (!s) return "Not connected";
  if (s.source === "app") return `Key saved in app, ends in ${s.keyHint}`;
  if (s.source === "env") return `Key from environment, ends in ${s.keyHint}`;
  if (s.source === "local") return "Runs on your machine, no key needed";
  return "Not connected";
}

export function ProvidersDialog(props: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  state: ProvidersState | null;
  loading: boolean;
  onChanged: () => void;
}) {
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const statuses = useMemo(() => props.state?.providers ?? [], [props.state]);
  const byId = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return PROVIDERS.filter((p) => !needle || p.name.toLowerCase().includes(needle) || p.id.includes(needle))
      // Connected ones first; otherwise keep catalog order.
      .sort((a, b) => Number(!!byId.get(b.id)?.connected && !b.local) - Number(!!byId.get(a.id)?.connected && !a.local));
  }, [q, byId]);

  const connectedCount = statuses.filter((s) => s.source === "app" || s.source === "env").length;

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Providers</DialogTitle>
          <DialogDescription>
            Connect the AI providers your agents run on. Keys are encrypted on the server and never sent back to the browser.
            {props.state && ` ${connectedCount} connected.`}
          </DialogDescription>
        </DialogHeader>

        <DefaultModel state={props.state} statuses={statuses} onChanged={props.onChanged} />

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-faint" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${PROVIDERS.length} providers`} aria-label="Search providers" className="pl-8" />
        </div>

        {props.loading && !props.state ? (
          <p className="py-6 text-center text-sm text-faint">Loading providers…</p>
        ) : list.length === 0 ? (
          <p className="py-6 text-center text-sm text-faint">No provider matches “{q}”.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {list.map((p) => (
              <ProviderRow
                key={p.id}
                def={p}
                status={byId.get(p.id)}
                open={openId === p.id}
                onToggle={() => setOpenId((o) => (o === p.id ? null : p.id))}
                onChanged={props.onChanged}
              />
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DefaultModel(props: { state: ProvidersState | null; statuses: ProviderStatus[]; onChanged: () => void }) {
  const saved = props.state?.defaultModel || "";
  const [value, setValue] = useState<string | null>(null);
  const current = value ?? (saved || "mock:demo");
  const dirty = value !== null && value !== (saved || "mock:demo");
  const valid = current === "mock:demo" || /^[a-z0-9_-]+:.+$/i.test(current);

  return (
    <section className="grid gap-2 rounded-lg border p-3" aria-labelledby="dm-label">
      <div>
        <p id="dm-label" className="text-sm font-medium">Default model</p>
        <p className="text-xs text-faint">
          Agents set to “Default model” use this.
          {!saved && props.state?.envDefaultModel ? ` Now using ${props.state.envDefaultModel} from the environment.` : ""}
        </p>
      </div>
      <ModelPicker value={current} onChange={setValue} statuses={props.statuses} />
      {dirty && (
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => setValue(null)}>Cancel</Button>
          <Button
            size="sm"
            disabled={!valid}
            onClick={async () => {
              try {
                await api("/api/providers", { method: "POST", body: { defaultModel: current === "mock:demo" ? "" : current } });
                toast.success("Default model saved");
                setValue(null);
                props.onChanged();
              } catch (e) {
                toast.error((e as Error).message);
              }
            }}
          >
            Save default
          </Button>
        </div>
      )}
    </section>
  );
}

function ProviderRow(props: { def: ProviderDef; status?: ProviderStatus; open: boolean; onToggle: () => void; onChanged: () => void }) {
  const { def, status } = props;
  const [key, setKey] = useState("");
  const [base, setBase] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "test" | "remove" | null>(null);
  const live = status?.source === "app" || status?.source === "env" || status?.source === "local";
  const baseValue = base ?? (status?.customBaseUrl ? status.baseUrl : "");

  async function save() {
    setBusy("save");
    try {
      await api("/api/providers", {
        method: "PUT",
        body: { id: def.id, ...(key.trim() ? { apiKey: key.trim() } : {}), ...(base !== null ? { baseUrl: base.trim() || null } : {}) },
      });
      setKey("");
      setBase(null);
      clearModelCache(def.id);
      props.onChanged();
      toast.success(`${def.name} saved`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function test() {
    setBusy("test");
    try {
      clearModelCache(def.id);
      const r = await api<{ models: string[] }>(`/api/providers/models?id=${encodeURIComponent(def.id)}`);
      toast.success(`${def.name} works: ${r.models.length} models available`);
    } catch (e) {
      toast.error(`${def.name}: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  }

  async function removeKey() {
    setBusy("remove");
    try {
      await api("/api/providers", { method: "PUT", body: { id: def.id, apiKey: null } });
      clearModelCache(def.id);
      props.onChanged();
      toast.success(`Removed the key saved for ${def.name}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const panelId = `prov-${def.id}`;
  return (
    <li>
      <button
        onClick={props.onToggle}
        aria-expanded={props.open}
        aria-controls={panelId}
        className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-secondary/60"
      >
        <span aria-hidden className={cn("size-2 shrink-0 rounded-full", live ? "bg-foreground" : "border border-faint")} />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{def.name}</span>
          <span className="block truncate text-xs text-faint">{statusText(status)}</span>
        </span>
        <ChevronDown className={cn("size-4 shrink-0 text-faint transition-transform", props.open && "rotate-180")} />
      </button>

      {props.open && (
        <form
          id={panelId}
          className="grid gap-3 border-t bg-background/40 px-3 py-3"
          onSubmit={(e) => { e.preventDefault(); save(); }}
        >
          {!def.local || def.id === "compat" ? (
            <div className="grid gap-1.5">
              <Label htmlFor={`${panelId}-key`}>API key</Label>
              <Input
                id={`${panelId}-key`}
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder={status?.source === "app" ? `Saved, ends in ${status.keyHint}. Paste to replace.` : status?.source === "env" ? `Using ${def.env} from the environment. Paste to override.` : "Paste your key"}
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
              <p className="text-xs text-faint">
                Or set <code className="font-mono">{def.env}</code> in your environment.
                {def.keyUrl && (
                  <> <a href={def.keyUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted-foreground underline underline-offset-2 hover:text-foreground">Get a key <ExternalLink className="size-3" /></a></>
                )}
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Runs locally. Start {def.name}, then test the connection.</p>
          )}

          <div className="grid gap-1.5">
            <Label htmlFor={`${panelId}-base`}>Base URL <span className="font-normal text-faint">(optional)</span></Label>
            <Input
              id={`${panelId}-base`}
              className="font-mono"
              placeholder={def.baseURL}
              value={baseValue}
              onChange={(e) => setBase(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" disabled={busy !== null || (!key.trim() && base === null)}>
              {busy === "save" ? "Saving…" : "Save"}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={test} disabled={busy !== null || !live}>
              {busy === "test" ? "Testing…" : "Test connection"}
            </Button>
            {status?.source === "app" && (
              <Button type="button" size="sm" variant="ghost" className="ml-auto text-destructive" onClick={removeKey} disabled={busy !== null}>
                Remove saved key
              </Button>
            )}
          </div>
        </form>
      )}
    </li>
  );
}
