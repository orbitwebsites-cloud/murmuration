import { z } from "zod";
import { guard, bad } from "@/lib/api";
import { providerStatuses, saveProvider, getSetting, setSetting } from "@/lib/provider-config";
import { providerById } from "@/lib/providers";
import { SecretUnavailableError } from "@/lib/secrets";

export const runtime = "nodejs";

/** Provider status for the UI. Keys never leave the server: only a 4-character hint. */
export async function GET(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  return Response.json({
    providers: await providerStatuses(),
    defaultModel: (await getSetting("default_model")) ?? "",
    envDefaultModel: process.env.DEFAULT_MODEL ?? "",
  });
}

const Save = z.object({
  id: z.string(),
  apiKey: z.string().max(500).nullable().optional(),
  baseUrl: z
    .string()
    .max(300)
    .refine((u) => u === "" || /^https?:\/\/[^\s]+$/i.test(u), "Base URL must start with http:// or https://")
    .nullable()
    .optional(),
});

export async function PUT(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const parsed = Save.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad(parsed.error.issues.map((i) => i.message).join("; "));
  if (!providerById(parsed.data.id)) return bad("unknown provider", 404);
  try {
    await saveProvider(parsed.data.id, { apiKey: parsed.data.apiKey, baseUrl: parsed.data.baseUrl });
  } catch (e) {
    if (e instanceof SecretUnavailableError) return bad(e.message, 409);
    throw e;
  }
  return Response.json({ ok: true });
}

/** Sets the model that agents with model "default" use. Empty clears it. */
export async function POST(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const parsed = z.object({ defaultModel: z.string().max(200) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad("defaultModel required");
  const v = parsed.data.defaultModel.trim();
  if (v && !/^[a-z0-9_-]+:.+$/i.test(v)) return bad("Use provider:model, for example openrouter:openai/gpt-5");
  await setSetting("default_model", v || null);
  return Response.json({ ok: true });
}
