#!/usr/bin/env node
/**
 * murmuration-runner: lets Murmuration agents work on this machine.
 *
 *   MURMURATION_TOKEN=<token from the app> node murmuration-runner.mjs --root ~/work
 *
 * Options (flags or env):
 *   --root  MURMURATION_ROOT   folder agents start in and may read/write (default: current folder)
 *   --port  MURMURATION_PORT   default 7717
 *   --host  MURMURATION_HOST   default: this machine's Tailscale IPv4 (from `tailscale ip -4`)
 *   --name  MURMURATION_NAME   shown in the app (default: hostname)
 *   --any-network              also accept callers outside the tailnet (not recommended)
 *
 * Security: every request needs the token. When bound to Tailscale, callers must come from the
 * tailnet (100.64.0.0/10 or fd7a:115c:a1e0::/48). File paths are kept inside --root. Commands run
 * in a shell with --root as the working folder, so they can reach anything this user can:
 * keep approvals on in the app unless this is a throwaway machine or container.
 * No dependencies; needs Node 18 or newer.
 */
import http from "node:http";
import os from "node:os";
import fs from "node:fs/promises";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { timingSafeEqual } from "node:crypto";

const VERSION = "1";
const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i !== -1 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : undefined;
};
const expandHome = (p) => (p.startsWith("~") ? path.join(os.homedir(), p.slice(1)) : p);

const TOKEN = process.env.MURMURATION_TOKEN || "";
const ROOT = path.resolve(expandHome(flag("root") || process.env.MURMURATION_ROOT || process.cwd()));
const PORT = Number(flag("port") || process.env.MURMURATION_PORT || 7717);
const NAME = flag("name") || process.env.MURMURATION_NAME || os.hostname();
const ANY_NETWORK = args.includes("--any-network");

const MAX_OUTPUT = 100_000; // characters of stdout+stderr returned per command
const MAX_READ = 200_000; // characters per file read page
const MAX_WRITE = 2_000_000;

if (TOKEN.length < 16) {
  console.error("Set MURMURATION_TOKEN to the token shown in Murmuration (Environments > Add machine).");
  process.exit(1);
}

function tailscale(argv) {
  try {
    return execFileSync("tailscale", argv, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 4000 }).trim();
  } catch {
    return "";
  }
}
const tsIp = tailscale(["ip", "-4"]).split("\n")[0] || "";
let tsName = "";
try {
  tsName = JSON.parse(tailscale(["status", "--json"]) || "{}")?.Self?.DNSName?.replace(/\.$/, "") || "";
} catch {}
const HOST = flag("host") || process.env.MURMURATION_HOST || tsIp || "127.0.0.1";
const onTailnet = HOST === tsIp && !!tsIp;

function isTailnetAddress(addr = "") {
  const a = addr.replace(/^::ffff:/, "");
  if (a === "127.0.0.1" || a === "::1") return true; // tailscale serve proxies from localhost
  if (a.toLowerCase().startsWith("fd7a:115c:a1e0:")) return true;
  const m = a.match(/^(\d+)\.(\d+)\.\d+\.\d+$/);
  return !!m && Number(m[1]) === 100 && Number(m[2]) >= 64 && Number(m[2]) <= 127;
}

function authorized(req) {
  const got = Buffer.from((req.headers.authorization || "").replace(/^Bearer\s+/i, ""));
  const want = Buffer.from(TOKEN);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Resolves a path inside ROOT; refuses anything that escapes it, including through symlinks. */
async function inside(p = ".") {
  const target = path.resolve(ROOT, p);
  let real = target;
  try {
    real = await fs.realpath(target);
  } catch {
    // New file or folder: resolve the nearest folder that exists, so a symlink higher up can't lead out.
    let dir = target;
    const rest = [];
    for (;;) {
      rest.unshift(path.basename(dir));
      dir = path.dirname(dir);
      try {
        real = path.join(await fs.realpath(dir), ...rest);
        break;
      } catch {
        if (path.dirname(dir) === dir) throw Object.assign(new Error("Path does not exist"), { status: 400 });
      }
    }
  }
  const rootReal = await fs.realpath(ROOT);
  if (real !== rootReal && !real.startsWith(rootReal + path.sep)) throw Object.assign(new Error(`Path is outside ${ROOT}`), { status: 403 });
  return real;
}

function run(command, cwd, timeoutMs) {
  return new Promise((resolve) => {
    const isWin = process.platform === "win32";
    const child = spawn(isWin ? "powershell.exe" : process.env.SHELL || "/bin/sh", isWin ? ["-NoProfile", "-NonInteractive", "-Command", command] : ["-c", command], {
      cwd,
      env: { ...process.env, MURMURATION_TOKEN: "" },
      windowsHide: true,
    });
    let out = "";
    let clipped = false;
    const take = (d) => {
      if (out.length < MAX_OUTPUT) out += d.toString();
      else clipped = true;
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    const started = Date.now();
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({
        exitCode: code,
        timedOut: signal === "SIGKILL" && Date.now() - started >= timeoutMs,
        output: out.slice(0, MAX_OUTPUT) + (clipped ? "\n[output clipped]" : ""),
        ms: Date.now() - started,
      });
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ exitCode: -1, timedOut: false, output: e.message, ms: Date.now() - started });
    });
  });
}

