"use client";

import { useEffect, useId, useState } from "react";
import { api, type ProviderStatus } from "@/lib/client";
import { PROVIDERS, providerById, splitSpec } from "@/lib/providers";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export const selectClass =
  "h-9 w-full rounded-md border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 [&>option]:bg-popover [&>optgroup]:bg-popover";

const modelCache = new Map<string, Promise<string[]>>();
function fetchModels(provider: string) {
  if (!modelCache.has(provider)) {
    const p = api<{ models: string[] }>(`/api/providers/models?id=${encodeURIComponent(provider)}`).then((r) => r.models);
    p.catch(() => modelCache.delete(provider));
    modelCache.set(provider, p);
  }
  return modelCache.get(provider)!;
}
export const clearModelCache = (provider?: string) => (provider ? modelCache.delete(provider) : modelCache.clear());

/**
 * Picks "provider:model". The model list comes from the provider's own catalog when it is
 * connected; any id can still be typed, for models the catalog does not list.
 */
export function ModelPicker(props: {
  value: string;
  onChange: (spec: string) => void;
  statuses: ProviderStatus[];
  allowDefault?: boolean;
  idPrefix?: string;
}) {
  const uid = useId();
  const isDefault = props.value === "default";
  const { provider, model } = isDefault ? { provider: "default", model: "" } : splitSpec(props.value);
  const status = props.statuses.find((s) => s.id === provider);
  const def = providerById(provider);
  const nameOf = (id: string) => props.statuses.find((s) => s.id === id)?.name ?? providerById(id)?.name ?? id;
  const [list, setList] = useState<{ provider: string; models: string[]; error?: string } | null>(null);

  useEffect(() => {
    if (!status?.connected) return;
    let live = true;
    fetchModels(provider).then(
      (models) => live && setList({ provider, models }),
      (e: Error) => live && setList({ provider, models: [], error: e.message }),
    );
    return () => { live = false; };
  }, [provider, status?.connected]);

  const shown = list?.provider === provider ? list : null;
  const servers = props.statuses.filter((s) => s.env).map((s) => s.id);
  const connected = props.statuses.filter((s) => s.connected && !s.env).map((s) => s.id);
  const others = PROVIDERS.filter((p) => !connected.includes(p.id));

  return (
    <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <select
        id={props.idPrefix ? `${props.idPrefix}-provider` : undefined}
        aria-label="Provider"
        className={selectClass}
        value={provider}
        onChange={(e) => {
          const v = e.target.value;
          props.onChange(v === "default" ? "default" : v === "mock" ? "mock:demo" : `${v}:`);
        }}
      >
        {props.allowDefault && <option value="default">Default model</option>}
        <option value="mock">Demo (offline, no key)</option>
        {servers.length > 0 && (
          <optgroup label="Your model servers">
            {servers.map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}
          </optgroup>
        )}
        <optgroup label="Connected">
          {connected.map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}
        </optgroup>
        <optgroup label="Not connected yet">
          {others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </optgroup>
      </select>

      {provider !== "default" && provider !== "mock" && (
        <div className="grid gap-1">
          <Input
            aria-label="Model id"
            className="font-mono"
            list={`${uid}-models`}
            placeholder={def?.example ?? (status?.env ? "llama3.2" : "model id")}
            value={model}
            onChange={(e) => props.onChange(`${provider}:${e.target.value.trim()}`)}
          />
          <datalist id={`${uid}-models`}>
            {shown?.models.map((m) => <option key={m} value={m} />)}
          </datalist>
          <p className={cn("text-xs", shown?.error ? "text-destructive" : "text-faint")}>
            {!status?.connected
              ? `${nameOf(provider)} is not connected. Add its key in Providers.`
              : shown?.error
                ? `Could not list models (${shown.error}). You can still type an id.`
                : shown
                  ? `${shown.models.length} models available. Start typing to filter.`
                  : "Loading models…"}
          </p>
        </div>
      )}
    </div>
  );
}
