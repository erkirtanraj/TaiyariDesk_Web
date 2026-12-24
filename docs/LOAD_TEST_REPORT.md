# TaiyariDesk Load Test Report

**Test Date:** 2026-12-24  
**Harness:** `scripts/load-test.mjs` (zero-dependency Node.js HTTP benchmark)

## Executed Local Baseline Benchmark
Measured against a single ephemeral local server instance (`NODE_ENV=production`, `tsx server.ts`, Node.js v22.24.0, SQLite WAL mode, no CDN, no Redis, no reverse proxy):

- **Target URL:** `http://127.0.0.1:3099`
- **Concurrency:** `50` concurrent virtual users
- **Duration:** `5.25s`
- **Mixed Endpoints (weighted):** `/api/health` (20%), `/api/public/bootstrap` (20%), `/api/public/exams` (20%), `/api/public/courses` (20%), `/api/public/arena/battles` (10%), `/api/public/arena/leaderboard?scope=india&period=all` (10%)

| Metric | Measured Value |
|---|---|
| Total Requests | `838` |
| Throughput | `159.66 req/s` |
| Error Count | `0` |
| Error Rate | `0.00%` |
| HTTP 200 Responses | `838` |
| Latency — Min | `61.88 ms` |
| Latency — P50 (Median) | `185.05 ms` |
| Latency — P95 | `420.33 ms` |
| Latency — P99 | `4,323.47 ms` |
| Latency — Max | `5,136.84 ms` |

### Analysis of Measured Tail Latency
Median and P95 latency held up well on a single uncached process with zero errors, while P99 spiked to `4.32s`. The spike reflects cold-path/event-loop contention from running synchronous `node:sqlite` queries across uncached `/api/public/bootstrap` and leaderboard aggregations on a single container CPU alongside the load generator.

## Unexecuted High-Scale Targets (Do Not Claim Verified)
The following capacity tiers were **not** executed in this single-container environment and require dedicated staging infrastructure (MySQL 8.0+, Redis cache, CDN, separate load-generator nodes):

- `1,000` concurrent users — **Not yet tested**
- `5,000` concurrent users — **Not yet tested**
- `10,000` concurrent users — **Not yet tested**
- `25,000` concurrent users — **Not yet tested**
- `500,000` registered students production target — **Requires MySQL 8.0+, Redis, CDN, and horizontal workers**

## How to Run Against Staging
```bash
node scripts/load-test.mjs --url https://staging.taiyaridesk.in --concurrency 100 --duration 30
```
Never run high-concurrency load tests directly against `https://taiyaridesk.in`.
