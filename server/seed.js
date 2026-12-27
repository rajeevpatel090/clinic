// Made-up data only. No real people, clinics or registration numbers.
import { q, one, dbKind } from './db.js';
import { hashPassword, istDay, dayStart } from './lib.js';
import { plainExplain } from './ai.js';
import { isProd } from './config.js';
export async function seed() {
  if (await one("select 1 from users where email='patient@example.com'")) return;
  const pw = await hashPassword('Demo@12345');
  const user = async (name, em, role, clinic = null) =>
    (
      await one(
        'insert into users(name,email,role,clinic_id,password_hash,email_verified,consent_at) values($1,$2,$3,$4,$5,true,now()) returning id',
        [name, em, role, clinic, pw],
      )
    ).id;
  // Its password is public, so it exists only in the embedded database on your own computer.
  if (!isProd && dbKind === 'embedded') await user('Platform Admin', 'admin@example.com', 'super_admin');
  const patient = await user('Asha (demo patient)', 'patient@example.com', 'patient'),
    other = await user('Ravi (demo patient)', 'patient2@example.com', 'patient');
  const C = [
    [
      'aarogya-demo',
      'Aarogya Family Clinic',
      'Jaipur',
      '12 MI Road',
      'approved',
      ['Wheelchair ramp', 'Hindi support', 'Large-print forms'],
      [
        ['Dr. Meera Demo', 'General Physician', 'MBBS, MD', 40000],
        ['Dr. Arjun Demo', 'Pediatrics', 'MBBS, DCH', 50000],
      ],
    ],
    [
      'drishti-demo',
      'Drishti Eye & ENT Centre',
      'Chennai',
      '45 Anna Salai',
      'approved',
      ['Wheelchair ramp', 'Audio guidance', 'Sign language'],
      [
        ['Dr. Kavya Demo', 'Eye Care', 'MS Ophthalmology', 60000],
        ['Dr. Imran Demo', 'ENT', 'MS ENT', 55000],
      ],
    ],
    [
      'sparsh-demo',
      'Sparsh Skin & Bone Clinic',
      'Delhi',
      '8 Lajpat Nagar',
      'approved',
      ['Lift', 'Hindi support', 'Quiet waiting area'],
      [
        ['Dr. Neha Demo', 'Dermatology', 'MD Dermatology', 70000],
        ['Dr. Vikram Demo', 'Orthopedics', 'MS Ortho', 80000],
      ],
    ],
    ['muskaan-demo', 'Muskaan Dental Care', 'Pune', '21 FC Road', 'pending', ['Lift'], []],
  ];
  const docs = [];
  for (const [i, [slug, name, city, addr, status, acc, ds]] of C.entries()) {
    const c = (
      await one(
        "insert into clinics(slug,name,city,address,phone,email,about,registration_no,specialties,accessibility,status) values($1,$2,$3,$4,'+91 00000 00000',$5,$6,$7,$8,$9,$10) returning id",
        [
          slug,
          name,
          city,
          `${addr}, ${city}`,
          `clinic${i + 1}@example.com`,
          'A demo clinic with friendly staff, clear signs and step-free entry.',
          `DEMO-${1000 + i}`,
          ds.map((d) => d[1]),
          acc,
          status,
        ],
      )
    ).id;
    await user(`${name} desk`, `clinic${i + 1}@example.com`, 'clinic_admin', c);
    for (const [n, sp, qual, fee] of ds) {
      const em = `${n.split(' ')[1].toLowerCase()}@example.com`,
        u = await user(n, em, 'doctor', c);
      const d = (
        await one(
          'insert into doctors(clinic_id,user_id,email,name,specialty,qualification,languages,fee_paise,slot_minutes) values($1,$2,$3,$4,$5,$6,$7,$8,20) returning id',
          [c, u, em, n, sp, qual, ['Hindi', 'English'], fee],
        )
      ).id;
      await q(
        'insert into availability(doctor_id,weekday,start_min,end_min) select $1,w,540,1320 from generate_series(0,6) w',
        [d],
      );
      docs.push({ d, c, fee });
    }
  }
  const { d, c, fee } = docs[0],
    t = +dayStart(istDay());
  const appt = async (p, min, status, paid, token, reason, needs = '') =>
    (
      await one(
        "insert into appointments(clinic_id,doctor_id,patient_id,starts_at,ends_at,status,payment_method,payment_status,amount_paise,token_no,reason,access_needs,ai_consent) values($1,$2,$3,$4,$5,$6,'at_clinic',$7,$8,$9,$10,$11,true) returning id",
        [
          c,
          d,
          p,
          new Date(t + min * 60e3),
          new Date(t + (min + 20) * 60e3),
          status,
          paid ? 'paid' : 'unpaid',
          fee,
          token,
          reason,
          needs,
        ],
      )
    ).id;
  await appt(other, 1260, 'checked_in', true, 1, 'Cough and mild fever for three days');
  await appt(
    patient,
    1280,
    'confirmed',
    false,
    2,
    'Follow-up visit for cough',
    'I have low vision. Please read forms aloud.',
  );
  const old = await appt(patient, 600 - 7 * 1440, 'completed', true, 1, 'Cough for a week', 'Low vision');
  const p = {
      diagnosis: 'Common cold with cough',
      medicines: [
        { name: 'Demo Syrup', dose: '10 ml', frequency: 'twice a day after food', duration: '5 days' },
      ],
      advice: 'Drink warm water and rest.',
      follow_up: istDay(),
    },
    e = plainExplain(p);
  await q(
    'insert into prescriptions(appointment_id,diagnosis,medicines,advice,follow_up,explain_en,explain_hi) values($1,$2,$3::jsonb,$4,$5,$6,$7)',
    [old, p.diagnosis, JSON.stringify(p.medicines), p.advice, p.follow_up, e.en, e.hi],
  );
  await q(
    "insert into requests(name,email,subject,message) values('Demo Visitor','visitor@example.com','Add my city','Will you add clinics in Indore?')",
  );
}
