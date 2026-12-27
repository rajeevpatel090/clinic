process.env.NODE_ENV = 'test';
process.env.DEMO_MODE = 'true';
process.env.CRON_SECRET = 'cron-test';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
for (const k of [
  'DATABASE_URL',
  'STRIPE_SECRET_KEY',
  'ANTHROPIC_API_KEY',
  'GEMINI_API_KEY',
  'SMTP_USER',
  'RESEND_API_KEY',
  'APP_NAME',
])
  delete process.env[k];
const db = await import('../server/db.js'),
  { createApp } = await import('../server/app.js'),
  { seed } = await import('../server/seed.js');
export const { q, one } = db;
export async function start() {
  await db.connect();
  await db.migrate();
  await db.migrate();
  await seed(); // migrate twice: must be repeatable
  const server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${server.address().port}`;
  const client = () => {
    let cookie = '';
    return async (method, url, body, headers = {}) => {
      const raw = typeof body === 'string';
      const r = await fetch(base + url, {
        method,
        headers: { ...(body ? { 'content-type': 'application/json' } : {}), cookie, ...headers },
        body: body ? (raw ? body : JSON.stringify(body)) : undefined,
      });
      const c = r.headers.get('set-cookie');
      if (c) cookie = c.split(';')[0];
      const t = await r.text();
      let data;
      try {
        data = JSON.parse(t);
      } catch {
        data = t;
      }
      return { status: r.status, data, headers: r.headers };
    };
  };
  const as = async (em) => {
    const c = client();
    const r = await c('POST', '/api/login', { email: em, password: 'Demo@12345' });
    if (r.status !== 200) throw new Error(`login ${em} ${r.status}`);
    return c;
  };
  return {
    client,
    as,
    stop: async () => {
      server.closeAllConnections();
      server.close();
      await db.close();
    },
  };
}
export const day = (n) => new Date(Date.now() + 19800e3 + n * 864e5).toISOString().slice(0, 10);
export const doctor = async (em) => await one('select id,clinic_id from doctors where email=$1', [em]);
export async function book(c, docId, n = 2, i = 0, method = 'at_clinic') {
  const s = await c('GET', `/api/doctors/${docId}/slots?date=${day(n)}`);
  return {
    at: s.data[i],
    ...(await c('POST', '/api/appointments', {
      doctor_id: docId,
      starts_at: s.data[i],
      payment_method: method,
      reason: 'Checkup',
      ai_consent: true,
    })),
  };
}
export const linkFrom = async (to, part) =>
  (
    await one('select body from emails where to_email=$1 and body like $2 order by created_at desc limit 1', [
      to,
      `%${part}%`,
    ])
  ).body.match(/token=([\w-]+)/)[1];
