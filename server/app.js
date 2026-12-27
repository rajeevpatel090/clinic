import express from 'express';
import path from 'node:path';
import crypto from 'node:crypto';
import { config, isProd, mailOn, aiOn } from './config.js';
import { q, one, tx, dbKind } from './db.js';
import * as L from './lib.js';
import * as ai from './ai.js';
import * as pay from './payments.js';
const { fail, str, uuid, int, list, mail, when } = L;

const LIVE = "('pending_payment','confirmed','checked_in','completed','no_show')";
const sweep = () =>
  q("update appointments set status='expired' where status='pending_payment' and hold_expires_at < now()");
const publicClinic = 'c.id,c.slug,c.name,c.city,c.address,c.phone,c.about,c.specialties,c.accessibility';
const DOC =
  'd.id,d.clinic_id,d.name,d.specialty,d.qualification,d.languages,d.fee_paise,d.slot_minutes,d.active';

// Simple per-IP limits. One process on Embarko, so memory is enough.
const hits = new Map();
const limit = (name, max, mins) => (req, _res, next) => {
  if (process.env.NODE_ENV === 'test' && !process.env.TEST_LIMITS) return next();
  const k = `${name}:${req.ip}`,
    now = Date.now();
  let h = hits.get(k);
  if (!h || h.until < now) {
    if (hits.size > 20000) hits.clear();
    hits.set(k, (h = { n: 0, until: now + mins * 60e3 }));
  }
  if (++h.n > max) return next(new L.HttpError(429, 'Too many tries. Wait a few minutes and try again.'));
  next();
};
const role =
  (...roles) =>
  (req, _res, next) =>
    next(
      !req.user
        ? new L.HttpError(401, 'Please sign in.')
        : roles.length && !roles.includes(req.user.role)
          ? new L.HttpError(403, 'You do not have access to this.')
          : undefined,
    );
const me = (u) =>
  u && {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    role: u.role,
    email_verified: u.email_verified,
    clinic: u.clinic_id
      ? {
          id: u.clinic_id,
          name: u.clinic_name,
          status: u.clinic_status,
          status_reason: u.status_reason,
          plan: u.plan,
        }
      : null,
  };
const loadUser = (where, v) =>
  one(
    `select u.*, c.name clinic_name, c.status clinic_status, c.status_reason, c.plan from users u left join clinics c on c.id=u.clinic_id where ${where}`,
    [v],
  );

async function signIn(res, userId) {
  const t = L.newToken();
  await q('insert into sessions(token_hash,user_id,expires_at) values($1,$2,$3)', [
    L.sha(t),
    userId,
    new Date(Date.now() + 7 * 864e5),
  ]);
  res.cookie('ss_session', t, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.appUrl.startsWith('https://'),
    maxAge: 7 * 864e5,
    path: '/',
  });
}
async function sendVerify(user) {
  await mail(
    user.email,
    'Confirm your email',
    `Hello ${user.name},\n\nOpen this link to confirm your email. It works for 48 hours.`,
    `/verify?token=${await L.issueToken('verify', { userId: user.id }, 48)}`,
  );
}
const sendInvite = async (d, clinic) =>
  mail(
    d.email,
    `${clinic} invited you to SehatSaathi`,
    `Hello ${d.name},\n\n${clinic} added you as a doctor. Open this link within 7 days to set your password.`,
    `/invite?token=${await L.issueToken('invite', { doctorId: d.id }, 168)}`,
  );

async function slotsFor(doctorId, day) {
  const d = await one('select * from doctors where id=$1', [doctorId]);
  const start = +L.dayStart(day),
    wd = new Date(`${day}T00:00:00Z`).getUTCDay();
  const hours = await q(
    'select start_min,end_min from availability where doctor_id=$1 and weekday=$2 order by start_min',
    [doctorId, wd],
  );
  const taken = await q(
    `select starts_at,ends_at from appointments where doctor_id=$1 and starts_at<$3 and ends_at>$2 and status in ${LIVE}`,
    [doctorId, new Date(start), new Date(start + 864e5)],
  );
  const out = new Set();
  for (const h of hours)
    for (let m = h.start_min; m + d.slot_minutes <= h.end_min; m += d.slot_minutes) {
      const a = start + m * 60e3,
        b = a + d.slot_minutes * 60e3;
      if (
        a > Date.now() + 10 * 60e3 &&
        !taken.some((t) => +new Date(t.starts_at) < b && +new Date(t.ends_at) > a)
      )
        out.add(a);
    }
  return [...out].sort((a, b) => a - b).map((x) => new Date(x).toISOString());
}

const LISTQ = `select a.id,a.clinic_id,a.doctor_id,a.patient_id,a.starts_at,a.ends_at,a.status,a.payment_method,a.payment_status,a.amount_paise,a.token_no,a.hold_expires_at,a.reason,a.access_needs,a.ai_consent,a.ai_summary,
    u.name patient_name,u.phone patient_phone,d.name doctor_name,d.specialty,c.name clinic_name,c.address clinic_address,c.slug clinic_slug,exists(select 1 from prescriptions p where p.appointment_id=a.id) has_rx
    from appointments a join users u on u.id=a.patient_id join doctors d on d.id=a.doctor_id join clinics c on c.id=a.clinic_id`;
