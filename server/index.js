import http from 'node:http';
import { config, isProd, mailOn, aiOn } from './config.js';
import { connect, migrate, q, one, close, dbKind } from './db.js';
import { hashPassword } from './lib.js';
import { createApp, runJobs } from './app.js';
import { seed } from './seed.js';
if (isProd && !process.env.DATABASE_URL) {
  // The embedded database needs about 1 GB of memory to start, more than small hosts allow. Say what is missing instead of crashing.
  const page =
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>SehatSaathi: almost ready</title><body style="margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;background:#0B5F56;color:#fff;font:20px/1.5 system-ui"><main><h1 style="font-size:44px;margin:0;color:#FFC65C">SehatSaathi</h1><p>This site is almost ready. The database is not connected yet.</p><p>Owner: add DATABASE_URL in App setup on Embarko.</p></main>';
  http
    .createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(page);
    })
    .listen(config.port, '0.0.0.0', () => console.log('DATABASE_URL is missing: showing the setup page.'));
  await new Promise(() => {}); // stay on this page until the setting is added and the app restarts
}
await connect();
await migrate();
if (config.demo) await seed();
if (config.adminEmail && config.adminPassword) {
  if (config.adminPassword.length < 10) throw new Error('ADMIN_PASSWORD must be at least 10 characters.');
  if (!(await one('select 1 from users where email=$1', [config.adminEmail])))
    await q(
      "insert into users(name,email,role,password_hash,email_verified) values('Platform Admin',$1,'super_admin',$2,true)",
      [config.adminEmail, await hashPassword(config.adminPassword)],
    );
}
const server = createApp().listen(config.port, '0.0.0.0', () =>
  console.log(
    `SehatSaathi on port ${config.port} | database: ${dbKind} | demo: ${config.demo} | stripe: ${!!config.stripeKey} | ai: ${aiOn()} | email: ${mailOn()}${isProd ? '' : ` | ${config.appUrl}`}`,
  ),
);
// Reminders, refunds and email retries. The hosted app does this itself, so it works even without Embarko's schedule.
// A computer sharing the hosted database leaves it alone: its emails would carry localhost links.
if (isProd || dbKind === 'embedded') {
  const jobs = () => runJobs().catch((e) => console.error('jobs', e.message));
  jobs();
  setInterval(jobs, 15 * 60e3).unref();
}
for (const s of ['SIGTERM', 'SIGINT'])
  process.on(s, () =>
    server.close(async () => {
      await close();
      process.exit(0);
    }),
  );
