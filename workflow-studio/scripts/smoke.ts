// Smoke test: boots the real server on a random port, hits the Step 2
// endpoints, and shuts it down. Run with: node scripts/smoke.ts
import { spawn } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const port = 42900 + Math.floor(Math.random() * 900);
const base = `http://127.0.0.1:${port}`;

const proc = spawn(process.execPath, [resolve(root, "src", "server.ts")], {
  env: { ...process.env, WORKFLOW_STUDIO_PORT: String(port), LOG_LEVEL: "silent" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});

let out = "";
proc.stdout?.on("data", (c) => (out += c.toString()));
proc.stderr?.on("data", (c) => (out += c.toString()));

async function get(path: string): Promise<{ status: number; body: unknown }> {
  const r = await fetch(base + path);
  const text = await r.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: r.status, body };
}

async function post(path: string, body: unknown): Promise<{ status: number; body: unknown }> {
  const r = await fetch(base + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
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
      const r = await get("/api/health");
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

try {
  const up = await waitHealth(30000);
  check("server boots", up, up ? `listening on ${base}` : `did not start. output: ${out.slice(0, 500)}`);
  if (!up) throw new Error("server did not start");

  const health = await get("/api/health");
  check("GET /api/health", health.status === 200 && (health.body as { ok?: boolean })?.ok === true, JSON.stringify(health.body));

  // Frontend serving (only meaningful when web/dist is built).
  const root = await get("/");
  const rootText = typeof root.body === "string" ? root.body : JSON.stringify(root.body);
  const hasFrontend = root.status === 200 && rootText.includes('<div id="root">');
  check("GET / (serves frontend shell)", hasFrontend, hasFrontend ? "index.html served" : `status=${root.status} body=${rootText.slice(0, 80)}`);
  if (hasFrontend) {
    const deep = await get("/some/deep/link");
    const deepText = typeof deep.body === "string" ? deep.body : JSON.stringify(deep.body);
    check("GET /deep/link (SPA fallback)", deep.status === 200 && deepText.includes('<div id="root">'), `status=${deep.status}`);
  }
  const api404 = await get("/api/nope");
  check("GET /api/nope (404 json)", api404.status === 404, `status=${api404.status}`);

  const comp = await get("/api/components");
  const compBody = comp.body as { agents?: unknown[]; commands?: unknown[] };
  check(
    "GET /api/components",
    comp.status === 200 && Array.isArray(compBody.agents) && Array.isArray(compBody.commands),
    `agents=${compBody.agents?.length} commands=${compBody.commands?.length}`,
  );

  const wf = await get("/api/workflows");
  check("GET /api/workflows", wf.status === 200 && Array.isArray(wf.body), `count=${(wf.body as unknown[]).length}`);

  // Workflow CRUD round-trip (uses a throwaway id, cleaned up at the end).
  const testId = `smoke-${Date.now()}`;
  const testWf = {
    schemaVersion: 1,
    id: testId,
    name: "Smoke Workflow",
    stages: [
      {
        id: "only",
        name: "Only",
        mode: "sequential",
        components: [{ id: "step1", type: "agent", ref: "explainer", prompt: "say hi" }],
      },
    ],
  };
  const created = await post("/api/workflows", testWf);
  check("POST /api/workflows (create)", created.status === 201, `status=${created.status}`);

  const listed = await get("/api/workflows");
  check(
    "GET /api/workflows (lists created)",
    (listed.body as Array<{ id: string }>).some((w) => w.id === testId),
    `count=${(listed.body as unknown[]).length}`,
  );

  const loaded = await get(`/api/workflows/${testId}`);
  check(
    "GET /api/workflows/:id (load)",
    loaded.status === 200 && (loaded.body as { workflow?: { id?: string } })?.workflow?.id === testId,
    `status=${loaded.status}`,
  );

  const validated = await post(`/api/workflows/${testId}/validate`, {});
  check(
    "POST /api/workflows/:id/validate",
    validated.status === 200 && (validated.body as { ok?: boolean })?.ok === true,
    JSON.stringify(validated.body),
  );

  const badCreate = await post("/api/workflows", { schemaVersion: 1, id: "Bad_ID", name: "x", stages: [] });
  check("POST /api/workflows (rejects invalid)", badCreate.status === 400, `status=${badCreate.status}`);

  const del = await fetch(base + `/api/workflows/${testId}`, { method: "DELETE" });
  check("DELETE /api/workflows/:id", del.status === 200, `status=${del.status}`);
  const afterDel = await get(`/api/workflows/${testId}`);
  check("GET deleted workflow (404)", afterDel.status === 404, `status=${afterDel.status}`);

  const hist = await get("/api/history");
  check("GET /api/history", hist.status === 200 && Array.isArray(hist.body), `count=${(hist.body as unknown[]).length}`);

  const missing = await get("/api/workflows/does-not-exist");
  check("GET /api/workflows/:id (404)", missing.status === 404, `status=${missing.status}`);
} catch (e) {
  failures++;
  console.log(`[FAIL] smoke error — ${(e as Error).message}`);
} finally {
  kill();
}

console.log(failures === 0 ? "\nSMOKE OK" : `\nSMOKE FAILED (${failures})`);
process.exit(failures === 0 ? 0 : 1);
