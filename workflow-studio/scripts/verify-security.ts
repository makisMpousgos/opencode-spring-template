// Security + edge-case verification (plan §9, §10). Runs under plain `node`
// (no HTTP, no real agents). Run with: node scripts/verify-security.ts
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveWorkflowPath, loadWorkflow, deleteWorkflow } from "../src/store/workflows.ts";
import { redactSecrets } from "../src/security/redact.ts";
import { resetDb, closeDb, createRun, createStep, finishStep, finishRun, getRun } from "../src/store/history.ts";

let failures = 0;
function check(name: string, cond: boolean, detail: string): void {
  const mark = cond ? "PASS" : "FAIL";
  if (!cond) failures++;
  console.log(`[${mark}] ${name} — ${detail}`);
}

// --- A. Path sanitization (no traversal out of .opencode/workflows) --------
check("resolveWorkflowPath: safe id ok", resolveWorkflowPath("java-feature") !== null, `-> ${resolveWorkflowPath("java-feature")}`);
check("resolveWorkflowPath: parent dir rejected", resolveWorkflowPath("..") === null, `.. -> ${resolveWorkflowPath("..")}`);
check("resolveWorkflowPath: traversal rejected", resolveWorkflowPath("../../etc/passwd") === null, `../../etc/passwd -> ${resolveWorkflowPath("../../etc/passwd")}`);
check("resolveWorkflowPath: slash rejected", resolveWorkflowPath("a/b") === null, `a/b -> ${resolveWorkflowPath("a/b")}`);
check("resolveWorkflowPath: dot-dot name rejected", resolveWorkflowPath("a..b") === null, `a..b -> ${resolveWorkflowPath("a..b")}`);
check("resolveWorkflowPath: uppercase rejected", resolveWorkflowPath("Java") === null, `Java -> ${resolveWorkflowPath("Java")}`);
check("loadWorkflow: traversal id not found (no throw)", loadWorkflow("..").ok === false, JSON.stringify(loadWorkflow("..").errors));
check("deleteWorkflow: traversal id refused", deleteWorkflow("..").ok === false, JSON.stringify(deleteWorkflow("..").error));

// --- B. Secret redaction ----------------------------------------------------
const aws = redactSecrets("key=AKIAIOSFODNN7EXAMPLE");
check("redact: AWS access key", !aws.includes("AKIAIOSFODNN7EXAMPLE") && aws.includes("[REDACTED]"), aws);
const sk = redactSecrets("token: sk-abcdefghijklmnop1234");
check("redact: sk- key", !sk.includes("sk-abcdefghijklmnop1234") && sk.includes("[REDACTED]"), sk);
const bearer = redactSecrets("Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abc.def");
check("redact: Bearer token", bearer.includes("Bearer [REDACTED]") && !bearer.includes("eyJhbGciOiJIUzI1NiJ9"), bearer);
const apiKey = redactSecrets('api_key = "supersecretvalue123"');
check("redact: quoted api_key", apiKey.includes("api_key") && apiKey.includes("[REDACTED]") && !apiKey.includes("supersecretvalue123"), apiKey);
const pw = redactSecrets("password: hunter2secret");
check("redact: password", pw.includes("password") && pw.includes("[REDACTED]") && !pw.includes("hunter2secret"), pw);
const gh = redactSecrets("token ghp_abcdefghijklmnopqrstuvwxyz123456");
check("redact: GitHub token", !gh.includes("ghp_abcdefghijklmnopqrstuvwxyz123456") && gh.includes("[REDACTED]"), gh);
const pem = redactSecrets("-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA7\n-----END RSA PRIVATE KEY-----");
check("redact: PEM private key", !pem.includes("MIIEpAIBAAKCAQEA7") && pem.includes("[REDACTED]"), pem);
const clean = redactSecrets("Hello world, the build succeeded in 42 seconds.");
check("redact: clean text unchanged", clean === "Hello world, the build succeeded in 42 seconds.", clean);

// --- C. Redaction applied to persisted history ------------------------------
const tmp = mkdtempSync(join(tmpdir(), "ws-sec-"));
const dbPath = join(tmp, "history.db");
try {
  resetDb(dbPath);
  const runId = createRun("sec-test", "Sec Test", 1);
  const stepId = createStep(runId, "s1", "c1", "explainer", "agent", "use key AKIAIOSFODNN7EXAMPLE");
  finishStep(stepId, "success", "output with password: hunter2secret");
  finishRun(runId, "success");
  const got = getRun(runId);
  const step = got?.steps[0];
  check("history: input redacted", !!step && step.input !== null && !step.input.includes("AKIAIOSFODNN7EXAMPLE") && step.input.includes("[REDACTED]"), step?.input ?? "no step");
  check("history: output redacted", !!step && step.output !== null && !step.output.includes("hunter2secret") && step.output.includes("[REDACTED]"), step?.output ?? "no step");
} finally {
  closeDb();
  resetDb();
  rmSync(tmp, { recursive: true, force: true });
}

// Sanity: the temp dir is gone.
check("cleanup: temp db removed", !existsSync(tmp), tmp);

console.log(failures === 0 ? "\nSECURITY OK" : `\nSECURITY FAILED (${failures})`);
process.exit(failures === 0 ? 0 : 1);
