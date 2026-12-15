"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, FolderUp, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { api, uploadProjectFiles, type EnvironmentInfo, type ProjectFileInfo, type ProjectSummary } from "@/lib/client";
import { selectClass } from "./ModelPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type Picked = { file: File; path: string };

// Skipped on the client too, so a folder import does not upload node_modules only to drop it.
const SKIP = /(^|\/)(node_modules|\.git|\.next|dist|build|out|\.venv|venv|__pycache__|coverage|target|vendor)\//;

const fmtChars = (n: number) => (n < 1000 ? `${n} chars` : n < 1_000_000 ? `${Math.round(n / 1000)}k chars` : `${(n / 1_000_000).toFixed(1)}M chars`);

function pick(list: FileList | File[]): Picked[] {
  return Array.from(list)
    .map((file) => ({ file, path: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name }))
    .filter((f) => !SKIP.test(f.path));
}

/** Reads a dropped folder tree (Chrome, Edge, Firefox, Safari all expose webkitGetAsEntry). */
async function fromDrop(dt: DataTransfer): Promise<Picked[]> {
  const out: Picked[] = [];
  const walk = async (entry: FileSystemEntry, prefix: string): Promise<void> => {
    if (SKIP.test(prefix + entry.name + "/")) return;
    if (entry.isFile) {
      const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej));
      out.push({ file, path: prefix + entry.name });
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const e of batch) await walk(e, `${prefix}${entry.name}/`);
      }
    }
  };
  const entries = Array.from(dt.items).map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
  if (!entries.length) return pick(dt.files);
  for (const e of entries) await walk(e, "");
  return out;
}

