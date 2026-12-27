import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, book, doctor, linkFrom, one, q } from './helper.js';
let s, patient, admin, c1, c2, d1, d2, m;
before(async () => {
  s = await start();
  [patient, admin, c1, c2, d1, d2] = await Promise.all(
    [
      'patient@example.com',
      'admin@example.com',
      'clinic1@example.com',
      'clinic2@example.com',
      'meera@example.com',
      'arjun@example.com',
    ].map(s.as),
  );
  m = await doctor('meera@example.com');
});
after(() => s.stop());

test('one clinic can never see or change another clinic', async () => {
  const b = await book(patient, m.id),
    u = `/api/appointments/${b.data.id}`;
  for (const c of [c2, d2]) {
    assert.equal((await c('GET', u)).status, 404);
    assert.equal((await c('POST', `${u}/status`, { status: 'cancelled' })).status, 404);
  }
  assert.equal((await admin('GET', u)).status, 403);
  assert.equal((await s.client()('GET', u)).status, 401);
  assert.equal((await d1('GET', u)).status, 200);
  assert.equal((await c2('PUT', `/api/clinic/doctors/${m.id}/availability`, { hours: [] })).status, 404);
  assert.equal((await d2('PUT', `/api/clinic/doctors/${m.id}/availability`, { hours: [] })).status, 404);
  assert.ok(!JSON.stringify((await c2('GET', '/api/appointments')).data).includes(b.data.id));
  for (const c of [patient, c1, d1])
    for (const x of ['stats', 'clinics', 'users', 'emails', 'audit'])
      assert.equal((await c('GET', `/api/admin/${x}`)).status, 403);
});
test('clinic request: hidden, reviewed, rejected, corrected, approved, suspended', async () => {
  const n = s.client(),
    f = {
      owner: 'Owner',
      email: 'NEW@clinic.test',
      password: 'Password1!',
      name: 'Naya <b>Clinic</b>',
      city: 'Indore',
      address: 'Road',
      phone: '1',
      registration_no: 'R1',
      consent: true,
    };
  assert.equal((await n('POST', '/api/clinics/apply', { ...f, email: 'patient@example.com' })).status, 409);
  assert.equal((await one("select count(*)::int n from clinics where city='Indore'")).n, 0);
  assert.equal((await n('POST', '/api/clinics/apply', f)).status, 201);
  const c = await one("select * from clinics where city='Indore'");
  const seen = async () => (await patient('GET', '/api/clinics?q=indore')).data.length;
  assert.equal(await seen(), 0);
  assert.equal((await patient('GET', `/api/clinics/${c.slug}`)).status, 404);
  assert.equal((await n('POST', `/api/admin/clinics/${c.id}/review`, { status: 'approved' })).status, 403);
  const rv = (b) => admin('POST', `/api/admin/clinics/${c.id}/review`, b);
  assert.equal((await rv({ status: 'rejected' })).status, 400);
  assert.equal((await rv({ status: 'rejected', reason: 'Bad number' })).status, 200);
  assert.equal(
    (
      await n('PUT', '/api/clinic', {
        address: 'Road',
        phone: '1',
        about: '',
        registration_no: 'R2',
        resubmit: true,
      })
    ).status,
    200,
  );
  assert.equal((await rv({ status: 'approved' })).status, 200);
  assert.equal((await rv({ status: 'approved' })).status, 409);
  assert.equal(await seen(), 1);
  assert.equal((await rv({ status: 'suspended', reason: 'x' })).status, 200);
  assert.equal(await seen(), 0);
  assert.equal(
    (
      await one(
        "select count(*)::int n from emails where to_email='new@clinic.test' and subject like '%approved'",
      )
    ).n,
    2,
  );
});
test('free plan doctor limit, invite works once', async () => {
  const f = {
    name: 'Dr New',
    email: 'newdoc@example.com',
    specialty: 'ENT',
    fee_paise: 30000,
    slot_minutes: 15,
    languages: ['Hindi'],
  };
  assert.equal((await c1('POST', '/api/clinic/doctors', f)).status, 402);
  assert.equal((await c1('POST', '/api/clinic/upgrade', {})).data.demo, true);
  assert.equal((await c1('POST', '/api/clinic/doctors', f)).status, 201);
  const token = await linkFrom(f.email, 'invite'),
    g = s.client();
  assert.equal((await g('POST', '/api/invite', { token, password: 'Password1!' })).data.user.role, 'doctor');
  assert.equal((await s.client()('POST', '/api/invite', { token, password: 'Password1!' })).status, 400);
  assert.equal((await g('GET', '/api/clinic/doctors')).data.length, 1);
});
test('signup, verify, reset and account switch-off', async () => {
  const n = s.client(),
    f = { name: 'N', email: 'n@example.com', password: 'Password1!' };
  assert.equal((await n('POST', '/api/signup', f)).status, 400);
  const r = await n('POST', '/api/signup', { ...f, consent: true, role: 'super_admin' });
  assert.equal(r.data.user.role, 'patient');
  assert.match(r.headers.get('set-cookie'), /HttpOnly.*SameSite=Lax/i);
  assert.equal((await n('POST', '/api/verify', { token: await linkFrom(f.email, 'verify') })).status, 200);
  assert.equal((await n('GET', '/api/me')).data.user.email_verified, true);
  await n('POST', '/api/forgot', { email: f.email });
  const token = await linkFrom(f.email, 'reset');
  assert.equal((await n('POST', '/api/reset', { token, password: 'Changed123' })).status, 200);
  assert.equal((await n('GET', '/api/me')).data.user, null);
  assert.equal((await n('POST', '/api/login', f)).status, 401);
  assert.equal((await n('POST', '/api/login', { ...f, password: 'Changed123' })).status, 200);
  const { id } = await one('select id from users where email=$1', [f.email]);
  await admin('POST', `/api/admin/users/${id}/active`, { active: false });
  assert.equal((await n('GET', '/api/me')).data.user, null);
  assert.equal((await n('POST', '/api/login', { ...f, password: 'Changed123' })).status, 401);
  assert.equal((await s.client()('POST', '/api/forgot', { email: 'nobody@example.com' })).status, 200);
});
test('writes from another website are refused; bad input is a 400, not a crash', async () => {
  assert.equal((await patient('POST', '/api/logout', {}, { origin: 'https://evil.test' })).status, 403);
  for (const b of ['{bad', '{"email":{"a":1},"password":"x"}', '[]'])
    assert.equal((await s.client()('POST', '/api/login', b)).status, 400);
  assert.equal((await patient('GET', "/api/clinics?q=%25'%3Bdrop")).status, 200);
  assert.equal((await patient('GET', '/api/appointments/not-an-id')).status, 404);
  assert.equal(
    (await d1('POST', '/api/ai/read-prescription', { image: `data:image/png;base64,${'A'.repeat(300000)}` }))
      .status,
    503,
  ); // passes the size limit, AI is off
});
test('requests go to the right inbox and are answered by email', async () => {
  const f = { name: 'V', email: 'v@example.com', subject: 'Help', message: 'Hi' };
  await s.client()('POST', '/api/requests', f);
  await s.client()('POST', '/api/requests', { ...f, subject: 'Ramp?', clinic_id: m.clinic_id });
  const a = (await admin('GET', '/api/requests')).data,
    b = (await c1('GET', '/api/requests')).data;
  assert.ok(a.every((x) => !x.clinic_id));
  assert.equal(b.length, 1);
  assert.equal((await c2('GET', '/api/requests')).data.length, 0);
  assert.equal((await c2('POST', `/api/requests/${b[0].id}/reply`, { reply: 'x' })).status, 409);
  assert.equal((await c1('POST', `/api/requests/${b[0].id}/reply`, { reply: 'Yes' })).status, 200);
  assert.ok(await one("select 1 from emails where to_email='v@example.com' and subject='Re: Ramp?'"));
});
test('emergency words never lead to a booking', async () => {
  for (const text of ['I have chest pain', 'mujhe saans nahi aa rahi', 'सीने में दर्द है']) {
    const r = (await patient('POST', '/api/ai/assist', { text, lang: 'hi' })).data;
    assert.equal(r.emergency, true, text);
    assert.equal(r.doctors.length, 0);
  }
  const r = (await patient('POST', '/api/ai/assist', { text: 'aankh mein jalan' })).data;
  assert.equal(r.specialty, 'Eye Care');
  assert.equal(r.doctors.length, 1);
});
test('every table blocks the public Supabase API', async () =>
  assert.equal(
    (
      await q(
        "select relname from pg_class where relnamespace='public'::regnamespace and relkind='r' and not relrowsecurity",
      )
    ).length,
    0,
  ));
