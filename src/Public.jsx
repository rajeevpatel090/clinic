import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Baby,
  Bone,
  Brain,
  Ear,
  Eye,
  HeartPulse,
  PersonStanding,
  Smile,
  Sun,
  Phone,
  MapPin,
  Accessibility,
  Stethoscope,
  CalendarCheck,
  FileAudio,
  Building2,
  ShieldCheck,
  Mail,
  Venus,
} from 'lucide-react';
import {
  ACCESS,
  api,
  Badge,
  Checks,
  date,
  Field,
  form,
  Listen,
  rupees,
  State,
  time,
  today,
  useAct,
  useApp,
  useLoad,
  VoiceButton,
} from './lib.jsx';

function Assistant() {
  const { t, prefs } = useApp(),
    [text, setText] = useState(''),
    [r, setR] = useState(null),
    [busy, act] = useAct();
  const ask = async (v) => {
    if (!v.trim()) return;
    setR(null);
    const x = await act(() => api('/ai/assist', { text: v, lang: prefs.lang }));
    if (x) setR(x);
  };
  return (
    <section className="assist" aria-labelledby="assist-h">
      <h2 id="assist-h">{t('What do you need help with?', 'आपको किस बात में मदद चाहिए?')}</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(text);
        }}
      >
        <VoiceButton
          onText={(v) => {
            setText(v);
            ask(v);
          }}
        />
        <label className="sr" htmlFor="ask">
          {t('Describe your problem', 'अपनी परेशानी बताएँ')}
        </label>
        <textarea
          id="ask"
          rows="2"
          maxLength="1000"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('For example: my eyes have been itching for two days', 'जैसे: दो दिन से आँखों में खुजली है')}
        />
        <button className="btn primary" disabled={busy || !text.trim()}>
          {busy ? t('Finding…', 'खोज रहे हैं…') : t('Find a doctor', 'डॉक्टर खोजें')}
        </button>
      </form>
      {!r && (
        <div className="chips" aria-label={t('Examples', 'उदाहरण')} role="group">
          {[
            ['Fever', 'बुखार'],
            ['Tooth pain', 'दांत में दर्द'],
            ['Itchy skin', 'त्वचा में खुजली'],
            ['Child is unwell', 'बच्चा बीमार है'],
          ].map(([a, b]) => (
            <button
              type="button"
              key={a}
              disabled={busy}
              onClick={() => {
                setText(t(a, b));
                ask(t(a, b));
              }}
            >
              {t(a, b)}
            </button>
          ))}
        </div>
      )}
      <div aria-live="polite">
        {r && (
          <div className={`answer ${r.emergency ? 'emergency' : ''}`}>
            <p>
              <strong>{r.reply}</strong>
            </p>
            {r.emergency ? (
              <p className="row">
                <a className="btn danger" href="tel:112">
                  <Phone size={18} />
                  112
                </a>
                <a className="btn" href="tel:108">
                  <Phone size={18} />
                  108
                </a>
              </p>
            ) : r.doctors.length ? (
              r.doctors.map((d) => (
                <Link className="doc-row" key={d.id} to={`/clinics/${d.slug}?doctor=${d.id}`}>
                  <span>
                    <b>{d.name}</b>
                    <br />
                    {d.specialty}, {d.clinic_name}, {d.city}
                  </span>
                  <span>
                    {rupees(d.fee_paise)} <ArrowRight size={18} aria-hidden />
                  </span>
                </Link>
              ))
            ) : (
              <p>
                {t('No doctor of this kind has joined yet.', 'इस तरह का कोई डॉक्टर अभी नहीं जुड़ा है।')}{' '}
                <Link to="/clinics">{t('See all clinics', 'सभी क्लिनिक देखें')}</Link>
              </p>
            )}
            {!r.emergency && (
              <small>
                {t(
                  'This helps you pick a doctor. It is not a diagnosis.',
                  'यह डॉक्टर चुनने में मदद है, बीमारी की जाँच नहीं।',
                )}
              </small>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
const STEPS = [
  [
    Stethoscope,
    'Say what is wrong',
    'परेशानी बताएँ',
    'Speak or type in Hindi or English. You see the right kind of doctor.',
    'हिंदी या अंग्रेज़ी में बोलें या लिखें। सही डॉक्टर दिखेंगे।',
  ],
  [
    CalendarCheck,
    'Pick a time and pay',
    'समय चुनें, भुगतान करें',
    'Pay online or at the clinic. You get a token number by email.',
    'ऑनलाइन या क्लिनिक पर भुगतान करें। टोकन नंबर ईमेल पर मिलेगा।',
  ],
  [
    FileAudio,
    'Hear your prescription',
    'पर्ची सुनें',
    'Your doctor checks a plain-words version. Read it or listen to it.',
    'डॉक्टर आसान भाषा की पर्ची जाँचते हैं। उसे पढ़ें या सुनें।',
  ],
];
const FAQ = [
  [
    'Can I use it without reading?',
    'क्या बिना पढ़े इस्तेमाल कर सकते हैं?',
    'You can speak to find a doctor and listen to your prescription. Every page also works with a screen reader and with the keyboard alone.',
    'डॉक्टर खोजने के लिए बोल सकते हैं और पर्ची सुन सकते हैं। हर पेज स्क्रीन रीडर और कीबोर्ड से भी चलता है।',
  ],
  [
    'Does AI decide my treatment?',
    'क्या इलाज AI तय करता है?',
    'No. AI only suggests which kind of doctor to see and rewrites prescriptions in plain words. A doctor checks every prescription before you see it.',
    'नहीं। AI सिर्फ़ बताता है कि किस डॉक्टर से मिलें और पर्ची को आसान भाषा में लिखता है। हर पर्ची डॉक्टर जाँचते हैं।',
  ],
  [
    'What if I cancel?',
    'रद्द करने पर क्या होगा?',
    'Cancel at least 2 hours before and the full online fee is refunded. If the clinic cancels, you always get it back.',
    '2 घंटे पहले रद्द करें तो पूरी ऑनलाइन फ़ीस वापस मिलेगी। क्लिनिक रद्द करे तो हमेशा वापस मिलेगी।',
  ],
  [
    'Who can see my health details?',
    'मेरी जानकारी कौन देख सकता है?',
    'You, your doctor and the clinic you booked. Other clinics and platform staff cannot open your visits in the app.',
    'आप, आपके डॉक्टर और वह क्लिनिक जहाँ बुकिंग है। दूसरे क्लिनिक और प्लेटफ़ॉर्म स्टाफ़ ऐप में नहीं देख सकते।',
  ],
  [
    'How does a clinic join?',
    'क्लिनिक कैसे जुड़ता है?',
    'Send the clinic form. Our team reviews the registration number, then the clinic goes live. You get an email at each step.',
    'क्लिनिक फ़ॉर्म भेजें। टीम पंजीकरण नंबर जाँचती है, फिर क्लिनिक दिखने लगता है। हर कदम पर ईमेल मिलेगा।',
  ],
];
const ICONS = {
  'General Physician': [Stethoscope, 'सामान्य डॉक्टर'],
  Pediatrics: [Baby, 'बच्चों के डॉक्टर'],
  Dermatology: [Sun, 'त्वचा'],
  Gynecology: [Venus, 'स्त्री रोग'],
  Orthopedics: [Bone, 'हड्डी और जोड़'],
  Dentistry: [Smile, 'दांत'],
  'Eye Care': [Eye, 'आँख'],
  ENT: [Ear, 'कान, नाक, गला'],
  Cardiology: [HeartPulse, 'दिल'],
  'Mental Health': [Brain, 'मन की सेहत'],
  Physiotherapy: [PersonStanding, 'फिजियोथेरेपी'],
};
const RX = {
  en: 'You have a common cold.\n\nTake 10 ml of Demo Syrup two times a day, after food, for 5 days.\n\nDrink warm water and rest.',
  hi: 'आपको सामान्य सर्दी है।\n\nDemo Syrup 10 ml, दिन में दो बार, खाने के बाद, 5 दिन तक लें।\n\nगुनगुना पानी पिएँ और आराम करें।',
};
function RxDemo() {
  const { t, prefs } = useApp(),
    [lang, setLang] = useState(prefs.lang);
  useEffect(() => setLang(prefs.lang), [prefs.lang]);
  return (
    <section className="tinted">
      <div className="wrap section rx-demo">
        <div>
          <h2>{t('From doctor’s note to plain words', 'डॉक्टर की पर्ची, आसान भाषा में')}</h2>
          <p className="measure">
            {t(
              'Your doctor writes it once. You read it or listen to it in the language you know. The doctor checks it first.',
              'डॉक्टर एक बार लिखते हैं। आप अपनी भाषा में पढ़ें या सुनें। पहले डॉक्टर उसे जाँचते हैं।',
            )}
          </p>
          <figure>
            <figcaption>{t('What the doctor writes (sample)', 'डॉक्टर क्या लिखते हैं (नमूना)')}</figcaption>
            <p>
              URTI
              <br />
              Syr. Demo 10 ml BD PC × 5/7
              <br />
              Adv: warm fluids, rest
            </p>
          </figure>
        </div>
        <div className="rx-out">
          <div className="seg" role="group" aria-label={t('Language of the sample', 'नमूने की भाषा')}>
            {[
              ['en', 'English'],
              ['hi', 'हिंदी'],
            ].map(([k, l]) => (
              <button key={k} lang={k} aria-pressed={lang === k} onClick={() => setLang(k)}>
                {l}
              </button>
            ))}
          </div>
          <p className="plain" lang={lang}>
            {RX[lang]}
          </p>
          <Listen key={lang} lang={lang} text={RX[lang]} label={t('Listen to the sample', 'नमूना सुनें')} />
        </div>
      </div>
    </section>
  );
}
export function Home() {
  const { t, cfg } = useApp(),
    s = useLoad('/clinics');
  return (
    <>
      <div className="hero">
        <svg className="pulse" viewBox="0 0 1440 220" preserveAspectRatio="none" aria-hidden="true">
          <path
            pathLength="1"
            d="M0 150H300l30-50 34 88 40-150 44 178 30-66H760c20 0 20-34 40-34s20 68 40 68 20-100 40-100 20 132 40 132 20-116 40-116 20 84 40 84 20-34 40-34H1440"
          />
        </svg>
        <div className="wrap hero-grid">
          <div>
            <h1>
              {t('Say it.', 'बोलिए।')}
              <br />
              <em>{t('See a doctor.', 'डॉक्टर से मिलिए।')}</em>
            </h1>
            <p className="lead">
              {t(
                'Find a clinic, book in Hindi or English, and hear your prescription in plain words.',
                'क्लिनिक खोजें, हिंदी या अंग्रेज़ी में बुक करें, और पर्ची आसान भाषा में सुनें।',
              )}
            </p>
            <p className="row">
              <Link className="btn sun" to="/clinics">
                {t('See all clinics', 'सभी क्लिनिक देखें')}
              </Link>
              <Link className="btn ghost" to="/for-clinics">
                {t('Add your clinic', 'अपना क्लिनिक जोड़ें')}
              </Link>
            </p>
          </div>
          <Assistant />
        </div>
      </div>
      <section className="wrap section">
        <h2>{t('Which doctor do you need?', 'किस डॉक्टर से मिलना है?')}</h2>
        <ul className="kinds">
          {(cfg?.specialties || []).map((x) => {
            const [I, hi] = ICONS[x] || [Stethoscope, x];
            return (
              <li key={x}>
                <Link to={`/clinics?specialty=${encodeURIComponent(x)}`}>
                  <I size={26} aria-hidden />
                  {t(x, hi)}
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="wrap section flush" id="how">
        <h2>{t('How a visit works', 'यह कैसे काम करता है')}</h2>
        <ol className="steps">
          {STEPS.map(([I, a, b, c, d]) => (
            <li key={a}>
              <I aria-hidden size={30} />
              <h3>{t(a, b)}</h3>
              <p>{t(c, d)}</p>
            </li>
          ))}
        </ol>
      </section>
      <RxDemo />
      <section className="wrap section">
        <div className="row between">
          <h2>{t('Clinics you can book', 'बुकिंग के लिए क्लिनिक')}</h2>
          <Link to="/clinics">{t('See all', 'सभी देखें')}</Link>
        </div>
        <State s={s} empty={t('No clinics yet.', 'अभी कोई क्लिनिक नहीं।')}>
          {(d) => <ClinicGrid list={d.slice(0, 3)} />}
        </State>
      </section>
      <section className="band" id="for-clinics">
        <div className="wrap split">
          <div>
            <h2>{t('Run your clinic from one screen', 'पूरा क्लिनिक एक स्क्रीन से चलाएँ')}</h2>
            <p>
              {t(
                'See today’s queue, take payments, manage doctors and their hours, and answer requests by email.',
                'आज की कतार, भुगतान, डॉक्टर और उनका समय, और ईमेल से जवाब, सब एक जगह।',
              )}
            </p>
            <p className="row">
              <Link className="btn sun" to="/for-clinics">
                {t('Send a clinic request', 'क्लिनिक का अनुरोध भेजें')}
              </Link>
            </p>
          </div>
          <dl className="plans">
            <div>
              <dt>{t('Free', 'मुफ़्त')}</dt>
              <dd>
                ₹0<span>{t('Up to 2 doctors, all features', '2 डॉक्टर तक, सभी सुविधाएँ')}</span>
              </dd>
            </div>
            <div>
              <dt>Pro</dt>
              <dd>
                {cfg?.proPaise ? rupees(cfg.proPaise) : '…'}
                <span>{t('Per month, any number of doctors', 'हर महीने, कितने भी डॉक्टर')}</span>
              </dd>
            </div>
          </dl>
        </div>
      </section>
      <div className="wrap section ask-grid">
        <section id="faq">
          <h2>{t('Questions people ask', 'लोगों के सवाल')}</h2>
          {FAQ.map(([a, b, c, d]) => (
            <details key={a}>
              <summary>{t(a, b)}</summary>
              <p>{t(c, d)}</p>
            </details>
          ))}
        </section>
        <section id="contact">
          <h2>{t('Send us a request', 'हमें अनुरोध भेजें')}</h2>
          <p>
            {t(
              'Ask for anything: a city, a clinic, a feature or help. We reply by email.',
              'शहर, क्लिनिक, सुविधा या मदद, कुछ भी पूछें। जवाब ईमेल पर मिलेगा।',
            )}
          </p>
          <RequestForm />
        </section>
      </div>
    </>
  );
}
function RequestForm({ clinicId }) {
  const { t, user } = useApp(),
    [busy, act] = useAct(),
    [done, setDone] = useState(false);
  if (done)
    return (
      <p className="note ok" role="status">
        <Mail size={20} aria-hidden />{' '}
        {t(
          'We have your request. The reply will come to your email.',
          'आपका अनुरोध मिल गया। जवाब ईमेल पर आएगा।',
        )}
      </p>
    );
  return (
    <form
      className="form two"
      onSubmit={async (e) => {
        const f = form(e);
        if (await act(() => api('/requests', { ...f, clinic_id: clinicId }))) setDone(true);
      }}
    >
      <Field
        label={t('Name', 'नाम')}
        name="name"
        required
        maxLength="100"
        defaultValue={user?.name}
        autoComplete="name"
      />
      <Field
        label={t('Email', 'ईमेल')}
        name="email"
        type="email"
        required
        defaultValue={user?.email}
        autoComplete="email"
      />
      <div className="span">
        <Field label={t('Subject', 'विषय')} name="subject" required maxLength="150" />
      </div>
      <div className="span">
        <Field
          label={t('Message', 'संदेश')}
          hint={t('Please leave out private health details.', 'निजी स्वास्थ्य जानकारी न लिखें।')}
          as="textarea"
          name="message"
          rows="4"
          required
          maxLength="3000"
        />
      </div>
      <div>
        <button className="btn primary" disabled={busy}>
          {t('Send request', 'अनुरोध भेजें')}
        </button>
      </div>
    </form>
  );
}
const ClinicGrid = ({ list }) => {
  const { t } = useApp();
  return (
    <ul className="grid">
      {list.map((c) => (
        <li className="card" key={c.id}>
          <h3>
            <Link to={`/clinics/${c.slug}`}>{c.name}</Link>
          </h3>
          <p className="muted">
            <MapPin size={16} aria-hidden /> {c.address}
          </p>
          <p>{c.specialties.join(', ')}</p>
          <ul className="tags">
            {c.accessibility.map((a) => (
              <li key={a}>
                <Accessibility size={14} aria-hidden />
                {a}
              </li>
            ))}
          </ul>
          <p className="foot">
            {c.doctors} {t(c.doctors === 1 ? 'doctor' : 'doctors', 'डॉक्टर')}
            {c.from_paise && <> · {t(`from ${rupees(c.from_paise)}`, `${rupees(c.from_paise)} से`)}</>}
          </p>
        </li>
      ))}
    </ul>
  );
};
export function Clinics() {
  const { t, cfg } = useApp(),
    [sp] = useSearchParams(),
    [f, setF] = useState({ q: '', specialty: sp.get('specialty') || '', access: '' }),
    [url, setUrl] = useState(() => `/clinics?${new URLSearchParams(f)}`);
  useEffect(() => {
    const x = setTimeout(() => setUrl(`/clinics?${new URLSearchParams(f)}`), 250);
    return () => clearTimeout(x);
  }, [f]);
  const s = useLoad(url),
    set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="wrap page">
      <h1>{t('Find a clinic', 'क्लिनिक खोजें')}</h1>
      <div className="filters" role="search">
        <Field
          label={t('City, clinic or doctor', 'शहर, क्लिनिक या डॉक्टर')}
          type="search"
          value={f.q}
          onChange={set('q')}
        />
        <Field
          label={t('Kind of doctor', 'डॉक्टर का प्रकार')}
          as="select"
          value={f.specialty}
          onChange={set('specialty')}
        >
          <option value="">{t('Any', 'कोई भी')}</option>
          {cfg?.specialties.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </Field>
        <Field label={t('Access need', 'सुविधा')} as="select" value={f.access} onChange={set('access')}>
          <option value="">{t('Any', 'कोई भी')}</option>
          {ACCESS.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </Field>
      </div>
      <State
        s={s}
        empty={t(
          'No clinic matches. Clear a filter or try another city.',
          'कोई क्लिनिक नहीं मिला। फ़िल्टर हटाएँ या दूसरा शहर खोजें।',
        )}
      >
        {(d) => <ClinicGrid list={d} />}
      </State>
    </div>
  );
}
export function Clinic() {
  const { slug } = useParams(),
    [sp] = useSearchParams(),
    s = useLoad(`/clinics/${slug}`),
    { t } = useApp(),
    [doc, setDoc] = useState(sp.get('doctor'));
  return (
    <div className="wrap page">
      <State s={s}>
        {(c) => (
          <>
            <h1>{c.name}</h1>
            <p className="muted">
              <MapPin size={18} aria-hidden /> {c.address} · {c.phone}
            </p>
            <p className="measure">{c.about}</p>
            <ul className="tags">
              {c.accessibility.map((a) => (
                <li key={a}>
                  <Accessibility size={14} aria-hidden />
                  {a}
                </li>
              ))}
            </ul>
            <h2>{t('Choose a doctor', 'डॉक्टर चुनें')}</h2>
            <div className="stack">
              {c.doctors.map((d) => (
                <div className="card" key={d.id}>
                  <div className="row between">
                    <div>
                      <h3>{d.name}</h3>
                      <p>
                        {d.specialty}
                        {d.qualification && `, ${d.qualification}`}
                        <br />
                        <span className="muted">
                          {d.languages.join(', ')} · {rupees(d.fee_paise)}
                        </span>
                      </p>
                    </div>
                    <button
                      className={`btn ${doc === d.id ? '' : 'primary'}`}
                      aria-expanded={doc === d.id}
                      onClick={() => setDoc(doc === d.id ? null : d.id)}
                    >
                      {doc === d.id ? t('Close', 'बंद करें') : t('Book', 'बुक करें')}
                    </button>
                  </div>
                  {doc === d.id && <Booking d={d} />}
                </div>
              ))}
            </div>
            <h2>{t('Ask this clinic', 'क्लिनिक से पूछें')}</h2>
            <div className="narrow left">
              <RequestForm clinicId={c.id} />
            </div>
          </>
        )}
      </State>
    </div>
  );
}
function Booking({ d }) {
  const { t, prefs, user, cfg } = useApp(),
    nav = useNavigate(),
    [day, setDay] = useState(today()),
    [at, setAt] = useState(''),
    [reason, setReason] = useState(''),
    [busy, act] = useAct(),
    s = useLoad(`/doctors/${d.id}/slots?date=${day}`);
  const online = cfg && cfg.payments !== 'off';
  const go = async (e) => {
    const f = form(e);
    const r = await act(() =>
      api('/appointments', {
        doctor_id: d.id,
        starts_at: at,
        reason,
        access_needs: f.needs,
        payment_method: f.pay,
        ai_consent: !!f.ai,
      }),
    );
    if (r) {
      if (r.checkout_url) location.assign(r.checkout_url);
      else nav(`/app/appointments/${r.id}`);
    } else {
      setAt('');
      s.reload();
    }
  };
  return (
    <form className="booking" onSubmit={go}>
      <Field
        label={t('Date', 'तारीख')}
        type="date"
        min={today()}
        max={today(60)}
        value={day}
        onChange={(e) => {
          if (e.target.value) {
            setDay(e.target.value);
            setAt('');
          }
        }}
      />
      <fieldset>
        <legend>{t('Time', 'समय')}</legend>
        <State
          s={s}
          empty={t('No free time on this day. Try another date.', 'इस दिन समय खाली नहीं है। दूसरी तारीख चुनें।')}
        >
          {(l) => (
            <div className="slots">
              {l.map((x) => (
                <label key={x}>
                  <input
                    type="radio"
                    name="slot"
                    value={x}
                    checked={at === x}
                    onChange={() => setAt(x)}
                    required
                  />
                  <span>{time(x, prefs.lang)}</span>
                </label>
              ))}
            </div>
          )}
        </State>
      </fieldset>
      {!user ? (
        <p className="note">
          {t(
            'Sign in or create an account to finish booking.',
            'बुकिंग पूरी करने के लिए साइन इन करें या खाता बनाएँ।',
          )}{' '}
          <Link to={`/login?next=${encodeURIComponent(`${location.pathname}?doctor=${d.id}`)}`}>
            {t('Sign in', 'साइन इन')}
          </Link>
        </p>
      ) : user.role !== 'patient' ? (
        <p className="note">{t('Use a patient account to book.', 'बुकिंग के लिए मरीज़ खाता इस्तेमाल करें।')}</p>
      ) : (
        <>
          <Field
            label={t('Reason for visit', 'आने का कारण')}
            as="textarea"
            rows="2"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
            maxLength="1000"
          />
          <VoiceButton onText={setReason} />
          <Field
            label={t('Anything that would make the visit easier? (optional)', 'आने में क्या मदद चाहिए? (वैकल्पिक)')}
            name="needs"
            maxLength="500"
            placeholder={t('For example: I use a wheelchair', 'जैसे: मैं व्हीलचेयर इस्तेमाल करता/करती हूँ')}
          />
          <fieldset className="checks">
            <legend>{t('Payment', 'भुगतान')}</legend>
            {online && (
              <label>
                <input type="radio" name="pay" value="online" defaultChecked />
                {t(`Pay ${rupees(d.fee_paise)} online`, `${rupees(d.fee_paise)} ऑनलाइन दें`)}
              </label>
            )}
            <label>
              <input type="radio" name="pay" value="at_clinic" defaultChecked={!online} />
              {t('Pay at the clinic', 'क्लिनिक पर दें')}
            </label>
          </fieldset>
          <label className="check">
            <input type="checkbox" name="ai" />
            {t('My doctor may use AI to summarise what I wrote', 'डॉक्टर मेरी लिखी बात का AI से सार बना सकते हैं')}
          </label>
          <button className="btn primary big" disabled={busy || !at}>
            {busy
              ? t('Booking…', 'बुक हो रहा है…')
              : at
                ? t(`Book ${date(at)}, ${time(at)}`, `${date(at, 'hi')}, ${time(at, 'hi')} बुक करें`)
                : t('Choose a time first', 'पहले समय चुनें')}
          </button>
        </>
      )}
    </form>
  );
}
const Shell = ({ title, children, wide }) => (
  <div className="wrap page">
    <div className={wide ? 'narrow' : 'auth'}>
      <h1>{title}</h1>
      {children}
    </div>
  </div>
);
const safeNext = (n) => (n && /^\/(?![/\\])/.test(n) ? n : '/app');
export function Login() {
  const { t, setUser, cfg } = useApp(),
    [sp] = useSearchParams(),
    nav = useNavigate(),
    [busy, act] = useAct(),
    next = safeNext(sp.get('next'));
  const go = async (email, password) => {
    const r = await act(() => api('/login', { email, password }));
    if (r) {
      setUser(r.user);
      nav(r.user.role === 'patient' ? next : '/app');
    }
  };
  return (
    <Shell title={t('Sign in', 'साइन इन')}>
      <form
        className="form"
        onSubmit={(e) => {
          const f = form(e);
          go(f.email, f.password);
        }}
      >
        <Field label={t('Email', 'ईमेल')} name="email" type="email" autoComplete="email" required />
        <Field
          label={t('Password', 'पासवर्ड')}
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
        <button className="btn primary big" disabled={busy}>
          {t('Sign in', 'साइन इन')}
        </button>
      </form>
      <p>
        <Link to="/forgot">{t('Forgot password?', 'पासवर्ड भूल गए?')}</Link> ·{' '}
        <Link to={`/signup?next=${encodeURIComponent(next)}`}>{t('Create an account', 'खाता बनाएँ')}</Link>
      </p>
      {cfg?.demo && (
        <div className="note">
          <b>{t('Try the demo', 'डेमो देखें')}</b>
          <p>{t('Made-up data. Pick who you want to be.', 'यह नकली डेटा है। एक भूमिका चुनें।')}</p>
          <div className="row">
            {[
              ['Patient', 'मरीज़', 'patient'],
              ['Clinic', 'क्लिनिक', 'clinic1'],
              ['Doctor', 'डॉक्टर', 'meera'],
              ...(cfg.demoAdmin ? [['Admin', 'एडमिन', 'admin']] : []),
            ].map(([a, b, m]) => (
              <button
                key={m}
                className="btn"
                disabled={busy}
                onClick={() => go(`${m}@example.com`, 'Demo@12345')}
              >
                {t(a, b)}
              </button>
            ))}
          </div>
        </div>
      )}
    </Shell>
  );
}
const Pw = ({ label }) => {
  const { t } = useApp();
  return (
    <Field
      label={label || t('Password', 'पासवर्ड')}
      hint={t('At least 8 characters', 'कम से कम 8 अक्षर')}
      name="password"
      type="password"
      minLength="8"
      autoComplete="new-password"
      required
    />
  );
};
export function Signup() {
  const { t, setUser } = useApp(),
    [sp] = useSearchParams(),
    nav = useNavigate(),
    [busy, act] = useAct(),
    next = safeNext(sp.get('next'));
  return (
    <Shell title={t('Create a patient account', 'मरीज़ खाता बनाएँ')}>
      <form
        className="form"
        onSubmit={async (e) => {
          const f = form(e);
          const r = await act(
            () => api('/signup', { ...f, consent: !!f.consent }),
            t('Account created. Check your email to confirm it.', 'खाता बन गया। ईमेल देखकर पक्का करें।'),
          );
          if (r) {
            setUser(r.user);
            nav(next);
          }
        }}
      >
        <Field label={t('Full name', 'पूरा नाम')} name="name" autoComplete="name" required />
        <Field label={t('Email', 'ईमेल')} name="email" type="email" autoComplete="email" required />
        <Field label={t('Phone (optional)', 'फ़ोन (वैकल्पिक)')} name="phone" type="tel" autoComplete="tel" />
        <Pw />
        <label className="check">
          <input type="checkbox" name="consent" required />
          {t(
            'I agree that my booking details are saved and shared with the clinic I book.',
            'मैं सहमत हूँ कि मेरी बुकिंग की जानकारी सहेजी जाए और चुने हुए क्लिनिक को दी जाए।',
          )}
        </label>
        <button className="btn primary big" disabled={busy}>
          {t('Create account', 'खाता बनाएँ')}
        </button>
      </form>
      <p>
        {t('Have a clinic?', 'क्लिनिक है?')} <Link to="/for-clinics">{t('Add it here', 'यहाँ जोड़ें')}</Link> ·{' '}
        <Link to={`/login?next=${encodeURIComponent(next)}`}>{t('Sign in', 'साइन इन')}</Link>
      </p>
    </Shell>
  );
}
export function Apply() {
  const { t, setUser, cfg } = useApp(),
    nav = useNavigate(),
    [busy, act] = useAct(),
    [acc, setAcc] = useState([]),
    [sp, setSp] = useState([]);
  return (
    <Shell wide title={t('Add your clinic', 'अपना क्लिनिक जोड़ें')}>
      <p className="measure">
        {t(
          'Our team reviews every clinic before patients can see it. We email you the result.',
          'मरीज़ों को दिखाने से पहले हम हर क्लिनिक जाँचते हैं। नतीजा ईमेल पर मिलेगा।',
        )}
      </p>
      <form
        className="form two"
        onSubmit={async (e) => {
          const f = form(e);
          const r = await act(
            () => api('/clinics/apply', { ...f, consent: !!f.consent, accessibility: acc, specialties: sp }),
            t('Request sent. We will email you.', 'अनुरोध भेजा गया। हम ईमेल करेंगे।'),
          );
          if (r) {
            setUser(r.user);
            nav('/app');
          }
        }}
      >
        <h2 className="span">
          <Building2 aria-hidden /> {t('Clinic', 'क्लिनिक')}
        </h2>
        <Field label={t('Clinic name', 'क्लिनिक का नाम')} name="name" required maxLength="120" />
        <Field
          label={t('Registration number', 'पंजीकरण नंबर')}
          name="registration_no"
          required
          maxLength="60"
        />
        <Field label={t('City', 'शहर')} name="city" required maxLength="60" />
        <Field label={t('Phone', 'फ़ोन')} name="phone" type="tel" required maxLength="20" />
        <div className="span">
          <Field label={t('Full address', 'पूरा पता')} name="address" required maxLength="300" />
        </div>
        <div className="span">
          <Field
            label={t('About the clinic', 'क्लिनिक के बारे में')}
            as="textarea"
            rows="3"
            name="about"
            maxLength="1000"
          />
        </div>
        <div className="span">
          <Checks
            legend={t('Kinds of care', 'इलाज के प्रकार')}
            options={cfg?.specialties || []}
            value={sp}
            onChange={setSp}
          />
        </div>
        <div className="span">
          <Checks legend={t('Access features', 'सुविधाएँ')} options={ACCESS} value={acc} onChange={setAcc} />
        </div>
        <h2 className="span">
          <ShieldCheck aria-hidden /> {t('Your sign-in', 'आपका साइन इन')}
        </h2>
        <Field label={t('Your name', 'आपका नाम')} name="owner" autoComplete="name" required />
        <Field
          label={t('Clinic email', 'क्लिनिक ईमेल')}
          name="email"
          type="email"
          autoComplete="email"
          required
        />
        <div className="span">
          <Pw />
        </div>
        <label className="check span">
          <input type="checkbox" name="consent" required />
          {t(
            'These details are correct and I can act for this clinic.',
            'यह जानकारी सही है और मैं इस क्लिनिक की ओर से भेज सकता/सकती हूँ।',
          )}
        </label>
        <div>
          <button className="btn primary big" disabled={busy}>
            {t('Send for review', 'समीक्षा के लिए भेजें')}
          </button>
        </div>
      </form>
    </Shell>
  );
}
export function Forgot() {
  const { t } = useApp(),
    [busy, act] = useAct(),
    [ok, setOk] = useState(false);
  return (
    <Shell title={t('Reset your password', 'पासवर्ड बदलें')}>
      {ok ? (
        <p className="note ok" role="status">
          {t(
            'If that email has an account, a link is on its way.',
            'अगर इस ईमेल का खाता है, तो लिंक भेजा गया है।',
          )}
        </p>
      ) : (
        <form
          className="form"
          onSubmit={async (e) => {
            const f = form(e);
            if (await act(() => api('/forgot', f))) setOk(true);
          }}
        >
          <Field label={t('Email', 'ईमेल')} name="email" type="email" required />
          <button className="btn primary big" disabled={busy}>
            {t('Email me a link', 'लिंक ईमेल करें')}
          </button>
        </form>
      )}
    </Shell>
  );
}
export function TokenPage({ kind }) {
  const { t, setUser, refresh } = useApp(),
    [sp] = useSearchParams(),
    nav = useNavigate(),
    [busy, act] = useAct(),
    token = sp.get('token') || '';
  const T = {
    verify: t('Confirm your email', 'ईमेल पक्का करें'),
    reset: t('Set a new password', 'नया पासवर्ड बनाएँ'),
    invite: t('Join your clinic', 'अपने क्लिनिक से जुड़ें'),
  }[kind];
  return (
    <Shell title={T}>
      <form
        className="form"
        onSubmit={async (e) => {
          const f = form(e);
          const r = await act(
            () => api(`/${kind}`, { ...f, token }),
            kind === 'verify'
              ? t('Email confirmed.', 'ईमेल पक्का हुआ।')
              : t('Password saved.', 'पासवर्ड सहेजा गया।'),
          );
          if (r) {
            if (kind === 'invite') setUser(r.user);
            else await refresh();
            nav(kind === 'reset' ? '/login' : '/app');
          }
        }}
      >
        {kind !== 'verify' && <Pw label={t('New password', 'नया पासवर्ड')} />}
        <button className="btn primary big" disabled={busy}>
          {kind === 'verify' ? T : t('Save password', 'पासवर्ड सहेजें')}
        </button>
      </form>
    </Shell>
  );
}
export function Privacy() {
  return (
    <Shell wide title="Privacy and safety">
      <h2>What we save</h2>
      <p>Your name, email, phone, bookings, the reason you give for a visit, and prescriptions.</p>
      <h2>Who can see it</h2>
      <p>
        You, your doctor and the clinic you booked. In the app, other clinics and platform staff cannot open
        your visits.
      </p>
      <h2>AI</h2>
      <p>
        What you type or say in the doctor finder and the chat is sent to an AI service (Google Gemini) to
        write a reply. Please do not type names, phone numbers or ID numbers there. The chat can show your
        bookings, but we do not send them to the AI. Your visit notes are summarised only if you agree when
        booking. Prescription text, without your name, may be sent to write the plain-words version, and a
        doctor checks it. Prescription photos are not stored by this app.
      </p>
      <p>Voice input is handled by your browser, which may use its maker’s speech service.</p>
      <h2>Payments</h2>
      <p>
        Stripe handles card details. We never see or save them, and we do not send Stripe the reason for your
        visit.
      </p>
      <h2>Emergencies</h2>
      <p>This service is not for emergencies. Call 112 or 108.</p>
      <h2>Delete your data</h2>
      <p>Send a request from the home page using your account email.</p>
    </Shell>
  );
}
export { Badge };
