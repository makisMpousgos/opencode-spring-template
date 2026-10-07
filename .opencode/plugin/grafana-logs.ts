import { tool } from "@opencode-ai/plugin";

// All environments' logs are centralized in ONE Grafana instance.
// The environment is selected by the Loki datasource, not the base URL.
const GRAFANA_BASE_URL = "https://grafana-swi.prod.oami.eu";

// environment -> Loki datasource uid (see GET <base>/api/datasources)
const DATASOURCE_UIDS: Record<string, string> = {
  int: "loki-intadap",
  preprod: "loki-preprod",
  prod: "loki-prod",
};

// Accepts epoch ms ("1788962400000") or a human ISO string
// ("2026-09-09T14:00:00Z"). Returns epoch ms as a string.
function toEpochMs(value: string): string {
  const v = value.trim();
  if (/^\d+$/.test(v)) return v;
  const ms = new Date(v).getTime();
  if (Number.isNaN(ms)) {
    throw new Error(`Cannot parse time "${value}" as epoch ms or ISO date`);
  }
  return String(ms);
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
          .describe(
            "End of the time window. Epoch ms or human ISO. Required.",
          ),
        expr: tool.schema
          .string()
          .describe(
            "LogQL expression. E.g. '{container=\"ms-publication\"} |= \"211512166\"' " +
              "or '{application=\"iptool\"} |= \"EUIPOBO-12345\"'. Required.",
          ),
        maxLines: tool.schema
          .number()
          .optional()
          .describe("Maximum number of log lines to return (default 100)."),
      },
      async execute(args) {
        const dsUid = DATASOURCE_UIDS[args.environment];
        if (!dsUid) {
          return `Unknown environment "${args.environment}". Use int, preprod or prod.`;
        }
        const body = {
          from: toEpochMs(args.from),
          to: toEpochMs(args.to),
          queries: [
            {
              refId: "A",
              datasource: { uid: dsUid, type: "loki" },
              expr: args.expr,
              queryType: "range",
              maxLines: args.maxLines ?? 100,
            },
          ],
        };
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 30000);
        try {
          const resp = await fetch(`${GRAFANA_BASE_URL}/api/ds/query?ds_type=loki`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal: controller.signal,
          });
          const text = await resp.text();
          return (
            `${GRAFANA_BASE_URL}/api/ds/query?ds_type=loki (ds=${dsUid}) -> HTTP ${resp.status}\n` +
            `expr: ${args.expr}\n` +
            `window: ${body.from} .. ${body.to}\n` +
            `---\n${text.slice(0, 20000)}`
          );
        } catch (err) {
          return `Grafana log query failed (network/timeout): ${String(err)}`;
        } finally {
          clearTimeout(timer);
        }
      },
    }),
  },
});
