// SdkAdapter — drives OpenCode through the @opencode-ai/sdk HTTP client.
//
// It spawns its own `opencode serve` on a random localhost port (so it never
// clashes with a pinned port), then talks to it with the typed SDK client:
//   - session.create / session.prompt  -> run an agent
//   - session.command                  -> run a command
//   - session.status / event.subscribe -> real-time monitoring
//   - session.abort                    -> cancellation
//   - postSessionIdPermissions...      -> answer permission prompts
//
// We spawn `opencode serve` ourselves (instead of using the SDK's
// createOpencodeServer) so we do NOT inject OPENCODE_CONFIG_CONTENT, which
// would otherwise override the project's real model/provider config.

import { spawn } from "node:child_process";
import { createOpencodeClient } from "@opencode-ai/sdk/client";
import type { OpencodeClient } from "@opencode-ai/sdk/client";
import type {
  OpenCodeAdapter,
  StepRequest,
  StepHandle,
  StepResult,
  ComponentInfo,
} from "./types.ts";
import { discoverAgents, discoverCommands } from "../discovery.ts";
import { killProcessTree } from "./process-tree.ts";

function randomPort(): number {
  return 42000 + Math.floor(Math.random() * 15000);
}

function startServe(port: number): Promise<{ url: string; stop: () => void }> {
  return new Promise((resolve, reject) => {
    const proc = spawn("opencode", ["serve", "--hostname=127.0.0.1", `--port=${port}`], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let out = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      killProcessTree(proc.pid);
      reject(new Error(`opencode serve did not start within 30s. Output: ${out.slice(0, 2000)}`));
    }, 30000);
    const onData = (c: Buffer) => {
      out += c.toString();
      for (const line of out.split("\n")) {
        if (line.startsWith("opencode server listening")) {
          const m = line.match(/on\s+(https?:\/\/[^\s]+)/);
          if (m && !settled) {
            settled = true;
            clearTimeout(timer);
            resolve({ url: m[1], stop: () => killProcessTree(proc.pid) });
          }
          return;
        }
      }
    };
    proc.stdout?.on("data", onData);
    proc.stderr?.on("data", onData);
    proc.on("exit", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`opencode serve exited early (code ${code}). Output: ${out.slice(0, 2000)}`));
    });
    proc.on("error", (e) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(e);
    });
  });
}

function extractText(data: unknown): string {
  const d = data as { parts?: Array<{ type?: string; text?: string }> } | null;
  if (!d || !Array.isArray(d.parts)) return "";
  return d.parts
    .filter((p) => p?.type === "text")
    .map((p) => p.text ?? "")
    .join("\n");
}

function errMsg(e: unknown): string {
  if (!e) return "unknown error";
  if (typeof e === "string") return e;
  const o = e as { message?: string; name?: string };
  return o.message ?? o.name ?? JSON.stringify(e);
}

export class SdkAdapter implements OpenCodeAdapter {
  readonly transport = "sdk" as const;
  private client: OpencodeClient;
  private stopServer: () => void;
  private projectDir: string;

  private constructor(client: OpencodeClient, stopServer: () => void, projectDir: string) {
    this.client = client;
    this.stopServer = stopServer;
    this.projectDir = projectDir;
  }

  static async create(projectDir: string): Promise<SdkAdapter> {
    const port = randomPort();
    const { url, stop } = await startServe(port);
    const client = createOpencodeClient({ baseUrl: url });
    return new SdkAdapter(client, stop, projectDir);
  }

  async listAgents(): Promise<ComponentInfo[]> {
    return discoverAgents(this.projectDir);
  }

  async listCommands(): Promise<ComponentInfo[]> {
    return discoverCommands(this.projectDir);
  }

  async close(): Promise<void> {
    this.stopServer();
  }

  runStep(req: StepRequest): StepHandle {
    const startedAt = Date.now();
    let settled = false;
    let cancelled = false;
    let resolveResult!: (r: StepResult) => void;
    let timer: NodeJS.Timeout | undefined;
    const sseCtrl = new AbortController();
    const promise = new Promise<StepResult>((res) => {
      resolveResult = res;
    });

    const settle = (r: Omit<StepResult, "durationMs">) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      sseCtrl.abort();
      const result: StepResult = { ...r, durationMs: Date.now() - startedAt };
      req.onEvent?.({ type: "done", status: r.status });
      resolveResult(result);
    };

