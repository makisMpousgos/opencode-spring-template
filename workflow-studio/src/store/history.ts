// Execution history in SQLite (node:sqlite — no native build deps).
// Each run stores a snapshot of the workflow schema version used at runtime
// (plan §7). Step 4's execution engine writes runs/steps through this store;
// Step 2 only needs the schema + read API for the History screen.

import { mkdirSync, existsSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { dataDir, historyDbPath } from "../config.ts";
import { redactSecrets } from "../security/redact.ts";

let db: DatabaseSync | null = null;
let dbPathOverride: string | undefined;

/** Test hook: point the store at a specific DB file (and reset the handle). */
export function resetDb(path?: string): void {
  db?.close();
  db = null;
  dbPathOverride = path;
}

function getDb(): DatabaseSync {
  if (db) return db;
  const path = dbPathOverride ?? historyDbPath;
  const dir = dirname(path);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS runs (
      id              TEXT PRIMARY KEY,
      workflow_id     TEXT NOT NULL,
      workflow_name   TEXT NOT NULL,
      schema_version  INTEGER NOT NULL,
      status          TEXT NOT NULL,
      started_at      INTEGER NOT NULL,
      finished_at     INTEGER,
      error           TEXT
    );
    CREATE TABLE IF NOT EXISTS steps (
      id              TEXT PRIMARY KEY,
      run_id          TEXT NOT NULL,
      stage_id        TEXT NOT NULL,
      component_id    TEXT NOT NULL,
      component_ref   TEXT NOT NULL,
      kind            TEXT NOT NULL,
      status          TEXT NOT NULL,
      input           TEXT,
      output          TEXT,
      error           TEXT,
      started_at      INTEGER NOT NULL,
      finished_at     INTEGER,
      duration_ms     INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_steps_run ON steps(run_id);
    CREATE INDEX IF NOT EXISTS idx_runs_started ON runs(started_at DESC);
  `);
  return db;
}

export function closeDb(): void {
  db?.close();
  db = null;
}

export interface RunRow {
  id: string;
  workflow_id: string;
  workflow_name: string;
  schema_version: number;
  status: string;
  started_at: number;
  finished_at: number | null;
  error: string | null;
}

export interface StepRow {
  id: string;
  run_id: string;
  stage_id: string;
  component_id: string;
  component_ref: string;
  kind: string;
  status: string;
  input: string | null;
  output: string | null;
  error: string | null;
  started_at: number;
  finished_at: number | null;
  duration_ms: number | null;
}

export function createRun(workflowId: string, workflowName: string, schemaVersion: number): string {
  const d = getDb();
  const id = `run-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  d.prepare("INSERT INTO runs (id, workflow_id, workflow_name, schema_version, status, started_at) VALUES (?, ?, ?, ?, 'running', ?)")
    .run(id, workflowId, workflowName, schemaVersion, Date.now());
  return id;
}

export function finishRun(runId: string, status: string, error?: string): void {
  getDb()
    .prepare("UPDATE runs SET status = ?, finished_at = ?, error = ? WHERE id = ?")
    .run(status, Date.now(), error ? redactSecrets(error) : null, runId);
}

export function createStep(
  runId: string,
  stageId: string,
  componentId: string,
  componentRef: string,
  kind: string,
  input: string,
): string {
  const id = `step-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  getDb()
    .prepare(
      "INSERT INTO steps (id, run_id, stage_id, component_id, component_ref, kind, status, input, started_at) VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?)",
    )
    .run(id, runId, stageId, componentId, componentRef, kind, redactSecrets(input), Date.now());
  return id;
}

export function finishStep(stepId: string, status: string, output?: string, error?: string): void {
  const d = getDb();
  const now = Date.now();
  const row = d.prepare("SELECT started_at FROM steps WHERE id = ?").get(stepId) as { started_at: number } | undefined;
  const durationMs = row ? now - row.started_at : null;
  d.prepare("UPDATE steps SET status = ?, output = ?, error = ?, finished_at = ?, duration_ms = ? WHERE id = ?")
    .run(status, output ? redactSecrets(output) : null, error ? redactSecrets(error) : null, now, durationMs, stepId);
}

export function listRuns(limit = 50): RunRow[] {
  return getDb().prepare("SELECT * FROM runs ORDER BY started_at DESC LIMIT ?").all(limit) as unknown as RunRow[];
}

export function getRun(runId: string): { run: RunRow; steps: StepRow[] } | null {
  const d = getDb();
  const run = d.prepare("SELECT * FROM runs WHERE id = ?").get(runId) as unknown as RunRow | undefined;
  if (!run) return null;
  const steps = d.prepare("SELECT * FROM steps WHERE run_id = ? ORDER BY started_at ASC").all(runId) as unknown as StepRow[];
  return { run, steps };
}

export function deleteRun(runId: string): void {
  const d = getDb();
  d.prepare("DELETE FROM steps WHERE run_id = ?").run(runId);
  d.prepare("DELETE FROM runs WHERE id = ?").run(runId);
}