const routes = {
  "GET /health": async () => ({
    ok: true, version: VERSION, name: NAME, hostname: os.hostname(), platform: process.platform, arch: os.arch(),
    root: ROOT, tailscale: { ip: tsIp || null, dnsName: tsName || null, bound: onTailnet },
  }),

  "POST /list": async ({ path: p = "." }) => {
    const dir = await inside(p);
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const out = [];
    for (const e of entries.slice(0, 500)) {
      let size = 0;
      if (e.isFile()) size = (await fs.stat(path.join(dir, e.name)).catch(() => ({ size: 0 }))).size;
      out.push({ name: e.name, type: e.isDirectory() ? "dir" : e.isFile() ? "file" : "other", size });
    }
    return { path: path.relative(ROOT, dir) || ".", entries: out, more: entries.length > 500 };
  },

  "POST /read": async ({ path: p, offset = 0 }) => {
    const file = await inside(p);
    const buf = await fs.readFile(file);
    if (buf.subarray(0, 8000).includes(0)) return { error: "Binary file, not shown" };
    const text = buf.toString("utf8");
    const page = text.slice(offset, offset + MAX_READ);
    return { path: path.relative(ROOT, file), offset, text: page, nextOffset: offset + page.length < text.length ? offset + page.length : null };
  },

  "POST /write": async ({ path: p, content = "" }) => {
    if (typeof content !== "string" || content.length > MAX_WRITE) throw Object.assign(new Error("content too large"), { status: 413 });
    const file = await inside(p);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content, "utf8");
    return { path: path.relative(ROOT, file), bytes: Buffer.byteLength(content) };
  },

  "POST /exec": async ({ command, cwd = ".", timeoutMs = 60_000 }) => {
    if (typeof command !== "string" || !command.trim()) throw Object.assign(new Error("command required"), { status: 400 });
    return run(command, await inside(cwd), Math.min(Math.max(1000, Number(timeoutMs) || 60_000), 600_000));
  },
};

const server = http.createServer(async (req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };
  if (!ANY_NETWORK && !isTailnetAddress(req.socket.remoteAddress)) return send(403, { error: "Only devices on your tailnet can call this runner" });
  if (!authorized(req)) return send(401, { error: "bad token" });
  const handler = routes[`${req.method} ${new URL(req.url, "http://x").pathname}`];
  if (!handler) return send(404, { error: "not found" });
  let body = {};
  if (req.method === "POST") {
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > MAX_WRITE * 2) return send(413, { error: "request too large" });
    }
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      return send(400, { error: "invalid JSON" });
    }
  }
  try {
    send(200, await handler(body));
  } catch (e) {
    send(e.status || (e.code === "ENOENT" ? 404 : 500), { error: e.code === "ENOENT" ? "No such file or folder" : e.message });
  }
});

server.listen(PORT, HOST, () => {
  const name = onTailnet && tsName ? tsName : HOST;
  const url = `http://${name}:${PORT}`;
  console.log(`murmuration-runner ${VERSION} for "${NAME}"`);
  console.log(`  root:     ${ROOT}`);
  console.log(`  address:  ${url}${name !== HOST ? `  (or http://${HOST}:${PORT})` : ""}`);
  if (onTailnet) console.log("  network:  Tailscale only");
  else if (ANY_NETWORK || flag("host") || process.env.MURMURATION_HOST) console.log(`  network:  ${HOST} (${ANY_NETWORK ? "any caller with the token" : "callers outside the tailnet are refused"})`);
  else console.log("  network:  not on Tailscale. Install Tailscale and run `tailscale up`, or pass --host.");
  console.log("Add this address in Murmuration > Environments.");
});