    let abortFn: () => Promise<void> = async () => {};
    let respondFn: (id: string, resp: "once" | "always" | "reject") => Promise<void> = async () => {};

    const handle: StepHandle = {
      id: `sdk-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
      promise,
      cancel: async () => {
        cancelled = true;
        await abortFn();
      },
      respondPermission: async (id, resp) => {
        await respondFn(id, resp);
      },
    };

    void (async () => {
      const dir = req.directory;
      const eventDone = { v: false };
      let sessionId = "";
      try {
        const sessRes = await this.client.session.create({
          body: { title: `poc-${req.ref}` },
          query: { directory: dir },
        } as never);
        sessionId = (sessRes.data as { id?: string } | undefined)?.id ?? "";
        if (!sessionId) throw new Error("failed to create session (no id)");

        // Real-time event stream (permission prompts, status).
        void (async () => {
          try {
            const sse = await this.client.event.subscribe({
              query: { directory: dir },
              signal: sseCtrl.signal,
            } as never);
            for await (const ev of sse.stream) {
              if (eventDone.v) break;
              const t = (ev as { type?: string })?.type;
              const props = (ev as { properties?: Record<string, unknown> })?.properties ?? {};
              if (props.sessionID !== sessionId) continue;
              if (t === "permission.updated") {
                req.onEvent?.({
                  type: "permission",
                  permissionId: props.id as string,
                  permissionTitle: props.title as string,
                  status: "attention",
                });
              } else if (t === "session.status") {
                const st = (props.status as { type?: string })?.type;
                req.onEvent?.({ type: "status", status: st === "busy" ? "running" : "pending" });
              }
            }
          } catch {
            /* stream closed */
          }
        })();

        respondFn = async (id, resp) => {
          await this.client.postSessionIdPermissionsPermissionId({
            path: { id: sessionId, permissionID: id },
            body: { response: resp },
            query: { directory: dir },
          } as never);
        };

        abortFn = async () => {
          eventDone.v = true;
          // Fire-and-forget the abort, then settle immediately so we win the
          // race against the prompt promise rejecting on abort.
          this.client.session.abort({ path: { id: sessionId }, query: { directory: dir } } as never).catch(() => {});
          settle({ status: "cancelled", output: "", error: "cancelled by user" });
        };

        timer = setTimeout(() => {
          if (!settled) {
            eventDone.v = true;
            this.client.session.abort({ path: { id: sessionId }, query: { directory: dir } } as never).catch(() => {});
            settle({ status: "timeout", output: "", error: `exceeded ${req.timeoutMs}ms` });
          }
        }, req.timeoutMs);

        const execPromise =
          req.kind === "agent"
            ? this.client.session.prompt({
                path: { id: sessionId },
                body: { agent: req.ref, parts: [{ type: "text", text: req.input }] },
                query: { directory: dir },
              } as never)
            : this.client.session.command({
                path: { id: sessionId },
                body: { command: req.ref, arguments: req.input },
                query: { directory: dir },
              } as never);

        const res = await execPromise;
        eventDone.v = true;
        if (settled) return; // already cancelled or timed out
        if (cancelled) {
          settle({ status: "cancelled", output: extractText(res.data), error: "cancelled by user" });
          return;
        }

        if (res.error) {
          settle({ status: "failure", output: extractText(res.data), error: errMsg(res.error) });
          return;
        }
        const info = (res.data as { info?: { error?: unknown } } | undefined)?.info;
        if (info?.error) {
          settle({ status: "failure", output: extractText(res.data), error: errMsg(info.error) });
          return;
        }
        settle({ status: "success", output: extractText(res.data) });
      } catch (e) {
        eventDone.v = true;
        if (settled) return;
        if (cancelled) {
          settle({ status: "cancelled", output: "", error: "cancelled by user" });
        } else {
          settle({ status: "failure", output: "", error: errMsg(e) });
        }
      }
    })();

    return handle;
  }
}
