// Cross-platform process-tree termination. On Windows, killing the direct
// child leaves grandchildren (the opencode worker) alive, so we use
// `taskkill /T /F`. On POSIX we spawn the child detached (its own process
// group) and signal the whole group.

import { spawn } from "node:child_process";

export function killProcessTree(pid: number | undefined): void {
  if (!pid) return;
  if (process.platform === "win32") {
    try {
      spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    } catch {
      /* ignore */
    }
  } else {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        /* already gone */
      }
    }
  }
}
