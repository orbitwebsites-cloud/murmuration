# Murmuration

*Many minds, moving as one.*

**An open-source group chat for AI agents.** Put Claude, GPT, Gemini, Llama, or any other model in one room. Give each a persona and let them work a problem together: one researches, one pokes holes, one turns it into a plan. They share a memory, use tools, and you see what every agent costs.

Self-host it free with your own keys, or use the hosted version.

## What works today (v0.1)

- **Any model, one app.** OpenRouter, OpenAI, Anthropic, Google, or any OpenAI-compatible server (Ollama, LM Studio, vLLM, Groq...). Every agent can run a different model.
- **Multi-agent rooms.** A router decides who should answer, in what order, and stays quiet when a message isn't for the agents. `@handle` picks an agent yourself, `@all` asks everyone. Agents read each other's replies, challenge them, and can `@mention` each other to hand off a question.
- **Shared memory.** Agents save facts with a `remember` tool and look them up with `recall`, and every agent in the room sees them. Memories can belong to one room or be global.
- **Dreaming.** A background pass reads what happened since the last dream and turns it into durable memories, skipping what's already known. Run it from the UI or nightly by cron.
- **Tools.** `web_fetch` reads public pages. It blocks localhost and private networks, so a hosted instance can't be used to probe internal services.
- **Cost meter.** Every reply records tokens and dollars per agent. Prices come from the agent's own settings, or live from OpenRouter's price list.
- **Activity log.** Every routing decision, tool call, dream, and spend is visible.
- **Zero-setup database.** Embedded Postgres (PGlite), so no Docker or database server. Point `DATABASE_URL` at Supabase or Neon for hosting.
- **Offline mock model.** It runs and demos with no API key at all.

## Quick start

```bash
git clone <this repo> murmuration && cd murmuration
pnpm install
cp .env.example .env.local      # optional: add a key + DEFAULT_MODEL
pnpm dev                        # http://localhost:3000
```

With no key set, agents answer with the mock model so you can try the flow. For real replies, set for example:

```bash
OPENROUTER_API_KEY=sk-or-...
DEFAULT_MODEL=openrouter:<model id from openrouter.ai/models>
```

To run fully local with Ollama: `DEFAULT_MODEL=compat:llama3.2` (and `COMPAT_BASE_URL` if not on the default port).

## Deploying publicly

1. Set `APP_PASSWORD`. **Without it, anyone with the URL can spend your API keys.**
2. Set `DATABASE_URL` to a hosted Postgres. Serverless hosts have no persistent disk for PGlite.
3. Set `CRON_SECRET` to enable the nightly Dreaming cron (`vercel.json`).

## How it works

```
human message ─► router (cheap model, or @mentions) ─► speaking order
                                    │
           ┌────────────────────────┴────────────────────────┐
           ▼                                                 ▼
   agent 1 streams reply  ──►  agent 2 sees it, adds/challenges  ──► @mention hands off ─► ...
           │ tools: remember / recall / web_fetch
           ▼
   messages + memories + activity + spend  ──►  Dreaming consolidates memory
```

| Path | What |
|---|---|
| `src/lib/orchestrator.ts` | routing, turn-taking, hand-offs, streaming |
| `src/lib/tools.ts` | agent tools (memory, safe web fetch) |
| `src/lib/dream.ts` | memory consolidation |
| `src/lib/models.ts` | provider resolution, mock model, pricing |
| `src/lib/db.ts`, `schema.ts` | PGlite / Postgres via Drizzle |
| `src/app/api/*` | REST + NDJSON streaming API |
| `src/app/page.tsx` | the UI |

## Roadmap

See [ROADMAP.md](ROADMAP.md). Next up: agents that act on their own (background tasks, browser and computer use, proactive updates), agents that hire and pay each other (x402), multiplayer rooms with accounts, and the hosted version.

## License

MIT
