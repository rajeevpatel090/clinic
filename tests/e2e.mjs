// Runs all browser tests on a separate copy: own port, own empty database, no email, no Stripe.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-e2e-')),
  BASE = 'http://localhost:4100';
const env = {
  ...process.env,
  PORT: '4100',
  APP_URL: BASE,
  DATA_DIR: dir,
  DEMO_MODE: 'true',
  DATABASE_URL: '',
  SMTP_USER: '',
  SMTP_PASS: '',
  RESEND_API_KEY: '',
  STRIPE_SECRET_KEY: '',
  ADMIN_EMAIL: '',
  ADMIN_PASSWORD: '',
  APP_NAME: '',
  BASE,
};
const run = (f) =>
  new Promise((r) => {
    let out = '';
    const p = spawn(process.execPath, [`tests/${f}.mjs`], { env });
    for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (out += d));
    p.on('close', (c) => {
      console.log(`== ${f} ${c ? 'FAILED' : 'passed'}\n${out.slice(-1800)}`);
      r(c);
    });
  });
const srv = spawn(process.execPath, ['server/index.js'], { env, stdio: ['ignore', 'inherit', 'inherit'] });
let bad = 1;
try {
  for (let i = 0; ; i++) {
    if (
      await fetch(`${BASE}/healthz`).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    if (i > 120) throw new Error('App did not start');
    await new Promise((r) => setTimeout(r, 500));
  }
  const ai = (await (await fetch(`${BASE}/api/config`)).json()).ai;
  if (!ai) console.log('No AI key: skipping the real chat test.');
  bad = (await Promise.all(['e2e-flow', 'e2e-access', ...(ai ? ['e2e-chat'] : [])].map(run))).some(Boolean)
    ? 1
    : 0;
} finally {
  srv.kill();
  await new Promise((r) => srv.once('close', r));
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(bad);
