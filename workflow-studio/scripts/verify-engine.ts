// Engine verification with a fake adapter (no real opencode). Run with:
//   node scripts/verify-engine.ts
// Covers: sequential order, output passing, halt-on-failure, timeout,
// cancellation, and missing-output halt.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resetDb, closeDb, getRun } from "../src/store/history.ts";
import { startRun, cancelRun } from "../src/engine/runs.ts";
import type {
  OpenCodeAdapter,
  StepRequest,
  StepHandle,
  StepResult,
  ComponentInfo,
  StepStatus,
} from "../src/adapter/types.ts";
import type { Workflow } from "../src/schema/workflow.ts";

let failures = 0;
function check(name: string, cond: boolean, detail = ""): void {
  if (!cond) failures++;
  console.log(`[${cond ? "PASS" : "FAIL"}] ${name}${detail ? " — " + detail : ""}`);
}

interface FakeResult {
  status: StepStatus;
  output?: string;
  error?: string;
  hang?: boolean;
}

class FakeAdapter implements OpenCodeAdapter {
  readonly transport = "cli" as const;
  calls: string[] = [];
  prompts = new Map<string, string>();
  private results: Record<string, FakeResult>;
  constructor(results: Record<string, FakeResult>) {
    this.results = results;
  }
  async listAgents(): Promise<ComponentInfo[]> {
    return [];
  }
  async listCommands(): Promise<ComponentInfo[]> {
    return [];
  }
  runStep(req: StepRequest): StepHandle {
    this.calls.push(req.ref);
    this.prompts.set(req.ref, req.input);
    const r = this.results[req.ref] ?? { status: "success", output: `OUT:${req.ref}` };
    let resolveFn!: (r: StepResult) => void;
    const promise = new Promise<StepResult>((res) => {
      resolveFn = res;
    });
    if (!r.hang) {
      setTimeout(() => {
        req.onEvent?.({ type: "status", status: "running" });
        resolveFn({ status: r.status, output: r.output ?? "", error: r.error, durationMs: 1 });
      }, 5);
    }
    return {
      id: `fake-${req.ref}`,
      promise,
      cancel: async () => {
        resolveFn({ status: "cancelled", output: "", error: "cancelled", durationMs: 1 });
      },
      respondPermission: async () => {},
    };
  }
  async close(): Promise<void> {}
}

const dir = "/tmp";
const wf = (stages: Workflow["stages"]): Workflow => ({
  schemaVersion: 1,
  id: "wf",
  name: "Wf",
  stages,
});
const comp = (id: string, ref: string, extra: Partial<Workflow["stages"][number]["components"][number]> = {}) => ({
  id,
  type: "agent" as const,
  ref,
  inputs: [] as Workflow["stages"][number]["components"][number]["inputs"],
  ...extra,
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main(): Promise<void> {
  resetDb(join(mkdtempSync(join(tmpdir(), "wfstudio-engine-")), "engine.db"));

  // 1. Sequential order
  {
    const a = new FakeAdapter({ a: { status: "success", output: "A" }, b: { status: "success", output: "B" }, c: { status: "success", output: "C" } });
    const w = wf([{ id: "s1", name: "S1", mode: "sequential", components: [comp("a", "a"), comp("b", "b"), comp("c", "c")] }]);
    const { runId, done } = startRun(a, w, dir);
    const status = await done;
    check("seq: runs in order", JSON.stringify(a.calls) === JSON.stringify(["a", "b", "c"]), a.calls.join(","));
    check("seq: run success", status === "success", status);
    check("seq: history success", getRun(runId)?.run.status === "success");
  }

  // 2. Output passing
  {
    const a = new FakeAdapter({ a: { status: "success", output: "AAA" }, b: { status: "success", output: "B" } });
    const w = wf([
      { id: "s1", name: "S1", mode: "sequential", components: [comp("a", "a")] },
      { id: "s2", name: "S2", mode: "sequential", components: [comp("b", "b", { inputs: [{ name: "plan", from: "a", output: "output" }] })] },
    ]);
    const { done } = startRun(a, w, dir);
    await done;
    check("passing: b prompt contains a output", (a.prompts.get("b") ?? "").includes("AAA"), a.prompts.get("b")?.slice(0, 60));
  }

  // 3. Halt on failure
  {
    const a = new FakeAdapter({ a: { status: "failure", error: "boom" }, b: { status: "success", output: "B" } });
    const w = wf([{ id: "s1", name: "S1", mode: "sequential", components: [comp("a", "a"), comp("b", "b")] }]);
    const { runId, done } = startRun(a, w, dir);
    const status = await done;
    check("failure: halts, b not run", JSON.stringify(a.calls) === JSON.stringify(["a"]), a.calls.join(","));
    check("failure: run status failure", status === "failure", status);
    check("failure: error recorded", getRun(runId)?.run.error === "boom");
  }

  // 4. Timeout
  {
    const a = new FakeAdapter({ a: { status: "timeout", error: "timed out" } });
    const w = wf([{ id: "s1", name: "S1", mode: "sequential", components: [comp("a", "a")] }]);
    const { done } = startRun(a, w, dir);
    const status = await done;
    check("timeout: run status timeout", status === "timeout", status);
  }

  // 5. Cancellation
  {
    const a = new FakeAdapter({ a: { status: "success", hang: true }, b: { status: "success", output: "B" } });
    const w = wf([{ id: "s1", name: "S1", mode: "sequential", components: [comp("a", "a"), comp("b", "b")] }]);
    const { runId, done } = startRun(a, w, dir);
    await sleep(20); // let step a start (it hangs)
    cancelRun(runId);
    const status = await done;
    check("cancel: run status cancelled", status === "cancelled", status);
    check("cancel: b skipped", JSON.stringify(a.calls) === JSON.stringify(["a"]), a.calls.join(","));
    check("cancel: history cancelled", getRun(runId)?.run.status === "cancelled");
  }

  // 6. Missing output (b references a that runs later)
  {
    const a = new FakeAdapter({ a: { status: "success", output: "A" }, b: { status: "success", output: "B" } });
    const w = wf([
      { id: "s1", name: "S1", mode: "sequential", components: [comp("b", "b", { inputs: [{ name: "x", from: "a", output: "output" }] })] },
      { id: "s2", name: "S2", mode: "sequential", components: [comp("a", "a")] },
    ]);
    const { runId, done } = startRun(a, w, dir);
    const status = await done;
    check("missing-output: halts", status === "failure", status);
    check("missing-output: error mentions missing", (getRun(runId)?.run.error ?? "").includes("missing output"), getRun(runId)?.run.error ?? "");
    check("missing-output: nothing ran (halted before b)", a.calls.length === 0, `calls=${a.calls.join(",") || "(none)"}`);
  }

  closeDb();
  console.log(failures === 0 ? "\nENGINE VERIFY OK" : `\nENGINE VERIFY FAILED (${failures})`);
  process.exit(failures === 0 ? 0 : 1);
}

main();
