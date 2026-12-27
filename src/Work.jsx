import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { CalendarPlus, Camera, Download, Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  ACCESS,
  api,
  Badge,
  Checks,
  date,
  Dialog,
  Field,
  form,
  full,
  Listen,
  rupees,
  State,
  time,
  today,
  useAct,
  useApp,
  useLoad,
} from './lib.jsx';

const Head = ({ title, sub, children }) => (
  <div className="row between head">
    <div>
      <h1>{title}</h1>
      {sub && <p className="muted">{sub}</p>}
    </div>
    {children}
  </div>
);
const Stats = ({ items }) => (
  <dl className="stats">
    {items.map(([k, v, to]) => (
      <div key={k}>
        <dt>{to ? <Link to={to}>{k}</Link> : k}</dt>
        <dd>{v}</dd>
      </div>
    ))}
  </dl>
);
export function Notices() {
  const { user, t } = useApp(),
    [busy, act] = useAct(),
    c = user.clinic;
  return (
    <>
      {!user.email_verified && (
        <div className="note warn row between">
          <span>{t('Confirm your email. We sent you a link.', 'अपना ईमेल पक्का करें। हमने लिंक भेजा है।')}</span>
          <button
            className="btn"
            disabled={busy}
            onClick={() => act(() => api('/verify/resend', {}), t('Link sent again.', 'लिंक फिर भेजा गया।'))}
          >
            {t('Send again', 'फिर भेजें')}
          </button>
        </div>
      )}
      {c?.status === 'pending' && (
        <div className="note warn">
          {t(
            'Your clinic is waiting for review. Patients cannot see it yet. You can add doctors now.',
            'आपके क्लिनिक की समीक्षा बाकी है। मरीज़ अभी नहीं देख सकते। आप डॉक्टर जोड़ सकते हैं।',
          )}
        </div>
      )}
      {['rejected', 'suspended'].includes(c?.status) && (
        <div className="note bad">
          <Badge s={c.status} /> {c.status_reason}{' '}
          {c.status === 'rejected' && user.role === 'clinic_admin' && (
            <Link to="/app/clinic">{t('Correct the details', 'जानकारी सुधारें')}</Link>
          )}
        </div>
      )}
    </>
  );
}
export function Visits() {
  const { t, prefs } = useApp(),
    s = useLoad('/appointments');
  const Row = (a) => (
    <li key={a.id}>
      <Link className="visit" to={`/app/appointments/${a.id}`}>
        <span className="when">
          <b>{date(a.starts_at, prefs.lang)}</b>
          {time(a.starts_at, prefs.lang)}
        </span>
        <span>
          <b>{a.doctor_name}</b>
          <br />
          {a.clinic_name}
        </span>
        <span>
          {a.has_rx && <small>{t('Prescription ready', 'पर्ची तैयार')}</small>} <Badge s={a.status} />
        </span>
      </Link>
    </li>
  );
  return (
    <>
      <Head title={t('My visits', 'मेरी बुकिंग')}>
        <Link className="btn primary" to="/clinics">
          <CalendarPlus size={18} aria-hidden />
          {t('Book a visit', 'बुकिंग करें')}
        </Link>
      </Head>
      <State s={s} empty={t('No visits yet. Book your first one.', 'अभी कोई बुकिंग नहीं। पहली बुकिंग करें।')}>
        {(d) => {
          const live = (a) => ['pending_payment', 'confirmed', 'checked_in'].includes(a.status),
            up = d.filter(live).reverse(),
            old = d.filter((a) => !live(a));
          return (
            <>
              <h2>{t('Coming up', 'आने वाली')}</h2>
              {up.length ? (
                <ul className="visits">{up.map(Row)}</ul>
              ) : (
                <p className="muted">{t('Nothing booked.', 'कोई बुकिंग नहीं।')}</p>
              )}
              {old.length > 0 && (
                <>
                  <h2>{t('Earlier', 'पहले की')}</h2>
                  <ul className="visits">{old.map(Row)}</ul>
                </>
              )}
            </>
          );
        }}
      </State>
    </>
  );
}
export function Visit() {
  const { id } = useParams(),
    { t, prefs, user, cfg, say } = useApp(),
    [sp, setSp] = useSearchParams(),
    s = useLoad(`/appointments/${id}`, 15000),
    [busy, act] = useAct(),
    [ask, setAsk] = useState(false),
    synced = useRef(false),
    patient = user.role === 'patient';
  useEffect(() => {
    if (sp.has('paid') && !synced.current) {
      synced.current = true;
      if (sp.get('paid') === '1')
        api(`/appointments/${id}/sync`, {})
          .catch((e) => say(e.message, true))
          .then(s.reload);
      else say(t('Payment not finished. You can pay again below.', 'भुगतान पूरा नहीं हुआ। नीचे फिर से करें।'), true);
      setSp({}, { replace: true });
    }
  });
  const pay = async () => {
    const r = await act(() => api(`/appointments/${id}/pay`, {}));
    if (r?.checkout_url) location.assign(r.checkout_url);
    else s.reload();
  };
  return (
    <State s={s}>
      {(a) => {
        const p = a.prescription,
          soon = new Date(a.starts_at) - Date.now() < 2 * 3600e3;
        return (
          <>
            <Head
              title={patient ? a.doctor_name : a.patient_name}
              sub={`${full(a.starts_at, prefs.lang)} · ${a.clinic_name}, ${a.clinic_address}`}
            >
              <Badge s={a.status} />
            </Head>
            <div className="visit-top">
              {a.token_no && (
                <div className="token">
                  <span>{t('Token', 'टोकन')}</span>
                  <strong>{a.token_no}</strong>
                </div>
              )}
              <div>
                {a.ahead !== null && (
                  <p className="lead" aria-live="polite">
                    {a.ahead === 0
                      ? t('No one is ahead of you.', 'आपसे पहले कोई नहीं है।')
                      : t(`${a.ahead} ahead in the queue`, `कतार में आपसे पहले ${a.ahead} लोग`)}
                  </p>
                )}
                <p>
                  {rupees(a.amount_paise)} ·{' '}
                  {a.payment_method === 'online' ? t('online', 'ऑनलाइन') : t('at the clinic', 'क्लिनिक पर')} ·{' '}
                  <Badge s={a.payment_status} />
                </p>
                {a.status === 'pending_payment' && patient && (
                  <>
                    <p>
                      {t(
                        `We are holding this time until ${time(a.hold_expires_at)}.`,
                        `यह समय ${time(a.hold_expires_at, 'hi')} तक आपके लिए रुका है।`,
                      )}
                    </p>
                    <button className="btn primary big" disabled={busy} onClick={pay}>
                      {cfg?.payments === 'demo'
                        ? t('Pay (demo, no real money)', 'भुगतान करें (डेमो, असली पैसे नहीं)')
                        : t('Pay now', 'अभी भुगतान करें')}
                    </button>
                  </>
                )}
                <p className="row">
                  {['confirmed', 'checked_in'].includes(a.status) && (
                    <a className="btn" href={`/api/appointments/${id}/ics`}>
                      <Download size={17} aria-hidden />
                      {t('Add to calendar', 'कैलेंडर में जोड़ें')}
                    </a>
                  )}
                  {patient &&
                    ['pending_payment', 'confirmed'].includes(a.status) &&
                    new Date(a.starts_at) > new Date() && (
                      <button className="btn danger" onClick={() => setAsk(true)}>
                        {t('Cancel visit', 'बुकिंग रद्द करें')}
                      </button>
                    )}
                </p>
              </div>
            </div>
            <h2>{t('Reason for visit', 'आने का कारण')}</h2>
            <p className="measure">{a.reason}</p>
            {a.access_needs && (
              <p className="note">
                <b>{t('Access needs', 'ज़रूरी मदद')}:</b> {a.access_needs}
              </p>
            )}
            {p && (
              <section className="rx">
                <div className="row between">
                  <h2>{t('Your prescription', 'आपकी पर्ची')}</h2>
                  <span className="row">
                    <Listen
                      key={prefs.lang}
                      lang={prefs.lang}
                      text={prefs.lang === 'hi' ? p.explain_hi : p.explain_en}
                      label={t('Listen', 'सुनें')}
                    />
                  </span>
                </div>
                <p className="plain">{prefs.lang === 'hi' ? p.explain_hi : p.explain_en}</p>
                <h3>{t('As the doctor wrote it', 'जैसा डॉक्टर ने लिखा')}</h3>
                <p>{p.diagnosis}</p>
                <div className="scroll" tabIndex="0" role="region" aria-label={t('Medicines', 'दवाइयाँ')}>
                  <table>
                    <thead>
                      <tr>
                        <th>{t('Medicine', 'दवा')}</th>
                        <th>{t('Dose', 'मात्रा')}</th>
                        <th>{t('How often', 'कितनी बार')}</th>
                        <th>{t('For', 'कितने दिन')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.medicines.map((m, i) => (
                        <tr key={i}>
                          <td>{m.name}</td>
                          <td>{m.dose}</td>
                          <td>{m.frequency}</td>
                          <td>{m.duration}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {p.advice && <p>{p.advice}</p>}
                <p className="muted">
                  {t('Checked by', 'जाँचा')} {a.doctor_name}, {date(p.published_at, prefs.lang)}
                </p>
              </section>
            )}
            {user.role === 'doctor' && ['checked_in', 'completed'].includes(a.status) && (
              <RxForm key={p?.published_at || 'new'} a={a} done={s.reload} />
            )}
            {ask && (
              <Dialog title={t('Cancel this visit?', 'यह बुकिंग रद्द करें?')} onClose={() => setAsk(false)}>
                <p>
                  {a.payment_status === 'paid' && a.payment_method === 'online'
                    ? soon
                      ? t(
                          'It is less than 2 hours away, so the fee will not be refunded.',
                          '2 घंटे से कम समय बचा है, इसलिए फ़ीस वापस नहीं होगी।',
                        )
                      : t('Your full payment will be refunded.', 'पूरा भुगतान वापस होगा।')
                    : t('Your time will be given to someone else.', 'आपका समय किसी और को दे दिया जाएगा।')}
                </p>
                <button
                  className="btn danger"
                  disabled={busy}
                  onClick={async () => {
                    await act(
                      () => api(`/appointments/${id}/status`, { status: 'cancelled' }),
                      t('Visit cancelled.', 'बुकिंग रद्द हुई।'),
                    );
                    setAsk(false);
                    s.reload();
                  }}
                >
                  {t('Yes, cancel', 'हाँ, रद्द करें')}
                </button>
              </Dialog>
            )}
          </>
        );
      }}
    </State>
  );
}
const blank = () => ({ name: '', dose: '', frequency: '', duration: '' });
function RxForm({ a, done }) {
  const p = a.prescription,
    { cfg, say } = useApp(),
    [busy, act] = useAct(),
    [f, setF] = useState(
      p
        ? { diagnosis: p.diagnosis, medicines: p.medicines, advice: p.advice, follow_up: p.follow_up || '' }
        : { diagnosis: '', medicines: [blank()], advice: '', follow_up: '' },
    ),
    [x, setX] = useState(p ? { en: p.explain_en, hi: p.explain_hi } : null),
    [ok, setOk] = useState(false);
  const up = (o) => {
      setF({ ...f, ...o });
      setX(null);
      setOk(false);
    },
    med = (i, k, v) => up({ medicines: f.medicines.map((m, j) => (i === j ? { ...m, [k]: v } : m)) });
  const photo = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 4e6) return say('Use a photo under 4 MB.', true);
    const image = await new Promise((r) => {
      const R = new FileReader();
      R.onload = () => r(R.result);
      R.readAsDataURL(file);
    });
    const r = await act(() => api('/ai/read-prescription', { image }), 'Photo read. Check every field.');
    if (r)
      up({
        diagnosis: r.diagnosis,
        advice: r.advice,
        medicines: r.medicines.length ? r.medicines : [blank()],
      });
  };
  return (
    <section className="card rxform">
      <div className="row between">
        <h2>{p ? 'Change prescription' : 'Write prescription'}</h2>
        {cfg?.ai && (
          <label className="btn">
            <Camera size={18} aria-hidden />
            Read from photo
            <input
              className="sr"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={photo}
              disabled={busy}
            />
          </label>
        )}
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await act(() => api('/ai/explain', f));
          if (r) setX(r);
        }}
      >
        <Field
          label="Diagnosis"
          value={f.diagnosis}
          onChange={(e) => up({ diagnosis: e.target.value })}
          required
          maxLength="500"
        />
        {f.medicines.map((m, i) => (
          <fieldset className="med" key={i}>
            <legend>Medicine {i + 1}</legend>
            {[
              ['name', 'Name'],
              ['dose', 'Dose'],
              ['frequency', 'How often'],
              ['duration', 'For how long'],
            ].map(([k, l]) => (
              <Field
                key={k}
                label={l}
                value={m[k]}
                aria-invalid={m[k] === 'UNCLEAR' || undefined}
                onChange={(e) => med(i, k, e.target.value)}
                required={k !== 'duration'}
              />
            ))}
            <button
              type="button"
              className="icon"
              aria-label={`Remove medicine ${i + 1}`}
              onClick={() => up({ medicines: f.medicines.filter((_, j) => j !== i) })}
            >
              <Trash2 size={18} />
            </button>
          </fieldset>
        ))}
        <p>
          <button type="button" className="btn" onClick={() => up({ medicines: [...f.medicines, blank()] })}>
            <Plus size={17} aria-hidden />
            Add medicine
          </button>
        </p>
        <Field
          label="Advice"
          as="textarea"
          rows="2"
          value={f.advice}
          onChange={(e) => up({ advice: e.target.value })}
          maxLength="1500"
        />
        <Field
          label="Follow-up date (optional)"
          type="date"
          min={today()}
          value={f.follow_up}
          onChange={(e) => up({ follow_up: e.target.value })}
        />
        <button className="btn primary" disabled={busy}>
          <Sparkles size={17} aria-hidden />
          {busy ? 'Working…' : 'Make plain-words version'}
        </button>
      </form>
      {x && (
        <form
          className="check-box"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act(
                () =>
                  api(`/appointments/${a.id}/prescription`, {
                    ...f,
                    explain_en: x.en,
                    explain_hi: x.hi,
                    checked: ok,
                  }),
                'Prescription sent to the patient.',
              )
            )
              done();
          }}
        >
          <h3>Check what the patient will read</h3>
          <Field
            label="English"
            as="textarea"
            rows="8"
            value={x.en}
            onChange={(e) => {
              setX({ ...x, en: e.target.value });
              setOk(false);
            }}
            required
          />
          <Field
            label="Hindi"
            as="textarea"
            rows="8"
            lang="hi"
            value={x.hi}
            onChange={(e) => {
              setX({ ...x, hi: e.target.value });
              setOk(false);
            }}
            required
          />
          <label className="check">
            <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />I checked the
            medicines, doses and both versions.
          </label>
          <button className="btn primary" disabled={busy || !ok}>
            Send to patient
          </button>
        </form>
      )}
    </section>
  );
}
export function Queue() {
  const { t, prefs, user } = useApp(),
    [day, setDay] = useState(today()),
    s = useLoad(`/appointments?date=${day}`, 15000),
    [busy, act] = useAct(),
    [no, setNo] = useState(null);
  const go = async (a, status, msg) => {
    await act(() => api(`/appointments/${a.id}/status`, { status }), msg);
    setNo(null);
    s.reload();
  };
  return (
    <>
      <Head title={t('Queue', 'कतार')}>
        <Field
          label={t('Date', 'तारीख')}
          type="date"
          value={day}
          onChange={(e) => e.target.value && setDay(e.target.value)}
        />
      </Head>
      <State s={s} empty={t('No bookings on this day.', 'इस दिन कोई बुकिंग नहीं।')}>
        {(d) => (
          <ul className="queue">
            {d.map((a) => (
              <li key={a.id} className={a.status}>
                <span className="tok">{a.token_no || '–'}</span>
                <div>
                  <b>
                    <Link to={`/app/appointments/${a.id}`}>{a.patient_name}</Link>
                  </b>{' '}
                  <Badge s={a.status} />
                  <br />
                  {time(a.starts_at, prefs.lang)} · {a.doctor_name}
                  {a.patient_phone && ` · ${a.patient_phone}`}
                  <br />
                  <span className="muted">{a.reason}</span>
                  {a.access_needs && (
                    <p className="needs">
                      <b>{t('Access needs', 'ज़रूरी मदद')}:</b> {a.access_needs}
                    </p>
                  )}
                  {a.ai_summary && (
                    <p className="note">
                      <b>AI summary:</b> {a.ai_summary}
                    </p>
                  )}
                </div>
                <div className="acts">
                  <span>
                    {rupees(a.amount_paise)} <Badge s={a.payment_status} />
                  </span>
                  {a.status === 'confirmed' && (
                    <>
                      <button
                        className="btn primary"
                        disabled={busy}
                        onClick={() => go(a, 'checked_in', t('Patient checked in.', 'मरीज़ आ गए।'))}
                      >
                        {t('Check in', 'आ गए')}
                      </button>
                      {new Date(a.starts_at) < new Date() && (
                        <button className="btn" disabled={busy} onClick={() => go(a, 'no_show')}>
                          {t('Did not come', 'नहीं आए')}
                        </button>
                      )}
                      <button className="btn danger" onClick={() => setNo(a)}>
                        {t('Cancel', 'रद्द करें')}
                      </button>
                    </>
                  )}
                  {a.status === 'checked_in' &&
                    (user.role === 'doctor' ? (
                      <>
                        <Link className="btn primary" to={`/app/appointments/${a.id}`}>
                          {t('Write prescription', 'पर्ची लिखें')}
                        </Link>
                        {a.ai_consent && !a.ai_summary && <Ai a={a} done={s.reload} />}
                      </>
                    ) : null)}
                  {a.status === 'checked_in' && (
                    <button className="btn" disabled={busy} onClick={() => go(a, 'completed')}>
                      {t('Finish visit', 'विज़िट पूरी')}
                    </button>
                  )}
                  {user.role === 'clinic_admin' &&
                    a.payment_method === 'at_clinic' &&
                    a.payment_status === 'unpaid' &&
                    ['confirmed', 'checked_in', 'completed'].includes(a.status) && (
                      <button
                        className="btn"
                        disabled={busy}
                        onClick={async () => {
                          await act(
                            () => api(`/appointments/${a.id}/cash`, {}),
                            t('Payment recorded.', 'भुगतान दर्ज हुआ।'),
                          );
                          s.reload();
                        }}
                      >
                        {t('Record payment', 'भुगतान दर्ज करें')}
                      </button>
                    )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </State>
      {no && (
        <Dialog title={`Cancel ${no.patient_name}’s visit?`} onClose={() => setNo(null)}>
          <p>
            The patient gets an email.
            {no.payment_status === 'paid' &&
              (no.payment_method === 'online'
                ? ' Their full payment is refunded.'
                : ' Return the money they paid at the clinic.')}
          </p>
          <button
            className="btn danger"
            disabled={busy}
            onClick={() => go(no, 'cancelled', 'Visit cancelled.')}
          >
            Yes, cancel
          </button>
        </Dialog>
      )}
    </>
  );
}
const Ai = ({ a, done }) => {
  const { cfg } = useApp(),
    [busy, act] = useAct();
  return cfg?.ai ? (
    <button
      className="btn"
      disabled={busy}
      onClick={async () => {
        await act(() => api(`/appointments/${a.id}/summary`, {}));
        done();
      }}
    >
      <Sparkles size={16} aria-hidden />
      AI summary
    </button>
  ) : null;
};
export function ClinicHome() {
  const { user, t } = useApp(),
    s = useLoad('/clinic/stats', 30000);
  return (
    <>
      <Head title={user.clinic.name} sub={t('Today at a glance', 'आज की झलक')}>
        <Link className="btn primary" to="/app/queue">
          {t('Open queue', 'कतार खोलें')}
        </Link>
      </Head>
      <State s={s}>
        {(d) => (
          <Stats
            items={[
              [t('Bookings today', 'आज की बुकिंग'), d.today, '/app/queue'],
              [t('Waiting now', 'अभी इंतज़ार में'), d.waiting, '/app/queue'],
              [t('Later days', 'आगे के दिन'), d.upcoming],
              [t('Paid this month', 'इस महीने का भुगतान'), rupees(d.month_paise)],
            ]}
          />
        )}
      </State>
    </>
  );
}
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`,
  mh = (v) => {
    const [h, m] = v.split(':').map(Number);
    return h * 60 + m;
  };
export function Doctors() {
  const { user, t } = useApp(),
    s = useLoad('/clinic/doctors'),
    [edit, setEdit] = useState(null),
    [hours, setHours] = useState(null),
    [busy, act] = useAct(),
    owner = user.role === 'clinic_admin';
  return (
    <>
      <Head title={owner ? t('Doctors', 'डॉक्टर') : t('My hours', 'मेरा समय')}>
        {owner && (
          <button className="btn primary" onClick={() => setEdit({})}>
            <Plus size={18} aria-hidden />
            {t('Add doctor', 'डॉक्टर जोड़ें')}
          </button>
        )}
      </Head>
      <State
        s={s}
        empty={t(
          'No doctors yet. Add one and we email them an invite.',
          'अभी कोई डॉक्टर नहीं। जोड़ें, हम निमंत्रण ईमेल करेंगे।',
        )}
      >
        {(l) => (
          <ul className="grid">
            {l.map((d) => (
              <li className="card" key={d.id}>
                <h3>{d.name}</h3>
                <p>
                  {d.specialty} · {rupees(d.fee_paise)} · {d.slot_minutes} min
                </p>
                <p>
                  {!d.active ? (
                    <span className="badge bad">Off</span>
                  ) : d.joined ? (
                    <span className="badge ok">Joined</span>
                  ) : (
                    <span className="badge warn">Invite sent</span>
                  )}
                </p>
                <ul className="hours">
                  {d.availability.map((h, i) => (
                    <li key={i}>
                      {DAYS[h.weekday]} {hm(h.start_min)} to {hm(h.end_min)}
                    </li>
                  ))}
                </ul>
                <p className="row">
                  <button className="btn" onClick={() => setHours(d)}>
                    {t('Change hours', 'समय बदलें')}
                  </button>
                  {owner && (
                    <button className="btn" onClick={() => setEdit(d)}>
                      {t('Edit', 'बदलें')}
                    </button>
                  )}
                  {owner && !d.joined && (
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() =>
                        act(() => api(`/clinic/doctors/${d.id}/invite`, {}), 'Invite sent again.')
                      }
                    >
                      Send invite again
                    </button>
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </State>
      {edit && (
        <DoctorForm
          d={edit}
          close={(r) => {
            setEdit(null);
            if (r) s.reload();
          }}
        />
      )}
      {hours && (
        <Hours
          d={hours}
          close={(r) => {
            setHours(null);
            if (r) s.reload();
          }}
        />
      )}
    </>
  );
}
function DoctorForm({ d, close }) {
  const { cfg } = useApp(),
    [busy, act] = useAct();
  return (
    <Dialog title={d.id ? 'Edit doctor' : 'Add doctor'} onClose={() => close()}>
      <form
        className="form"
        onSubmit={async (e) => {
          const f = form(e),
            b = {
              ...f,
              languages: f.languages
                .split(',')
                .map((x) => x.trim())
                .filter(Boolean),
              fee_paise: Math.round(Number(f.fee) * 100),
              slot_minutes: Number(f.slot_minutes),
              active: d.id ? !!f.active : true,
            };
          if (
            await act(
              () => api(`/clinic/doctors${d.id ? `/${d.id}` : ''}`, b, d.id ? 'PUT' : 'POST'),
              d.id ? 'Saved.' : 'Doctor added and invited by email.',
            )
          )
            close(true);
        }}
      >
        <Field label="Name" name="name" defaultValue={d.name} required />
        {!d.id && <Field label="Email" name="email" type="email" required />}
        <Field label="Specialty" as="select" name="specialty" defaultValue={d.specialty}>
          {cfg?.specialties.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </Field>
        <Field label="Qualification" name="qualification" defaultValue={d.qualification} />
        <Field
          label="Languages"
          hint="Separate with commas"
          name="languages"
          defaultValue={d.languages?.join(', ') || 'Hindi, English'}
        />
        <Field
          label="Fee in rupees"
          name="fee"
          type="number"
          min="50"
          max="100000"
          defaultValue={d.fee_paise ? d.fee_paise / 100 : 300}
          required
        />
        <Field
          label="Minutes per visit"
          name="slot_minutes"
          type="number"
          min="5"
          max="120"
          defaultValue={d.slot_minutes || 20}
          required
        />
        {d.id && (
          <label className="check">
            <input type="checkbox" name="active" defaultChecked={d.active} />
            Taking new bookings
          </label>
        )}
        <button className="btn primary" disabled={busy}>
          {d.id ? 'Save' : 'Add and invite'}
        </button>
      </form>
    </Dialog>
  );
}
function Hours({ d, close }) {
  const [h, setH] = useState(d.availability),
    [busy, act] = useAct(),
    set = (i, o) => setH(h.map((x, j) => (i === j ? { ...x, ...o } : x)));
  return (
    <Dialog title={`Hours for ${d.name}`} onClose={() => close()}>
      <p className="muted">Existing bookings do not change.</p>
      {h.map((x, i) => (
        <div className="hour" key={i}>
          <Field
            label="Day"
            as="select"
            value={x.weekday}
            onChange={(e) => set(i, { weekday: Number(e.target.value) })}
          >
            {DAYS.map((n, j) => (
              <option key={n} value={j}>
                {n}
              </option>
            ))}
          </Field>
          <Field
            label="From"
            type="time"
            value={hm(x.start_min)}
            onChange={(e) => e.target.value && set(i, { start_min: mh(e.target.value) })}
          />
          <Field
            label="To"
            type="time"
            value={hm(x.end_min)}
            onChange={(e) => e.target.value && set(i, { end_min: mh(e.target.value) })}
          />
          <button
            className="icon"
            aria-label={`Remove ${DAYS[x.weekday]}`}
            onClick={() => setH(h.filter((_, j) => j !== i))}
          >
            <Trash2 size={18} />
          </button>
        </div>
      ))}
      <p className="row">
        <button className="btn" onClick={() => setH([...h, { weekday: 1, start_min: 600, end_min: 1020 }])}>
          <Plus size={17} aria-hidden />
          Add hours
        </button>
        <button
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            if (
              await act(
                () => api(`/clinic/doctors/${d.id}/availability`, { hours: h }, 'PUT'),
                'Hours saved.',
              )
            )
              close(true);
          }}
        >
          Save hours
        </button>
      </p>
    </Dialog>
  );
}
export function ClinicEdit() {
  const s = useLoad('/clinic');
  return <State s={s}>{(c) => <EditForm key={c.id + c.status} c={c} reload={s.reload} />}</State>;
}
function EditForm({ c, reload }) {
  const { refresh } = useApp(),
    [acc, setAcc] = useState(c.accessibility),
    [busy, act] = useAct(),
    rej = c.status === 'rejected';
  return (
    <>
      <Head title="Clinic details" sub={`${c.name}, ${c.city}`}>
        <Badge s={c.status} />
      </Head>
      <form
        className="form two"
        onSubmit={async (e) => {
          const f = form(e);
          if (
            await act(
              () => api('/clinic', { ...f, accessibility: acc, resubmit: rej }, 'PUT'),
              rej ? 'Sent for review again.' : 'Saved.',
            )
          ) {
            refresh();
            reload();
          }
        }}
      >
        {rej && (
          <Field
            label="Registration number"
            name="registration_no"
            defaultValue={c.registration_no}
            required
          />
        )}
        <Field label="Phone" name="phone" defaultValue={c.phone} required />
        <Field label="Address" name="address" defaultValue={c.address} required />
        <div className="span">
          <Field label="About" as="textarea" rows="4" name="about" defaultValue={c.about} />
        </div>
        <div className="span">
          <Checks legend="Access features" options={ACCESS} value={acc} onChange={setAcc} />
        </div>
        <div>
          <button className="btn primary" disabled={busy}>
            {rej ? 'Send for review again' : 'Save'}
          </button>
        </div>
      </form>
    </>
  );
}
export function Plan() {
  const s = useLoad('/clinic', 10000),
    { cfg, refresh } = useApp(),
    [busy, act] = useAct();
  const go = async (u) => {
    const r = await act(() => api(u, {}));
    if (r?.checkout_url) location.assign(r.checkout_url);
    else if (r) {
      s.reload();
      refresh();
    }
  };
  return (
    <State s={s}>
      {(c) => (
        <>
          <Head title="Plan" />
          <div className="card narrow left">
            <h2>{c.plan === 'pro' ? 'You are on Pro' : 'You are on Free'}</h2>
            <p>
              {c.plan === 'pro'
                ? 'Add as many doctors as you need.'
                : `Free has 2 doctors. Pro is ${rupees(cfg?.proPaise || 0)} a month for any number of doctors.`}
            </p>
            {c.plan === 'free' ? (
              <button className="btn primary" disabled={busy} onClick={() => go('/clinic/upgrade')}>
                {cfg?.payments === 'demo' ? 'Upgrade (demo, no real money)' : 'Upgrade to Pro'}
              </button>
            ) : (
              c.has_billing && (
                <button className="btn" disabled={busy} onClick={() => go('/clinic/billing')}>
                  Manage billing
                </button>
              )
            )}
          </div>
        </>
      )}
    </State>
  );
}
export function Requests() {
  const s = useLoad('/requests'),
    [busy, act] = useAct(),
    { t } = useApp();
  return (
    <>
      <Head
        title={t('Requests', 'अनुरोध')}
        sub={t('Your reply goes out by email.', 'आपका जवाब ईमेल से जाएगा।')}
      />
      <State s={s} empty={t('No requests yet.', 'अभी कोई अनुरोध नहीं।')}>
        {(d) => (
          <div className="stack">
            {d.map((r) => (
              <article className="card" key={r.id}>
                <div className="row between">
                  <h2>{r.subject}</h2>
                  <Badge s={r.status} />
                </div>
                <p className="muted">
                  {r.name}, {r.email}, {full(r.created_at)}
                </p>
                <p className="pre">{r.message}</p>
                {r.reply ? (
                  <p className="note pre">
                    <b>Reply:</b> {r.reply}
                  </p>
                ) : (
                  <form
                    onSubmit={async (e) => {
                      const f = form(e);
                      if (await act(() => api(`/requests/${r.id}/reply`, f), 'Reply saved for email.'))
                        s.reload();
                    }}
                  >
                    <Field label="Reply" as="textarea" rows="2" name="reply" required maxLength="3000" />
                    <button className="btn primary" disabled={busy}>
                      Send reply
                    </button>
                  </form>
                )}
              </article>
            ))}
          </div>
        )}
      </State>
    </>
  );
}
export function AdminHome() {
  const s = useLoad('/admin/stats');
  return (
    <>
      <Head title="Overview" />
      <State s={s}>
        {(d) => (
          <>
            {d.pending > 0 && (
              <div className="note warn row between">
                <span>
                  {d.pending} {d.pending === 1 ? 'clinic is' : 'clinics are'} waiting for review.
                </span>
                <Link className="btn primary" to="/app/clinics">
                  Review
                </Link>
              </div>
            )}
            <Stats
              items={[
                ['Live clinics', d.clinics, '/app/clinics'],
                ['Doctors', d.doctors],
                ['Patients', d.patients, '/app/users'],
                ['Bookings', d.bookings],
                ['Fees paid', rupees(d.paid_paise)],
                ['Open requests', d.requests, '/app/requests'],
              ]}
            />
          </>
        )}
      </State>
    </>
  );
}
export function Review() {
  const s = useLoad('/admin/clinics'),
    [busy, act] = useAct(),
    [ask, setAsk] = useState(null),
    [f, setF] = useState('');
  const go = async (c, status, reason) => {
    if (await act(() => api(`/admin/clinics/${c.id}/review`, { status, reason }), `${c.name}: ${status}.`))
      setAsk(null);
    s.reload();
  };
  return (
    <>
      <Head title="Clinics">
        <Field label="Status" as="select" value={f} onChange={(e) => setF(e.target.value)}>
          <option value="">All</option>
          <option value="pending">Waiting for review</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="suspended">Paused</option>
        </Field>
      </Head>
      <State s={s}>
        {(d) => (
          <div className="stack">
            {d
              .filter((c) => !f || c.status === f)
              .map((c) => (
                <article className="card" key={c.id}>
                  <div className="row between">
                    <h2>{c.name}</h2>
                    <Badge s={c.status} />
                  </div>
                  <p>
                    {c.address}, {c.city}
                    <br />
                    Registration: <b>{c.registration_no}</b> · {c.phone} · {c.email}
                    <br />
                    <span className="muted">
                      {c.doctors} doctors · {c.plan} plan · asked on {date(c.created_at)}
                    </span>
                  </p>
                  <p>{c.about}</p>
                  {c.status_reason && <p className="note">Reason: {c.status_reason}</p>}
                  <p className="row">
                    {['pending', 'suspended'].includes(c.status) && (
                      <button className="btn primary" disabled={busy} onClick={() => go(c, 'approved')}>
                        {c.status === 'pending' ? 'Approve' : 'Make live again'}
                      </button>
                    )}
                    {c.status === 'pending' && (
                      <button className="btn danger" onClick={() => setAsk([c, 'rejected'])}>
                        Reject
                      </button>
                    )}
                    {c.status === 'approved' && (
                      <button className="btn danger" onClick={() => setAsk([c, 'suspended'])}>
                        Pause
                      </button>
                    )}
                  </p>
                </article>
              ))}
          </div>
        )}
      </State>
      {ask && (
        <Dialog
          title={`${ask[1] === 'rejected' ? 'Reject' : 'Pause'} ${ask[0].name}?`}
          onClose={() => setAsk(null)}
        >
          <form
            onSubmit={(e) => {
              const x = form(e);
              go(ask[0], ask[1], x.reason);
            }}
          >
            <Field
              label="Reason"
              hint="The clinic gets this by email."
              as="textarea"
              rows="3"
              name="reason"
              required
              maxLength="500"
            />
            <button className="btn danger" disabled={busy}>
              {ask[1] === 'rejected' ? 'Reject clinic' : 'Pause clinic'}
            </button>
          </form>
        </Dialog>
      )}
    </>
  );
}
const Table = ({ label, head, children }) => (
  <div className="scroll" tabIndex="0" role="region" aria-label={label}>
    <table>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  </div>
);
export function Users() {
  const s = useLoad('/admin/users'),
    { user } = useApp(),
    [busy, act] = useAct(),
    [k, setK] = useState('');
  return (
    <>
      <Head title="Users">
        <Field label="Search" type="search" value={k} onChange={(e) => setK(e.target.value)} />
      </Head>
      <State s={s}>
        {(d) => (
          <Table label="Users" head={['Name', 'Email', 'Role', 'Clinic', 'Account']}>
            {d
              .filter((u) => `${u.name} ${u.email}`.toLowerCase().includes(k.toLowerCase()))
              .map((u) => (
                <tr key={u.id}>
                  <td>{u.name}</td>
                  <td>{u.email}</td>
                  <td>{u.role.replace('_', ' ')}</td>
                  <td>{u.clinic_name}</td>
                  <td>
                    {u.id === user.id ? (
                      'You'
                    ) : (
                      <button
                        className="btn"
                        disabled={busy}
                        aria-label={`Turn ${u.active ? 'off' : 'on'} ${u.name}`}
                        onClick={async () => {
                          await act(
                            () => api(`/admin/users/${u.id}/active`, { active: !u.active }),
                            'Saved.',
                          );
                          s.reload();
                        }}
                      >
                        {u.active ? 'Turn off' : 'Turn on'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
          </Table>
        )}
      </State>
    </>
  );
}
export function Emails() {
  const s = useLoad('/admin/emails'),
    [busy, act] = useAct();
  return (
    <>
      <Head title="Emails">
        <button
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            await act(() => api('/admin/emails/test', {}), 'Test email sent. Check your inbox.');
            s.reload();
          }}
        >
          {busy ? 'Sending…' : 'Send test email'}
        </button>
      </Head>
      <State s={s}>
        {(d) => (
          <>
            {!d.on && (
              <p className="note warn">
                Email sending is not set up yet. Emails are saved here. Add the Gmail app password as
                SMTP_PASS in the .env file, restart the app, then send a test.
              </p>
            )}
            {!d.rows.length ? (
              <p className="empty">No emails yet.</p>
            ) : (
              <Table label="Emails" head={['When', 'To', 'Subject', 'Status']}>
                {d.rows.map((m) => (
                  <tr key={m.id}>
                    <td>{full(m.created_at)}</td>
                    <td>{m.to_email}</td>
                    <td>
                      {m.body ? (
                        <details>
                          <summary>{m.subject}</summary>
                          <p className="pre">{m.body}</p>
                        </details>
                      ) : (
                        m.subject
                      )}
                      {m.last_error && (
                        <>
                          <br />
                          <small>{m.last_error}</small>
                        </>
                      )}
                    </td>
                    <td>
                      <Badge s={m.status} />
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </>
        )}
      </State>
    </>
  );
}
export function Audit() {
  const s = useLoad('/admin/audit');
  return (
    <>
      <Head title="Activity" />
      <State s={s} empty="Nothing yet.">
        {(d) => (
          <Table label="Activity" head={['When', 'Who', 'What', 'Clinic']}>
            {d.map((l) => (
              <tr key={l.id}>
                <td>{full(l.created_at)}</td>
                <td>{l.actor}</td>
                <td>{l.action}</td>
                <td>{l.clinic}</td>
              </tr>
            ))}
          </Table>
        )}
      </State>
    </>
  );
}
