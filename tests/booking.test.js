import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, book, doctor, day, one, q } from './helper.js';
let s, p1, p2, clinic, doc, meera;
before(async () => {
  s = await start();
  [p1, p2, clinic, doc] = await Promise.all(
    ['patient@example.com', 'patient2@example.com', 'clinic1@example.com', 'meera@example.com'].map(s.as),
  );
  meera = await doctor('meera@example.com');
});
after(() => s.stop());

test('two patients racing for one slot: exactly one wins', async () => {
  const slot = (await p1('GET', `/api/doctors/${meera.id}/slots?date=${day(3)}`)).data[0];
  const body = { doctor_id: meera.id, starts_at: slot, payment_method: 'at_clinic', reason: 'x' };
  const r = await Promise.all([p1, p2, p1, p2].map((c) => c('POST', '/api/appointments', body)));
  assert.deepEqual(r.map((x) => x.status).sort(), [201, 409, 409, 409]);
  assert.ok(!(await p1('GET', `/api/doctors/${meera.id}/slots?date=${day(3)}`)).data.includes(slot));
});
test('rejects times outside hours, in the past, off-grid and too far ahead', async () => {
  for (const at of [
    `${day(3)}T03:00:00+05:30`,
    `${day(-1)}T10:00:00+05:30`,
    `${day(3)}T10:07:00+05:30`,
    `${day(90)}T10:00:00+05:30`,
    'nonsense',
  ])
    assert.equal(
      (
        await p1('POST', '/api/appointments', {
          doctor_id: meera.id,
          starts_at: at,
          payment_method: 'at_clinic',
          reason: 'x',
        })
      ).status,
      400,
      at,
    );
});
test('changing slot length cannot create an overlapping booking', async () => {
  const b = await book(p1, meera.id, 4, 3);
  assert.equal(b.status, 201); // 10:00-10:20
  await q('update doctors set slot_minutes=30 where id=$1', [meera.id]);
  const slots = (await p1('GET', `/api/doctors/${meera.id}/slots?date=${day(4)}`)).data;
  assert.ok(
    !slots.some(
      (x) => new Date(x) < +new Date(b.at) + 20 * 60e3 && +new Date(x) + 30 * 60e3 > +new Date(b.at),
    ),
  );
  assert.equal(
    (
      await p2('POST', '/api/appointments', {
        doctor_id: meera.id,
        starts_at: b.at,
        payment_method: 'at_clinic',
        reason: 'x',
      })
    ).status,
    409,
  );
  await q('update doctors set slot_minutes=20 where id=$1', [meera.id]);
});
test('tokens rise, queue shows people ahead, full visit works', async () => {
  const a = await book(p2, meera.id, 5, 0),
    b = await book(p1, meera.id, 5, 0);
  const v = (await p1('GET', `/api/appointments/${b.data.id}`)).data;
  assert.equal(v.token_no, 2);
  assert.equal(v.ahead, 1);
  const rx = {
    diagnosis: 'Cold',
    medicines: [{ name: 'Demo', dose: '1', frequency: 'daily', duration: '' }],
    advice: '',
    explain_en: 'e',
    explain_hi: 'h',
    checked: true,
  };
  assert.equal((await doc('POST', `/api/appointments/${b.data.id}/prescription`, rx)).status, 409);
  assert.equal(
    (await clinic('POST', `/api/appointments/${b.data.id}/status`, { status: 'checked_in' })).status,
    200,
  );
  assert.equal((await clinic('POST', `/api/appointments/${b.data.id}/cash`, {})).status, 200);
  assert.equal(
    (await doc('POST', `/api/appointments/${b.data.id}/prescription`, { ...rx, checked: false })).status,
    400,
  );
  assert.equal(
    (
      await doc('POST', `/api/appointments/${b.data.id}/prescription`, {
        ...rx,
        medicines: [{ name: 'UNCLEAR', dose: '1', frequency: 'd' }],
      })
    ).status,
    400,
  );
  assert.equal((await clinic('POST', `/api/appointments/${b.data.id}/prescription`, rx)).status, 403);
  assert.equal((await doc('POST', `/api/appointments/${b.data.id}/prescription`, rx)).status, 200);
  const done = (await p1('GET', `/api/appointments/${b.data.id}`)).data;
  assert.equal(done.status, 'completed');
  assert.equal(done.prescription.medicines[0].name, 'Demo');
  assert.equal(
    (await p1('POST', `/api/appointments/${a.data.id}/status`, { status: 'cancelled' })).status,
    404,
  );
  assert.match((await p1('GET', `/api/appointments/${b.data.id}/ics`)).data, /BEGIN:VEVENT/);
});
test('cancelling frees the slot; patients cannot change other states', async () => {
  const b = await book(p1, meera.id, 6, 0);
  assert.equal(
    (await p1('POST', `/api/appointments/${b.data.id}/status`, { status: 'completed' })).status,
    403,
  );
  assert.equal(
    (await p1('POST', `/api/appointments/${b.data.id}/status`, { status: 'cancelled' })).status,
    200,
  );
  assert.equal(
    (await p1('POST', `/api/appointments/${b.data.id}/status`, { status: 'cancelled' })).status,
    409,
  );
  assert.equal((await book(p2, meera.id, 6, 0)).at, b.at);
});
test('reminder job needs the secret and reminds once', async () => {
  assert.equal((await p1('GET', '/tasks/run')).status, 401);
  const a = await book(p2, meera.id, 7, 0);
  await q(
    "update appointments set starts_at=now()+interval '3 hours', ends_at=now()+interval '4 hours' where id=$1",
    [a.data.id],
  );
  const h = { authorization: 'Bearer cron-test' };
  assert.equal((await p1('GET', '/tasks/run', null, h)).status, 200);
  await p1('GET', '/tasks/run', null, h);
  assert.equal(
    (
      await one("select count(*)::int n from emails where body like $1 and subject like 'Reminder%'", [
        `%${a.data.id}%`,
      ])
    ).n,
    1,
  );
});
