"use client";

import { useState } from "react";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { api, type Agent } from "@/lib/client";
import { Dialog, AgentAvatar, inputCls } from "./ui";

const SWATCHES = ["#ff7a45", "#3b82f6", "#22c55e", "#a855f7", "#ec4899", "#eab308", "#14b8a6", "#f43f5e"];

const TEMPLATES: { name: string; handle: string; color: string; persona: string }[] = [
  { name: "Coder", handle: "coder", color: "#14b8a6", persona: "You are Coder. You write correct, minimal code with short explanations, and point out edge cases." },
  { name: "Writer", handle: "writer", color: "#ec4899", persona: "You are Writer. You turn rough ideas into clear, punchy copy in plain language." },
  { name: "Analyst", handle: "analyst", color: "#eab308", persona: "You are Analyst. You break problems into numbers, estimate, and show your assumptions." },
];

/** Manage the flock: every agent, which ones are in the current chat, and edit/create. */
export function FlockDialog(props: {
  agents: Agent[];
  memberIds: Set<string>;
  roomId: string | null;
  onClose: () => void;
  onChanged: () => void;
  onToggleMember: (a: Agent, inRoom: boolean) => void;
}) {
  const [editing, setEditing] = useState<Partial<Agent> | null>(null);

  if (editing) {
    return (
      <Dialog title={editing.id ? `Edit ${editing.name}` : "New agent"} onClose={props.onClose} wide>
        <AgentForm agent={editing} onBack={() => setEditing(null)} onSaved={() => { setEditing(null); props.onChanged(); }} />
      </Dialog>
    );
  }

  return (
    <Dialog title="Your flock" onClose={props.onClose} wide>
      <div className="p-5">
        <p className="text-sm text-muted">
          Each agent is a persona on a model of your choice.{props.roomId ? " Toggle who's in this chat." : ""}
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {props.agents.map((a) => {
            const inRoom = props.memberIds.has(a.id);
            return (
              <div key={a.id} className="flex flex-col rounded-xl border border-line bg-surface p-4 transition hover:border-line-strong">
                <div className="flex items-center gap-3">
                  <AgentAvatar name={a.name} color={a.color} size={36} />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{a.name} <span className="text-sm font-normal text-faint">@{a.handle}</span></div>
                    <div className="truncate font-mono text-[11px] text-faint">{a.model}</div>
                  </div>
                </div>
                <p className="mt-3 line-clamp-2 text-sm text-muted">{a.persona}</p>
                <div className="mt-auto flex items-center gap-2 pt-3">
                  <button onClick={() => setEditing(a)} className="rounded-lg px-2.5 py-1 text-sm text-muted hover:bg-surface-2 hover:text-fg">Edit</button>
                  {props.roomId && (
                    <button
                      onClick={() => props.onToggleMember(a, inRoom)}
                      className={`ml-auto rounded-full px-3 py-1 text-xs font-medium transition ${inRoom ? "ember" : "border border-line text-muted hover:text-fg"}`}
                    >
                      {inRoom ? "In this chat" : "Add to chat"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          <button
            onClick={() => setEditing({ color: SWATCHES[props.agents.length % SWATCHES.length], model: "default" })}
            className="grid min-h-[150px] place-items-center rounded-xl border border-dashed border-line text-muted transition hover:border-accent hover:text-accent"
          >
            <span className="flex items-center gap-2 text-sm font-medium"><Plus size={16} /> New agent</span>
          </button>
        </div>

        <div className="mt-6 text-xs font-semibold uppercase tracking-wider text-faint">Quick start</div>
        <div className="mt-2 flex flex-wrap gap-2">
          {TEMPLATES.filter((t) => !props.agents.some((a) => a.handle === t.handle)).map((t) => (
            <button key={t.handle} onClick={() => setEditing({ ...t, model: "default" })}
              className="flex items-center gap-2 rounded-full border border-line px-3 py-1.5 text-sm text-muted hover:border-line-strong hover:text-fg">
              <AgentAvatar name={t.name} color={t.color} size={18} /> {t.name}
            </button>
          ))}
        </div>
      </div>
    </Dialog>
  );
}

function AgentForm({ agent, onBack, onSaved }: { agent: Partial<Agent>; onBack: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    name: agent.name ?? "",
    handle: agent.handle ?? "",
    model: agent.model ?? "default",
    persona: agent.persona ?? "",
    color: agent.color ?? SWATCHES[0],
    priceInPerM: agent.priceInPerM ?? 0,
    priceOutPerM: agent.priceOutPerM ?? 0,
  });
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    setErr("");
    try {
      const body = { ...f, handle: f.handle || f.name.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 24) };
      if (agent.id) await api("/api/agents", { method: "PATCH", body: { id: agent.id, ...body } });
      else await api("/api/agents", { method: "POST", body });
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  async function remove() {
    if (!agent.id || !confirm(`Delete ${agent.name}? It leaves every chat.`)) return;
    try {
      await api(`/api/agents?id=${agent.id}`, { method: "DELETE" });
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <div className="p-5">
      <button onClick={onBack} className="mb-4 flex items-center gap-1.5 text-sm text-muted hover:text-fg"><ArrowLeft size={15} /> Back to flock</button>
      <div className="flex items-start gap-4">
        <AgentAvatar name={f.name || "?"} color={f.color} size={52} />
        <div className="grid flex-1 gap-3 sm:grid-cols-2">
          <Field label="Name"><input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Scout" /></Field>
          <Field label="Handle (for @mentions)">
            <input className={inputCls} value={f.handle} onChange={(e) => setF({ ...f, handle: e.target.value.toLowerCase() })} placeholder="scout" />
          </Field>
        </div>
      </div>
      <div className="mt-4 flex gap-2">
        {SWATCHES.map((c) => (
          <button key={c} aria-label={`Color ${c}`} onClick={() => setF({ ...f, color: c })}
            className={`size-6 rounded-full transition ${f.color === c ? "ring-2 ring-fg ring-offset-2 ring-offset-panel" : "hover:scale-110"}`} style={{ background: c }} />
        ))}
      </div>
      <div className="mt-4 grid gap-4">
        <Field label="Model" hint="provider:model, e.g. openrouter:…, openai:…, anthropic:…, google:…, compat:llama3 (Ollama), mock:demo, or default">
          <input className={`${inputCls} font-mono`} value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} />
        </Field>
        <Field label="Persona" hint="Who is this agent and how should it behave in the group?">
          <textarea className={`${inputCls} h-32 resize-y`} value={f.persona} onChange={(e) => setF({ ...f, persona: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="$ per 1M input tokens"><input type="number" step="0.01" min="0" className={inputCls} value={f.priceInPerM} onChange={(e) => setF({ ...f, priceInPerM: Number(e.target.value) })} /></Field>
          <Field label="$ per 1M output tokens"><input type="number" step="0.01" min="0" className={inputCls} value={f.priceOutPerM} onChange={(e) => setF({ ...f, priceOutPerM: Number(e.target.value) })} /></Field>
        </div>
      </div>
      {err && <p className="mt-3 text-sm text-red-400">{err}</p>}
      <div className="mt-6 flex items-center gap-2">
        {agent.id && (
          <button onClick={remove} className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-red-400 hover:bg-surface-2"><Trash2 size={14} /> Delete</button>
        )}
        <button onClick={onBack} className="ml-auto rounded-lg px-4 py-2 text-sm text-muted hover:bg-surface-2">Cancel</button>
        <button onClick={save} disabled={saving || !f.name || f.persona.length < 10} className="ember rounded-lg px-5 py-2 text-sm font-semibold disabled:opacity-40">
          {saving ? "Saving…" : "Save agent"}
        </button>
      </div>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-faint">{hint}</span>}
    </label>
  );
}
