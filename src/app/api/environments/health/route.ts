import { guard, bad } from "@/lib/api";
import { checkHealth, getEnvironment } from "@/lib/environments";

export const runtime = "nodejs";

/** Pings one environment: the runner's /health for a machine, /models for a model server. */
export async function GET(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const env = await getEnvironment(new URL(req.url).searchParams.get("id"));
  if (!env) return bad("not found", 404);
  return Response.json(await checkHealth(env));
}
