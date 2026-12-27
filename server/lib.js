import crypto from 'node:crypto';
import { promisify } from 'node:util';
import nodemailer from 'nodemailer';
import { config, mailOn } from './config.js';
import { q, one } from './db.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const fail = (status, message) => {
  throw new HttpError(status, message);
};

// ---- input checks
export function str(v, label, max = 200, required = true) {
  if (v == null) v = '';
  if (typeof v !== 'string') fail(400, `${label} is not valid.`);
  v = v.trim();
  if (required && !v) fail(400, `${label} is required.`);
  if (v.length > max) fail(400, `${label} is too long (max ${max} characters).`);
  return v;
}
export function email(v) {
  v = str(v, 'Email', 200).toLowerCase();
  if (!/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]{2,}$/.test(v)) fail(400, 'Enter a valid email address.');
  return v;
}
export function password(v) {
  if (typeof v !== 'string' || v.length < 8 || v.length > 200)
    fail(400, 'Password must be 8 to 200 characters.');
  return v;
}
export function uuid(v) {
  if (typeof v !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v))
    fail(404, 'Not found.');
  return v;
}
export function int(v, label, min, max) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) fail(400, `${label} must be between ${min} and ${max}.`);
  return n;
}
export function list(v, label) {
  if (v == null) return [];
  if (!Array.isArray(v) || v.length > 20) fail(400, `${label} is not valid.`);
  return v.map((x) => str(x, label, 60));
}

// ---- auth
const scrypt = promisify(crypto.scrypt);
export const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const newToken = () => crypto.randomBytes(32).toString('base64url');
export async function hashPassword(p) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(p, salt, 64)).toString('hex')}`;
}
export async function checkPassword(p, stored) {
  const [s, h] = (stored || `${'0'.repeat(32)}:${'0'.repeat(128)}`).split(':');
  return (
    crypto.timingSafeEqual(await scrypt(p, Buffer.from(s, 'hex'), 64), Buffer.from(h, 'hex')) && !!stored
  );
}
export async function issueToken(kind, { userId = null, doctorId = null }, hours, db = q) {
  const t = newToken();
  await db('insert into tokens(token_hash,kind,user_id,doctor_id,expires_at) values($1,$2,$3,$4,$5)', [
    sha(t),
    kind,
    userId,
    doctorId,
    new Date(Date.now() + hours * 3600e3),
  ]);
  return t;
}
export const audit = (user, action, target, clinicId) =>
  q('insert into audit_log(actor_id,clinic_id,action,target) values($1,$2,$3,$4)', [
    user?.id || null,
    clinicId || user?.clinic_id || null,
    action,
    target || null,
  ]);

// ---- time: every clinic runs on India time (UTC+5:30, no daylight saving)
export const istDay = (d = new Date()) =>
  new Date(new Date(d).getTime() + 19800e3).toISOString().slice(0, 10);
export const dayStart = (day) => new Date(`${day}T00:00:00+05:30`);
export const when = (d) =>
  new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(d)) + ' IST';
export function validDay(v) {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    isNaN(dayStart(v)) ||
    istDay(dayStart(v)) !== v
  )
    fail(400, 'Choose a valid date.');
  return v;
}

// ---- email outbox: every email is saved first, then sent, so a mail outage loses nothing
export async function mail(to, subject, body, link) {
  const text = `${body}${link ? `\n\n${config.appUrl}${link}` : ''}\n\n— SehatSaathi`;
  const row = await one('insert into emails(to_email,subject,body) values($1,$2,$3) returning id', [
    to,
    subject.replace(/[\r\n]+/g, ' '),
    text,
  ]);
  if (mailOn() && !isFake(to)) deliver(row.id).catch((e) => console.error('email', e.message));
}
// Demo addresses do not exist. Sending to them would only bounce back to your inbox.
const isFake = (to) => /@(.+\.)?example\.(com|org|net)$|\.(test|invalid|example)$/i.test(to);
const esc = (s) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const html = (text) =>
  `<div style="background:#F3F8F6;padding:24px 12px;font-family:Arial,sans-serif;color:#12302E"><div style="max-width:520px;margin:auto;background:#fff;border-radius:14px;overflow:hidden"><div style="background:#0B5F56;color:#FFC65C;font-size:20px;font-weight:bold;padding:16px 24px">SehatSaathi</div><div style="padding:24px;font-size:16px;line-height:1.55">${esc(
    text.replace(/\n\n— SehatSaathi$/, ''),
  )
    .split('\n')
    .map((l) =>
      l.startsWith(`${esc(config.appUrl)}/`)
        ? `<p><a href="${l}" style="display:inline-block;background:#0B5F56;color:#fff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:8px">Open SehatSaathi</a></p><p style="font-size:13px;color:#48615F;word-break:break-all">${l}</p>`
        : `${l}<br>`,
    )
    .join('')}</div></div></div>`;
let smtp;
async function transport(m) {
  if (config.resendKey) {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(15000),
      headers: {
        authorization: `Bearer ${config.resendKey}`,
        'content-type': 'application/json',
        'idempotency-key': m.id,
      },
      body: JSON.stringify({
        from: config.mailFrom,
        to: [m.to_email],
        subject: m.subject,
        text: m.body,
        html: html(m.body),
      }),
    });
    if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 200)}`);
  } else {
    smtp ??= nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.port === 465,
      auth: { user: config.smtp.user, pass: config.smtp.pass },
      connectionTimeout: 15000,
    });
    await smtp.sendMail({
      from: config.mailFrom.includes('<')
        ? config.mailFrom
        : { name: 'SehatSaathi', address: config.mailFrom },
      to: m.to_email,
      subject: m.subject,
      text: m.body,
      html: html(m.body),
    });
  }
}
async function deliver(id) {
  const m = await one(
    "update emails set status='sending', attempts=attempts+1, claimed_at=now() where id=$1 and attempts<5 and (status in ('queued','failed') or (status='sending' and claimed_at < now() - interval '10 minutes')) returning *",
    [id],
  );
  if (!m) return false;
  try {
    await transport(m);
    await q("update emails set status='sent', last_error=null where id=$1", [id]);
    return true;
  } catch (e) {
    await q("update emails set status='failed', last_error=$2 where id=$1", [id, e.message.slice(0, 300)]);
    return false;
  }
}
export async function flushEmails() {
  if (!mailOn()) return 0;
  let n = 0;
  for (const r of await q(
    "select id,to_email from emails where status<>'sent' and attempts<5 order by created_at desc limit 200",
  ))
    if (!isFake(r.to_email) && (await deliver(r.id))) n++;
  return n;
}

// Sends right away and reports the real reason if it fails.
export async function testMail(to) {
  if (!mailOn())
    fail(400, 'Email is not set up. Add the Gmail app password as SMTP_PASS in .env and restart.');
  if (isFake(to))
    to = config.adminEmail || config.smtp?.user || fail(400, 'Sign in with a real email address to test.');
  try {
    await transport({
      id: crypto.randomUUID(),
      to_email: to,
      subject: 'SehatSaathi email works',
      body: `Hello,\n\nThis is a test. Email sending is set up correctly.\n\n${config.appUrl}/app/emails\n\n— SehatSaathi`,
    });
  } catch (e) {
    fail(
      502,
      e.code === 'EAUTH'
        ? 'Gmail refused the sign-in. Use a 16-letter app password, not your normal password.'
        : `Email failed: ${e.message.slice(0, 200)}`,
    );
  }
  await q("update emails set attempts=0, status='queued' where status='failed'"); // it works now, so give failed ones another go
  return flushEmails();
}
