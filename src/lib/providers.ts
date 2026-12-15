/**
 * Every provider Murmuration can talk to. Model specs are "<provider id>:<model id>".
 * Most providers speak the OpenAI API, so one adapter (kind "compat") covers them with a base URL.
 * Base URLs can be overridden in the app if a provider moves its endpoint.
 * This file holds no secrets, so the UI imports it too.
 */
export type ProviderKind = "openai" | "anthropic" | "google" | "openrouter" | "gateway" | "compat";

export type ProviderDef = {
  id: string;
  name: string;
  kind: ProviderKind;
  env: string; // env var read for the key
  baseURL?: string; // default endpoint for compat providers
  keyUrl?: string; // where to get a key
  local?: boolean; // runs on your machine, no key needed
  example: string; // a model id, shown as a hint
};

export const PROVIDERS: ProviderDef[] = [
  { id: "openrouter", name: "OpenRouter", kind: "openrouter", env: "OPENROUTER_API_KEY", baseURL: "https://openrouter.ai/api/v1", keyUrl: "https://openrouter.ai/keys", example: "anthropic/claude-sonnet-4.5" },
  { id: "gateway", name: "Vercel AI Gateway", kind: "gateway", env: "AI_GATEWAY_API_KEY", baseURL: "https://ai-gateway.vercel.sh/v1", keyUrl: "https://vercel.com/ai-gateway", example: "openai/gpt-5" },
  { id: "openai", name: "OpenAI", kind: "openai", env: "OPENAI_API_KEY", baseURL: "https://api.openai.com/v1", keyUrl: "https://platform.openai.com/api-keys", example: "gpt-5" },
  { id: "anthropic", name: "Anthropic", kind: "anthropic", env: "ANTHROPIC_API_KEY", baseURL: "https://api.anthropic.com/v1", keyUrl: "https://console.anthropic.com/settings/keys", example: "claude-sonnet-4-5" },
  { id: "google", name: "Google Gemini", kind: "google", env: "GOOGLE_GENERATIVE_AI_API_KEY", baseURL: "https://generativelanguage.googleapis.com/v1beta", keyUrl: "https://aistudio.google.com/apikey", example: "gemini-2.5-flash" },
  { id: "xai", name: "xAI Grok", kind: "compat", env: "XAI_API_KEY", baseURL: "https://api.x.ai/v1", keyUrl: "https://console.x.ai", example: "grok-4" },
  { id: "mistral", name: "Mistral", kind: "compat", env: "MISTRAL_API_KEY", baseURL: "https://api.mistral.ai/v1", keyUrl: "https://console.mistral.ai/api-keys", example: "mistral-large-latest" },
  { id: "deepseek", name: "DeepSeek", kind: "compat", env: "DEEPSEEK_API_KEY", baseURL: "https://api.deepseek.com/v1", keyUrl: "https://platform.deepseek.com/api_keys", example: "deepseek-chat" },
  { id: "groq", name: "Groq", kind: "compat", env: "GROQ_API_KEY", baseURL: "https://api.groq.com/openai/v1", keyUrl: "https://console.groq.com/keys", example: "llama-3.3-70b-versatile" },
  { id: "cerebras", name: "Cerebras", kind: "compat", env: "CEREBRAS_API_KEY", baseURL: "https://api.cerebras.ai/v1", keyUrl: "https://cloud.cerebras.ai", example: "llama-3.3-70b" },
  { id: "together", name: "Together AI", kind: "compat", env: "TOGETHER_API_KEY", baseURL: "https://api.together.xyz/v1", keyUrl: "https://api.together.ai/settings/api-keys", example: "meta-llama/Llama-3.3-70B-Instruct-Turbo" },
  { id: "fireworks", name: "Fireworks", kind: "compat", env: "FIREWORKS_API_KEY", baseURL: "https://api.fireworks.ai/inference/v1", keyUrl: "https://fireworks.ai/account/api-keys", example: "accounts/fireworks/models/llama-v3p3-70b-instruct" },
  { id: "deepinfra", name: "DeepInfra", kind: "compat", env: "DEEPINFRA_API_KEY", baseURL: "https://api.deepinfra.com/v1/openai", keyUrl: "https://deepinfra.com/dash/api_keys", example: "meta-llama/Llama-3.3-70B-Instruct" },
  { id: "perplexity", name: "Perplexity", kind: "compat", env: "PERPLEXITY_API_KEY", baseURL: "https://api.perplexity.ai", keyUrl: "https://www.perplexity.ai/settings/api", example: "sonar-pro" },
  { id: "cohere", name: "Cohere", kind: "compat", env: "COHERE_API_KEY", baseURL: "https://api.cohere.ai/compatibility/v1", keyUrl: "https://dashboard.cohere.com/api-keys", example: "command-a-03-2025" },
  { id: "moonshot", name: "Moonshot Kimi", kind: "compat", env: "MOONSHOT_API_KEY", baseURL: "https://api.moonshot.ai/v1", keyUrl: "https://platform.moonshot.ai", example: "kimi-k2-0905-preview" },
  { id: "huggingface", name: "Hugging Face", kind: "compat", env: "HF_TOKEN", baseURL: "https://router.huggingface.co/v1", keyUrl: "https://huggingface.co/settings/tokens", example: "openai/gpt-oss-120b" },
  { id: "sambanova", name: "SambaNova", kind: "compat", env: "SAMBANOVA_API_KEY", baseURL: "https://api.sambanova.ai/v1", keyUrl: "https://cloud.sambanova.ai/apis", example: "Meta-Llama-3.3-70B-Instruct" },
  { id: "hyperbolic", name: "Hyperbolic", kind: "compat", env: "HYPERBOLIC_API_KEY", baseURL: "https://api.hyperbolic.xyz/v1", keyUrl: "https://app.hyperbolic.xyz/settings", example: "deepseek-ai/DeepSeek-V3" },
  { id: "ollama", name: "Ollama", kind: "compat", env: "OLLAMA_API_KEY", baseURL: "http://localhost:11434/v1", local: true, example: "llama3.2" },
  { id: "lmstudio", name: "LM Studio", kind: "compat", env: "LMSTUDIO_API_KEY", baseURL: "http://localhost:1234/v1", local: true, example: "qwen2.5-7b-instruct" },
  { id: "compat", name: "Custom (OpenAI-compatible)", kind: "compat", env: "COMPAT_API_KEY", baseURL: "http://localhost:8000/v1", local: true, example: "your-model" },
];

export const providerById = (id: string) => PROVIDERS.find((p) => p.id === id);

/** Splits "provider:model". Model ids may contain ":" themselves (Ollama tags), so split on the first one only. */
export function splitSpec(spec: string): { provider: string; model: string } {
  const i = spec.indexOf(":");
  return i === -1 ? { provider: spec, model: "" } : { provider: spec.slice(0, i), model: spec.slice(i + 1) };
}

/** What the browser learns about a provider. Never contains a key. */
export type ProviderStatus = {
  id: string;
  name?: string; // set for model-server environments, which are not in PROVIDERS
  env?: boolean; // a model server added under Environments
  connected: boolean;
  source: "app" | "env" | "local" | null;
  keyHint: string | null;
  baseUrl: string; // effective
  customBaseUrl: boolean;
};
