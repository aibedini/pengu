// k6 load test for the PENGU MVP load-test target.
//   BASE_URL      default http://localhost:8080/api/v1
//   k6 run scripts/loadtest.js
//
// Targets from the brief:
//   1,000 registered active accounts
//   1,000 simultaneous home page requests
//   1,000 simultaneous midnight eligibility checks
//   500 fights + 500 settlements in one batch (server-side; observed via /battle/today)
//   deposit verification burst, waitlist registration burst
// Records: API p95, error rate, batch duration (CPU/RAM/PG latency via docker stats / pg exporter externally).
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://localhost:8080/api/v1';
const errors = new Rate('errors');
const homeLatency = new Trend('home_latency', true);

export const options = {
  scenarios: {
    // 1. waitlist/signup burst
    signup_burst: {
      executor: 'shared-iterations',
      vus: 100,
      iterations: 1000,
      exec: 'signupBurst',
      startTime: '0s',
      maxDuration: '5m',
    },
    // 2. 1,000 simultaneous home requests
    home_storm: {
      executor: 'shared-iterations',
      vus: 200,
      iterations: 1000,
      exec: 'homeStorm',
      startTime: '30s',
      maxDuration: '5m',
    },
    // 3. eligibility checks (battle/today)
    eligibility_storm: {
      executor: 'shared-iterations',
      vus: 200,
      iterations: 1000,
      exec: 'eligibilityStorm',
      startTime: '60s',
      maxDuration: '5m',
    },
    // 4. deposit verification burst (invalid hashes are fine — measures the rejection path)
    deposit_burst: {
      executor: 'shared-iterations',
      vus: 50,
      iterations: 300,
      exec: 'depositBurst',
      startTime: '90s',
      maxDuration: '3m',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{scenario:home_storm}': ['p(95)<500'],
    errors: ['rate<0.05'],
  },
};

function idem() {
  return `k6-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function signupBurst(vu, iter) {
  const res = http.post(`${BASE}/auth/signup`, JSON.stringify({
    username: `load_${vu}_${iter}_${Date.now()}`.slice(0, 24),
    password: 'loadtest-password-1',
  }), { headers: { 'Content-Type': 'application/json' } });
  errors.add(res.status >= 500);
  check(res, { 'signup accepted': (r) => [201, 409, 429].includes(r.status) });
}

// These need a session cookie: seed one shared ACTIVE test user first
// (scripts/seed-loadtest.sh) and pass its cookie as SESSION_COOKIE.
const SESSION = __ENV.SESSION_COOKIE || '';

export function homeStorm() {
  const res = http.get(`${BASE}/home`, { headers: { Cookie: `pengu_session=${SESSION}` } });
  homeLatency.add(res.timings.duration);
  errors.add(res.status >= 500);
  check(res, { 'home ok or authed-guard': (r) => [200, 401].includes(r.status) });
}

export function eligibilityStorm() {
  const res = http.get(`${BASE}/battle/today`, { headers: { Cookie: `pengu_session=${SESSION}` } });
  errors.add(res.status >= 500);
  check(res, { 'battle ok or authed-guard': (r) => [200, 401].includes(r.status) });
}

export function depositBurst() {
  const fakeHash = '0x' + Array.from({ length: 64 }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('');
  const res = http.post(`${BASE}/deposits`, JSON.stringify({ txHash: fakeHash }), {
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idem(), Cookie: `pengu_session=${SESSION}` },
  });
  errors.add(res.status >= 500);
  check(res, { 'deposit handled': (r) => [202, 401, 422].includes(r.status) });
  sleep(0.1);
}
