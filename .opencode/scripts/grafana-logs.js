#!/usr/bin/env node
// Standalone Grafana/Loki log query CLI.
// Fallback for when the opencode plugin (grafana_loki_query tool) is not
// available, and also usable directly from any terminal.
//
// TODO: fill in your centralized Grafana base URL and the per-environment
// Loki datasource uids below before use (see GET <base>/api/datasources).
//
// Usage:
//   node grafana-logs.js --env <int|preprod|prod> --from <t> --to <t> --expr <LogQL> [--max-lines N]
//
// <t> is epoch ms (e.g. 1788962400000) or human ISO (e.g. 2026-09-09T14:00:00Z).
//
// Example:
//   node grafana-logs.js --env prod --from 2026-09-09T14:00:00Z --to 2026-09-09T14:30:00Z \
//     --expr '{application="app"} |= "<id>"' --max-lines 50

const GRAFANA_BASE_URL = "https://<TODO: centralized Grafana base URL>";

// environment -> Loki datasource uid
const DATASOURCE_UIDS = {
  int: "<TODO: int Loki datasource uid>",
  preprod: "<TODO: preprod Loki datasource uid>",
  prod: "<TODO: prod Loki datasource uid>",
};

function toEpochMs(value) {
  const v = String(value).trim();
  if (/^\d+$/.test(v)) return v;
  const ms = new Date(v).getTime();
  if (Number.isNaN(ms)) {
    throw new Error(`Cannot parse time "${value}" as epoch ms or ISO date`);
  }
  return String(ms);
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--env") args.env = argv[++i];
    else if (a === "--from") args.from = argv[++i];
    else if (a === "--to") args.to = argv[++i];
    else if (a === "--expr") args.expr = argv[++i];
    else if (a === "--max-lines") args.maxLines = Number(argv[++i]);
    else if (a === "--help" || a === "-h") args.help = true;
  }
  return args;
}

function usage() {
  console.log(
    [
      "Grafana/Loki log query CLI",
      "",
      "Usage:",
      "  node grafana-logs.js --env <int|preprod|prod> --from <t> --to <t> --expr <LogQL> [--max-lines N]",
      "",
      "  <t> = epoch ms (1788962400000) or ISO (2026-09-09T14:00:00Z)",
      "",
      "Example:",
      '  node grafana-logs.js --env prod --from 2026-09-09T14:00:00Z --to 2026-09-09T14:30:00Z --expr \'{application="app"} |= "<id>"\' --max-lines 50',
    ].join("\n"),
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    usage();
    return;
  }
  const missing = ["env", "from", "to", "expr"].filter((k) => !args[k]);
  if (missing.length) {
    console.error(`Missing required arg(s): ${missing.join(", ")}`);
    usage();
    process.exit(1);
  }
  const dsUid = DATASOURCE_UIDS[args.env];
  if (!dsUid) {
    console.error(`Unknown env "${args.env}". Use int, preprod or prod.`);
    process.exit(1);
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
        maxLines: args.maxLines || 100,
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
    console.log(`${GRAFANA_BASE_URL}/api/ds/query?ds_type=loki (ds=${dsUid}) -> HTTP ${resp.status}`);
    console.log(`expr: ${args.expr}`);
    console.log(`window: ${body.from} .. ${body.to}`);
    console.log("---");
    console.log(text.slice(0, 20000));
  } catch (err) {
    console.error(`Grafana log query failed (network/timeout): ${err.message}`);
    process.exit(2);
  } finally {
    clearTimeout(timer);
  }
}

main();