export async function runJobs() {
  await sweep();
  for (const r of await q("select id from appointments where payment_status='refund_pending'"))
    await pay.refund(r.id);
  const due = await q(
    "update appointments set reminded_at=now() where status='confirmed' and reminded_at is null and starts_at between now() and now()+interval '24 hours' returning id",
  );
  for (const r of due) {
    const d = await pay.details(r.id);
    await mail(
      d.patient_email,
      `Reminder: ${when(d.starts_at)}`,
      `Hello ${d.patient_name},\n\nYou have an appointment with ${d.doctor_name} at ${d.clinic_name}, ${d.clinic_address}.\nTime: ${when(d.starts_at)}\nToken number: ${d.token_no}`,
      `/app/appointments/${r.id}`,
    );
  }
  await q('delete from sessions where expires_at<now()');
  await q("delete from tokens where expires_at<now()-interval '7 days'");
  return `Reminders: ${due.length}, emails sent: ${await L.flushEmails()}`;
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
      'Permissions-Policy': 'camera=(), geolocation=(), microphone=(self)',
    });
    if (isProd) res.set('Strict-Transport-Security', 'max-age=31536000');
    next();
  });
  app.get('/healthz', async (_req, res) => {
    await q('select 1');
    res.json({ ok: true, database: dbKind });
  });

  // Raw body: the signature covers the exact bytes.
  app.post('/api/stripe/webhook', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
    if (!config.stripeWebhook) fail(503, 'Webhook is not set up.');
    let ev;
    try {
      ev = pay.stripe().webhooks.constructEvent(req.body, req.get('stripe-signature'), config.stripeWebhook);
    } catch {
      fail(400, 'Bad signature.');
    }
    await pay.handleEvent(ev);
    res.json({ received: true });
  });

  app.use('/api', (req, _res, next) => {
    // Cookies are SameSite=Lax; this also refuses any write sent from another website.
    if (!['GET', 'HEAD'].includes(req.method)) {
      const o = req.get('origin');
      let ok = !o;
      try {
        ok ||= new URL(o).host === req.get('host') || o === config.appUrl;
      } catch {
        /* refused below */
      }
      if (!ok) return next(new L.HttpError(403, 'Request refused.'));
    }
    next();
  });
  app.use('/api', limit('api', 600, 5));
  app.use('/api/ai/read-prescription', express.json({ limit: '6mb' }));
  app.use('/api', express.json({ limit: '100kb' }), async (req, res, next) => {
    req.body ??= {};
    res.set('Cache-Control', 'no-store');
    const t = /(?:^|;\s*)ss_session=([\w-]+)/.exec(req.get('cookie') || '')?.[1];
    if (t) {
      req.sid = L.sha(t);
      req.user = await loadUser(
        'u.active and u.id=(select user_id from sessions where token_hash=$1 and expires_at>now())',
        req.sid,
      );
    }
    next();
  });

  app.get('/api/config', (_req, res) =>
    res.json({
      demo: config.demo,
      demoAdmin: config.demo && !isProd && dbKind === 'embedded',
      ai: aiOn(),
      payments: pay.payOn() ? 'stripe' : config.demo ? 'demo' : 'off',
      proPaise: config.proPaise,
      specialties: ai.SPECIALTIES,
    }),
  );

  // ---------- accounts
  app.get('/api/me', (req, res) => res.json({ user: me(req.user) || null }));
  app.post('/api/signup', limit('signup', 10, 60), async (req, res) => {
    const b = req.body,
      name = str(b.name, 'Name', 100),
      em = L.email(b.email),
      phone = str(b.phone, 'Phone', 20, false),
      pw = await L.hashPassword(L.password(b.password));
    if (b.consent !== true) fail(400, 'Please agree to how your health details are used.');
    const [u] = await q(
      "insert into users(name,email,phone,role,password_hash,consent_at) values($1,$2,$3,'patient',$4,now()) on conflict(email) do nothing returning *",
      [name, em, phone, pw],
    );
    if (!u) fail(409, 'This email already has an account. Sign in instead.');
    await sendVerify(u);
    await signIn(res, u.id);
    res.status(201).json({ user: me(u) });
  });
  app.post('/api/login', limit('login', 15, 15), async (req, res) => {
    const u = await loadUser('u.email=$1', L.email(req.body.email));
    if (!(await L.checkPassword(str(req.body.password, 'Password'), u?.password_hash)) || !u.active)
      fail(401, 'Email or password is wrong.');
    await signIn(res, u.id);
    res.json({ user: me(u) });
  });
  app.post('/api/logout', async (req, res) => {
    if (req.sid) await q('delete from sessions where token_hash=$1', [req.sid]);
    res.clearCookie('ss_session', { path: '/' });
    res.json({ ok: true });
  });
  app.post('/api/verify/resend', role(), limit('resend', 5, 60), async (req, res) => {
    if (!req.user.email_verified) await sendVerify(req.user);
    res.json({ ok: true });
  });
  const useToken = async (db, kind, raw) => {
    const [t] = await db(
      'update tokens set used_at=now() where token_hash=$1 and kind=$2 and used_at is null and expires_at>now() returning *',
      [L.sha(str(raw, 'Link')), kind],
    );
    return t || fail(400, 'This link has expired or was already used. Ask for a new one.');
  };
  app.post('/api/verify', async (req, res) => {
    await tx(async (db) => {
      const t = await useToken(db, 'verify', req.body.token);
      await db('update users set email_verified=true where id=$1', [t.user_id]);
    });
    res.json({ ok: true });
  });
  app.post('/api/forgot', limit('forgot', 5, 60), async (req, res) => {
    const u = await one('select * from users where email=$1 and active', [L.email(req.body.email)]);
    if (u)
      await mail(
        u.email,
        'Reset your password',
        `Hello ${u.name},\n\nOpen this link within 1 hour to set a new password. If you did not ask for this, ignore this email.`,
        `/reset?token=${await L.issueToken('reset', { userId: u.id }, 1)}`,
      );
    res.json({ ok: true });
  });
  app.post('/api/reset', limit('reset', 10, 60), async (req, res) => {
    const pw = await L.hashPassword(L.password(req.body.password));
    await tx(async (db) => {
      const t = await useToken(db, 'reset', req.body.token);
      await db('update users set password_hash=$2, email_verified=true where id=$1', [t.user_id, pw]);
      await db('delete from sessions where user_id=$1', [t.user_id]);
    });
    res.json({ ok: true });
  });
  app.post('/api/invite', limit('invite', 10, 60), async (req, res) => {
    const pw = await L.hashPassword(L.password(req.body.password));
    const u = await tx(async (db) => {
      const t = await useToken(db, 'invite', req.body.token),
        [d] = await db('select * from doctors where id=$1 for update', [t.doctor_id]);
      if (d.user_id) fail(409, 'This invite was already used. Sign in instead.');
      const [n] = await db(
        "insert into users(name,email,role,clinic_id,password_hash,email_verified,consent_at) values($1,$2,'doctor',$3,$4,true,now()) on conflict(email) do nothing returning *",
        [d.name, d.email, d.clinic_id, pw],
      );
      if (!n) fail(409, 'This email already has an account.');
      await db('update doctors set user_id=$2 where id=$1', [d.id, n.id]);
      return n;
    });
    await signIn(res, u.id);
    res.json({ user: me(await loadUser('u.id=$1', u.id)) });
  });

  // ---------- public directory
  app.get('/api/clinics', async (req, res) => {
    const s = `%${str(req.query.q, 'Search', 80, false).replace(/[%_\\]/g, '\\$&')}%`,
      sp = str(req.query.specialty, 'Specialty', 60, false),
      ac = str(req.query.access, 'Access', 60, false);
    res.json(
      await q(
        `select ${publicClinic}, (select count(*)::int from doctors d where d.clinic_id=c.id and d.active) doctors, (select min(fee_paise) from doctors d where d.clinic_id=c.id and d.active) from_paise
      from clinics c where c.status='approved' and (c.name ilike $1 or c.city ilike $1 or exists(select 1 from doctors d where d.clinic_id=c.id and d.active and (d.name ilike $1 or d.specialty ilike $1)))
      and ($2='' or exists(select 1 from doctors d where d.clinic_id=c.id and d.active and d.specialty=$2)) and ($3='' or $3=any(c.accessibility)) order by c.name limit 100`,
        [s, sp, ac],
      ),
    );
  });
  app.get('/api/clinics/:slug', async (req, res) => {
    const c =
      (await one(`select ${publicClinic} from clinics c where slug=$1 and status='approved'`, [
        req.params.slug,
      ])) || fail(404, 'Clinic not found.');
    res.json({
      ...c,
      doctors: await q(`select ${DOC} from doctors d where clinic_id=$1 and active order by name`, [c.id]),
    });
  });
  app.get('/api/doctors/:id/slots', async (req, res) => {
    const day = L.validDay(req.query.date);
    if (day < L.istDay() || day > L.istDay(Date.now() + 60 * 864e5))
      fail(400, 'Choose a date in the next 60 days.');
    (await one(
      "select d.id from doctors d join clinics c on c.id=d.clinic_id where d.id=$1 and d.active and c.status='approved'",
      [uuid(req.params.id)],
    )) || fail(404, 'Doctor not found.');
    await sweep();
    res.json(await slotsFor(req.params.id, day));
  });
  app.post('/api/clinics/apply', limit('apply', 5, 60), async (req, res) => {
    const b = req.body,
      owner = str(b.owner, 'Your name', 100),
      em = L.email(b.email),
      pw = await L.hashPassword(L.password(b.password)),
      name = str(b.name, 'Clinic name', 120);
    const v = [
      `${
        name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 50) || 'clinic'
      }-${crypto.randomBytes(3).toString('hex')}`,
      name,
      str(b.city, 'City', 60),
      str(b.address, 'Address', 300),
      str(b.phone, 'Phone', 20),
      em,
      str(b.about, 'About', 1000, false),
      str(b.registration_no, 'Registration number', 60),
      list(b.specialties, 'Specialties'),
      list(b.accessibility, 'Accessibility'),
    ];
    if (b.consent !== true) fail(400, 'Please confirm the details are correct.');
    const u = await tx(async (db) => {
      const [c] = await db(
        'insert into clinics(slug,name,city,address,phone,email,about,registration_no,specialties,accessibility) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id',
        v,
      );
      const [n] = await db(
        "insert into users(name,email,phone,role,clinic_id,password_hash,consent_at) values($1,$2,$3,'clinic_admin',$4,$5,now()) on conflict(email) do nothing returning *",
        [owner, em, v[4], c.id, pw],
      );
      return n || fail(409, 'This email already has an account. Use another email for the clinic.');
    });
    await sendVerify(u);
    await mail(
      em,
      'We received your clinic request',
      `Hello ${owner},\n\n${name} is now waiting for review. You can sign in and add doctors meanwhile. We will email you when it is approved.`,
      '/app',
    );
    for (const a of await q("select email from users where role='super_admin' and active"))
      await mail(
        a.email,
        `Clinic to review: ${name}`,
        `${name}, ${v[2]} asked to join. Registration number: ${v[7]}.`,
        '/app/clinics',
      );
    await signIn(res, u.id);
    res.status(201).json({ user: me(await loadUser('u.id=$1', u.id)) });
  });
  app.post('/api/requests', limit('requests', 5, 60), async (req, res) => {
    const b = req.body,
      name = str(b.name, 'Name', 100),
      em = L.email(b.email),
      subject = str(b.subject, 'Subject', 150),
      message = str(b.message, 'Message', 3000);
    let c = null;
    if (b.clinic_id)
      c =
        (await one("select id,email from clinics where id=$1 and status='approved'", [uuid(b.clinic_id)])) ||
        fail(404, 'Clinic not found.');
    await q('insert into requests(name,email,clinic_id,subject,message) values($1,$2,$3,$4,$5)', [
      name,
      em,
      c?.id || null,
      subject,
      message,
    ]);
    await mail(
      em,
      'We received your request',
      `Hello ${name},\n\nWe received your request "${subject}". The reply will come to this email.`,
    );
    for (const a of c ? [c] : await q("select email from users where role='super_admin' and active"))
      await mail(a.email, `New request: ${subject}`, `${name} (${em}) wrote:\n\n${message}`, '/app/requests');
    res.status(201).json({ ok: true });
  });
  app.post('/api/ai/assist', limit('assist', 20, 10), async (req, res) => {
    const r = await ai.assist(str(req.body.text, 'Message', 1000), req.body.lang === 'hi' ? 'hi' : 'en');
    const doctors = r.emergency
      ? []
      : await q(
          `select ${DOC}, c.name clinic_name, c.slug, c.city from doctors d join clinics c on c.id=d.clinic_id where d.active and c.status='approved' and d.specialty=$1 order by (c.city ilike $2) desc, d.fee_paise limit 4`,
          [r.specialty, r.city || '-'],
        );
    res.json({ ...r, doctors });
  });

  app.post('/api/ai/chat', limit('chat', 40, 10), async (req, res) => {
    const m = req.body.messages;
    if (!Array.isArray(m) || !m.length) fail(400, 'Message is required.');
    const turns = m
      .slice(-10)
      .map((x) => ({
        role: x?.role === 'assistant' ? 'assistant' : 'user',
        content: str(x?.content, 'Message', 1000),
      }));
    while (turns[0].role === 'assistant' && turns.length > 1) turns.shift();
    if (turns.at(-1).role !== 'user') fail(400, 'Message is required.');
    const r = await ai.chat(turns, req.body.lang === 'hi' ? 'hi' : 'en'),
      out = {
        reply: r.reply,
        emergency: r.emergency,
        action: r.emergency ? 'none' : r.action,
        source: r.source,
      };
    if (out.action === 'find_doctor')
      out.doctors = await q(
        `select ${DOC}, c.name clinic_name, c.slug, c.city from doctors d join clinics c on c.id=d.clinic_id where d.active and c.status='approved' and ($1='none' or d.specialty=$1) order by (c.city ilike $2) desc, d.fee_paise limit 3`,
        [r.specialty, r.city || '-'],
      );
    // Bookings are added here and never sent to the AI.
    if (out.action === 'my_visits' && req.user?.role === 'patient')
      out.visits = await q(
        `${LISTQ} where a.patient_id=$1 and a.status in ('pending_payment','confirmed','checked_in') order by a.starts_at limit 3`,
        [req.user.id],
      );
    res.json(out);
  });

  // ---------- appointments
  app.post('/api/appointments', role('patient'), limit('book', 20, 60), async (req, res) => {
    const b = req.body,
      id = uuid(b.doctor_id),
      at = new Date(b.starts_at),
      method = b.payment_method === 'at_clinic' ? 'at_clinic' : 'online';
    const reason = str(b.reason, 'Reason for visit', 1000),
      needs = str(b.access_needs, 'Access needs', 500, false);
    if (isNaN(at)) fail(400, 'Choose a time.');
    if (mailOn() && !req.user.email_verified) fail(403, 'Confirm your email first. We sent you a link.');
    if (method === 'online' && !pay.payOn() && !config.demo)
      fail(400, 'Online payment is not available. Choose pay at clinic.');
    await sweep();
    const a = await tx(async (db) => {
      // Locking the doctor row makes bookings for one doctor happen one at a time.
      const [d] = await db(
        "select d.* from doctors d join clinics c on c.id=d.clinic_id where d.id=$1 and d.active and c.status='approved' for update of d",
        [id],
      );
      if (!d) fail(404, 'Doctor not found.');
      const day = L.istDay(at);
      if (day > L.istDay(Date.now() + 60 * 864e5) || !(at > Date.now()))
        fail(400, 'Choose a date in the next 60 days.');
      const m = (at - L.dayStart(day)) / 60e3,
        end = new Date(+at + d.slot_minutes * 60e3);
      const hours = await db('select * from availability where doctor_id=$1 and weekday=$2', [
        id,
        new Date(`${day}T00:00:00Z`).getUTCDay(),
      ]);
      if (
        !hours.some(
          (h) =>
            m >= h.start_min && m + d.slot_minutes <= h.end_min && (m - h.start_min) % d.slot_minutes === 0,
        )
      )
        fail(400, 'The doctor is not available at this time.');
      if (
        (
          await db(
            `select 1 from appointments where doctor_id=$1 and starts_at<$3 and ends_at>$2 and status in ${LIVE}`,
            [id, at, end],
          )
        ).length
      )
        fail(409, 'Someone just booked this time. Choose another one.');
      const [n] = await db(
        "select count(*)::int n from appointments where patient_id=$1 and status in ('pending_payment','confirmed') and starts_at>now()",
        [req.user.id],
      );
      if (n.n >= 5) fail(400, 'You already have 5 upcoming bookings.');
      const online = method === 'online';
      const [row] = await db(
        'insert into appointments(clinic_id,doctor_id,patient_id,starts_at,ends_at,status,payment_method,amount_paise,hold_expires_at,token_no,reason,access_needs,ai_consent) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning *',
        [
          d.clinic_id,
          id,
          req.user.id,
          at,
          end,
          online ? 'pending_payment' : 'confirmed',
          method,
          d.fee_paise,
          online ? new Date(Date.now() + 35 * 60e3) : null,
          online ? null : await pay.nextToken(db, id, at),
          reason,
          needs,
          b.ai_consent === true,
        ],
      );
      return row;
    });
    let url = null;
    if (method === 'at_clinic') await pay.confirmMail(a.id);
    else if (pay.payOn())
      try {
        url = await pay.startCheckout(a, req.user);
      } catch (e) {
        console.error('checkout', e.message);
      } // the booking page offers Pay again
    res.status(201).json({ id: a.id, checkout_url: url });
  });
  const scope = (u) =>
    ({ patient: 'a.patient_id=$1', clinic_admin: 'a.clinic_id=$1', doctor: 'd.user_id=$1' })[u.role] ||
    fail(403, 'You do not have access to this.');
  const key = (u) => (u.role === 'clinic_admin' ? u.clinic_id : u.id);
  const getAppt = async (req) =>
    (await one(`${LISTQ} where ${scope(req.user)} and a.id=$2`, [key(req.user), uuid(req.params.id)])) ||
    fail(404, 'Appointment not found.');
  app.get('/api/appointments', role(), async (req, res) => {
    await sweep();
    if (req.query.date) {
      const s = L.dayStart(L.validDay(req.query.date));
      return res.json(
        await q(
          `${LISTQ} where ${scope(req.user)} and a.starts_at>=$2 and a.starts_at<$3 and a.status not in ('expired') order by a.starts_at`,
          [key(req.user), s, new Date(+s + 864e5)],
        ),
      );
    }
    res.json(
      await q(
        `${LISTQ} where ${scope(req.user)} and a.status<>'expired' order by a.starts_at desc limit 200`,
        [key(req.user)],
      ),
    );
  });
  app.get('/api/appointments/:id', role(), async (req, res) => {
    await sweep();
    const a = await getAppt(req);
    const day = L.dayStart(L.istDay(a.starts_at));
    const ahead = ['confirmed', 'checked_in'].includes(a.status)
      ? (
          await one(
            "select count(*)::int n from appointments where doctor_id=$1 and starts_at>=$2 and starts_at<$3 and status in ('confirmed','checked_in')",
            [a.doctor_id, day, a.starts_at],
          )
        ).n
      : null;
    res.json({
      ...a,
      ahead,
      prescription:
        (await one(
          'select diagnosis,medicines,advice,follow_up,explain_en,explain_hi,published_at from prescriptions where appointment_id=$1',
          [a.id],
        )) || null,
    });
  });
  app.post('/api/appointments/:id/pay', role('patient'), async (req, res) => {
    await sweep();
    const a = await getAppt(req);
    if (a.status !== 'pending_payment') fail(409, 'This booking is not waiting for payment.');
    if (pay.payOn())
      return res.json({
        checkout_url: await pay.startCheckout(
          await one('select * from appointments where id=$1', [a.id]),
          req.user,
        ),
      });
    if (!config.demo) fail(503, 'Online payment is not set up yet.');
    await pay.settle({ metadata: { appointment_id: a.id }, payment_status: 'paid' });
    res.json({ demo: true });
  });
  // Covers the case where the patient is back before Stripe's webhook arrives.
  app.post('/api/appointments/:id/sync', role('patient'), async (req, res) => {
    const a = await getAppt(req),
      r = await one('select stripe_session_id from appointments where id=$1', [a.id]);
    if (r.stripe_session_id && pay.payOn())
      await pay.settle(await pay.stripe().checkout.sessions.retrieve(r.stripe_session_id));
    res.json({ ok: true });
  });
  app.post('/api/appointments/:id/status', role(), async (req, res) => {
    const a = await getAppt(req),
      to = str(req.body.status, 'Status', 20),
      staff = req.user.role !== 'patient';
    const from =
      {
        cancelled: ['pending_payment', 'confirmed'],
        checked_in: ['confirmed'],
        completed: ['checked_in'],
        no_show: ['confirmed'],
      }[to] || fail(400, 'Unknown status.');
    if (!staff && to !== 'cancelled') fail(403, 'You do not have access to this.');
    if (to === 'no_show' && new Date(a.starts_at) > new Date())
      fail(400, 'The appointment time has not come yet.');
    if (!staff && new Date(a.starts_at) < new Date())
      fail(400, 'This appointment has already started. Call the clinic.');
    // Full refund if the clinic cancels, or if the patient cancels at least 2 hours before.
    const back = to === 'cancelled' && (staff || new Date(a.starts_at) - Date.now() >= 2 * 3600e3);
    const [r] = await q(
      "update appointments set status=$2, payment_status=case when $3 and payment_status='paid' then 'refund_pending' else payment_status end where id=$1 and status=any($4) returning payment_status,payment_method",
      [a.id, to, back, from],
    );
    if (!r) fail(409, 'This appointment has already changed. Refresh the page.');
    if (to === 'cancelled') {
      const d = await pay.details(a.id);
      await mail(
        d.patient_email,
        'Appointment cancelled',
        `Hello ${d.patient_name},\n\nYour appointment with ${d.doctor_name} at ${when(d.starts_at)} was cancelled${staff ? ' by the clinic' : ''}.${r.payment_status === 'refund_pending' ? '\nYour full payment is being refunded.' : r.payment_status === 'paid' ? '\nIt was cancelled less than 2 hours before, so the fee is not refunded.' : ''}`,
      );
      if (!staff)
        await mail(
          d.clinic_email,
          `Cancelled: ${when(d.starts_at)}`,
          `A patient cancelled the ${when(d.starts_at)} booking with ${d.doctor_name}.`,
          '/app/queue',
        );
      if (r.payment_status === 'refund_pending') {
        // An at-clinic payment was cash: the clinic returns it, Stripe is not involved.
        if (r.payment_method === 'online') await pay.refund(a.id);
        else await q("update appointments set payment_status='refunded' where id=$1", [a.id]);
      }
    }
    await L.audit(req.user, `appointment.${to}`, a.id, a.clinic_id);
    res.json({ ok: true });
  });
  app.post('/api/appointments/:id/cash', role('clinic_admin'), async (req, res) => {
    const a = await getAppt(req);
    const [r] = await q(
      "update appointments set payment_status='paid' where id=$1 and payment_method='at_clinic' and payment_status='unpaid' and status in ('confirmed','checked_in','completed') returning id",
      [a.id],
    );
    if (!r) fail(409, 'This payment cannot be recorded.');
    await L.audit(req.user, 'payment.cash', a.id);
    res.json({ ok: true });
  });
  app.get('/api/appointments/:id/ics', role(), async (req, res) => {
    const a = await getAppt(req),
      t = (d) => new Date(d).toISOString().replace(/[-:]|\.\d+/g, ''),
      x = (s) => s.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, ' ');
    res
      .type('text/calendar')
      .attachment('appointment.ics')
      .send(
        [
          'BEGIN:VCALENDAR',
          'VERSION:2.0',
          'PRODID:-//SehatSaathi//EN',
          'BEGIN:VEVENT',
          `UID:${a.id}@sehatsaathi`,
          `DTSTAMP:${t(new Date())}`,
          `DTSTART:${t(a.starts_at)}`,
          `DTEND:${t(a.ends_at)}`,
          `SUMMARY:${x(`Appointment with ${a.doctor_name}`)}`,
          `LOCATION:${x(`${a.clinic_name}, ${a.clinic_address}`)}`,
          'BEGIN:VALARM',
          'TRIGGER:-PT2H',
          'ACTION:DISPLAY',
          'DESCRIPTION:Appointment',
          'END:VALARM',
          'END:VEVENT',
          'END:VCALENDAR',
          '',
        ].join('\r\n'),
      );
  });
  app.post('/api/appointments/:id/summary', role('doctor'), limit('ai', 60, 60), async (req, res) => {
    const a = await getAppt(req);
    if (!a.ai_consent) fail(403, 'The patient did not agree to an AI summary.');
    const s = a.ai_summary || (await ai.summarise(a.reason, a.access_needs));
    await q('update appointments set ai_summary=$2 where id=$1', [a.id, s]);
    res.json({ summary: s });
  });

  // ---------- prescriptions (doctor only; nothing reaches the patient until the doctor publishes)
  const rx = (b) => {
    if (!Array.isArray(b.medicines) || b.medicines.length > 30) fail(400, 'Medicines are not valid.');
    return {
      diagnosis: str(b.diagnosis, 'Diagnosis', 500),
      advice: str(b.advice, 'Advice', 1500, false),
      follow_up: b.follow_up ? L.validDay(b.follow_up) : null,
      medicines: b.medicines.map((m) => ({
        name: str(m?.name, 'Medicine name', 120),
        dose: str(m.dose, 'Dose', 80),
        frequency: str(m.frequency, 'How often', 120),
        duration: str(m.duration, 'Duration', 80, false),
      })),
    };
  };
  app.post('/api/ai/explain', role('doctor'), limit('ai', 60, 60), async (req, res) =>
    res.json(await ai.explain(rx(req.body))),
  );
  app.post('/api/ai/read-prescription', role('doctor'), limit('ai', 60, 60), async (req, res) => {
    const m =
      /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(req.body.image || '') ||
      fail(400, 'Use a PNG, JPG or WebP photo under 4 MB.');
    res.json(await ai.readPrescription(m[2], m[1])); // the photo is not stored
  });
  app.post('/api/appointments/:id/prescription', role('doctor'), async (req, res) => {
    const a = await getAppt(req),
      p = rx(req.body),
      en = str(req.body.explain_en, 'English explanation', 6000),
      hi = str(req.body.explain_hi, 'Hindi explanation', 6000);
    if (req.body.checked !== true) fail(400, 'Confirm that you checked the prescription.');
    if (JSON.stringify(p.medicines).includes('UNCLEAR')) fail(400, 'Fix every field marked UNCLEAR first.');
    if (!['checked_in', 'completed'].includes(a.status)) fail(409, 'Check the patient in first.');
    await q(
      `insert into prescriptions(appointment_id,diagnosis,medicines,advice,follow_up,explain_en,explain_hi) values($1,$2,$3::jsonb,$4,$5,$6,$7)
      on conflict(appointment_id) do update set diagnosis=$2,medicines=$3::jsonb,advice=$4,follow_up=$5,explain_en=$6,explain_hi=$7,published_at=now()`,
      [a.id, p.diagnosis, JSON.stringify(p.medicines), p.advice, p.follow_up, en, hi],
    );
    await q("update appointments set status='completed' where id=$1", [a.id]);
    const d = await pay.details(a.id);
    await mail(
      d.patient_email,
      'Your prescription is ready',
      `Hello ${d.patient_name},\n\n${d.doctor_name} added your prescription. Sign in to read it or listen to it in Hindi or English.`,
      `/app/appointments/${a.id}`,
    );
    await L.audit(req.user, 'prescription.published', a.id, a.clinic_id);
    res.json({ ok: true });
  });

  // ---------- clinic
  const mine = async (req) =>
    (await one(
      req.user.role === 'doctor'
        ? 'select * from doctors where id=$1 and user_id=$2'
        : 'select * from doctors where id=$1 and clinic_id=$2',
      [uuid(req.params.id), req.user.role === 'doctor' ? req.user.id : req.user.clinic_id],
    )) || fail(404, 'Doctor not found.');
  const docInput = (b) => {
    if (!ai.SPECIALTIES.includes(b.specialty)) fail(400, 'Choose a specialty.');
    return [
      str(b.name, 'Doctor name', 100),
      b.specialty,
      str(b.qualification, 'Qualification', 120, false),
      list(b.languages, 'Languages'),
      int(b.fee_paise, 'Fee in paise', 5000, 10000000),
      int(b.slot_minutes, 'Slot length', 5, 120),
    ];
  };
  app.get('/api/clinic/stats', role('clinic_admin', 'doctor'), async (req, res) => {
    const s = L.dayStart(L.istDay()),
      doc = req.user.role === 'doctor',
      w = doc ? 'doctor_id=(select id from doctors where user_id=$1)' : 'clinic_id=$1';
    res.json(
      await one(
        `select count(*) filter(where starts_at>=$2 and starts_at<$3 and status in ('confirmed','checked_in','completed','no_show'))::int today, count(*) filter(where starts_at>=$2 and starts_at<$3 and status='checked_in')::int waiting,
      count(*) filter(where starts_at>=$3 and status='confirmed')::int upcoming, coalesce(sum(amount_paise) filter(where payment_status='paid' and starts_at>=$4),0)::int month_paise from appointments where ${w}`,
        [key(req.user), s, new Date(+s + 864e5), L.dayStart(L.istDay().slice(0, 8) + '01')],
      ),
    );
  });
  app.get('/api/clinic', role('clinic_admin'), async (req, res) =>
    res.json(
      await one(
        'select id,slug,name,city,address,phone,email,about,registration_no,specialties,accessibility,status,status_reason,plan,(stripe_customer_id is not null) has_billing from clinics where id=$1',
        [req.user.clinic_id],
      ),
    ),
  );
  app.put('/api/clinic', role('clinic_admin'), async (req, res) => {
    const b = req.body;
    await q('update clinics set address=$2,phone=$3,about=$4,accessibility=$5 where id=$1', [
      req.user.clinic_id,
      str(b.address, 'Address', 300),
      str(b.phone, 'Phone', 20),
      str(b.about, 'About', 1000, false),
      list(b.accessibility, 'Accessibility'),
    ]);
    // A rejected clinic can correct its details and ask again.
    if (b.resubmit === true) {
      const [r] = await q(
        "update clinics set status='pending', status_reason=null, registration_no=$2 where id=$1 and status='rejected' returning name",
        [req.user.clinic_id, str(b.registration_no, 'Registration number', 60)],
      );
      if (r)
        for (const a of await q("select email from users where role='super_admin' and active"))
          await mail(
            a.email,
            `Clinic to review again: ${r.name}`,
            `${r.name} corrected its details.`,
            '/app/clinics',
          );
    }
    res.json({ ok: true });
  });
  app.get('/api/clinic/doctors', role('clinic_admin', 'doctor'), async (req, res) => {
    const doc = req.user.role === 'doctor';
    const rows = await q(
      `select ${DOC},d.email,(d.user_id is not null) joined from doctors d where ${doc ? 'd.user_id' : 'd.clinic_id'}=$1 order by d.name`,
      [key(req.user)],
    );
    for (const d of rows)
      d.availability = await q(
        'select weekday,start_min,end_min from availability where doctor_id=$1 order by weekday,start_min',
        [d.id],
      );
    res.json(rows);
  });
  app.post('/api/clinic/doctors', role('clinic_admin'), async (req, res) => {
    const v = docInput(req.body),
      em = L.email(req.body.email);
    if (await one('select 1 from users where email=$1', [em]))
      fail(409, 'This email already has an account.');
    const d = await tx(async (db) => {
      const [c] = await db('select plan from clinics where id=$1 for update', [req.user.clinic_id]);
      const [n] = await db('select count(*)::int n from doctors where clinic_id=$1 and active', [
        req.user.clinic_id,
      ]);
      if (c.plan === 'free' && n.n >= 2)
        fail(402, 'The free plan has 2 doctors. Upgrade to Pro to add more.');
      const [r] = await db(
        'insert into doctors(clinic_id,name,specialty,qualification,languages,fee_paise,slot_minutes,email) values($1,$2,$3,$4,$5,$6,$7,$8) on conflict(email) do nothing returning *',
        [req.user.clinic_id, ...v, em],
      );
      if (!r) fail(409, 'A doctor with this email already exists.');
      await db(
        'insert into availability(doctor_id,weekday,start_min,end_min) select $1,w,600,1020 from generate_series(1,6) w',
        [r.id],
      );
      return r;
    });
    await sendInvite(d, req.user.clinic_name);
    await L.audit(req.user, 'doctor.added', d.name);
    res.status(201).json({ id: d.id });
  });
  app.post(
    '/api/clinic/doctors/:id/invite',
    role('clinic_admin'),
    limit('reinvite', 20, 60),
    async (req, res) => {
      const d = await mine(req);
      if (d.user_id) fail(409, 'This doctor has already joined.');
      await sendInvite(d, req.user.clinic_name);
      res.json({ ok: true });
    },
  );
  app.put('/api/clinic/doctors/:id', role('clinic_admin'), async (req, res) => {
    const d = await mine(req),
      v = docInput(req.body),
      active = req.body.active !== false;
    await tx(async (db) => {
      const [c] = await db('select plan from clinics where id=$1 for update', [req.user.clinic_id]);
      if (
        active &&
        !d.active &&
        c.plan === 'free' &&
        (await db('select 1 from doctors where clinic_id=$1 and active', [req.user.clinic_id])).length >= 2
      )
        fail(402, 'The free plan has 2 doctors. Upgrade to Pro to add more.');
      await db(
        'update doctors set name=$2,specialty=$3,qualification=$4,languages=$5,fee_paise=$6,slot_minutes=$7,active=$8 where id=$1',
        [d.id, ...v, active],
      );
    });
    res.json({ ok: true });
  });
  app.put('/api/clinic/doctors/:id/availability', role('clinic_admin', 'doctor'), async (req, res) => {
    const d = await mine(req);
    if (!Array.isArray(req.body.hours) || req.body.hours.length > 28) fail(400, 'Hours are not valid.');
    const h = req.body.hours.map((x) => ({
      w: int(x?.weekday, 'Day', 0, 6),
      s: int(x.start_min, 'Start time', 0, 1439),
      e: int(x.end_min, 'End time', 1, 1440),
    }));
    if (h.some((x, i) => x.e <= x.s || h.some((y, j) => i !== j && x.w === y.w && x.s < y.e && y.s < x.e)))
      fail(400, 'End time must be after start time, and hours must not overlap.');
    await tx(async (db) => {
      await db('delete from availability where doctor_id=$1', [d.id]);
      for (const x of h)
        await db('insert into availability(doctor_id,weekday,start_min,end_min) values($1,$2,$3,$4)', [
          d.id,
          x.w,
          x.s,
          x.e,
        ]);
    });
    res.json({ ok: true });
  });
  app.post('/api/clinic/upgrade', role('clinic_admin'), async (req, res) => {
    const c = await one('select * from clinics where id=$1', [req.user.clinic_id]);
    if (c.plan === 'pro') fail(409, 'You are already on Pro.');
    if (!pay.payOn()) {
      if (!config.demo) fail(503, 'Online payment is not set up yet.');
      await q("update clinics set plan='pro' where id=$1", [c.id]);
      return res.json({ demo: true });
    }
    const s = await pay
      .stripe()
      .checkout.sessions.create({
        mode: 'subscription',
        ...(c.stripe_customer_id ? { customer: c.stripe_customer_id } : { customer_email: req.user.email }),
        metadata: { clinic_id: c.id },
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: 'inr',
              unit_amount: config.proPaise,
              recurring: { interval: 'month' },
              product_data: { name: 'SehatSaathi Pro' },
            },
          },
        ],
        success_url: `${config.appUrl}/app/plan?done=1`,
        cancel_url: `${config.appUrl}/app/plan`,
      });
    res.json({ checkout_url: s.url });
  });
  app.post('/api/clinic/billing', role('clinic_admin'), async (req, res) => {
    const c = await one('select stripe_customer_id from clinics where id=$1', [req.user.clinic_id]);
    if (!c.stripe_customer_id) fail(400, 'There is no Stripe billing for this clinic yet.');
    res.json({
      checkout_url: (
        await pay
          .stripe()
          .billingPortal.sessions.create({
            customer: c.stripe_customer_id,
            return_url: `${config.appUrl}/app/plan`,
          })
      ).url,
    });
  });

  // ---------- requests inbox (clinic sees its own; platform admin sees general ones)
  const inbox = (u) =>
    u.role === 'super_admin'
      ? ['clinic_id is null and $1::uuid is null', null]
      : ['clinic_id=$1', u.clinic_id];
  app.get('/api/requests', role('super_admin', 'clinic_admin'), async (req, res) => {
    const [w, v] = inbox(req.user);
    res.json(
      await q(`select * from requests where ${w} order by (status='open') desc, created_at desc limit 200`, [
        v,
      ]),
    );
  });
  app.post('/api/requests/:id/reply', role('super_admin', 'clinic_admin'), async (req, res) => {
    const [w, v] = inbox(req.user),
      text = str(req.body.reply, 'Reply', 3000);
    const [r] = await q(
      `update requests set status='answered', reply=$3 where ${w} and id=$2 and status='open' returning *`,
      [v, uuid(req.params.id), text],
    );
    if (!r) fail(409, 'This request was already answered.');
    await mail(r.email, `Re: ${r.subject}`, `Hello ${r.name},\n\n${text}`);
    res.json({ ok: true });
  });

  // ---------- platform admin. No route here returns patient health details.
  const admin = role('super_admin');
  app.get('/api/admin/stats', admin, async (_req, res) =>
    res.json(
      await one(`select (select count(*)::int from clinics where status='approved') clinics,(select count(*)::int from clinics where status='pending') pending,(select count(*)::int from users where role='patient') patients,
    (select count(*)::int from doctors where active) doctors,(select count(*)::int from appointments where status in ('confirmed','checked_in','completed')) bookings,(select coalesce(sum(amount_paise),0)::bigint::int from appointments where payment_status='paid') paid_paise,(select count(*)::int from requests where status='open' and clinic_id is null) requests`),
    ),
  );
  app.get('/api/admin/clinics', admin, async (_req, res) =>
    res.json(
      await q(
        "select c.id,c.slug,c.name,c.city,c.address,c.phone,c.email,c.about,c.registration_no,c.specialties,c.accessibility,c.status,c.status_reason,c.plan,c.created_at,(select count(*)::int from doctors d where d.clinic_id=c.id) doctors from clinics c order by (c.status='pending') desc, c.created_at desc",
      ),
    ),
  );
  app.post('/api/admin/clinics/:id/review', admin, async (req, res) => {
    const to = str(req.body.status, 'Status', 20),
      reason = str(req.body.reason, 'Reason', 500, to !== 'approved');
    const from =
      { approved: ['pending', 'suspended'], rejected: ['pending'], suspended: ['approved'] }[to] ||
      fail(400, 'Unknown status.');
    const [c] = await q(
      'update clinics set status=$2,status_reason=$3,reviewed_at=now() where id=$1 and status=any($4) returning *',
      [uuid(req.params.id), to, reason || null, from],
    );
    if (!c) fail(409, 'This clinic was already reviewed. Refresh the page.');
    await mail(
      c.email,
      {
        approved: `${c.name} is approved`,
        rejected: `${c.name} was not approved`,
        suspended: `${c.name} is paused`,
      }[to],
      {
        approved: 'Your clinic is now live. Patients can find it and book.',
        rejected: `Reason: ${reason}\n\nSign in, correct the details and send it again.`,
        suspended: `Reason: ${reason}\n\nPatients cannot make new bookings until this is resolved. Existing bookings stay.`,
      }[to],
      '/app',
    );
    await L.audit(req.user, `clinic.${to}`, c.name, c.id);
    res.json({ ok: true });
  });
  app.get('/api/admin/users', admin, async (_req, res) =>
    res.json(
      await q(
        'select u.id,u.name,u.email,u.role,u.active,u.email_verified,u.created_at,c.name clinic_name from users u left join clinics c on c.id=u.clinic_id order by u.created_at desc limit 500',
      ),
    ),
  );
  app.post('/api/admin/users/:id/active', admin, async (req, res) => {
    if (uuid(req.params.id) === req.user.id) fail(400, 'You cannot turn off your own account.');
    const on = req.body.active === true,
      [u] = await q('update users set active=$2 where id=$1 returning email', [req.params.id, on]);
    if (!u) fail(404, 'User not found.');
    if (!on) await q('delete from sessions where user_id=$1', [req.params.id]);
    await L.audit(req.user, on ? 'user.on' : 'user.off', u.email);
    res.json({ ok: true });
  });
  // Bodies can hold sign-in links, so they are shown only on a local demo.
  app.get('/api/admin/emails', admin, async (_req, res) =>
    res.json({
      on: mailOn(),
      rows: await q(
        `select id,to_email,subject,status,attempts,last_error,created_at${config.demo && !isProd ? ',body' : ''} from emails order by created_at desc limit 200`,
      ),
    }),
  );
  app.post('/api/admin/emails/test', admin, limit('testmail', 10, 60), async (req, res) =>
    res.json({ ok: true, flushed: await L.testMail(req.user.email) }),
  );
  app.get('/api/admin/audit', admin, async (_req, res) =>
    res.json(
      await q(
        'select l.id,l.action,l.target,l.created_at,u.name actor,c.name clinic from audit_log l left join users u on u.id=l.actor_id left join clinics c on c.id=l.clinic_id order by l.id desc limit 200',
      ),
    ),
  );

  // ---------- scheduled job (Embarko calls this; see embarko.json)
  app.get('/tasks/run', async (req, res) => {
    if (!config.cronSecret || req.get('authorization') !== `Bearer ${config.cronSecret}`)
      return res.sendStatus(401);
    res.send(await runJobs());
  });

  app.use('/api', (_req, _res) => fail(404, 'Not found.'));
  const dist = path.resolve('dist');
  app.use(
    express.static(dist, {
      index: false,
      setHeaders: (res, p) => {
        if (p.includes(`${path.sep}assets${path.sep}`))
          res.set('Cache-Control', 'public,max-age=31536000,immutable');
      },
    }),
  );
  app.get('/{*any}', (_req, res) =>
    res.set('Cache-Control', 'no-cache').sendFile(path.join(dist, 'index.html')),
  );
  app.use((err, _req, res, _next) => {
    let status = err.status || err.statusCode || 500,
      message = err.message;
    if (err.code === '23505') {
      status = 409;
      message = 'This was just taken. Try again.';
    }
    if (err.type === 'entity.too.large') message = 'The file is too large.';
    if (status >= 500 && !(err instanceof L.HttpError)) {
      console.error(err);
      message = 'Something went wrong. Please try again.';
    }
    if (!res.headersSent) res.status(status).json({ error: message });
  });
  return app;
}
