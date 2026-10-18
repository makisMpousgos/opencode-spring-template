// Direct verification of Step 2 logic (schema + history) without the vitest
// toolchain. Run with: node scripts/verify.ts
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseWorkflow } from "../src/schema/workflow.ts";
import {
  resetDb,
  closeDb,
  createRun,
  finishRun,
  createStep,
  finishStep,
  getRun,
  deleteRun,
} from "../src/store/history.ts";

let failures = 0;
function check(name: string, cond: boolean, detail = ""): void {
  if (!cond) failures++;
  console.log(`[${cond ? "PASS" : "FAIL"}] ${name}${detail ? " — " + detail : ""}`);
}

// --- schema ---
const valid = [
  "schemaVersion: 1",
  "id: java-feature",
  "name: Java Feature",
  "stages:",
  "  - id: planning",
  "    name: Planning",
  "    mode: sequential",
  "    components:",
  "      - id: plan",
  "        type: agent",
  "        ref: planner",
  "  - id: implementation",
  "    name: Implementation",
  "    mode: sequential",
  "    components:",
  "      - id: implement",
  "        type: agent",
  "        ref: developer",
  "        inputs:",
  "          - name: plan",
  "            from: plan",
  "            output: output",
].join("\n");

check("schema: valid example parses", parseWorkflow(valid).ok === true);
check("schema: bad version rejected", parseWorkflow(valid.replace("schemaVersion: 1", "schemaVersion: 2")).ok === false);
check("schema: non-kebab id rejected", parseWorkflow(valid.replace("id: java-feature", "id: Java_Feature")).ok === false);
check("schema: unknown input ref rejected", parseWorkflow(valid.replace("from: plan", "from: ghost")).ok === false);
check("schema: duplicate component id rejected", parseWorkflow(valid.replace("- id: implement\n", "- id: plan\n")).ok === false);
check("schema: bad yaml rejected", parseWorkflow("stages: [unclosed").ok === false);

// --- history ---
const dir = mkdtempSync(join(tmpdir(), "wfstudio-verify-"));
resetDb(join(dir, "verify.db"));

const runId = createRun("java-feature", "Java Feature", 1);
const stepId = createStep(runId, "planning", "plan", "planner", "agent", "produce the plan");
finishStep(stepId, "success", "PLAN TEXT");
finishRun(runId, "success");
const got = getRun(runId);
check("history: run stored", got !== null);
check("history: schema version snapshot", got?.run.schema_version === 1);
check("history: run status", got?.run.status === "success");
check("history: step output", got?.steps[0].output === "PLAN TEXT");
check("history: step duration is number", typeof got?.steps[0].duration_ms === "number");

const run2 = createRun("bug", "Bug", 1);
const step2 = createStep(run2, "s", "c", "explainer", "agent", "trace it");
finishStep(step2, "failure", "", "boom");
finishRun(run2, "failure", "boom");
const got2 = getRun(run2);
check("history: failure error recorded", got2?.run.error === "boom" && got2?.steps[0].error === "boom");

deleteRun(run2);
check("history: delete removes run", getRun(run2) === null);

closeDb();
console.log(failures === 0 ? "\nVERIFY OK" : `\nVERIFY FAILED (${failures})`);
process.exit(failures === 0 ? 0 : 1);
