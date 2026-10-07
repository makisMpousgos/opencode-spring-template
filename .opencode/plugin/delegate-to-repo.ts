import { tool } from "@opencode-ai/plugin";
import { execFile } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

// Parse .opencode/repositories.yml (known simple shape) into alias -> path.
//   repositories:
//     designs:
//       path: 'C:\...\CoreBusinessIPToolDesigns'
//       description: ...
function parseRepositories(text: string): Record<string, string> {
  const map: Record<string, string> = {};
  let current: string | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\t/g, "  ");
    const alias = line.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (alias) {
      current = alias[1];
      continue;
    }
    const path =
      line.match(/^ {4}path:\s*['"](.+?)['"]\s*$/) ||
      line.match(/^ {4}path:\s*(\S+)\s*$/);
    if (path && current) {
      map[current] = path[1];
      current = null;
    }
  }
  return map;
}

// Resolve a repo reference (alias or absolute path) to an absolute path.
function resolveRepo(directory: string, repo: string): string | null {
  const looksLikePath =
    /^[a-zA-Z]:[\\/]/.test(repo) || repo.startsWith("/") || repo.startsWith("\\");
  if (looksLikePath) return repo;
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
// v1 uses --dangerously-skip-permissions, v2 uses --auto. Detect it once and cache.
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
          "final answer. Use for cross-repository questions (e.g. how a design-domain class works, " +
          "how an event is consumed in appeals) to keep this session's context small. " +
          "Read-only: do not use for changes.",
        args: {
          repo: tool.schema
            .string()
            .describe(
              "Repository alias from .opencode/repositories.yml (e.g. designs, appeals, " +
                "iptool-commons, business-rules, microservice-proceeding) or an absolute path.",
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
              "Agent to use in the target repo (e.g. explainer, debugger, code-investigator). " +
                "Omit to use that repo's default agent.",
            ),
          model: tool.schema
            .string()
            .optional()
            .describe("Model override in provider/model form (optional)."),
          timeoutSeconds: tool.schema
            .number()
            .optional()
            .describe("Max seconds to wait for the delegated run (default 300)."),
        },
        async execute(args) {
          const targetPath = resolveRepo(directory, args.repo);
          if (!targetPath) {
            return `Repository "${args.repo}" could not be resolved. ${listAliases(directory)}`;
          }
          if (!existsSync(targetPath)) {
            return `Repository path does not exist: ${targetPath}`;
          }
          const autoFlag = await detectAutoFlag();
          const port = randomPort();
          const cmdArgs = ["run", "--dir", targetPath, "--port", String(port)];
          if (args.agent) cmdArgs.push("--agent", args.agent);
          if (args.model) cmdArgs.push("--model", args.model);
          cmdArgs.push(autoFlag, args.task);
          const timeout = (args.timeoutSeconds ?? 300) * 1000;
          return await new Promise<string>((resolve) => {
            execFile(
              "opencode",
              cmdArgs,
              { shell: false, timeout, maxBuffer: 10 * 1024 * 1024, windowsHide: true },
              (error, stdout, stderr) => {
                const out = (stdout || "").trim();
                if (error) {
                  const detail = (stderr || "").trim();
                  resolve(
                    `delegate_to_repo: opencode run failed (exit ${error.code ?? "?"}).\n` +
                      (detail ? detail.slice(0, 4000) : error.message) +
                      (out ? `\n--- stdout ---\n${out.slice(0, 4000)}` : ""),
                  );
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
