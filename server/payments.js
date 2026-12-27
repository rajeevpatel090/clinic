import Stripe from 'stripe';
import { config } from './config.js';
import { q, one, tx } from './db.js';
import { mail, when, fail, dayStart, istDay } from './lib.js';
let s;
export const setStripe = (fake) => {
  s = fake;
};
export const stripe = () =>
  (s ??= config.stripeKey ? new Stripe(config.stripeKey) : fail(503, 'Online payment is not set up yet.'));
export const payOn = () => !!(s || config.stripeKey);

export async function nextToken(db, doctorId, startsAt) {
  const from = dayStart(istDay(startsAt));
  const [r] = await db(
    'select coalesce(max(token_no),0)+1 n from appointments where doctor_id=$1 and starts_at>=$2 and starts_at<$3',
    [doctorId, from, new Date(+from + 864e5)],
  );
  return r.n;
}
export const details = (id) =>
  one(
    `select a.*, u.name patient_name, u.email patient_email, d.name doctor_name, c.name clinic_name, c.email clinic_email, c.address clinic_address
  from appointments a join users u on u.id=a.patient_id join doctors d on d.id=a.doctor_id join clinics c on c.id=a.clinic_id where a.id=$1`,
    [id],
  );

export async function startCheckout(a, user) {
  if (a.stripe_session_id) {
    const old = await stripe().checkout.sessions.retrieve(a.stripe_session_id);
    if (old.status === 'open') return old.url;
    if (old.payment_status === 'paid') {
      await settle(old);
      return `${config.appUrl}/app/appointments/${a.id}`;
    }
  }
  // Stripe needs at least 30 minutes, so the slot is held for 35 from here.
  const hold = new Date(Date.now() + 35 * 60e3);
  const [held] = await q(
    "update appointments set hold_expires_at=$2 where id=$1 and status='pending_payment' returning id",
    [a.id, hold],
  );
  if (!held) fail(409, 'This booking is no longer waiting for payment.');
  const cs = await stripe().checkout.sessions.create(
    {
      mode: 'payment',
      customer_email: user.email,
      client_reference_id: a.id,
      metadata: { appointment_id: a.id },
      payment_intent_data: { metadata: { appointment_id: a.id } },
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'inr',
            unit_amount: a.amount_paise,
            product_data: { name: 'Clinic appointment' },
          },
        },
      ], // no health details go to Stripe
      expires_at: Math.floor(hold.getTime() / 1000) - 60,
      success_url: `${config.appUrl}/app/appointments/${a.id}?paid=1`,
      cancel_url: `${config.appUrl}/app/appointments/${a.id}?paid=0`,
    },
    { idempotencyKey: `checkout-${a.id}-${+hold}` },
  );
  await q('update appointments set stripe_session_id=$2 where id=$1', [a.id, cs.id]);
  return cs.url;
}
export async function refund(id) {
  const a = await one("select * from appointments where id=$1 and payment_status='refund_pending'", [id]);
  if (!a) return;
  if (a.stripe_payment_intent) {
    try {
      await stripe().refunds.create(
        { payment_intent: a.stripe_payment_intent },
        { idempotencyKey: `refund-${a.id}` },
      );
    } catch (e) {
      if (e.code !== 'charge_already_refunded') {
        console.error('refund', id, e.message);
        return;
      }
    } // the hourly job retries
  }
  const [r] = await q(
    "update appointments set payment_status='refunded' where id=$1 and payment_status='refund_pending' returning id",
    [id],
  );
  if (r) {
    const d = await details(id);
    await mail(
      d.patient_email,
      'Refund started',
      `Hello ${d.patient_name},\n\nYour refund of ₹${d.amount_paise / 100} for ${d.clinic_name} has been started. Banks usually take 5 to 10 days.`,
    );
  }
}
// Safe to call any number of times for the same payment.
export async function settle(session) {
  const id = session.metadata?.appointment_id;
  if (!id || session.payment_status !== 'paid') return;
  const outcome = await tx(async (db) => {
    const [ref] = await db('select doctor_id from appointments where id=$1', [id]);
    if (!ref) return;
    await db('select id from doctors where id=$1 for update', [ref.doctor_id]);
    const [a] = await db('select * from appointments where id=$1 for update', [id]);
    if (
      session.amount_total != null &&
      (session.amount_total !== a.amount_paise || session.currency !== 'inr')
    )
      throw new Error(`Amount mismatch on ${id}`);
    const pi =
      typeof session.payment_intent === 'string'
        ? session.payment_intent
        : session.payment_intent?.id || null;
    if (a.payment_status !== 'unpaid')
      return pi && a.stripe_payment_intent !== pi ? { duplicate: pi } : undefined;
    if (a.status === 'pending_payment') {
      await db(
        "update appointments set status='confirmed', payment_status='paid', hold_expires_at=null, stripe_payment_intent=$2, token_no=$3 where id=$1",
        [id, pi, await nextToken(db, a.doctor_id, a.starts_at)],
      );
      return 'confirmed';
    }
    // Paid after the slot was released: give the money back.
    await db(
      "update appointments set payment_status='refund_pending', stripe_payment_intent=$2 where id=$1",
      [id, pi],
    );
    return 'refund';
  });
  if (outcome === 'confirmed') await confirmMail(id);
  if (outcome === 'refund') await refund(id);
  // Paid twice from two tabs: return the second payment. A failure throws, so Stripe sends the event again.
  if (outcome?.duplicate)
    await stripe().refunds.create(
      { payment_intent: outcome.duplicate },
      { idempotencyKey: `refund-dup-${outcome.duplicate}` },
    );
}
export async function confirmMail(id) {
  const d = await details(id);
  await mail(
    d.patient_email,
    `Appointment confirmed: ${when(d.starts_at)}`,
    `Hello ${d.patient_name},\n\nYour appointment is confirmed.\n\nDoctor: ${d.doctor_name}\nClinic: ${d.clinic_name}, ${d.clinic_address}\nTime: ${when(d.starts_at)}\nToken number: ${d.token_no}\nPayment: ${d.payment_status === 'paid' ? 'paid online' : `₹${d.amount_paise / 100} at the clinic`}`,
    `/app/appointments/${id}`,
  );
  await mail(
    d.clinic_email,
    `New booking: ${when(d.starts_at)}`,
    `${d.doctor_name} has a new booking for ${when(d.starts_at)}, token ${d.token_no}.`,
    '/app/queue',
  );
}
export async function handleEvent(ev) {
  if (await one('select id from stripe_events where id=$1', [ev.id])) return;
  const o = ev.data.object;
  if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(ev.type)) {
    if (o.mode === 'subscription')
      await q("update clinics set plan='pro', stripe_customer_id=$2, stripe_subscription_id=$3 where id=$1", [
        o.metadata.clinic_id,
        o.customer,
        o.subscription,
      ]);
    else await settle(o);
  } else if (ev.type === 'checkout.session.expired') {
    if (o.metadata?.appointment_id)
      await q("update appointments set status='expired' where id=$1 and status='pending_payment'", [
        o.metadata.appointment_id,
      ]);
  } else if (['customer.subscription.updated', 'customer.subscription.deleted'].includes(ev.type)) {
    const plan = ['active', 'trialing', 'past_due'].includes(o.status) ? 'pro' : 'free';
    await q('update clinics set plan=$2 where stripe_subscription_id=$1', [o.id, plan]);
  }
  await q('insert into stripe_events(id) values($1) on conflict do nothing', [ev.id]); // recorded last: a failure above is retried by Stripe
}
