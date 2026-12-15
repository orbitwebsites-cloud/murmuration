import { z } from "zod";

/** A file sent with a message. Images travel as data URLs; text files as their text. Shared by client and server. */
export type Attachment = { name: string; type: string; size: number; data?: string; text?: string };

export const ATTACH = {
  maxFiles: 6,
  maxImageChars: 1_400_000, // ~1 MB image after the client downsizes it
  maxTextChars: 200_000,
  maxTotalChars: 3_800_000, // stays under a 4.5 MB request body
};

export const attachmentSchema = z
  .object({
    name: z.string().min(1).max(200),
    type: z.string().max(100),
    size: z.number().int().nonnegative(),
    data: z.string().max(ATTACH.maxImageChars).regex(/^data:image\/(png|jpeg|webp|gif);base64,/).optional(),
    text: z.string().max(ATTACH.maxTextChars).optional(),
  })
  .refine((a) => !!a.data !== !!a.text, "an attachment has either image data or text");

export const attachmentsSchema = z
  .array(attachmentSchema)
  .max(ATTACH.maxFiles)
  .refine((list) => list.reduce((n, a) => n + (a.data?.length ?? 0) + (a.text?.length ?? 0), 0) <= ATTACH.maxTotalChars, "attachments are too large");

export function parseAttachments(raw: string | null | undefined): Attachment[] {
  if (!raw || raw === "[]") return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as Attachment[]) : [];
  } catch {
    return [];
  }
}

export const isImage = (a: Attachment) => !!a.data;
