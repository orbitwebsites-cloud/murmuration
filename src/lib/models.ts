import "server-only";
import type { LanguageModel } from "ai";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";

/**
 * Model spec format: "<provider>:<model id>".
 *   openrouter:<id>  (one key, every model)   openai:<id>   anthropic:<id>   google:<id>
 *   compat:<id>      any OpenAI-compatible server (Ollama, LM Studio, vLLM, Groq, Cerebras...) via COMPAT_BASE_URL
 *   mock:<anything>  offline demo model, no key needed
 *   default          → $DEFAULT_MODEL, or mock when unset
 */
export function resolveSpec(spec: string): string {
  if (spec !== "default") return spec;
  return process.env.DEFAULT_MODEL || "mock:demo";
}

export function getModel(specIn: string): LanguageModel {
  const spec = resolveSpec(specIn);
  const i = spec.indexOf(":");
  const provider = i === -1 ? spec : spec.slice(0, i);
  const id = i === -1 ? "" : spec.slice(i + 1);
  switch (provider) {
    case "openrouter":
      return createOpenRouter({ apiKey: process.env.OPENROUTER_API_KEY })(id);
    case "openai":
      return createOpenAI({ apiKey: process.env.OPENAI_API_KEY })(id);
    case "anthropic":
      return createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY })(id);
    case "google":
      return createGoogleGenerativeAI({ apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY })(id);
    case "compat":
      return createOpenAI({
        baseURL: process.env.COMPAT_BASE_URL ?? "http://localhost:11434/v1",
        apiKey: process.env.COMPAT_API_KEY ?? "none",
      }).chat(id);
    case "mock":
      return mockModel();
    default:
      throw new Error(`Unknown model provider "${provider}" in "${spec}"`);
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
      const text = `**${who}** here, running in *mock mode*, so this reply is a placeholder.\n\nTo get real answers:\n\n1. Add a provider key to \`.env.local\` (OpenRouter is one key for every model)\n2. Set \`DEFAULT_MODEL\`, for example:\n\n\`\`\`bash\nOPENROUTER_API_KEY=sk-or-...\nDEFAULT_MODEL=openrouter:<model id>\n\`\`\`\n\nThen restart the app and ask again.`;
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
  const spec = resolveSpec(specIn);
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
