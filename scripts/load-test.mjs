#!/usr/bin/env node
/**
 * TaiyariDesk Zero-Dependency HTTP Load Test Harness
 * Usage:
 *   node scripts/load-test.mjs --url http://127.0.0.1:3000 --concurrency 50 --duration 10
 *
 * Exercises realistic public & read-heavy endpoints (health, bootstrap, exams,
 * courses, arena battles, arena leaderboard). For high-scale staging tests
 * (1,000 - 25,000 virtual users), run from a dedicated load generator against
 * staging infrastructure with MySQL 8 + Redis — never against production.
 */

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(`--${name}`);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
}

const baseUrl = String(getArg('url', 'http://127.0.0.1:3000')).replace(/\/+$/, '');
const concurrency = Math.max(1, Math.min(500, Number(getArg('concurrency', 50))));
const durationSec = Math.max(1, Math.min(120, Number(getArg('duration', 10))));

const endpoints = [
  { path: '/api/health', weight: 2 },
  { path: '/api/public/bootstrap', weight: 2 },
  { path: '/api/public/exams', weight: 2 },
  { path: '/api/public/courses', weight: 2 },
  { path: '/api/public/arena/battles', weight: 1 },
  { path: '/api/public/arena/leaderboard?scope=india&period=all', weight: 1 },
];

const weighted = endpoints.flatMap((ep) => Array(ep.weight).fill(ep.path));

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

async function run() {
  const latencies = [];
  const statusCounts = new Map();
  let errors = 0;
  let totalRequests = 0;
  const startedAt = performance.now();
  const stopAt = startedAt + durationSec * 1000;

  async function worker(workerId) {
    let i = workerId;
    while (performance.now() < stopAt) {
      const targetPath = weighted[i % weighted.length];
      i += 1;
      const t0 = performance.now();
      try {
        const res = await fetch(`${baseUrl}${targetPath}`, {
          headers: { Accept: 'application/json' },
        });
        await res.arrayBuffer();
        const elapsed = performance.now() - t0;
        latencies.push(elapsed);
        totalRequests += 1;
        statusCounts.set(res.status, (statusCounts.get(res.status) || 0) + 1);
        if (res.status >= 400) errors += 1;
      } catch {
        const elapsed = performance.now() - t0;
        latencies.push(elapsed);
        totalRequests += 1;
        errors += 1;
        statusCounts.set('NETWORK_ERR', (statusCounts.get('NETWORK_ERR') || 0) + 1);
      }
    }
  }

  console.log(`Starting TaiyariDesk load test: url=${baseUrl} concurrency=${concurrency} duration=${durationSec}s`);
  await Promise.all(Array.from({ length: concurrency }, (_, id) => worker(id)));
  const elapsedSec = (performance.now() - startedAt) / 1000;
  latencies.sort((a, b) => a - b);

  const report = {
    baseUrl,
    concurrency,
    durationSeconds: Number(elapsedSec.toFixed(2)),
    totalRequests,
    requestsPerSecond: Number((totalRequests / elapsedSec).toFixed(2)),
    errorCount: errors,
    errorRatePercent: totalRequests > 0 ? Number(((errors / totalRequests) * 100).toFixed(2)) : 0,
    latencyMs: {
      min: percentile(latencies, 0),
      p50: percentile(latencies, 50),
      p95: percentile(latencies, 95),
      p99: percentile(latencies, 99),
      max: percentile(latencies, 100),
    },
    statusCounts: Object.fromEntries(statusCounts.entries()),
  };

  console.log(JSON.stringify(report, null, 2));
}

run().catch((err) => {
  console.error('Load test failed:', err);
  process.exit(1);
});
