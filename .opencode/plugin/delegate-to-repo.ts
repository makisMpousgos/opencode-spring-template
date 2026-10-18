import { tool } from "@opencode-ai/plugin";
import { execFile } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

// Read-only agents that a delegation may target. Restricting to these keeps the
// delegated run read-only; a write-capable agent (developer, build, tester) is
// never passed to the child.
const ALLOWED_AGENTS = [
  "explainer",
  "code-investigator",
  "debugger",
  "agentmemory-investigator",
  "grafana-logs-investigator",
];

const MIN_TIMEOUT = 60;
const MAX_TIMEOUT = 900;
const DEFAULT_TIMEOUT = 300;

// Strip a trailing inline comment: a '#' that is at the start of the line or
// preceded by whitespace, and not inside single/double quotes.
function stripInlineComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "'" && !inDouble) inSingle = !inSingle;
    else if (c === '"' && !inSingle) inDouble = !inDouble;
    else if (c === "#" && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

// Parse .opencode/repositories.yml (known simple shape) into alias -> path.
//   repositories:
//     designs:
//       path: 'C:\...\CoreBusinessIPToolDesigns'
//       description: ...
// Handles full-line comments, inline comments, and quoted or unquoted paths.
function parseRepositories(text: string): Record<string, string> {
  const map: Record<string, string> = {};
  let current: string | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = stripInlineComment(raw.replace(/\t/g, "  "));
    if (line.trim() === "") continue;
    const alias = line.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (alias) {
      current = alias[1];
      continue;
    }
    const path =
      line.match(/^ {4}path:\s*['"](.+?)['"]\s*$/) ||
      line.match(/^ {4}path:\s*([^\s#]+)\s*$/);
    if (path && current) {
      map[current] = path[1];
      current = null;
    }
  }
  return map;
}

function isPathLike(repo: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(repo) || repo.startsWith("/") || repo.startsWith("\\");
}

// Resolve a repo reference. Absolute paths are only accepted when
// allowUnregisteredPath is true; otherwise only registered aliases resolve.
function resolveRepo(directory: string, repo: string, allowUnregisteredPath: boolean): string | null {
  if (isPathLike(repo)) return allowUnregisteredPath ? repo : null;
  const ymlPath = join(directory, ".opencode", "repositories.yml");
  if (!existsSync(ymlPath)) return null;
  const map = parseRepositories(readFileSync(ymlPath, "utf8"));
  return map[repo] || null;
}

function listAliases(directory: string): string {
  const ymlPath = join(directory, ".opencode", "repositories.yml");
  if (!existsSync(ymlPath)) return "No .opencode/repositories.yml found.";
  const map = parseRepositories(readFileSync(ymlPath, "utf8"));
  const keys = Object.keys(map);
  return keys.length ? `Available aliases: ${keys.join(", ")}.` : "repositories.yml has no entries.";
}

// The flag that auto-approves non-denied permissions differs by opencode version:
// v1 uses --dangerously-skip-permissions, v2 uses --auto. Detected lazily and cached.
let cachedAutoFlag: string | null = null;
function detectAutoFlag(): Promise<string> {
  if (cachedAutoFlag) return Promise.resolve(cachedAutoFlag);
  return new Promise((resolve) => {
    execFile("opencode", ["run", "--help"], { shell: false, timeout: 15000 }, (err, stdout, stderr) => {
      const text = `${stdout || ""}\n${stderr || ""}`;
      let flag = "--dangerously-skip-permissions";
      if (text.includes("--auto")) flag = "--auto";
      else if (text.includes("--dangerously-skip-permissions")) flag = "--dangerously-skip-permissions";
      cachedAutoFlag = flag;
      resolve(flag);
    });
  });
}

// Pick a random high port so the child server never clashes with a port pinned
// in a repo's opencode.json (e.g. two repos both pinning server.port 4102).
function randomPort(): number {
  return 40000 + Math.floor(Math.random() * 20000);
}

export default async (input) => {
  const directory = input.directory;
  return {
    tool: {
      delegate_to_repo: tool({
        description:
          "Delegate a read-only code question to ANOTHER repository's own opencode instance. " +
          "Runs `opencode run --dir <repo>` in a separate process that loads that repo's own " +
          "AGENTS.md/agents/skills, investigates in its own context window, and returns only the " +
          "final answer. Use for cross-repository questions to keep this session's context small. " +
          "Read-only: do not use for changes.",
        args: {
          repo: tool.schema
            .string()
            .describe(
              "Repository alias from .opencode/repositories.yml (e.g. designs, shared). " +
                "Absolute paths are only accepted when allowUnregisteredPath is true.",
            ),
          task: tool.schema
            .string()
            .describe(
              "The read-only investigation question to run in the target repo. Be specific: " +
                "name the classes/endpoints/events/tables and the expected vs observed behaviour. " +
                "Always state it is a read-only investigation.",
            ),
          agent: tool.schema
            .string()
            .optional()
            .describe(
              "Read-only agent to use in the target repo. One of: " +
                ALLOWED_AGENTS.join(", ") + ". Omit to use that repo's default agent.",
            ),
          model: tool.schema
            .string()
            .optional()
            .describe("Model override in provider/model form (optional)."),
          timeoutSeconds: tool.schema
            .number()
            .optional()
            .describe(`Max seconds to wait (clamped to ${MIN_TIMEOUT}-${MAX_TIMEOUT}, default ${DEFAULT_TIMEOUT}).`),
          allowUnregisteredPath: tool.schema
            .boolean()
            .optional()
            .describe(
              "Set true to allow an absolute path not in repositories.yml. Requires explicit " +
                "user approval; default false.",
            ),
          autoApprovePermissions: tool.schema
            .boolean()
            .optional()
            .describe(
              "Set true to pass the auto-approve flag to the child run. Default false: the child " +
                "relies on its own read-only permission config. Only enable when the target repo's " +
                "agents are already read-only-scoped.",
            ),
        },
        async execute(args) {
          const allowUnreg = args.allowUnregisteredPath ?? false;
          if (isPathLike(args.repo) && !allowUnreg) {
            return (
              `Absolute paths are not allowed by default. Use a registered alias, or pass ` +
              `allowUnregisteredPath=true (requires explicit approval). ${listAliases(directory)}`
            );
          }
          const targetPath = resolveRepo(directory, args.repo, allowUnreg);
          if (!targetPath) {
            return `Repository "${args.repo}" could not be resolved. ${listAliases(directory)}`;
          }
          if (!existsSync(targetPath)) {
            return `Repository path does not exist: ${targetPath}`;
          }
          if (args.agent && !ALLOWED_AGENTS.includes(args.agent)) {
            return `Unknown agent "${args.agent}". Allowed read-only agents: ${ALLOWED_AGENTS.join(", ")}.`;
          }
          const port = randomPort();
          const cmdArgs = ["run", "--dir", targetPath, "--port", String(port)];
          if (args.agent) cmdArgs.push("--agent", args.agent);
          if (args.model) cmdArgs.push("--model", args.model);
          if (args.autoApprovePermissions) cmdArgs.push(await detectAutoFlag());
          cmdArgs.push(args.task);
          const seconds = Math.min(MAX_TIMEOUT, Math.max(MIN_TIMEOUT, Math.round(args.timeoutSeconds ?? DEFAULT_TIMEOUT)));
          const timeout = seconds * 1000;
          return await new Promise<string>((resolve) => {
            execFile(
              "opencode",
              cmdArgs,
              { shell: false, timeout, maxBuffer: 10 * 1024 * 1024, windowsHide: true },
              (error, stdout, stderr) => {
                const out = (stdout || "").trim();
                const detail = (stderr || "").trim();
                if (error) {
                  if (error.killed) {
                    resolve(`delegate_to_repo: timed out after ${seconds}s (opencode run was killed).`);
                    return;
                  }
                  if (error.code === "ENOENT") {
                    resolve(`delegate_to_repo: could not launch 'opencode' (not found on PATH).`);
                    return;
                  }
                  resolve(
                    `delegate_to_repo: opencode run failed (exit ${error.code ?? "?"}).\n` +
                      (detail ? detail.slice(0, 4000) : error.message) +
                      (out ? `\n--- stdout ---\n${out.slice(0, 4000)}` : ""),
                  );
                  return;
                }
                if (!out) {
                  resolve(`delegate_to_repo: opencode run produced no output for "${args.repo}".`);
                  return;
                }
                resolve(`[delegate_to_repo: ${args.repo} @ ${targetPath}]\n${out.slice(0, 20000)}`);
              },
            );
          });
        },
      }),
    },
  };
};
