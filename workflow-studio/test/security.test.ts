import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveWorkflowPath, loadWorkflow, deleteWorkflow } from "../src/store/workflows.ts";
import { redactSecrets } from "../src/security/redact.ts";
import { resetDb, closeDb, createRun, createStep, finishStep, finishRun, getRun } from "../src/store/history.ts";

describe("path sanitization", () => {
  it("resolves a safe kebab id inside the workflows dir", () => {
    expect(resolveWorkflowPath("java-feature")).not.toBeNull();
  });
  it("rejects traversal and unsafe ids", () => {
    expect(resolveWorkflowPath("..")).toBeNull();
    expect(resolveWorkflowPath("../../etc/passwd")).toBeNull();
    expect(resolveWorkflowPath("a/b")).toBeNull();
    expect(resolveWorkflowPath("a..b")).toBeNull();
    expect(resolveWorkflowPath("Java")).toBeNull();
  });
  it("load/delete refuse traversal ids without touching the filesystem", () => {
    expect(loadWorkflow("..").ok).toBe(false);
    expect(deleteWorkflow("..").ok).toBe(false);
  });
});

describe("secret redaction", () => {
  it("masks known key/token shapes", () => {
    expect(redactSecrets("key=AKIAIOSFODNN7EXAMPLE")).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(redactSecrets("token: sk-abcdefghijklmnop1234")).not.toContain("sk-abcdefghijklmnop1234");
    expect(redactSecrets("Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abc.def")).toContain("Bearer [REDACTED]");
    expect(redactSecrets("token ghp_abcdefghijklmnopqrstuvwxyz123456")).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz123456");
  });
  it("masks labelled secrets (quoted and bare)", () => {
    expect(redactSecrets('api_key = "supersecretvalue123"')).not.toContain("supersecretvalue123");
    expect(redactSecrets("password: hunter2secret")).not.toContain("hunter2secret");
  });
  it("masks PEM private-key blocks", () => {
    const pem = "-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA7\n-----END RSA PRIVATE KEY-----";
    expect(redactSecrets(pem)).not.toContain("MIIEpAIBAAKCAQEA7");
  });
  it("leaves clean text untouched", () => {
    expect(redactSecrets("Hello world, the build succeeded in 42 seconds.")).toBe(
      "Hello world, the build succeeded in 42 seconds.",
    );
  });
});

describe("history redaction integration", () => {
  let dbFile: string;
  beforeAll(() => {
    const dir = mkdtempSync(join(tmpdir(), "wfstudio-sec-"));
    dbFile = join(dir, "test.db");
    resetDb(dbFile);
  });
  afterAll(() => {
    closeDb();
    resetDb();
    rmSync(join(tmpdir(), "wfstudio-sec-"), { recursive: true, force: true });
  });

  it("redacts secrets in persisted input/output/error", () => {
    const runId = createRun("sec", "Sec", 1);
    const stepId = createStep(runId, "s", "c", "explainer", "agent", "use key AKIAIOSFODNN7EXAMPLE");
    finishStep(stepId, "failure", "out password: hunter2secret", "err token: sk-abcdefghijklmnop1234");
    finishRun(runId, "failure", "run error AKIAIOSFODNN7EXAMPLE");
    const got = getRun(runId)!;
    expect(got.steps[0].input).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(got.steps[0].output).not.toContain("hunter2secret");
    expect(got.steps[0].error).not.toContain("sk-abcdefghijklmnop1234");
    expect(got.run.error).not.toContain("AKIAIOSFODNN7EXAMPLE");
  });
});
