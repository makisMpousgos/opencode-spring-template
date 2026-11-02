import { tool } from "@opencode-ai/plugin";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, basename, dirname } from "node:path";
import * as http from "node:http";

// Read-only agents that a delegation may target. Restricting to these keeps the
// delegated run read-only; a write-capable agent (developer, build, tester) is
// never passed to the child.
const ALLOWED_AGENTS = [
  "explainer",
  "code-investigator",
  "debugger",
  "agentmemory-investigator",
  "grafana-logs-investigator",
];

const MIN_TIMEOUT = 60;
const MAX_TIMEOUT = 900;
const DEFAULT_TIMEOUT = 300;

// Strip a trailing inline comment: a '#' that is at the start of the line or
// preceded by whitespace, and not inside single/double quotes.
function stripInlineComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "'" && !inDouble) inSingle = !inSingle;
    else if (c === '"' && !inSingle) inDouble = !inDouble;
    else if (c === "#" && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

// Parse .opencode/repositories.yml (known simple shape) into alias -> path.
function parseRepositories(text: string): Record<string, string> {
  const map: Record<string, string> = {};
  let current: string | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = stripInlineComment(raw.replace(/\t/g, "  "));
    if (line.trim() === "") continue;
    const alias = line.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (alias) {
      current = alias[1];
      continue;
    }
    const path =
      line.match(/^ {4}path:\s*['"](.+?)['"]\s*$/) ||
      line.match(/^ {4}path:\s*([^\s#]+)\s*$/);
    if (path && current) {
      map[current] = path[1];
      current = null;
    }
  }
  return map;
}

function isPathLike(repo: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(repo) || repo.startsWith("/") || repo.startsWith("\\");
}

function resolveRepo(directory: string, repo: string, allowUnregisteredPath: boolean): string | null {
  if (isPathLike(repo)) return allowUnregisteredPath ? repo : null;
  const ymlPath = join(directory, ".opencode", "repositories.yml");
  if (!existsSync(ymlPath)) return null;
  const map = parseRepositories(readFileSync(ymlPath, "utf8"));
  return map[repo] || null;
}

function listAliases(directory: string): string {
  const ymlPath = join(directory, ".opencode", "repositories.yml");
  if (!existsSync(ymlPath)) return "No .opencode/repositories.yml found.";
  const map = parseRepositories(readFileSync(ymlPath, "utf8"));
  const keys = Object.keys(map);
  return keys.length ? `Available aliases: ${keys.join(", ")}.` : "repositories.yml has no entries.";
}

// The flag that auto-approves non-denied permissions differs by opencode version:
// v1 uses --dangerously-skip-permissions, v2 uses --auto. Detected lazily and cached.
let cachedAutoFlag: string | null = null;
function detectAutoFlag(): Promise<string> {
  if (cachedAutoFlag) return Promise.resolve(cachedAutoFlag);
  return new Promise((resolve) => {
    execFile("opencode", ["run", "--help"], { shell: false, timeout: 15000 }, (err, stdout, stderr) => {
      const text = `${stdout || ""}\n${stderr || ""}`;
      let flag = "--dangerously-skip-permissions";
      if (text.includes("--auto")) flag = "--auto";
      else if (text.includes("--dangerously-skip-permissions")) flag = "--dangerously-skip-permissions";
      cachedAutoFlag = flag;
      resolve(flag);
    });
  });
}

function randomPort(): number {
  return 40000 + Math.floor(Math.random() * 20000);
}

// ---------------------------------------------------------------------------
// Local opencode server discovery + HTTP API.
//
// The preferred path is to drive an opencode server's HTTP API: create a
// session in the target directory, post the prompt as a message, and read the
// assistant's reply. A server launched in a repo loads that repo's
// AGENTS.md/agents/skills, so targeting the server that was launched in the
// target repo gives the delegated run the right context. When no server is
// running one is STARTED for the target (kept running, registered in the
// shared registry) so the delegated session always exists and shows in the
// calling repo's Workflow Studio Runs list; a headless `opencode run` is only
// a last resort (it can hang during instance init in some environments and
// leaves no titled session, so the Runs list would not show the delegation).
// ---------------------------------------------------------------------------

type HttpResult = { status: number; body: string };

function httpJson(port: number, method: string, path: string, body: unknown, timeoutMs: number): Promise<HttpResult> {
  return new Promise((resolve) => {
    const data = body !== undefined ? JSON.stringify(body) : null;
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path,
        method,
        timeout: timeoutMs,
        headers: data ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } : {},
      },
      (res) => {
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: d }));
      },
    );
    req.on("error", (e: Error) => resolve({ status: 0, body: e.message }));
    req.on("timeout", () => {
      req.destroy();
      resolve({ status: 0, body: "timeout" });
    });
    if (data) req.write(data);
    req.end();
  });
}

