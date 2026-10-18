#!/usr/bin/env node
// DEPRECATED — this standalone CLI was a duplicate of the grafana_loki_query
// tool and is no longer used. Query Grafana/Loki logs with the plugin tool
// `grafana_loki_query` (registered by .opencode/plugin/grafana-logs.ts), which
// is the single source of Grafana config. This file is kept only so that any
// stale reference does not break; it performs no query.
console.error(
  "grafana-logs.js is deprecated. Use the grafana_loki_query tool " +
    "(.opencode/plugin/grafana-logs.ts) to query Grafana/Loki logs.",
);
process.exit(3);
