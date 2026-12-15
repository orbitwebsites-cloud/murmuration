import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import { decrypt, encrypt } from "./secrets";
import { PROVIDERS, providerById, type ProviderDef, type ProviderStatus } from "./providers";

/**
 * Keys and endpoints per provider. A key saved in the app overrides the env var of the same provider,
 * so a .env setup keeps working and the app can add or replace keys without a restart.
 */
type Row = typeof schema.providerSettings.$inferSelect;
const g = globalThis as unknown as { __rtProv?: Promise<Map<string, Row>> };

function rows(): Promise<Map<string, Row>> {
  if (!g.__rtProv) {
    g.__rtProv = db.select().from(schema.providerSettings).then((r) => new Map(r.map((x) => [x.id, x])));
    g.__rtProv.catch(() => (g.__rtProv = undefined));
  }
  return g.__rtProv;
}
const invalidate = () => (g.__rtProv = undefined);

const envBase = (p: ProviderDef) => process.env[`${p.id.toUpperCase()}_BASE_URL`];

/** Model servers added under Environments act as providers with id "env_<environment id>". */
async function envProvider(id: string) {
  if (!id.startsWith("env_")) return null;
  const [e] = await db.select().from(schema.environments).where(eq(schema.environments.id, id.slice(4)));
  if (!e || e.kind !== "models") return null;
  const def: ProviderDef = { id, name: e.name, kind: "compat", env: "", baseURL: e.url, local: true, example: "llama3.2" };
  const key = e.tokenEnc ? decrypt(e.tokenEnc) : null;
  return { def, apiKey: key, source: "local" as ProviderStatus["source"], keyHint: e.tokenHint, baseUrl: e.url.replace(/\/+$/, ""), customBaseUrl: true };
}

export async function resolveProvider(id: string) {
  const fromEnv = await envProvider(id);
  if (fromEnv) return fromEnv;
  const def = providerById(id);
  if (!def) throw new Error(`Unknown model provider "${id}". Open Providers to see the list.`);
  const row = (await rows()).get(id);
  const appKey = row?.apiKeyEnc ? decrypt(row.apiKeyEnc) : null;
  const envKey = process.env[def.env] || null;
  return {
    def,
    apiKey: appKey ?? envKey,
    source: (appKey ? "app" : envKey ? "env" : def.local ? "local" : null) as ProviderStatus["source"],
    keyHint: appKey ? row?.keyHint ?? null : envKey ? envKey.slice(-4) : null,
    baseUrl: (row?.baseUrl || envBase(def) || def.baseURL || "").replace(/\/+$/, ""),
    customBaseUrl: !!(row?.baseUrl || envBase(def)),
  };
}

export async function providerStatuses(): Promise<ProviderStatus[]> {
  const builtIn = await Promise.all(
    PROVIDERS.map(async (p) => {
      const r = await resolveProvider(p.id);
      return { id: p.id, connected: !!r.apiKey || !!p.local, source: r.source, keyHint: r.keyHint, baseUrl: r.baseUrl, customBaseUrl: r.customBaseUrl };
    }),
  );
  const servers = await db.select().from(schema.environments).where(eq(schema.environments.kind, "models"));
  return [
    ...servers.map((e) => ({
      id: `env_${e.id}`, name: e.name, env: true, connected: true, source: "local" as const,
      keyHint: e.tokenHint, baseUrl: e.url, customBaseUrl: true,
    })),
    ...builtIn,
  ];
}

/** apiKey: string saves it, null removes it, undefined leaves it. Same for baseUrl. */
export async function saveProvider(id: string, patch: { apiKey?: string | null; baseUrl?: string | null }) {
  if (!providerById(id)) throw new Error("unknown provider");
  const [existing] = await db.select().from(schema.providerSettings).where(eq(schema.providerSettings.id, id));
  const next = {
    apiKeyEnc: existing?.apiKeyEnc ?? null,
    keyHint: existing?.keyHint ?? null,
    baseUrl: existing?.baseUrl ?? null,
  };
  if (patch.apiKey !== undefined) {
    const k = patch.apiKey?.trim();
    next.apiKeyEnc = k ? encrypt(k) : null;
    next.keyHint = k ? k.slice(-4) : null;
  }
  if (patch.baseUrl !== undefined) next.baseUrl = patch.baseUrl?.trim() || null;
  await db
    .insert(schema.providerSettings)
    .values({ id, ...next, updatedAt: new Date() })
    .onConflictDoUpdate({ target: schema.providerSettings.id, set: { ...next, updatedAt: new Date() } });
  invalidate();
}

/** Lists model ids from the provider's own catalog endpoint. Used for testing a key and for the model picker. */
export async function listModels(id: string): Promise<string[]> {
  const r = await resolveProvider(id);
  if (!r.apiKey && !r.def.local && r.def.kind !== "openrouter") throw new Error("Add an API key first.");
  const headers: Record<string, string> = {};
  let url = `${r.baseUrl}/models`;
  if (r.def.kind === "anthropic") {
    headers["x-api-key"] = r.apiKey ?? "";
    headers["anthropic-version"] = "2023-06-01";
    url += "?limit=1000";
  } else if (r.def.kind === "google") {
    headers["x-goog-api-key"] = r.apiKey ?? "";
    url += "?pageSize=1000";
  } else if (r.apiKey) {
    headers.authorization = `Bearer ${r.apiKey}`;
  }
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000), cache: "no-store" });
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).slice(0, 200);
    throw new Error(`${r.def.name} answered ${res.status}${body ? `: ${body}` : ""}`);
  }
  const j = (await res.json()) as { data?: { id?: string }[]; models?: { name?: string }[] } | { id?: string }[];
  const list = Array.isArray(j) ? j.map((m) => m.id) : j.data ? j.data.map((m) => m.id) : (j.models ?? []).map((m) => m.name?.replace(/^models\//, ""));
  return [...new Set(list.filter((x): x is string => !!x))].sort().slice(0, 1000);
}

// ── App settings ─────────────────────────────────────────────────────────

export async function getSetting(key: string): Promise<string | null> {
  const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, key));
  return row?.value ?? null;
}

export async function setSetting(key: string, value: string | null) {
  if (!value) {
    await db.delete(schema.appSettings).where(eq(schema.appSettings.key, key));
    return;
  }
  await db.insert(schema.appSettings).values({ key, value }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value } });
}
