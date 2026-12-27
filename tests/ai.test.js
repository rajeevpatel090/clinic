import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, one } from './helper.js';
import { config } from '../server/config.js';
import { html } from '../server/lib.js';
let s,
  patient,
  doc,
  admin,
  calls = [],
  reply;
const real = globalThis.fetch;
before(async () => {
  s = await start();
  [patient, doc, admin] = await Promise.all(
    ['patient@example.com', 'meera@example.com', 'admin@example.com'].map(s.as),
  );
  config.geminiKey = 'k';
  globalThis.fetch = (u, o) =>
    String(u).includes('googleapis')
      ? (calls.push({ u: String(u), o, body: JSON.parse(o.body) }), Promise.resolve(reply(calls.length)))
      : real(u, o);
});
after(async () => {
  globalThis.fetch = real;
  config.geminiKey = '';
  await s.stop();
});
const ok = (x) =>
    new Response(
      JSON.stringify({
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(x) }] } }],
      }),
    ),
  busy = () => new Response('{"error":{"message":"busy"}}', { status: 503 });
const chat = (c, content, extra = []) =>
  c('POST', '/api/ai/chat', { messages: [...extra, { role: 'user', content }], lang: 'en' });

test('chat shows real doctors and tries another model when one is busy', async () => {
  calls = [];
  reply = (n) =>
    n === 1
      ? busy()
      : ok({
          reply: 'See an eye doctor.',
          emergency: false,
          action: 'find_doctor',
          specialty: 'Eye Care',
          city: '',
        });
  const r = await chat(patient, 'eye itching', [
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: 'hello' },
  ]);
  assert.equal(r.data.doctors[0].specialty, 'Eye Care');
  assert.equal(calls.length, 2);
  assert.notEqual(calls[0].u, calls[1].u);
  assert.deepEqual(
    calls[1].body.contents.map((x) => x.role),
    ['user', 'model', 'user'],
  );
  assert.ok(!calls[1].u.includes('key='));
});
test('chat shows a patient their own visits without sending them to the AI', async () => {
  calls = [];
  reply = () =>
    ok({ reply: 'Here they are.', emergency: false, action: 'my_visits', specialty: 'none', city: '' });
  const v = (await chat(patient, 'my token?')).data.visits;
  assert.ok(v.length && v.every((x) => x.patient_name.startsWith('Asha')));
  assert.equal((await chat(s.client(), 'my token?')).data.visits, undefined);
  assert.doesNotMatch(JSON.stringify(calls.map((c) => c.body)), /Asha|low vision/);
});
test('emergencies skip the AI, and chat still works when the AI is down', async () => {
  calls = [];
  reply = busy;
  assert.equal((await chat(patient, 'I have chest pain')).data.emergency, true);
  assert.equal(calls.length, 0);
  assert.equal((await chat(patient, 'tooth pain')).data.doctors.length, 0);
  assert.equal((await chat(patient, 'how do I get a refund')).data.action, 'my_visits');
  assert.equal((await chat(patient, 'fever')).data.source, 'rules');
  for (const messages of [null, [], [{ role: 'assistant', content: 'x' }], [{ role: 'user', content: {} }]])
    assert.equal((await patient('POST', '/api/ai/chat', { messages })).status, 400);
});
test('a rewrite that changes a medicine name is thrown away', async () => {
  const p = {
    diagnosis: 'Cold',
    medicines: [{ name: 'Demo Tablet', dose: '1', frequency: 'daily', duration: '' }],
    advice: '',
  };
  reply = () => ok({ en: 'Take Other Tablet', hi: 'x' });
  let r = (await doc('POST', '/api/ai/explain', p)).data;
  assert.equal(r.source, 'template');
  assert.match(r.en, /Demo Tablet, 1, daily/);
  reply = () => ok({ en: 'Take 2 Demo Tablet', hi: 'Demo Tablet लें' });
  assert.equal((await doc('POST', '/api/ai/explain', p)).data.source, 'template');
  reply = () => ok({ en: 'Take 1 Demo Tablet', hi: 'Demo Tablet १ रोज़ लें' });
  r = (await doc('POST', '/api/ai/explain', p)).data;
  assert.equal(r.source, 'ai');
  reply = () => ok({ en: 'Take 1 Demo Tablet', hi: 'Demo Tablet 1 subah lein' });
  assert.equal((await doc('POST', '/api/ai/explain', p)).data.source, 'template'); // Hindi must be in Hindi script
});
test('emails escape user text; test email explains missing setup', async () => {
  const h = html(`Hi <img src=x>\n\n${config.appUrl}/app?a=1\n\n— SehatSaathi`);
  assert.ok(!h.includes('<img'));
  assert.match(h, /<a href="http[^"]+\/app\?a=1"/);
  const r = await admin('POST', '/api/admin/emails/test', {});
  assert.equal(r.status, 400);
  assert.match(r.data.error, /app password/);
  assert.equal((await patient('POST', '/api/admin/emails/test', {})).status, 403);
  assert.ok(await one('select 1 ok'));
});