// True if the port answers GET /session with 200 + JSON (the opencode-server signature).
async function isOpencodeServer(port: number): Promise<boolean> {
  const r = await httpJson(port, "GET", "/session", undefined, 1500);
  const t = r.body.trim();
  return r.status === 200 && (t.startsWith("[") || t.startsWith("{"));
}

// The port pinned in the target repo's .opencode/opencode.json (server.port), if any.
// A repo that pins a port is conventionally served by a TUI on exactly that port.
function readPinnedPort(targetPath: string): number | null {
  try {
    const cfg = JSON.parse(readFileSync(join(targetPath, ".opencode", "opencode.json"), "utf8")) as {
      server?: { port?: unknown };
    };
    const p = cfg?.server?.port;
    return typeof p === "number" && p > 0 ? p : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Workflow Studio server registry.
//
// When Workflow Studio starts an `opencode serve` for a repo it writes one
// JSON file per repo under ~/.opencode/workflow-studio/servers/ (same layout
// as workflow-studio/src/adapter/server-registry.ts). Reading it first gives
// the exact port without scanning every local listening port — and finds a
// server even before it has any session. Stale entries (dead port) are
// removed best-effort.
// ---------------------------------------------------------------------------

interface StudioServerEntry {
  repoPath: string;
  port: number;
  pid: number;
  startedAt: string;
  source: string;
}

function studioRegistryFile(targetPath: string): string {
  const norm = targetPath.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const hash = createHash("sha1").update(norm).digest("hex").slice(0, 16);
  return join(homedir(), ".opencode", "workflow-studio", "servers", `${hash}.json`);
}

function readStudioRegistryEntry(targetPath: string): StudioServerEntry | null {
  try {
    const file = studioRegistryFile(targetPath);
    if (!existsSync(file)) return null;
    const e = JSON.parse(readFileSync(file, "utf8")) as StudioServerEntry;
    return typeof e?.port === "number" && typeof e?.repoPath === "string" ? e : null;
  } catch {
    return null;
  }
}

// Write the shared registry entry for a server this plugin started (same
// layout as Workflow Studio's registerServer) so the app and future
// delegations find the port without scanning. Best-effort.
function writeStudioRegistryEntry(targetPath: string, port: number, pid: number): void {
  try {
    const file = studioRegistryFile(targetPath);
    mkdirSync(dirname(file), { recursive: true });
    const entry: StudioServerEntry = {
      repoPath: targetPath,
      port,
      pid,
      startedAt: new Date().toISOString(),
      source: "workflow-studio",
    };
    writeFileSync(file, JSON.stringify(entry, null, 2));
  } catch {
    /* best-effort */
  }
}

// Enumerate local LISTENING ports (127.0.0.1 / 0.0.0.0) via netstat (win) or lsof (posix).
function getListeningPorts(): Promise<number[]> {
  const isWin = process.platform === "win32";
  const cmd = isWin ? "netstat" : "lsof";
  const args = isWin ? ["-ano"] : ["-nP", "-iTCP", "-sTCP:LISTEN"];
  return new Promise((resolve) => {
    execFile(cmd, args, { shell: false, timeout: 5000, windowsHide: true }, (err, stdout) => {
      const ports = new Set<number>();
      if (!err && stdout) {
        for (const line of stdout.split(/\r?\n/)) {
          const m = line.match(/(?:127\.0\.0\.1|0\.0\.0\.0|\[::1\]|::1):(\d+)/);
          if (m) ports.add(parseInt(m[1], 10));
        }
      }
      resolve(Array.from(ports));
    });
  });
}

function normalizePath(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

// Does this /session body reference the target directory?
function sessionHasDirectory(body: string, targetPath: string): boolean {
  const norm = normalizePath(targetPath);
  if (!norm) return false;
  return body.toLowerCase().includes(norm);
}

type ServerHit = { port: number; how: string };

// Find a running opencode server that was launched in (or is serving) targetPath.
// Order: (1) the Workflow Studio registry (exact port, no scanning), (2) the
// port pinned in the target repo's config, (3) any local server whose /session
// list already references the target directory. Best-effort; returns null when
// nothing suitable is found.
async function findServer(targetPath: string): Promise<ServerHit | null> {
  const reg = readStudioRegistryEntry(targetPath);
  if (reg) {
    if (await isOpencodeServer(reg.port)) {
      return { port: reg.port, how: `workflow-studio registry :${reg.port}` };
    }
    try {
      rmSync(studioRegistryFile(targetPath), { force: true }); // stale entry — self-heal
    } catch {
      /* best-effort */
    }
  }
  const pinned = readPinnedPort(targetPath);
  if (pinned && (await isOpencodeServer(pinned))) {
    return { port: pinned, how: `pinned server.port ${pinned}` };
  }
  let ports: number[];
  try {
    ports = await getListeningPorts();
  } catch {
    return null;
  }
  for (const p of ports) {
    const r = await httpJson(p, "GET", "/session", undefined, 1500);
    if (r.status === 200 && sessionHasDirectory(r.body, targetPath)) {
      return { port: p, how: `server :${p} has a session in this repo` };
    }
  }
  return null;
}

// Best-effort kill of a (possibly early-exited) server process.
function killBestEffort(pid: number | undefined): void {
  if (!pid) return;
  try {
    if (process.platform === "win32") {
      execFile("taskkill", ["/pid", String(pid), "/T", "/F"], { shell: false, windowsHide: true }, () => {});
    } else {
      process.kill(pid, "SIGKILL");
    }
  } catch {
    /* best-effort */
  }
}

// Start an `opencode serve` in the target directory (mirrors what Workflow
// Studio does for its own repos), wait until it is live, and register it in
// the shared registry. The server is KEPT running (reused by the app and by
// future delegations). Returns { port, pid }.
function spawnServer(targetPath: string): Promise<{ port: number; pid: number }> {
  return new Promise((resolve, reject) => {
    const port = randomPort();
    const proc = spawn("opencode", ["serve", "--hostname=127.0.0.1", `--port=${port}`], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      cwd: targetPath,
    });
    let out = "";
    let settled = false;
    const fail = (msg: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killBestEffort(proc.pid);
      reject(new Error(msg));
    };
    const timer = setTimeout(
      () => fail(`opencode serve did not start within 30s. Output: ${out.slice(0, 2000)}`),
      30000,
    );
    const onData = (c: Buffer) => {
      out += c.toString();
      for (const line of out.split("\n")) {
        if (line.startsWith("opencode server listening") && !settled) {
          settled = true;
          clearTimeout(timer);
          writeStudioRegistryEntry(targetPath, port, proc.pid ?? -1);
          resolve({ port, pid: proc.pid ?? -1 });
          return;
        }
      }
    };
    proc.stdout?.on("data", onData);
    proc.stderr?.on("data", onData);
    proc.on("exit", (code) => fail(`opencode serve exited early (code ${code}). Output: ${out.slice(0, 2000)}`));
    proc.on("error", (e) => fail(`opencode serve could not start: ${e.message}`));
  });
}

// ---------------------------------------------------------------------------
// delegate_status helpers: classify every local listening port once, then
// report per-repository server status.
// ---------------------------------------------------------------------------

type ServerProbe = { isServer: boolean; dirs: string[] };

// Probe each listening port once (concurrently) and classify it: is it an
// opencode server, and which directories do its sessions live in?
async function probeServers(ports: number[]): Promise<Map<number, ServerProbe>> {
  const map = new Map<number, ServerProbe>();
  await Promise.all(
    ports.map(async (p) => {
      const r = await httpJson(p, "GET", "/session", undefined, 1500);
      const t = r.body.trim();
      if (r.status === 200 && (t.startsWith("[") || t.startsWith("{"))) {
        let dirs: string[] = [];
        try {
          const arr = JSON.parse(t);
          if (Array.isArray(arr)) {
            const seen = new Set<string>();
            for (const s of arr) {
              const d = s && typeof s.directory === "string" ? s.directory : "";
              if (d) seen.add(d);
            }
            dirs = Array.from(seen);
          }
        } catch {
          // JSON-ish body but not an array of sessions: still a server, no dir info.
        }
        map.set(p, { isServer: true, dirs });
      } else {
        map.set(p, { isServer: false, dirs: [] });
      }
    }),
  );
  return map;
}

// Shorten a path for display: keep the last two segments (…\parent\child).
function shortPath(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  if (parts.length <= 3) return p;
  return "…\\" + parts.slice(-2).join("\\");
}

type RepoRow = { label: string; path: string; status: string; port: number | null };

// Status for one repository: Workflow Studio registry first, then pinned
// port, then any server with a session in that directory. Read-only.
function rowForRepo(path: string, pinned: number | null, probed: Map<number, ServerProbe>): RepoRow {
  if (!existsSync(path)) return { label: "", path, status: "⚪ path missing", port: null };
  const reg = readStudioRegistryEntry(path);
  if (reg) {
    if (probed.get(reg.port)?.isServer) {
      return { label: "", path, status: `🟢 **:${reg.port}** (workflow-studio registry)`, port: reg.port };
    }
    // Only self-heal when the port scan actually produced results — if the
    // scan failed (netstat/lsof error) an empty map proves nothing.
    if (probed.size > 0) {
      try {
        rmSync(studioRegistryFile(path), { force: true });
      } catch {
        /* best-effort */
      }
    }
  }
  if (pinned && probed.get(pinned)?.isServer) {
    return { label: "", path, status: `🟢 **:${pinned}** (pinned server.port)`, port: pinned };
  }
  for (const [p, info] of probed) {
    if (info.isServer && info.dirs.some((d) => normalizePath(d) === normalizePath(path))) {
      return { label: "", path, status: `🟢 **:${p}** (session match)`, port: p };
    }
  }
  if (pinned) return { label: "", path, status: `🟡 pinned **:${pinned}**, not responding`, port: null };
  return { label: "", path, status: "🔴 not running", port: null };
}

// Pull the assistant's text out of a POST /session/:id/message response body.
function extractText(body: string): string {
  try {
    const parsed = JSON.parse(body) as { parts?: Array<{ type: string; text?: string }> };
    const parts = parsed.parts || [];
    const text = parts.filter((p) => p.type === "text" && p.text).map((p) => p.text as string).join("\n").trim();
    if (text) return text;
    const reasoning = parts.filter((p) => p.type === "reasoning" && p.text).map((p) => p.text as string).join("\n").trim();
    return reasoning || body.slice(0, 4000);
  } catch {
    return body.slice(0, 4000);
  }
}

// Run the investigation against a running server's HTTP API. The session is
// KEPT (not deleted) and titled "↪ delegate from <this repo>: <task>" so
// Workflow Studio can attribute it to THIS repo's Runs list and open its
// live transcript.
async function runViaHttp(port: number, targetPath: string, task: string, agent: string | undefined, title: string, timeoutMs: number): Promise<string> {
  let created = await httpJson(port, "POST", "/session", { directory: targetPath, title }, 15000);
  if (created.status !== 200) {
    // Some builds reject `title` in the create body — retry without it.
    created = await httpJson(port, "POST", "/session", { directory: targetPath }, 15000);
  }
  if (created.status !== 200) throw new Error(`create session failed (HTTP ${created.status}): ${created.body.slice(0, 300)}`);
  const sid = (JSON.parse(created.body) as { id?: string }).id;
  if (!sid) throw new Error(`create session returned no id: ${created.body.slice(0, 300)}`);

  // Best-effort: ensure the title is set (covers builds that ignore it on create).
  await httpJson(port, "PATCH", `/session/${sid}`, { title }, 5000);

  const msgBody: Record<string, unknown> = { parts: [{ type: "text", text: task }] };
  if (agent) msgBody.agent = agent;
  const msg = await httpJson(port, "POST", `/session/${sid}/message`, msgBody, timeoutMs);
  if (msg.status !== 200) throw new Error(`message failed (HTTP ${msg.status}): ${msg.body.slice(0, 300)}`);
  return extractText(msg.body);
}

// Last resort: spawn a fresh headless `opencode run`. Used only when a server
// cannot be started (or the HTTP API fails). Leaves no titled session, so the
// Runs list may not show the delegation.
async function runViaExec(targetPath: string, task: string, agent: string | undefined, model: string | undefined, autoApprove: boolean, seconds: number): Promise<string> {
  const port = randomPort();
  const cmdArgs = ["run", "--dir", targetPath, "--port", String(port)];
  if (agent) cmdArgs.push("--agent", agent);
  if (model) cmdArgs.push("--model", model);
  if (autoApprove) cmdArgs.push(await detectAutoFlag());
  cmdArgs.push(task);
  const timeout = seconds * 1000;
  return new Promise<string>((resolve) => {
    execFile("opencode", cmdArgs, { shell: false, timeout, maxBuffer: 10 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
      const out = (stdout || "").trim();
      const detail = (stderr || "").trim();
      if (error) {
        if (error.killed) {
          resolve(`opencode run timed out after ${seconds}s (killed).`);
          return;
        }
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          resolve("could not launch 'opencode' (not found on PATH).");
          return;
        }
        resolve(`opencode run failed (exit ${error.code ?? "?"}).\n` + (detail ? detail.slice(0, 4000) : error.message) + (out ? `\n--- stdout ---\n${out.slice(0, 4000)}` : ""));
        return;
      }
      if (!out) resolve("opencode run produced no output.");
      else resolve(out.slice(0, 20000));
    });
  });
}

export default async (input) => {
  const directory = input.directory;
  return {
    tool: {
      delegate_to_repo: tool({
        description:
          "Delegate a read-only code question to ANOTHER repository's own opencode instance. " +
          "Prefers the repo's already-running opencode server (its HTTP API) so the delegated " +
          "run loads that repo's own AGENTS.md/agents/skills in its own context window and returns " +
          "only the final answer. When no server is running it starts one for the target (kept " +
          "running and registered); a headless `opencode run` is only a last resort. Asks the " +
          "user for approval before delegating; the delegated session is kept and titled so " +
          "Workflow Studio can show it in THIS repo's Runs list (with a notification) and open " +
          "its live transcript. Use for cross-repository questions to keep this session's " +
          "context small. Read-only: do not use for changes.",
        args: {
          repo: tool.schema
            .string()
            .describe(
              "Repository alias from .opencode/repositories.yml (e.g. designs, shared). " +
                "Absolute paths are only accepted when allowUnregisteredPath is true.",
            ),
          task: tool.schema
            .string()
            .describe(
              "The read-only investigation question to run in the target repo. Be specific: " +
                "name the classes/endpoints/events/tables and the expected vs observed behaviour. " +
                "Always state it is a read-only investigation.",
            ),
          agent: tool.schema
            .string()
            .optional()
            .describe(
              "Read-only agent to use in the target repo. One of: " +
                ALLOWED_AGENTS.join(", ") + ". Omit to use that repo's default agent.",
            ),
          model: tool.schema
            .string()
            .optional()
            .describe("Model override in provider/model form (optional; used by the opencode run fallback)."),
          timeoutSeconds: tool.schema
            .number()
            .optional()
            .describe(`Max seconds to wait (clamped to ${MIN_TIMEOUT}-${MAX_TIMEOUT}, default ${DEFAULT_TIMEOUT}).`),
          allowUnregisteredPath: tool.schema
            .boolean()
            .optional()
            .describe(
              "Set true to allow an absolute path not in repositories.yml. Requires explicit " +
                "user approval; default false.",
            ),
          autoApprovePermissions: tool.schema
            .boolean()
            .optional()
            .describe(
              "For the opencode run fallback: pass the auto-approve flag so it does not hang on " +
                "permission prompts in headless mode. Default true. (The HTTP-API path is governed " +
                "by the target repo's own permission config.)",
            ),
          requireRunning: tool.schema
            .boolean()
            .optional()
            .describe(
            "If true, refuse to delegate when no opencode server is running for the target repo " +
            "(returns a 'start one and retry' message instead of starting a new server). " +
            "Default false.",
            ),
        },
        async execute(args, context) {
          const allowUnreg = args.allowUnregisteredPath ?? false;
          if (isPathLike(args.repo) && !allowUnreg) {
            return (
              `Absolute paths are not allowed by default. Use a registered alias, or pass ` +
              `allowUnregisteredPath=true (requires explicit approval). ${listAliases(directory)}`
            );
          }
          const targetPath = resolveRepo(directory, args.repo, allowUnreg);
          if (!targetPath) {
            return `Repository "${args.repo}" could not be resolved. ${listAliases(directory)}`;
          }
          if (!existsSync(targetPath)) {
            return `Repository path does not exist: ${targetPath}`;
          }
          if (args.agent && !ALLOWED_AGENTS.includes(args.agent)) {
            return `Unknown agent "${args.agent}". Allowed read-only agents: ${ALLOWED_AGENTS.join(", ")}.`;
          }
          const seconds = Math.min(MAX_TIMEOUT, Math.max(MIN_TIMEOUT, Math.round(args.timeoutSeconds ?? DEFAULT_TIMEOUT)));
          const timeoutMs = seconds * 1000;

          // Always ask the user before delegating to another repository. In
          // Workflow Studio this surfaces as the "Attention required" panel in
          // the run monitor; "Always" persists the approval for this repo.
          const title = `↪ delegate from ${basename(directory)}: ${args.task.slice(0, 60)}`;
          try {
            await context.ask({
              permission: "delegate_to_repo",
              patterns: [targetPath],
              always: [targetPath],
              metadata: { description: `Delegate prompt to "${args.repo}" (${targetPath}): ${args.task.slice(0, 120)}` },
            });
          } catch {
            return `delegate_to_repo: delegation to "${args.repo}" was rejected by the user.`;
          }

          const server = await findServer(targetPath);
          if (args.requireRunning && !server) {
            return `No opencode server is running for "${args.repo}" (${targetPath}). Start one (run opencode in that folder) and retry.`;
          }

          // Resolve the server to run the prompt on: an already-running one, or
          // — when none is running — a freshly started one (kept running and
          // registered in the shared registry). The delegated session then
          // always exists on a server, so it always shows in the calling
          // repo's Workflow Studio Runs list (toast + live transcript).
          let port: number;
          let how: string;
          if (server) {
            port = server.port;
            how = `running server :${server.port} (${server.how})`;
          } else {
            try {
              const spawned = await spawnServer(targetPath);
              port = spawned.port;
              how = `started a new server :${spawned.port} (kept running)`;
            } catch (e) {
              const msg = e instanceof Error ? e.message : String(e);
              const fb = await runViaExec(targetPath, args.task, args.agent, args.model, args.autoApprovePermissions ?? true, seconds);
              return `[delegate_to_repo: ${args.repo} @ ${targetPath} | could not start a server (${msg}); fell back to opencode run]\n${fb}`;
            }
          }

          try {
            const result = await runViaHttp(port, targetPath, args.task, args.agent, title, timeoutMs);
            return `[delegate_to_repo: ${args.repo} @ ${targetPath} | via ${how}]\n${result}`;
          } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            if (args.requireRunning) {
              return `delegate_to_repo: HTTP API on server :${port} failed: ${msg}`;
            }
            const fb = await runViaExec(targetPath, args.task, args.agent, args.model, args.autoApprovePermissions ?? true, seconds);
            return `[delegate_to_repo: ${args.repo} @ ${targetPath} | HTTP API failed (${msg}); fell back to opencode run]\n${fb}`;
          }
        },
      }),
      delegate_status: tool({
        description:
          "Show which repositories have a running opencode server and on which port: every " +
          "registered repository (from .opencode/repositories.yml), the current repository, and " +
          "any other running opencode server. Read-only. Use before delegating to see which " +
          "repos will use the fast HTTP path.",
        args: {
          repo: tool.schema
            .string()
            .optional()
            .describe(
              "Only check this repository: an alias from .opencode/repositories.yml or an " +
                "absolute path. Default: all registered repositories.",
            ),
        },
        async execute(args) {
          if (!directory) return "delegate_status: unknown session directory.";
          const ymlPath = join(directory, ".opencode", "repositories.yml");
          const registered = existsSync(ymlPath) ? parseRepositories(readFileSync(ymlPath, "utf8")) : {};

          let ports: number[];
          try {
            ports = await getListeningPorts();
          } catch {
            ports = [];
          }
          const probed = await probeServers(ports);

          const rows: RepoRow[] = [];
          if (args.repo) {
            if (isPathLike(args.repo)) {
              const label = args.repo.split(/[\\/]/).filter(Boolean).pop() || args.repo;
              rows.push({ ...rowForRepo(args.repo, readPinnedPort(args.repo), probed), label });
            } else if (registered[args.repo]) {
              const path = registered[args.repo];
              rows.push({ ...rowForRepo(path, readPinnedPort(path), probed), label: args.repo });
            } else {
              return `Unknown alias "${args.repo}". ${listAliases(directory)}`;
            }
          } else {
            for (const alias of Object.keys(registered)) {
              const path = registered[alias];
              rows.push({ ...rowForRepo(path, readPinnedPort(path), probed), label: alias });
            }
          }

          const curRow = { ...rowForRepo(directory, readPinnedPort(directory), probed), label: "" };

          const attributed = new Set<number>();
          for (const r of rows) if (r.port !== null) attributed.add(r.port);
          if (curRow.port !== null) attributed.add(curRow.port);

          const others: Array<{ port: number; dirs: string[] }> = [];
          for (const [p, info] of probed) {
            if (info.isServer && !attributed.has(p)) others.push({ port: p, dirs: info.dirs });
          }
          others.sort((a, b) => a.port - b.port);

          const green = rows.filter((r) => r.status.startsWith("🟢")).length;
          const lines: string[] = [];
          lines.push(
            args.repo
              ? `## 🖥️ opencode server status — ${args.repo}`
              : `## 🖥️ opencode server status — ${green}/${rows.length} registered repos reachable`,
          );
          lines.push("");
          if (rows.length) {
            lines.push("### 📚 Registered repositories");
            lines.push("");
            lines.push("| repo | path | server |");
            lines.push("|---|---|---|");
            for (const r of rows) lines.push(`| ${r.label} | \`${shortPath(r.path)}\` | ${r.status} |`);
            lines.push("");
          } else {
            lines.push("No repositories registered in `.opencode/repositories.yml`.");
            lines.push("");
          }
          lines.push("### 📍 Current repository");
          lines.push("");
          lines.push(`- **${shortPath(directory)}** → ${curRow.status}`);
          lines.push("");
          if (others.length) {
            lines.push("### 🛰️ Other running opencode servers");
            lines.push("");
            for (const o of others) {
              const dirs = o.dirs.length ? o.dirs.map((d) => `\`${shortPath(d)}\``).join(", ") : "no sessions (directory unknown)";
              lines.push(`- **:${o.port}** → ${dirs}`);
            }
            lines.push("");
          }
          return lines.join("\n");
        },
      }),
    },
  };
};
