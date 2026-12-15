import "server-only";
import { unzipSync } from "fflate";
import { extractText, getDocumentProxy } from "unpdf";

/**
 * Turns uploaded files into plain text for project knowledge.
 * Text and code files are read as UTF-8, PDFs through unpdf, zips are unpacked entry by entry.
 * Binary files (images, executables) are skipped: agents only read text.
 */
export const MAX_FILE_CHARS = 400_000;
const MAX_ZIP_ENTRIES = 2000;

const SKIP_DIRS = /(^|\/)(node_modules|\.git|\.next|dist|build|out|\.venv|venv|__pycache__|\.turbo|\.cache|coverage|target|vendor)\//;
const SKIP_EXT = /\.(png|jpe?g|gif|webp|ico|bmp|tiff?|svgz|mp[34]|mov|avi|wav|ogg|flac|woff2?|ttf|otf|eot|exe|dll|so|dylib|bin|class|jar|o|a|wasm|pyc|lock|map|db|sqlite|pdb|psd|ai|sketch|fig|docx?|xlsx?|pptx?|7z|rar|gz|tgz|bz2|xz)$/i;

export type Extracted = { name: string; content: string; truncated: boolean };
export type Skipped = { name: string; reason: string };

export function shouldSkip(name: string): string | null {
  const n = name.replace(/\\/g, "/");
  if (SKIP_DIRS.test(n)) return "build or dependency folder";
  if (/(^|\/)\.env(\.|$)/.test(n)) return "may contain secrets";
  if (SKIP_EXT.test(n)) return "not a text file";
  return null;
}

function decodeText(bytes: Uint8Array): string | null {
  const head = bytes.subarray(0, 8000);
  if (head.includes(0)) return null; // NUL byte: binary
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

function clip(name: string, text: string): Extracted {
  const t = text.replace(/\r\n/g, "\n").trim();
  return { name, content: t.slice(0, MAX_FILE_CHARS), truncated: t.length > MAX_FILE_CHARS };
}

export async function extractFile(name: string, bytes: Uint8Array): Promise<{ files: Extracted[]; skipped: Skipped[] }> {
  const skipped: Skipped[] = [];
  const files: Extracted[] = [];
  const lower = name.toLowerCase();

  if (lower.endsWith(".zip")) {
    let entries: Record<string, Uint8Array>;
    try {
      entries = unzipSync(bytes, { filter: (f) => !f.name.endsWith("/") && !shouldSkip(f.name) && f.originalSize < 5_000_000 });
    } catch {
      return { files, skipped: [{ name, reason: "could not unzip" }] };
    }
    const names = Object.keys(entries).slice(0, MAX_ZIP_ENTRIES);
    for (const entry of names) {
      const inner = await extractFile(entry, entries[entry]);
      files.push(...inner.files);
      skipped.push(...inner.skipped);
    }
    return { files, skipped };
  }

  const reason = shouldSkip(name);
  if (reason && !lower.endsWith(".pdf")) return { files, skipped: [{ name, reason }] };

  if (lower.endsWith(".pdf")) {
    try {
      const pdf = await getDocumentProxy(bytes);
      const { text } = await extractText(pdf, { mergePages: true });
      if (!text.trim()) return { files, skipped: [{ name, reason: "PDF has no text layer (scanned?)" }] };
      files.push(clip(name, text));
    } catch {
      skipped.push({ name, reason: "could not read PDF" });
    }
    return { files, skipped };
  }

  const text = decodeText(bytes);
  if (text === null) return { files, skipped: [{ name, reason: "not a text file" }] };
  if (!text.trim()) return { files, skipped: [{ name, reason: "empty" }] };
  files.push(clip(name, text));
  return { files, skipped };
}
