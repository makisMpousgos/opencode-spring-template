// CliAdapter — drives OpenCode through the `opencode run` CLI, the same
// transport already proven in .opencode/plugin/delegate-to-repo.ts.
//
// Each step is a fresh `opencode run` process:
//   - agent:   opencode run --dir <dir> --port <p> --agent <ref> "<input>"
//   - command: opencode run --dir <dir> --port <p> "/<ref> <input>"
//
// Output = stdout. Success/failure = exit code. Cancellation = kill the
// process tree (Windows-aware).
//
// KNOWN LIMITATION: the CLI has no TTY, so it cannot answer interactive
// permission prompts. If a step hangs with no output we surface an
// "attention" event telling the user to resume from a terminal.

import { spawn } from "node:child_process";
import type {
  OpenCodeAdapter,
  StepRequest,
  StepHandle,
  StepResult,
  ComponentInfo,
} from "./types.ts";
import { discoverAgents, discoverCommands } from "../discovery.ts";
import { killProcessTree } from "./process-tree.ts";

const HANG_MS = 45000;

export class CliAdapter implements OpenCodeAdapter {
  readonly transport = "cli" as const;
  private projectDir: string;

  constructor(projectDir: string) {
    this.projectDir = projectDir;
  }

  async listAgents(): Promise<ComponentInfo[]> {
    return discoverAgents(this.projectDir);
  }

  async listCommands(): Promise<ComponentInfo[]> {
    return discoverCommands(this.projectDir);
  }

  async close(): Promise<void> {
    /* nothing to close; each run is a separate short-lived process */
  }

  runStep(req: StepRequest): StepHandle {
    const startedAt = Date.now();

    // Pre-flight: the CLI does NOT reject unknown agents/commands — it falls
    // back to the default agent and exits 0. So validate the reference up
    // front (the SDK rejects these with a 400 on its own).
    const known = req.kind === "agent" ? discoverAgents(req.directory) : discoverCommands(req.directory);
    if (!known.some((c) => c.name === req.ref)) {
      const r: StepResult = {
        status: "failure",
        output: "",
        error: `unknown ${req.kind} "${req.ref}"`,
        durationMs: Date.now() - startedAt,
        exitCode: -1,
      };
      req.onEvent?.({ type: "done", status: r.status });
      return {
        id: `cli-${Date.now()}`,
        promise: Promise.resolve(r),
        cancel: async () => {},
        respondPermission: async () => {},
      };
    }

    let settled = false;
    let attentionEmitted = false;
    let resolveResult!: (r: StepResult) => void;
    let timer: NodeJS.Timeout | undefined;
    let hangTimer: NodeJS.Timeout | undefined;
    const promise = new Promise<StepResult>((res) => {
      resolveResult = res;
    });

    const settle = (r: Omit<StepResult, "durationMs">) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (hangTimer) clearInterval(hangTimer);
      const result: StepResult = { ...r, durationMs: Date.now() - startedAt };
      req.onEvent?.({ type: "done", status: r.status });
      resolveResult(result);
    };

    const port = 42000 + Math.floor(Math.random() * 15000);
    const args = ["run", "--dir", req.directory, "--port", String(port)];
    let task: string;
    if (req.kind === "agent") {
      args.push("--agent", req.ref);
      task = req.input;
    } else {
      task = `/${req.ref}${req.input ? " " + req.input : ""}`;
    }
    args.push(task);

    const proc = spawn("opencode", args, {
      cwd: req.directory,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      detached: process.platform !== "win32",
    });

    let stdout = "";
    let stderr = "";
    let lastOutputAt = Date.now();

    timer = setTimeout(() => {
      if (!settled) {
        killProcessTree(proc.pid);
        settle({ status: "timeout", output: stdout.trim(), error: `exceeded ${req.timeoutMs}ms`, exitCode: -1 });
      }
    }, req.timeoutMs);

    hangTimer = setInterval(() => {
      if (settled || attentionEmitted) return;
      if (Date.now() - lastOutputAt > HANG_MS) {
        attentionEmitted = true;
        req.onEvent?.({
          type: "log",
          status: "attention",
          message:
            "No output for 45s — the step is likely waiting on an interactive " +
            "permission prompt. The CLI cannot answer it; resume from a terminal.",
        });
      }
    }, 15000);

    let abortFn: () => Promise<void> = async () => {};
    let respondFn: (id: string, resp: "once" | "always" | "reject") => Promise<void> = async () => {};

    const handle: StepHandle = {
      id: `cli-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
      promise,
      cancel: async () => {
        await abortFn();
      },
      respondPermission: async (_id, _resp) => {
        await respondFn(_id, _resp);
      },
    };

    abortFn = async () => {
      killProcessTree(proc.pid);
      settle({ status: "cancelled", output: stdout.trim(), error: "cancelled by user", exitCode: -1 });
    };

    respondFn = async () => {
      req.onEvent?.({
        type: "log",
        message: "CLI adapter cannot answer permission prompts (no TTY); resume from a terminal.",
      });
    };

    proc.stdout?.on("data", (c: Buffer) => {
      stdout += c.toString();
      lastOutputAt = Date.now();
      req.onEvent?.({ type: "log", message: c.toString() });
    });
    proc.stderr?.on("data", (c: Buffer) => {
      stderr += c.toString();
      lastOutputAt = Date.now();
    });

    proc.on("error", (e) => {
      if (settled) return;
      settle({ status: "failure", output: "", error: `failed to launch opencode: ${e.message}`, exitCode: -1 });
    });

    proc.on("exit", (code, signal) => {
      if (settled) return;
      const out = stdout.trim();
      const err = stderr.trim();
      if (code === 0) {
        settle({ status: "success", output: out, exitCode: 0 });
      } else {
        settle({ status: "failure", output: out, error: err || `exit ${code} (signal ${signal})`, exitCode: code ?? -1 });
      }
    });

    return handle;
  }
}
