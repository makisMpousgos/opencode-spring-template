import { describe, it, expect } from "vitest";
import { parseWorkflow } from "../src/schema/workflow.ts";

const valid = `
schemaVersion: 1
id: java-feature
name: Java Feature
stages:
  - id: planning
    name: Planning
    mode: sequential
    components:
      - id: plan
        type: agent
        ref: planner
  - id: implementation
    name: Implementation
    mode: sequential
    components:
      - id: implement
        type: agent
        ref: developer
        inputs:
          - name: plan
            from: plan
            output: output
`;

describe("parseWorkflow", () => {
  it("accepts the plan's example shape", () => {
    const r = parseWorkflow(valid);
    expect(r.ok).toBe(true);
    expect(r.workflow?.id).toBe("java-feature");
    expect(r.workflow?.stages).toHaveLength(2);
    expect(r.workflow?.stages[1].components[0].inputs).toHaveLength(1);
  });

  it("rejects a bad schemaVersion", () => {
    const r = parseWorkflow(valid.replace("schemaVersion: 1", "schemaVersion: 2"));
    expect(r.ok).toBe(false);
    expect(r.errors.join(" ")).toMatch(/schemaVersion/);
  });

  it("rejects non-kebab-case ids", () => {
    const r = parseWorkflow(valid.replace("id: java-feature", "id: Java_Feature"));
    expect(r.ok).toBe(false);
  });

  it("rejects an unknown input reference", () => {
    const bad = valid.replace("from: plan", "from: ghost");
    const r = parseWorkflow(bad);
    expect(r.ok).toBe(false);
    expect(r.errors.join(" ")).toMatch(/ghost/);
  });

  it("rejects duplicate component ids", () => {
    const bad = valid.replace("- id: implement\n", "- id: plan\n");
    const r = parseWorkflow(bad);
    expect(r.ok).toBe(false);
    expect(r.errors.join(" ")).toMatch(/duplicate component id/);
  });

  it("rejects invalid YAML", () => {
    const r = parseWorkflow("stages: [unclosed");
    expect(r.ok).toBe(false);
    expect(r.errors.join(" ")).toMatch(/YAML parse error/);
  });
});
