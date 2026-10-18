// End-to-end sanity: boots the REAL server and drives a REAL read-only run
// (an `explainer` step with a trivial prompt) through the full path —
// SDK adapter -> `opencode serve` -> agent -> SSE stream -> SQLite history.
//
// Uses a read-only agent so it never modifies files. Run with:
//   node scripts/verify-e2e.ts
import { spawn } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const port = 43500 + Math.floor(Math.random() * 400);
const base = `http://127.0.0.1:${port}`;
const RUN_TIMEOUT_MS = 180000;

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

const wfId = `e2e-${Date.now()}`;
try {
  const up = await waitHealth(30000);
  check("server boots", up, up ? `listening on ${base}` : `did not start. output: ${out.slice(0, 500)}`);
  if (!up) throw new Error("server did not start");

  const wf = {
    schemaVersion: 1,
    id: wfId,
    name: "E2E Read-Only",
    stages: [
      {
        id: "s1",
        name: "S1",
        mode: "sequential",
        components: [{ id: "explain", type: "agent", ref: "explainer", prompt: "Reply with exactly one word: hello" }],
      },
    ],
  };
  const created = await req("POST", "/api/workflows", wf);
  check("create read-only workflow", created.status === 201, `status=${created.status}`);

  const run = await req("POST", `/api/workflows/${wfId}/run`, {});
  check("start run (202 + runId)", run.status === 202 && !!(run.body as { runId?: string })?.runId, `status=${run.status} body=${JSON.stringify(run.body)}`);
  const runId = (run.body as { runId?: string })?.runId;
  if (!runId) throw new Error("no runId returned");

  // Consume the SSE stream until the terminal "done" frame (bounded by timeout).
  const sseRes = await fetch(base + `/api/runs/${runId}/events`);
  const reader = sseRes.body?.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let sawStepFrame = false;
  let sawDone = false;
  const frameTypes: string[] = [];
  const deadline = Date.now() + RUN_TIMEOUT_MS;
  if (reader) {
    while (Date.now() < deadline && !sawDone) {
      const guard = setTimeout(() => void reader.cancel(), Math.max(0, deadline - Date.now()));
      const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }));
      clearTimeout(guard);
      if (done) break;
      if (value) {
        buf += decoder.decode(value, { stream: true });
        let idx: number;
        while ((idx = buf.indexOf("\n\n")) !== -1) {
          const frame = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const m = frame.match(/^data: (.*)$/);
          if (!m) continue;
          const ev = JSON.parse(m[1]) as { type: string; status?: string };
          frameTypes.push(ev.type);
          if (ev.type === "step") sawStepFrame = true;
          if (ev.type === "done") sawDone = true;
        }
      }
    }
    try {
      await reader.cancel();
    } catch {
      /* ignore */
    }
  }
  // A fast run may finish before the SSE client connects, in which case the
  // server replays the final state (step=success) rather than the live
  // "running" frame. Either way we must receive a step frame + a done frame.
  check("SSE: saw a step frame", sawStepFrame, `frames=[${frameTypes.join(",")}]`);
  check("SSE: saw terminal done", sawDone, `frames=[${frameTypes.join(",")}]`);

  // Verify the persisted final state.
  const final = await req("GET", `/api/runs/${runId}`);
  const fs = final.body as {
    run?: { status: string; error?: string | null };
    steps?: Array<{ status: string; output: string | null }>;
    active: boolean;
  };
  check("run finished (not active)", fs.active === false, `active=${fs.active}`);
  check("run status = success", fs.run?.status === "success", `status=${fs.run?.status} error=${fs.run?.error ?? ""}`);
  const stepOut = fs.steps?.[0]?.output ?? "";
  check("step produced output", stepOut.trim().length > 0, `output=${JSON.stringify(stepOut.slice(0, 80))}`);
} catch (e) {
  failures++;
  console.log(`[FAIL] e2e error — ${(e as Error).message}`);
} finally {
  try {
    await req("DELETE", `/api/workflows/${wfId}`);
  } catch {
    /* ignore */
  }
  kill();
}

console.log(failures === 0 ? "\nE2E OK" : `\nE2E FAILED (${failures})`);
process.exit(failures === 0 ? 0 : 1);
