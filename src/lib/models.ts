import "server-only";
import type { LanguageModel } from "ai";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createGateway } from "ai";
import { splitSpec } from "./providers";
import { getSetting, resolveProvider } from "./provider-config";

/**
 * Model spec format: "<provider>:<model id>", where provider is an id from providers.ts.
 *   mock:<anything>  offline demo model, no key needed
 *   default          → the default model set in Providers, else $DEFAULT_MODEL, else mock
 */
export async function resolveSpec(spec: string): Promise<string> {
  if (spec !== "default") return spec;
  return (await getSetting("default_model")) || process.env.DEFAULT_MODEL || "mock:demo";
}

export async function getModel(specIn: string): Promise<LanguageModel> {
  const spec = await resolveSpec(specIn);
  const { provider, model: id } = splitSpec(spec);
  if (provider === "mock") return mockModel();
  if (!id) throw new Error(`"${spec}" has no model id. Use provider:model.`);
  const p = await resolveProvider(provider);
  if (!p.apiKey && !p.def.local) throw new Error(`${p.def.name} has no API key. Add one in Providers.`);
  const apiKey = p.apiKey ?? undefined;
  switch (p.def.kind) {
    case "openrouter":
      return createOpenRouter({ apiKey, baseURL: p.baseUrl })(id);
    case "gateway":
      return createGateway({ apiKey })(id);
    case "openai":
      return createOpenAI({ apiKey, baseURL: p.baseUrl })(id);
    case "anthropic":
      return createAnthropic({ apiKey, baseURL: p.baseUrl })(id);
    case "google":
      return createGoogleGenerativeAI({ apiKey, baseURL: p.baseUrl })(id);
    case "compat":
      return createOpenAICompatible({ name: p.def.id, baseURL: p.baseUrl, apiKey, includeUsage: true })(id);
  }
}

/** Offline model so the app is usable (and testable) before any key is configured. */
function mockModel(): LanguageModel {
  const usage = {
    inputTokens: { total: 120, noCache: 120, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: 40, text: 40, reasoning: undefined },
  };
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: '{"speakers":[],"reason":"mock router"}' }],
      finishReason: { unified: "stop", raw: undefined },
      usage,
      warnings: [],
    }),
    doStream: async ({ prompt }) => {
      const sys = prompt.find((m) => m.role === "system");
      const sysText = typeof sys?.content === "string" ? sys.content : "";
      const who = /You are ([A-Za-z]+)/.exec(sysText)?.[1] ?? "Agent";
      const last = [...prompt].reverse().find((m) => m.role === "user");
      const parts = last && Array.isArray(last.content) ? last.content : [];
      const images = parts.filter((p) => p.type === "file").length;
      const textFiles = parts.filter((p) => p.type === "text" && p.text.includes("--- attached file:")).length ? " plus attached text" : "";
      const seen = images || textFiles ? `I received ${images} image${images === 1 ? "" : "s"}${textFiles}, but mock mode can't read them.\n\n` : "";
      const text = `**${who}** here, running in *mock mode*, so this reply is a placeholder.\n\n${seen}To get real answers:\n\n1. Open **Providers** in the sidebar and add a key (OpenRouter is one key for every model)\n2. Pick a **default model** there, or give each agent its own model\n\nOr put keys in \`.env.local\`:\n\n\`\`\`bash\nOPENROUTER_API_KEY=sk-or-...\nDEFAULT_MODEL=openrouter:<model id>\n\`\`\``;
      const words = text.split(/(?<= )/);
      return {
        stream: simulateReadableStream({
          chunkDelayInMs: 25,
          chunks: [
            { type: "text-start" as const, id: "t" },
            ...words.map((w) => ({ type: "text-delta" as const, id: "t", delta: w })),
            { type: "text-end" as const, id: "t" },
            { type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, logprobs: undefined, usage },
          ],
        }),
      };
    },
  }) as unknown as LanguageModel;
}

/** USD per 1M tokens. Agent's own price wins; otherwise OpenRouter's live price list (cached 6h). */
type Price = { inPerM: number; outPerM: number };
const g = globalThis as unknown as { __rtPrices?: { at: number; map: Map<string, Price> } };

export async function priceFor(specIn: string, own: Price): Promise<Price> {
  if (own.inPerM > 0 || own.outPerM > 0) return own;
  const spec = await resolveSpec(specIn);
  if (!spec.startsWith("openrouter:")) return own;
  const id = spec.slice("openrouter:".length);
  try {
    if (!g.__rtPrices || Date.now() - g.__rtPrices.at > 6 * 3600_000) {
      const r = await fetch("https://openrouter.ai/api/v1/models", { signal: AbortSignal.timeout(8000) });
      const j = (await r.json()) as { data: { id: string; pricing?: { prompt?: string; completion?: string } }[] };
      const map = new Map<string, Price>();
      for (const m of j.data ?? []) {
        map.set(m.id, {
          inPerM: Number(m.pricing?.prompt ?? 0) * 1e6,
          outPerM: Number(m.pricing?.completion ?? 0) * 1e6,
        });
      }
      g.__rtPrices = { at: Date.now(), map };
    }
    return g.__rtPrices.map.get(id) ?? own;
  } catch {
    return own;
  }
}

export function costOf(p: Price, tokensIn: number, tokensOut: number): number {
  return (tokensIn * p.inPerM + tokensOut * p.outPerM) / 1e6;
}
