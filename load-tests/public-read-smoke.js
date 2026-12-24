import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const failures = new Rate('taiyaridesk_http_failures');
const apiLatency = new Trend('taiyaridesk_api_latency', true);
const baseUrl = (__ENV.BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');

export const options = {
  stages: [
    { duration: '30s', target: Number(__ENV.START_VUS || 25) },
    { duration: '60s', target: Number(__ENV.TARGET_VUS || 100) },
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    taiyaridesk_http_failures: ['rate<0.01'],
    taiyaridesk_api_latency: ['p(95)<1500'],
  },
};

const endpoints = [
  '/api/public/arena/battles',
  '/api/public/arena/leaderboard?scope=india&period=all',
];

export default function () {
  for (const endpoint of endpoints) {
    const response = http.get(baseUrl + endpoint, {
      headers: { Accept: 'application/json' },
      tags: { endpoint },
      timeout: '10s',
    });
    apiLatency.add(response.timings.duration, { endpoint });
    const ok = check(response, {
      'HTTP 200': (r) => r.status === 200,
      'JSON response': (r) => (r.headers['Content-Type'] || '').includes('application/json'),
    });
    failures.add(!ok);
  }
  sleep(1);
}
