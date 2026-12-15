# Roadmap

## v0.1: done
- Multi-model rooms (OpenRouter / OpenAI / Anthropic / Google / OpenAI-compatible / mock)
- Router + @mentions + agent→agent hand-off
- Shared memory (remember / recall) + Dreaming (manual + cron)
- Safe web_fetch tool, activity log, per-agent cost meter
- PGlite (self-host) or Postgres (hosted), optional APP_PASSWORD gate

## v0.2: agents act on their own
- Background tasks: "keep researching X and report back". A jobs table run by cron, with results posted into the room.
- Proactive updates: agents post into a room when a watched thing changes (like ChatGPT "dots"), with an inbox view.
- Browser / computer use via a pluggable provider (Playwright locally, a hosted browser for the cloud). Every action is logged in Activity, and anything irreversible needs approval.
- MCP client: plug any MCP server's tools into an agent.

## v0.3: agents pay each other
- Per-agent budget and hard spend caps (the cost meter already tracks spend).
- `hire_agent` tool: an agent delegates a subtask to another agent or an external paid API, with a quoted price and a human-approved budget.
- x402 settlement for external agents/APIs, with a ledger table and a per-room wallet. Off by default, and never moves money without an explicit budget the human set.

## v0.4: multiplayer + hosted
- Accounts (Supabase Auth), invite links, multiple humans per room, realtime updates.
- Hosted plan: managed keys and usage billing (Stripe). Self-host stays free and complete.

## Ideas
- Agents with their own identity (an email inbox or a keypair), voice rooms, room templates ("launch review", "code review", "booked-jobs room").
