"use client";

import { useState } from "react";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, type Agent, type ProviderStatus } from "@/lib/client";
import { ModelPicker } from "./ModelPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AgentAvatar } from "./brand";
import { cn } from "@/lib/utils";

// Agent colors are the only hues in the app, so they are picked to stay distinct on black.
const SWATCHES = ["#3b82f6", "#ef4444", "#22c55e", "#a855f7", "#ec4899", "#eab308", "#14b8a6", "#f97316"];

const TEMPLATES = [
  { name: "Coder", handle: "coder", color: "#14b8a6", persona: "You are Coder. You write correct, minimal code with short explanations, and point out edge cases." },
  { name: "Writer", handle: "writer", color: "#ec4899", persona: "You are Writer. You turn rough ideas into clear, plain-language copy." },
  { name: "Analyst", handle: "analyst", color: "#eab308", persona: "You are Analyst. You break problems into numbers, estimate, and state your assumptions." },
];

export function FlockDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agents: Agent[];
  memberIds: Set<string>;
  roomId: string | null;
  onChanged: () => void;
  onToggleMember: (a: Agent, inRoom: boolean) => void;
  statuses: ProviderStatus[];
  onProviders: () => void;
}) {
  const [editing, setEditing] = useState<Partial<Agent> | null>(null);

  return (
    <Dialog open={props.open} onOpenChange={(o) => { props.onOpenChange(o); if (!o) setEditing(null); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        {editing ? (
          <AgentForm agent={editing} statuses={props.statuses} onProviders={props.onProviders} onBack={() => setEditing(null)} onSaved={() => { setEditing(null); props.onChanged(); }} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Agents</DialogTitle>
              <DialogDescription>
                Each agent is a persona on a model you choose.{props.roomId ? " Choose who is in this chat." : " New chats include all of them."}
              </DialogDescription>
            </DialogHeader>

            <ul className="divide-y rounded-lg border">
              {props.agents.map((a) => {
                const inRoom = props.memberIds.has(a.id);
                return (
                  <li key={a.id} className="flex items-start gap-3 p-3">
                    <AgentAvatar name={a.name} color={a.color} size={32} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{a.name} <span className="font-mono text-xs font-normal text-faint">@{a.handle}</span></p>
                      <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{a.persona}</p>
                      <p className="mt-1 truncate font-mono text-xs text-faint">{a.model}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setEditing(a)}>Edit</Button>
                      {props.roomId && (
                        <Button variant={inRoom ? "secondary" : "outline"} size="sm" onClick={() => props.onToggleMember(a, inRoom)} aria-pressed={inRoom}>
                          {inRoom ? "In chat" : "Add"}
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
              {props.agents.length === 0 && <li className="p-4 text-sm text-faint">No agents yet.</li>}
            </ul>

            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => setEditing({ color: SWATCHES[props.agents.length % SWATCHES.length], model: "default" })}>
                <Plus /> New agent
              </Button>
              {TEMPLATES.filter((t) => !props.agents.some((a) => a.handle === t.handle)).map((t) => (
                <Button key={t.handle} variant="outline" onClick={() => setEditing({ ...t, model: "default" })}>
                  <AgentAvatar name={t.name} color={t.color} size={16} /> {t.name}
                </Button>
              ))}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AgentForm({ agent, onBack, onSaved, statuses, onProviders }: { agent: Partial<Agent>; onBack: () => void; onSaved: () => void; statuses: ProviderStatus[]; onProviders: () => void }) {
  const [f, setF] = useState({
    name: agent.name ?? "",
    handle: agent.handle ?? "",
    model: agent.model ?? "default",
    persona: agent.persona ?? "",
    color: agent.color ?? SWATCHES[0],
    priceInPerM: agent.priceInPerM ?? 0,
    priceOutPerM: agent.priceOutPerM ?? 0,
  });
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function save() {
    setSaving(true);
    try {
      const body = { ...f, handle: f.handle || f.name.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 24) };
      if (agent.id) await api("/api/agents", { method: "PATCH", body: { id: agent.id, ...body } });
      else await api("/api/agents", { method: "POST", body });
      toast.success(agent.id ? `${f.name} updated` : `${f.name} joined the flock`);
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  async function remove() {
    if (!agent.id) return;
    try {
      await api(`/api/agents?id=${agent.id}`, { method: "DELETE" });
      toast.success(`${agent.name} removed`);
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const valid = f.name.trim().length > 0 && f.persona.trim().length >= 10;

  return (
    <>
      <DialogHeader>
        <button onClick={onBack} className="mb-1 flex w-fit items-center gap-1.5 rounded text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> All agents
        </button>
        <DialogTitle>{agent.id ? `Edit ${agent.name}` : "New agent"}</DialogTitle>
        <DialogDescription>Name it, give it a persona, and pick the model it runs on.</DialogDescription>
      </DialogHeader>

      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (valid) save(); }}>
        <div className="flex items-end gap-3">
          <AgentAvatar name={f.name || "?"} color={f.color} size={40} />
          <div className="grid flex-1 gap-1.5">
            <Label htmlFor="ag-name">Name</Label>
            <Input id="ag-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Scout" />
          </div>
          <div className="grid flex-1 gap-1.5">
            <Label htmlFor="ag-handle">Handle</Label>
            <Input id="ag-handle" className="font-mono" value={f.handle} onChange={(e) => setF({ ...f, handle: e.target.value.toLowerCase() })} placeholder="scout" />
          </div>
        </div>

        <fieldset>
          <legend className="mb-2 text-sm font-medium">Color</legend>
          <div className="flex gap-2">
            {SWATCHES.map((c) => (
              <button
                type="button"
                key={c}
                aria-label={`Color ${c}`}
                aria-pressed={f.color === c}
                onClick={() => setF({ ...f, color: c })}
                className={cn("size-6 rounded-full transition", f.color === c ? "ring-2 ring-foreground ring-offset-2 ring-offset-popover" : "opacity-70 hover:opacity-100")}
                style={{ background: c }}
              />
            ))}
          </div>
        </fieldset>

        <div className="grid gap-1.5">
          <Label htmlFor="ag-model-provider">Model</Label>
          <ModelPicker idPrefix="ag-model" value={f.model} onChange={(model) => setF({ ...f, model })} statuses={statuses} allowDefault />
          <p className="text-xs text-faint">
            Missing a provider? <button type="button" onClick={onProviders} className="underline underline-offset-2 hover:text-foreground">Connect it in Providers</button>.
          </p>
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="ag-persona">Persona</Label>
          <Textarea id="ag-persona" className="min-h-28" value={f.persona} onChange={(e) => setF({ ...f, persona: e.target.value })} placeholder="Who is this agent and how should it act in a group?" />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="ag-in">$ per 1M input tokens</Label>
            <Input id="ag-in" type="number" step="0.01" min="0" value={f.priceInPerM} onChange={(e) => setF({ ...f, priceInPerM: Number(e.target.value) })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ag-out">$ per 1M output tokens</Label>
            <Input id="ag-out" type="number" step="0.01" min="0" value={f.priceOutPerM} onChange={(e) => setF({ ...f, priceOutPerM: Number(e.target.value) })} />
          </div>
        </div>

        <div className="flex items-center gap-2 pt-2">
          {agent.id && (
            confirmDelete ? (
              <>
                <Button type="button" variant="destructive" onClick={remove}>Delete {agent.name}</Button>
                <Button type="button" variant="ghost" onClick={() => setConfirmDelete(false)}>Keep</Button>
              </>
            ) : (
              <Button type="button" variant="ghost" className="text-destructive" onClick={() => setConfirmDelete(true)}><Trash2 /> Delete</Button>
            )
          )}
          <Button type="button" variant="ghost" className="ml-auto" onClick={onBack}>Cancel</Button>
          <Button type="submit" disabled={saving || !valid}>{saving ? "Saving…" : agent.id ? "Save changes" : "Create agent"}</Button>
        </div>
      </form>
    </>
  );
}
