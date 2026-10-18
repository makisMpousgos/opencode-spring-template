// Verifies the run HTTP routes' non-executing paths: pre-launch validation,
// 404/409 handling, and the SSE replay for an unknown run. Real execution is
// covered by scripts/verify-engine.ts (FakeAdapter). Run with: node scripts/verify-routes.ts
import { spawn } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const port = 43100 + Math.floor(Math.random() * 900);
const base = `http://127.0.0.1:${port}`;

const proc = spawn(process.execPath, [resolve(root, "src", "server.ts")], {
  env: { ...process.env, WORKFLOW_STUDIO_PORT: String(port), LOG_LEVEL: "silent" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});

let out = "";
proc.stdout?.on("data", (c) => (out += c.toString()));
proc.stderr?.on("data", (c) => (out += c.toString()));

async function req(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const r = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  return { status: r.status, body: parsed };
}

async function waitHealth(timeoutMs: number): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(base + "/api/health");
      if (r.status === 200) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((res) => setTimeout(res, 250));
  }
  return false;
}

function kill(): void {
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  } else {
    try {
      process.kill(-proc.pid, "SIGKILL");
    } catch {
      proc.kill("SIGKILL");
    }
  }
}

let failures = 0;
function check(name: string, cond: boolean, detail: string): void {
  const mark = cond ? "PASS" : "FAIL";
  if (!cond) failures++;
  console.log(`[${mark}] ${name} — ${detail}`);
}

const testId = `runroute-${Date.now()}`;
try {
  const up = await waitHealth(30000);
  check("server boots", up, up ? `listening on ${base}` : `did not start. output: ${out.slice(0, 500)}`);
  if (!up) throw new Error("server did not start");

  // A schema-valid workflow whose agent ref does not exist.
  const badWf = {
    schemaVersion: 1,
    id: testId,
    name: "Run Route Test",
    stages: [{ id: "s1", name: "S1", mode: "sequential", components: [{ id: "c1", type: "agent", ref: "no-such-agent-xyz", prompt: "hi" }] }],
  };
  const created = await req("POST", "/api/workflows", badWf);
  check("create workflow w/ unknown ref (schema-valid)", created.status === 201, `status=${created.status}`);

  // Starting a run must fail validation BEFORE launching any agent.
  const run = await req("POST", `/api/workflows/${testId}/run`, {});
  check("POST /run rejects unknown ref (pre-launch)", run.status === 400, `status=${run.status} body=${JSON.stringify(run.body)}`);

  // Starting a run on a missing workflow.
  const runMissing = await req("POST", `/api/workflows/does-not-exist/run`, {});
  check("POST /run on missing workflow (400)", runMissing.status === 400, `status=${runMissing.status}`);

  // Run list (may be empty).
  const list = await req("GET", "/api/runs");
  check("GET /api/runs (list)", list.status === 200 && Array.isArray(list.body), `status=${list.status} count=${(list.body as unknown[])?.length ?? "n/a"}`);

  // Unknown run state.
  const getMissing = await req("GET", "/api/runs/nope");
  check("GET /api/runs/:id (404)", getMissing.status === 404, `status=${getMissing.status}`);

  // Cancel an inactive/unknown run.
  const cancel = await req("POST", "/api/runs/nope/cancel", {});
  check("POST /cancel unknown run (409)", cancel.status === 409, `status=${cancel.status}`);

  // Permission on an inactive run.
  const perm = await req("POST", "/api/runs/nope/permissions/p1", { response: "once" });
  check("POST /permissions unknown run (404)", perm.status === 404, `status=${perm.status}`);

  // SSE for an unknown run replays a terminal "done" frame, then closes.
  const sse = await fetch(base + "/api/runs/nope/events");
  const sseText = await sse.text();
  const frames = sseText
    .split("\n\n")
    .map((f) => f.replace(/^data: /, ""))
    .filter(Boolean)
    .map((f) => {
      try {
        return JSON.parse(f) as { type: string; status?: string };
      } catch {
        return null;
      }
    })
    .filter((f): f is { type: string; status?: string } => f !== null);
  const hasDone = frames.some((f) => f.type === "done");
  check("GET /events unknown run (SSE done frame)", sse.status === 200 && hasDone, `status=${sse.status} frames=${frames.map((f) => f.type).join(",")}`);
} catch (e) {
  failures++;
  console.log(`[FAIL] verify-routes error — ${(e as Error).message}`);
} finally {
  // Clean up the throwaway workflow, then stop the server.
  try {
    await req("DELETE", `/api/workflows/${testId}`);
  } catch {
    /* ignore */
  }
  kill();
}

console.log(failures === 0 ? "\nRUN-ROUTES OK" : `\nRUN-ROUTES FAILED (${failures})`);
process.exit(failures === 0 ? 0 : 1);
