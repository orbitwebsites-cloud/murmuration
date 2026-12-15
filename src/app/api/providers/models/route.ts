import { guard, bad } from "@/lib/api";
import { listModels } from "@/lib/provider-config";
import { providerById } from "@/lib/providers";

export const runtime = "nodejs";

/** Model ids from one provider's catalog. Doubles as the "Test connection" check. */
export async function GET(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!providerById(id) && !id.startsWith("env_")) return bad("unknown provider", 404);
  try {
    return Response.json({ models: await listModels(id) });
  } catch (e) {
    const err = e as Error;
    const msg = err.name === "TimeoutError" ? "No answer within 10 seconds." : err.message.includes("fetch failed") ? "Could not reach the provider. Check the base URL, or that the local server is running." : err.message;
    return bad(msg, 502);
  }
}