export function ProjectDialog(props: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  project: ProjectSummary | null; // null = create
  machines: EnvironmentInfo[];
  onSaved: (p: ProjectSummary | null, opts?: { created?: boolean }) => void;
}) {
  const editing = props.project;
  const [name, setName] = useState("");
  const [instructions, setInstructions] = useState("");
  const [environmentId, setEnvironmentId] = useState("");
  const [files, setFiles] = useState<ProjectFileInfo[] | null>(null);
  const [queued, setQueued] = useState<Picked[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);

  const loadFiles = useCallback(async (id: string) => {
    try {
      setFiles(await api<ProjectFileInfo[]>(`/api/projects/files?projectId=${encodeURIComponent(id)}`));
    } catch (e) {
      toast.error((e as Error).message);
      setFiles([]);
    }
  }, []);

  useEffect(() => {
    if (!props.open) return;
    const t = setTimeout(() => {
      setName(editing?.name ?? "");
      setInstructions(editing?.instructions ?? "");
      setEnvironmentId(editing?.environmentId ?? "");
      setQueued([]);
      setProgress(null);
      setConfirmDelete(false);
      setFiles(null);
      if (editing) loadFiles(editing.id);
    }, 0);
    return () => clearTimeout(t);
  }, [props.open, editing, loadFiles]);

  // The folder picker attribute is non-standard, so React does not know it.
  useEffect(() => {
    folderInput.current?.setAttribute("webkitdirectory", "");
  });

  async function upload(projectId: string, list: Picked[]) {
    if (!list.length) return;
    setProgress(`Reading 0 of ${list.length} files…`);
    try {
      const r = await uploadProjectFiles(projectId, list, (d, t) => setProgress(`Reading ${d} of ${t} files…`));
      const skippedNote = r.skipped.length ? ` Skipped ${r.skipped.length} (${[...new Set(r.skipped.map((s) => s.reason))].slice(0, 2).join(", ")}).` : "";
      if (r.added.length) toast.success(`Added ${r.added.length} ${r.added.length === 1 ? "file" : "files"}.${skippedNote}`);
      else toast.error(`No readable text found.${skippedNote}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setProgress(null);
    }
  }

  async function add(list: Picked[]) {
    if (!list.length) return toast.error("Nothing to add from there.");
    if (editing) {
      await upload(editing.id, list);
      await loadFiles(editing.id);
      props.onSaved({ ...editing }, {});
    } else {
      setQueued((q) => {
        const seen = new Set(q.map((x) => x.path));
        return [...q, ...list.filter((x) => !seen.has(x.path))];
      });
    }
  }

  async function submit() {
    const body = { name: name.trim(), instructions, environmentId: environmentId || null };
    if (!body.name) return toast.error("Give the project a name.");
    try {
      if (editing) {
        await api("/api/projects", { method: "PATCH", body: { id: editing.id, ...body } });
        toast.success("Project saved");
        props.onSaved({ ...editing, ...body });
        props.onOpenChange(false);
      } else {
        const p = await api<ProjectSummary>("/api/projects", { method: "POST", body });
        await upload(p.id, queued);
        props.onSaved({ ...p, fileCount: queued.length, chars: 0 }, { created: true });
        props.onOpenChange(false);
      }
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function removeFile(f: ProjectFileInfo) {
    try {
      await api(`/api/projects/files?id=${encodeURIComponent(f.id)}`, { method: "DELETE" });
      setFiles((l) => l?.filter((x) => x.id !== f.id) ?? null);
      if (editing) props.onSaved({ ...editing });
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function deleteProject() {
    if (!editing) return;
    try {
      await api(`/api/projects?id=${encodeURIComponent(editing.id)}`, { method: "DELETE" });
      toast.success("Project deleted. Its chats are kept.");
      props.onSaved(null);
      props.onOpenChange(false);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const shownFiles: { key: string; name: string; meta: string; onRemove: () => void }[] = editing
    ? (files ?? []).map((f) => ({ key: f.id, name: f.name, meta: fmtChars(f.size), onRemove: () => removeFile(f) }))
    : queued.map((f) => ({ key: f.path, name: f.path, meta: `${Math.max(1, Math.round(f.file.size / 1024))} KB`, onRemove: () => setQueued((q) => q.filter((x) => x.path !== f.path)) }));

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-xl">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <DialogHeader>
            <DialogTitle>{editing ? "Project settings" : "New project"}</DialogTitle>
            <DialogDescription>
              Chats in a project share its instructions and files. Every agent reads them before answering.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-1.5">
            <Label htmlFor="pj-name">Name</Label>
            <Input id="pj-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Website relaunch" autoFocus />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="pj-ins">Instructions <span className="font-normal text-faint">(optional)</span></Label>
            <Textarea id="pj-ins" value={instructions} onChange={(e) => setInstructions(e.target.value)} maxLength={8000} rows={3} placeholder="Context every agent should know, like the audience, tone, or constraints." />
          </div>

          {props.machines.length > 0 && (
            <div className="grid gap-1.5">
              <Label htmlFor="pj-env">Machine</Label>
              <select id="pj-env" className={selectClass} value={environmentId} onChange={(e) => setEnvironmentId(e.target.value)}>
                <option value="">None</option>
                {props.machines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <p className="text-xs text-faint">New chats in this project start on this machine, so agents can run commands and edit files there.</p>
            </div>
          )}

          <div className="grid gap-1.5">
            <Label>Knowledge files</Label>
            <div
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={async (e) => { e.preventDefault(); setDragging(false); add(await fromDrop(e.dataTransfer)); }}
              className={cn("grid place-items-center gap-2 rounded-lg border border-dashed px-4 py-5 text-center transition-colors", dragging && "border-ring bg-secondary/50")}
            >
              <p className="text-sm text-muted-foreground">Drop files, a folder, or a .zip here</p>
              <p className="text-xs text-faint">Text, code, Markdown, CSV, JSON and PDF. Images and binaries are skipped.</p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button type="button" variant="secondary" size="sm" onClick={() => fileInput.current?.click()} disabled={!!progress}><Upload /> Choose files</Button>
                <Button type="button" variant="secondary" size="sm" onClick={() => folderInput.current?.click()} disabled={!!progress}><FolderUp /> Import a folder</Button>
              </div>
              <input ref={fileInput} type="file" multiple hidden onChange={(e) => { if (e.target.files) add(pick(e.target.files)); e.target.value = ""; }} />
              <input ref={folderInput} type="file" multiple hidden onChange={(e) => { if (e.target.files) add(pick(e.target.files)); e.target.value = ""; }} />
              {progress && <p role="status" className="text-xs text-muted-foreground">{progress}</p>}
            </div>

            {editing && files === null ? (
              <p className="py-2 text-xs text-faint">Loading files…</p>
            ) : shownFiles.length === 0 ? (
              <p className="py-2 text-xs text-faint">{editing ? "No files yet." : "No files picked. You can add them later too."}</p>
            ) : (
              <ul className="max-h-48 divide-y overflow-y-auto rounded-lg border" aria-label="Project files">
                {shownFiles.map((f) => (
                  <li key={f.key} className="flex items-center gap-2 px-2.5 py-1.5 text-sm">
                    <FileText className="size-3.5 shrink-0 text-faint" />
                    <span className="min-w-0 flex-1 truncate font-mono text-xs">{f.name}</span>
                    <span className="shrink-0 text-xs text-faint">{f.meta}</span>
                    <button type="button" onClick={f.onRemove} aria-label={`Remove ${f.name}`} className="grid size-7 shrink-0 place-items-center rounded-md text-faint hover:bg-secondary hover:text-destructive">
                      <Trash2 className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <DialogFooter className="items-center gap-2 sm:justify-between">
            {editing ? (
              confirmDelete ? (
                <span className="flex items-center gap-2 text-sm">
                  Delete the project and its files? Chats stay.
                  <Button type="button" size="sm" variant="destructive" onClick={deleteProject}>Delete</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>Keep</Button>
                </span>
              ) : (
                <Button type="button" variant="ghost" className="text-destructive" onClick={() => setConfirmDelete(true)}>Delete project</Button>
              )
            ) : <span />}
            <Button type="submit" disabled={!!progress}>{editing ? "Save" : queued.length ? `Create with ${queued.length} ${queued.length === 1 ? "file" : "files"}` : "Create project"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
