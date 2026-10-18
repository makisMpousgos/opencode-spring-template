// File-based component discovery. Reads .opencode/agents/*.md and
// .opencode/commands/*.md, parses their YAML frontmatter, and returns
// ComponentInfo[]. Works identically for the SDK and CLI adapters.
//
// Per the plan: if mandatory metadata is missing we emit a warning, we never
// make assumptions.

import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { ComponentInfo } from "./adapter/types.ts";

/** Minimal YAML frontmatter reader (no external dep). Handles the shapes used
 *  by opencode agent/command files: scalar values, `>`/`|` block scalars, and
 *  one level of nested maps (e.g. permission.edit). Good enough for discovery. */
function parseFrontmatter(text: string): Record<string, unknown> {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const lines = m[1].split(/\r?\n/);
  const out: Record<string, unknown> = {};
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith("#")) {
      i++;
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) {
      i++;
      continue;
    }
    const key = kv[1];
    let val = kv[2].trim();
    if (val === ">" || val === "|") {
      const block: string[] = [];
      i++;
      while (i < lines.length && (/^\s+/.test(lines[i]) || lines[i].trim() === "")) {
        block.push(lines[i].replace(/^\s+/, ""));
        i++;
      }
      out[key] = block.join(val === ">" ? " " : "\n").trim();
      continue;
    }
    if (val === "") {
      const nested: Record<string, unknown> = {};
      i++;
      while (i < lines.length && /^\s+/.test(lines[i])) {
        const nk = lines[i].match(/^\s+([A-Za-z0-9_"*]+):\s*(.*)$/);
        if (nk) nested[nk[1].replace(/"/g, "")] = nk[2].trim();
        i++;
      }
      out[key] = nested;
      continue;
    }
    out[key] = val.replace(/^['"]|['"]$/g, "");
    i++;
  }
  return out;
}

function listMd(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort();
}

function baseName(file: string): string {
  return file.replace(/\.md$/, "");
}

export function discoverAgents(projectDir: string): ComponentInfo[] {
  const dir = join(projectDir, ".opencode", "agents");
  const agents: ComponentInfo[] = [];
  for (const file of listMd(dir)) {
    const text = readFileSync(join(dir, file), "utf8");
    const fm = parseFrontmatter(text);
    const warnings: string[] = [];
    if (!fm.description) warnings.push("missing description");
    const perm = (fm.permission ?? {}) as Record<string, unknown>;
    // "allow" or "ask" both mean the agent can modify files (ask = after
    // approval). We rely on the verified permission config, never on prompt
    // declarations (plan §9). Absent/deny => cannot edit => not flagged.
    const canEdit = perm.edit === "allow" || perm.edit === "ask";
    agents.push({
      kind: "agent",
      name: baseName(file),
      description: typeof fm.description === "string" ? fm.description : undefined,
      canEdit,
      builtIn: false,
      sourceFile: join(".opencode", "agents", file),
      warnings,
    });
  }
  return agents;
}

export function discoverCommands(projectDir: string): ComponentInfo[] {
  const dir = join(projectDir, ".opencode", "commands");
  const commands: ComponentInfo[] = [];
  for (const file of listMd(dir)) {
    const text = readFileSync(join(dir, file), "utf8");
    const fm = parseFrontmatter(text);
    const warnings: string[] = [];
    if (!fm.description) warnings.push("missing description");
    if (!fm.agent) warnings.push("missing agent (command runs under the default agent)");
    commands.push({
      kind: "command",
      name: baseName(file),
      description: typeof fm.description === "string" ? fm.description : undefined,
      agent: typeof fm.agent === "string" ? fm.agent : undefined,
      canEdit: false, // resolved at run time from the underlying agent
      builtIn: false,
      sourceFile: join(".opencode", "commands", file),
      warnings,
    });
  }
  return commands;
}
