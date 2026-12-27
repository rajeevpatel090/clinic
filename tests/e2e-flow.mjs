// Run with: npm run test:e2e (needs Google Chrome)
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
const B = process.env.BASE || 'http://localhost:4100',
  b = await chromium.launch({ channel: 'chrome' }),
  id = Date.now().toString(36),
  errs = [];
const open = async (who) => {
  const p = await (await b.newContext({ timezoneId: 'America/New_York' })).newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('response', (r) => r.status() >= 500 && errs.push(`${r.status()} ${r.url()}`));
  if (who) {
    await p.goto(`${B}/login`);
    await p.getByRole('button', { name: who, exact: true }).click();
    await p.waitForURL('**/app');
  }
  return p;
};
const step = (s) => console.log('ok', s);
try {
  const [pt, cl, dr, ad] = await Promise.all(['Patient', 'Clinic', 'Doctor', 'Admin'].map(open));
  step('four roles sign in');
  const visitFlow = async () => {
    await pt.goto(B);
    await pt.getByLabel('Describe your problem').fill('mild fever since yesterday');
    await pt.getByRole('button', { name: 'Find a doctor' }).click();
    await pt.getByRole('link', { name: /Dr. Meera/ }).click();
    step('assistant suggests a doctor');
    const day = new Date(Date.now() + 19800e3 + 864e5 * (2 + Math.floor(Math.random() * 50)))
      .toISOString()
      .slice(0, 10);
    await pt.getByLabel('Date').fill(day);
    await pt.locator('.slots label').first().click();
    await pt.getByLabel('Reason for visit').fill(`Fever ${id}`);
    await pt.getByLabel(/visit easier/).fill('Wheelchair');
    await pt.getByRole('button', { name: /^Book / }).click();
    await pt.getByRole('button', { name: /Pay \(demo/ }).click();
    await pt.locator('.token strong').waitFor();
    const url = pt.url();
    step('booked, paid, token shown');
    await cl.goto(`${B}/app/queue`);
    await cl.getByLabel('Date').fill(day);
    const row = cl.locator('.queue li', { hasText: `Fever ${id}` });
    await row.getByText('Wheelchair').waitFor();
    await row.getByRole('button', { name: 'Check in' }).click();
    await row.getByText('At the clinic').waitFor();
    step('clinic checks the patient in');
    await dr.goto(url);
    await dr.getByLabel('Diagnosis').fill('Viral fever');
    for (const [l, v] of [
      ['Name', 'Demo Tablet'],
      ['Dose', '1 tablet'],
      ['How often', 'twice a day'],
      ['For how long', '3 days'],
    ])
      await dr.getByLabel(l, { exact: true }).fill(v);
    await dr.getByRole('button', { name: 'Make plain-words version' }).click();
    const send = dr.getByRole('button', { name: 'Send to patient' });
    await send.waitFor({ timeout: 30000 });
    assert.ok(await send.isDisabled());
    await dr.getByLabel(/I checked/).check();
    await send.click();
    await dr.locator('.rx').waitFor();
    step('doctor checks and sends the prescription');
    await pt.reload();
    await pt.getByText('Demo Tablet').first().waitFor();
    await pt.getByRole('button', { name: 'हिंदी' }).click();
    await pt.getByRole('button', { name: 'सुनें' }).waitFor();
    await pt.locator('.rx .plain', { hasText: /[\u0900-\u097F]{3}/ }).waitFor();
    assert.match(await pt.locator('.rx .plain').innerText(), /Demo Tablet/i);
    step('patient reads it in Hindi');
  };
  const clinicFlow = async () => {
    const n = await open();
    await n.goto(`${B}/for-clinics`);
    const name = `Test Clinic ${id}`;
    for (const [l, v] of [
      ['Clinic name', name],
      ['Registration number', 'T-1'],
      ['City', 'Indore'],
      ['Phone', '000'],
      ['Full address', '1 Road'],
      ['Your name', 'Owner'],
      ['Clinic email', `${id}@example.com`],
    ])
      await n.getByLabel(l, { exact: true }).fill(v);
    await n.getByLabel(/^Password/).fill('Password1!');
    await n.getByLabel('ENT', { exact: true }).check();
    await n.getByLabel(/details are correct/).check();
    await n.getByRole('button', { name: 'Send for review' }).click();
    await n.getByText('waiting for review').waitFor();
    step('clinic request sent');
    await ad.goto(`${B}/app/clinics`);
    const card = ad.locator('article', { hasText: name });
    await card.getByRole('button', { name: 'Approve' }).click();
    await card.getByText('Approved', { exact: true }).waitFor();
    const v = await open();
    await v.goto(`${B}/clinics`);
    await v.getByRole('link', { name }).waitFor();
    step('admin approves, clinic is public');
    await n.goto(`${B}/app/doctors`);
    await n.getByRole('button', { name: 'Add doctor' }).click();
    await n.getByRole('dialog').getByLabel('Name', { exact: true }).fill('Dr. T');
    await n.getByRole('dialog').getByLabel('Email').fill(`d${id}@example.com`);
    await n.getByRole('button', { name: 'Add and invite' }).click();
    await n.getByText('Invite sent', { exact: true }).waitFor();
    step('doctor added and invited');
    await n.getByRole('button', { name: 'Change hours' }).click();
    await n.getByRole('button', { name: 'Save hours' }).click();
    await n.getByText('Hours saved.').waitFor();
    await n.goto(`${B}/app/plan`);
    await n.getByRole('button', { name: /Upgrade/ }).click();
    await n.getByText('You are on Pro').waitFor();
    step('hours saved, plan upgraded');
    await v.goto(B);
    const c = v.locator('#contact');
    await c.getByLabel('Name').fill('V');
    await c.getByLabel('Email').fill('v@example.com');
    await c.getByLabel('Subject').fill(`Ask ${id}`);
    await c.getByLabel(/Message/).fill('Hello');
    await c.getByRole('button', { name: 'Send request' }).click();
    await c.getByText('We have your request').waitFor();
    await ad.goto(`${B}/app/requests`);
    const q = ad.locator('article', { hasText: `Ask ${id}` });
    await q.getByLabel('Reply').fill('Yes');
    await q.getByRole('button').click();
    await q.getByText('Answered').waitFor();
    await ad.goto(`${B}/app/emails`);
    await ad.getByText(`Re: Ask ${id}`).waitFor();
    step('request answered by email');
  };
  await Promise.all([visitFlow(), clinicFlow()]);
  assert.deepEqual(errs, []);
  step('no page errors');
} finally {
  await b.close();
}
