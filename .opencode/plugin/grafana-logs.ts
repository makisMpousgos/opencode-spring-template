import { tool } from "@opencode-ai/plugin";

// All environments' logs are centralized in ONE Grafana instance.
// The environment is selected by the Loki datasource, not the base URL.
// Verified: no auth is required for the Loki datasource query API.
const GRAFANA_BASE_URL = "https://grafana-swi.prod.oami.eu";

// environment -> Loki datasource uid (see GET <base>/api/datasources)
const DATASOURCE_UIDS: Record<string, string> = {
  int: "loki-intadap",
  preprod: "loki-preprod",
  prod: "loki-prod",
};

const MIN_LINES = 1;
const MAX_LINES = 1000;
const DEFAULT_LINES = 100;
const TIMEOUT_MS = 30000;

// Accepts epoch ms ("1788962400000") or a human ISO string
// ("2026-09-09T14:00:00Z"). Returns epoch ms as a string.
function toEpochMs(value: string): string {
  const v = value.trim();
  if (/^\d+$/.test(v)) return v;
  const ms = new Date(v).getTime();
  if (Number.isNaN(ms)) throw new Error(`Cannot parse time "${value}" as epoch ms or ISO date`);
  return String(ms);
}

// Loki time columns can be ms, us, s, or ns depending on the datasource.
function timeToIso(v: number): string {
  let ms = v;
  if (v > 1e18) ms = v / 1e9;
  else if (v > 1e15) ms = v / 1e6;
  else if (v > 1e12) ms = v;
  else if (v > 1e9) ms = v * 1e3;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? String(v) : d.toISOString();
}

interface LogLine {
  time: string;
  labels: string;
  line: string;
}

// Grafana ds/query frames are column-oriented. Identify the line column (strings),
// the time column (numbers) and the labels column (objects) by inspecting the
// first non-null value of each column, then zip them row by row.
function extractLines(frame: any): LogLine[] {
  const values: any[] = frame?.data?.values ?? [];
  if (!Array.isArray(values) || values.length === 0) return [];
  let lineCol = -1;
  let timeCol = -1;
  let labelCol = -1;
  for (let i = 0; i < values.length; i++) {
    const col = values[i];
    if (!Array.isArray(col)) continue;
    const first = col.find((v) => v != null);
    if (first == null) continue;
    if (typeof first === "string") lineCol = i;
    else if (typeof first === "number") {
      if (timeCol === -1) timeCol = i;
    } else if (typeof first === "object") labelCol = i;
  }
  if (lineCol === -1) return [];
  const n = values[lineCol].length;
  const out: LogLine[] = [];
  for (let r = 0; r < n; r++) {
    const line = values[lineCol][r];
    if (line == null) continue;
    const t = timeCol !== -1 ? values[timeCol][r] : null;
    const l = labelCol !== -1 ? values[labelCol][r] : null;
    out.push({
      time: t != null ? timeToIso(Number(t)) : "?",
      labels: l != null ? (typeof l === "string" ? l : JSON.stringify(l)) : "",
      line: String(line),
    });
  }
  return out;
}

function parseResponse(json: any): LogLine[] {
  const results = json?.results ?? {};
  const lines: LogLine[] = [];
  for (const key of Object.keys(results)) {
    const frames = results[key]?.frames ?? [];
    for (const frame of frames) lines.push(...extractLines(frame));
  }
  return lines;
}

export default async () => ({
  tool: {
    grafana_loki_query: tool({
      description:
        "Query Grafana/Loki logs via the Grafana datasource query API " +
        "(POST <grafana-base>/api/ds/query?ds_type=loki). Returns matching log " +
        "lines for the given environment, time window and LogQL expression. " +
        "All envs are centralized in one Grafana; the environment selects the " +
        "Loki datasource. Use this to pull logs on demand (no Jira ticket required).",
      args: {
        environment: tool.schema
          .enum(["int", "preprod", "prod"])
          .describe(
            "Target environment. int=loki-intadap, preprod=loki-preprod, " +
              "prod=loki-prod (Loki datasource uids in the centralized Grafana).",
          ),
        from: tool.schema
          .string()
          .describe(
            "Start of the time window. Epoch ms (e.g. 1788962400000) or " +
              "human ISO (e.g. 2026-09-09T14:00:00Z). Required.",
          ),
        to: tool.schema
          .string()
          .describe("End of the time window. Epoch ms or human ISO. Required."),
        expr: tool.schema
          .string()
          .describe(
            "LogQL expression. E.g. '{container=\"ms-publication\"} |= \"211512166\"' " +
              "or '{application=\"iptool\"} |= \"EUIPOBO-12345\"'. Required.",
          ),
        maxLines: tool.schema
          .number()
          .optional()
          .describe(`Maximum number of log lines to return (${MIN_LINES}-${MAX_LINES}, default ${DEFAULT_LINES}).`),
      },
      async execute(args) {
        const dsUid = DATASOURCE_UIDS[args.environment];
        if (!dsUid) return `Unknown environment "${args.environment}". Use int, preprod or prod.`;
        if (!args.expr || !args.expr.trim()) return "expr is required and must be non-empty.";
        let fromMs: string;
        let toMs: string;
        try {
          fromMs = toEpochMs(args.from);
          toMs = toEpochMs(args.to);
        } catch (err) {
          return `Grafana log query failed (bad time): ${String(err)}`;
        }
        if (Number(fromMs) >= Number(toMs)) {
          return `Invalid window: from (${args.from}) must be before to (${args.to}).`;
        }
        const maxLines = Math.min(MAX_LINES, Math.max(MIN_LINES, Math.round(args.maxLines ?? DEFAULT_LINES)));
        const body = {
          from: fromMs,
          to: toMs,
          queries: [
            {
              refId: "A",
              datasource: { uid: dsUid, type: "loki" },
              expr: args.expr,
              queryType: "range",
              maxLines,
            },
          ],
        };
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
        try {
          const resp = await fetch(`${GRAFANA_BASE_URL}/api/ds/query?ds_type=loki`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal: controller.signal,
          });
          const text = await resp.text();
          const header = `Grafana log query (ds=${dsUid})\nexpr: ${args.expr}\nwindow: ${fromMs} .. ${toMs}\n`;
          if (!resp.ok) {
            return `${header}FAILED (HTTP ${resp.status}).\n${text.slice(0, 2000)}`;
          }
          let json: any;
          try {
            json = JSON.parse(text);
          } catch {
            return `${header}MALFORMED RESPONSE (not JSON).\n${text.slice(0, 2000)}`;
          }
          const lines = parseResponse(json);
          if (lines.length === 0) {
            return (
              `${header}ZERO RESULTS (valid query, no matching lines). ` +
              `This is NOT an access failure — refine the label selector or widen the window.`
            );
          }
          const shown = lines.slice(0, maxLines);
          const rendered = shown.map((l) => `${l.time}  ${l.labels}  ${l.line}`).join("\n");
          return `${header}${lines.length} line(s) (showing ${shown.length}):\n${rendered.slice(0, 20000)}`;
        } catch (err) {
          return `${header}FAILED (network/timeout): ${String(err)}`;
        } finally {
          clearTimeout(timer);
        }
      },
    }),
  },
});
