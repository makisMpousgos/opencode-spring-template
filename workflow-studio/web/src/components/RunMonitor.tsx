import { useEffect, useState } from "react";
import { api, openRunEvents, type RunEvent } from "../api.ts";
import type { WorkflowDraft } from "../types.ts";

interface StepView {
  status: string;
  output?: string;
  error?: string;
  durationMs?: number;
  permissionId?: string;
  permissionTitle?: string;
  logs: string[];
}

interface Props {
  runId: string;
  workflow: WorkflowDraft;
  onBack: () => void;
  onStatus?: (status: string) => void;
}

export function RunMonitor({ runId, workflow, onBack, onStatus }: Props) {
  const [runStatus, setRunStatus] = useState<string>("running");
  const [active, setActive] = useState(true);
  const [steps, setSteps] = useState<Record<string, StepView>>({});
  const [runError, setRunError] = useState<string | null>(null);

  const updateStatus = (s: string) => {
    setRunStatus(s);
    onStatus?.(s);
  };

  // Seed from history (covers a mid-run page refresh).
  useEffect(() => {
    api
      .getRun(runId)
      .then((rs) => {
        updateStatus(rs.run.status);
        setActive(rs.active);
        setRunError(rs.run.error);
        const map: Record<string, StepView> = {};
        for (const s of rs.steps) {
          map[s.component_id] = {
            status: s.status,
            output: s.output ?? undefined,
            error: s.error ?? undefined,
            durationMs: s.duration_ms ?? undefined,
            logs: [],
          };
        }
        setSteps(map);
      })
      .catch(() => {});
  }, [runId]);

  // Live events.
  useEffect(() => {
    const unsub = openRunEvents(runId, (e: RunEvent) => {
      if (e.type === "run") {
        updateStatus(e.status ?? "running");
      } else if (e.type === "step" && e.componentId) {
        const cid = e.componentId;
        setSteps((prev) => {
          const cur = prev[cid] ?? { status: "pending", logs: [] };
          return { ...prev, [cid]: { ...cur, status: e.status ?? cur.status, output: e.output ?? cur.output, error: e.error ?? cur.error } };
        });
      } else if (e.type === "log" && e.componentId && e.message) {
        const cid = e.componentId;
        const msg = e.message;
        setSteps((prev) => {
          const cur = prev[cid] ?? { status: "running", logs: [] };
          return { ...prev, [cid]: { ...cur, logs: [...cur.logs, msg] } };
        });
      } else if (e.type === "permission" && e.componentId) {
        const cid = e.componentId;
        setSteps((prev) => {
          const cur = prev[cid] ?? { status: "attention", logs: [] };
          return { ...prev, [cid]: { ...cur, status: "attention", permissionId: e.permissionId, permissionTitle: e.message } };
        });
      } else if (e.type === "done") {
        updateStatus(e.status ?? "failure");
        setRunError(e.error ?? null);
        setActive(false);
      }
    });
    return unsub;
  }, [runId]);

  const onCancel = async () => {
    try {
      await api.cancelRun(runId);
    } catch {
      /* ignore */
    }
  };
  const onPermission = async (permissionId: string, response: "once" | "always" | "reject") => {
    try {
      await api.respondPermission(runId, permissionId, response);
    } catch {
      /* ignore */
    }
  };

  const ordered = workflow.stages.flatMap((s) => s.components.map((c) => ({ stage: s, comp: c })));

  return (
    <div className="runmonitor">
      <div className="runmonitor__head">
        <span className={`runstatus runstatus--${runStatus}`}>{runStatus}</span>
        <span className="runmonitor__meta">run {runId}</span>
        <div className="runmonitor__actions">
          {active ? (
            <>
              <button className="btn btn--danger" onClick={onCancel}>
                Cancel run
              </button>
              <button className="btn" onClick={onBack}>
                Hide
              </button>
            </>
          ) : (
            <button className="btn" onClick={onBack}>
              Back to editor
            </button>
          )}
        </div>
      </div>
      {runError ? <div className="runmonitor__error">{runError}</div> : null}
      <div className="runmonitor__steps">
        {ordered.map(({ stage, comp }) => {
          const sv = steps[comp.id] ?? { status: "pending", logs: [] };
          return (
            <div key={comp.id} className={`runstep runstep--${sv.status}`}>
              <div className="runstep__head">
                <span className={`badge badge--${comp.type}`}>{comp.type}</span>
                <span className="runstep__ref">{comp.ref}</span>
                <span className="runstep__stage">{stage.name}</span>
                <span className={`runstatus runstatus--${sv.status}`}>{sv.status}</span>
                {sv.durationMs != null ? <span className="runstep__dur">{(sv.durationMs / 1000).toFixed(1)}s</span> : null}
              </div>
              {sv.status === "attention" && sv.permissionId ? (
                <div className="runstep__attention">
                  <div>⚠ Attention required: {sv.permissionTitle ?? "approval needed"}</div>
                  <div className="runstep__perm-actions">
                    <button onClick={() => onPermission(sv.permissionId!, "once")}>Allow once</button>
                    <button onClick={() => onPermission(sv.permissionId!, "always")}>Always</button>
                    <button onClick={() => onPermission(sv.permissionId!, "reject")}>Reject</button>
                  </div>
                  <div className="runstep__perm-hint">
                    The step is blocked until this approval is answered. Use the buttons above, or
                    Reject to stop the workflow. (CLI-based runs cannot be answered here — resume
                    from a terminal.)
                  </div>
                </div>
              ) : null}
              {sv.error ? <pre className="runstep__error">{sv.error}</pre> : null}
              {sv.output ? <pre className="runstep__output">{sv.output}</pre> : null}
              {sv.logs.length > 0 ? <pre className="runstep__logs">{sv.logs.join("\n")}</pre> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
