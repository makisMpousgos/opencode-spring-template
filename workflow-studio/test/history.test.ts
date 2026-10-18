import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  resetDb,
  closeDb,
  createRun,
  finishRun,
  createStep,
  finishStep,
  listRuns,
  getRun,
  deleteRun,
} from "../src/store/history.ts";

let dbFile: string;

beforeAll(() => {
  const dir = mkdtempSync(join(tmpdir(), "wfstudio-hist-"));
  dbFile = join(dir, "test.db");
  resetDb(dbFile);
});

afterAll(() => {
  closeDb();
});

describe("history store", () => {
  it("round-trips a run with steps and a schema-version snapshot", () => {
    const runId = createRun("java-feature", "Java Feature", 1);
    const stepId = createStep(runId, "planning", "plan", "planner", "agent", "do the plan");
    finishStep(stepId, "success", "PLAN TEXT");
    finishRun(runId, "success");

    const list = listRuns();
    expect(list.some((r) => r.id === runId)).toBe(true);

    const got = getRun(runId);
    expect(got).not.toBeNull();
    expect(got!.run.workflow_id).toBe("java-feature");
    expect(got!.run.schema_version).toBe(1);
    expect(got!.run.status).toBe("success");
    expect(got!.steps).toHaveLength(1);
    expect(got!.steps[0].component_ref).toBe("planner");
    expect(got!.steps[0].status).toBe("success");
    expect(got!.steps[0].output).toBe("PLAN TEXT");
    expect(typeof got!.steps[0].duration_ms).toBe("number");
  });

  it("records failures with an error message", () => {
    const runId = createRun("bug", "Bug", 1);
    const stepId = createStep(runId, "s", "c", "explainer", "agent", "x");
    finishStep(stepId, "failure", "", "boom");
    finishRun(runId, "failure", "boom");
    const got = getRun(runId)!;
    expect(got.run.error).toBe("boom");
    expect(got.steps[0].error).toBe("boom");
  });

  it("deletes a run and its steps", () => {
    const runId = createRun("gone", "Gone", 1);
    createStep(runId, "s", "c", "planner", "agent", "x");
    expect(getRun(runId)).not.toBeNull();
    deleteRun(runId);
    expect(getRun(runId)).toBeNull();
  });
});
