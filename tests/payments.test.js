import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';
import { start, book, doctor, one, q } from './helper.js';
import { setStripe } from '../server/payments.js';
const real = new Stripe('sk_test_x');
const sessions = {},
  refunds = [];
let n = 0,
  s,
  p1,
  p2,
  clinic,
  d,
  broken = false;
const fake = {
  webhooks: real.webhooks,
  checkout: {
    sessions: {
      create: async (x) => {
        const id = `cs_${++n}`;
        return (sessions[id] = {
          ...x,
          id,
          status: 'open',
          payment_status: 'unpaid',
          currency: 'inr',
          amount_total: x.line_items[0].price_data.unit_amount,
          url: `https://stripe.test/${id}`,
        });
      },
      retrieve: async (id) => sessions[id],
    },
  },
  refunds: {
    create: async (x, o) => {
      if (broken) throw new Error('down');
      refunds.push([x.payment_intent, o.idempotencyKey]);
    },
  },
};
const send = (type, object, id = `evt_${++n}`, secret = 'whsec_test') => {
  const payload = JSON.stringify({ id, object: 'event', type, data: { object } });
  return s.client()('POST', '/api/stripe/webhook', payload, {
    'stripe-signature': real.webhooks.generateTestHeaderString({ payload, secret }),
  });
};
const paid = (id, pi) => {
  const a = Object.values(sessions)
    .filter((x) => x.metadata.appointment_id === id)
    .at(-1);
  return Object.assign(a, { payment_status: 'paid', status: 'complete', payment_intent: pi });
};
const row = (id) => one('select * from appointments where id=$1', [id]);
before(async () => {
  s = await start();
  setStripe(fake);
  [p1, p2, clinic] = await Promise.all(
    ['patient@example.com', 'patient2@example.com', 'clinic1@example.com'].map(s.as),
  );
  d = await doctor('meera@example.com');
});
after(() => s.stop());

test('a booking is confirmed only by a signed payment, and only once', async () => {
  const b = await book(p1, d.id, 2, 0, 'online');
  assert.match(b.data.checkout_url, /stripe/);
  assert.equal((await row(b.data.id)).status, 'pending_payment');
  assert.doesNotMatch(JSON.stringify(sessions), /Checkup|Meera/); // no health details to Stripe
  const o = paid(b.data.id, 'pi_1');
  assert.equal((await send('checkout.session.completed', o, 'evt_bad', 'whsec_wrong')).status, 400);
  assert.equal((await row(b.data.id)).status, 'pending_payment');
  const r = await Promise.all([
    send('checkout.session.completed', o, 'evt_a'),
    send('checkout.session.completed', o, 'evt_a'),
    p1('POST', `/api/appointments/${b.data.id}/sync`, {}),
  ]);
  assert.ok(r.every((x) => x.status === 200));
  const a = await row(b.data.id);
  assert.equal(a.status, 'confirmed');
  assert.equal(a.payment_status, 'paid');
  assert.equal(
    (
      await one(
        "select count(*)::int n from emails where subject like 'Appointment confirmed%' and body like $1",
        [`%${b.data.id}%`],
      )
    ).n,
    1,
  );
  assert.equal(refunds.length, 0);
});
test('wrong amount is refused', async () => {
  const b = await book(p1, d.id, 2, 0, 'online');
  assert.equal(
    (await send('checkout.session.completed', { ...paid(b.data.id, 'pi_w'), amount_total: 100 })).status,
    500,
  );
  assert.equal((await row(b.data.id)).status, 'pending_payment');
});
test('payment after the hold ends is refunded and never takes the slot back', async () => {
  const b = await book(p1, d.id, 3, 0, 'online');
  await q("update appointments set hold_expires_at=now()-interval '1 minute' where id=$1", [b.data.id]);
  const other = await book(p2, d.id, 3, 0);
  assert.equal(other.at, b.at);
  await send('checkout.session.completed', paid(b.data.id, 'pi_late'));
  const a = await row(b.data.id);
  assert.equal(a.status, 'expired');
  assert.equal(a.payment_status, 'refunded');
  assert.ok(refunds.some((r) => r[0] === 'pi_late'));
  assert.equal((await row(other.data.id)).status, 'confirmed');
});
test('paying twice from two tabs returns the second payment', async () => {
  const b = await book(p1, d.id, 4, 0, 'online'),
    o = paid(b.data.id, 'pi_first');
  await send('checkout.session.completed', o);
  await send('checkout.session.completed', { ...o, id: 'cs_two', payment_intent: 'pi_second' });
  assert.ok(refunds.some((r) => r[0] === 'pi_second'));
  assert.ok(!refunds.some((r) => r[0] === 'pi_first'));
  assert.equal((await row(b.data.id)).status, 'confirmed');
});
test('refund rules, and a failed refund is retried by the job', async () => {
  const b = await book(p2, d.id, 5, 0, 'online');
  await send('checkout.session.completed', paid(b.data.id, 'pi_r'));
  broken = true;
  assert.equal(
    (await p2('POST', `/api/appointments/${b.data.id}/status`, { status: 'cancelled' })).status,
    200,
  );
  assert.equal((await row(b.data.id)).payment_status, 'refund_pending');
  broken = false;
  await p2('GET', '/tasks/run', null, { authorization: 'Bearer cron-test' });
  assert.equal((await row(b.data.id)).payment_status, 'refunded');
  for (const [who, want] of [
    [p2, 'paid'],
    [clinic, 'refunded'],
  ]) {
    // inside 2 hours: patient gets none, clinic cancel always refunds
    const c = await book(p2, d.id, 6, 0, 'online');
    await send('checkout.session.completed', paid(c.data.id, `pi_${want}`));
    await q(
      "update appointments set starts_at=now()+interval '1 hour', ends_at=now()+interval '80 minutes' where id=$1",
      [c.data.id],
    );
    assert.equal(
      (await who('POST', `/api/appointments/${c.data.id}/status`, { status: 'cancelled' })).status,
      200,
    );
    assert.equal((await row(c.data.id)).payment_status, want);
  }
});
test('clinic plan follows the Stripe subscription', async () => {
  const plan = async () => (await one('select plan from clinics where id=$1', [d.clinic_id])).plan;
  await send('checkout.session.completed', {
    mode: 'subscription',
    customer: 'cus_1',
    subscription: 'sub_1',
    metadata: { clinic_id: d.clinic_id },
  });
  assert.equal(await plan(), 'pro');
  await send('customer.subscription.deleted', { id: 'sub_1', status: 'canceled' });
  assert.equal(await plan(), 'free');
});
