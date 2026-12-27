import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, MessageCircle, Phone, Send, X } from 'lucide-react';
import { api, Badge, date, rupees, time, useApp, VoiceButton } from './lib.jsx';

const ASK = [
  ['I need a doctor', 'मुझे डॉक्टर चाहिए'],
  ['Where is my token?', 'मेरा टोकन कहाँ है?'],
  ['How do refunds work?', 'पैसे वापस कैसे मिलते हैं?'],
  ['Add my clinic', 'मेरा क्लिनिक जोड़ें'],
];
export default function Chat() {
  const { t, prefs, user, cfg } = useApp(),
    [open, setOpen] = useState(false),
    [list, setList] = useState([]),
    [text, setText] = useState(''),
    [busy, setBusy] = useState(false),
    end = useRef(),
    input = useRef(),
    btn = useRef(),
    loc = useLocation(),
    who = user?.id;
  useEffect(() => {
    setList([]);
  }, [who]); // never show one person's chat to the next
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [list, busy]);
  useEffect(() => {
    if (window.innerWidth < 640) setOpen(false);
  }, [loc.pathname]);
  const close = () => {
    setOpen(false);
    setTimeout(() => btn.current?.focus(), 0);
  };
  const send = async (v) => {
    v = v.trim();
    if (!v || busy) return;
    const next = [...list, { role: 'user', content: v }];
    setList(next);
    setText('');
    setBusy(true);
    try {
      const r = await api('/ai/chat', {
        messages: next
          .filter((m) => !m.error)
          .slice(-9)
          .map(({ role, content }) => ({ role, content: content.slice(0, 1000) })),
        lang: prefs.lang,
      });
      setList((l) => [...l, { role: 'assistant', content: r.reply, ...r }]);
    } catch (e) {
      setList((l) => [...l, { role: 'assistant', content: e.message, error: true }]);
    } finally {
      setBusy(false);
    }
  };
  const go = {
    clinics: ['/clinics', 'See all clinics', 'सभी क्लिनिक देखें'],
    my_visits: user
      ? ['/app', 'Open my visits', 'मेरी बुकिंग खोलें']
      : ['/login?next=/app', 'Sign in to see visits', 'बुकिंग देखने के लिए साइन इन करें'],
    join_clinic: ['/for-clinics', 'Open the clinic form', 'क्लिनिक फ़ॉर्म खोलें'],
    contact: ['/#contact', 'Send a request', 'अनुरोध भेजें'],
    sign_in: ['/login', 'Sign in', 'साइन इन'],
  };
  if (!open)
    return (
      <button ref={btn} className="chat-open" onClick={() => setOpen(true)}>
        <MessageCircle size={24} aria-hidden />
        <span>{t('Ask Saathi', 'साथी से पूछें')}</span>
      </button>
    );
  return (
    <section
      className="chat"
      role="dialog"
      aria-label={t('Chat with Saathi', 'साथी से बातचीत')}
      onKeyDown={(e) => e.key === 'Escape' && close()}
    >
      <header>
        <div>
          <h2>{t('Saathi', 'साथी')}</h2>
          <small>
            {cfg?.ai
              ? t('AI helper. Not a doctor.', 'AI सहायक। डॉक्टर नहीं।')
              : t('Quick helper. Not a doctor.', 'सहायक। डॉक्टर नहीं।')}
          </small>
        </div>
        <button className="icon" aria-label={t('Close chat', 'चैट बंद करें')} onClick={close}>
          <X />
        </button>
      </header>
      <div className="chat-log" role="log" aria-live="polite" tabIndex="0" aria-label={t('Messages', 'संदेश')}>
        <div className="msg">
          {t(
            'Hello! Tell me what is wrong, or ask about booking.',
            'नमस्ते! अपनी परेशानी बताएँ, या बुकिंग के बारे में पूछें।',
          )}
        </div>
        {!list.length && (
          <div className="chips">
            {ASK.map(([a, b]) => (
              <button key={a} onClick={() => send(t(a, b))}>
                {t(a, b)}
              </button>
            ))}
          </div>
        )}
        {list.map((m, i) => (
          <div
            key={i}
            className={`msg ${m.role === 'user' ? 'me' : ''} ${m.emergency || m.error ? 'alert' : ''}`}
          >
            <span className="sr">{m.role === 'user' ? t('You:', 'आप:') : t('Saathi:', 'साथी:')} </span>
            {m.content}
            {m.emergency && (
              <p className="row">
                <a className="btn danger" href="tel:112">
                  <Phone size={17} aria-hidden />
                  112
                </a>
                <a className="btn danger" href="tel:108">
                  <Phone size={17} aria-hidden />
                  108
                </a>
              </p>
            )}
            {m.doctors?.map((d) => (
              <Link className="doc-row" key={d.id} to={`/clinics/${d.slug}?doctor=${d.id}`}>
                <span>
                  <b>{d.name}</b>
                  <br />
                  {d.specialty}, {d.city}
                </span>
                <span>
                  {rupees(d.fee_paise)} <ArrowRight size={16} aria-hidden />
                </span>
              </Link>
            ))}
            {m.doctors && !m.doctors.length && (
              <p>
                {t('No doctor of this kind has joined yet.', 'इस तरह का कोई डॉक्टर अभी नहीं जुड़ा है।')}{' '}
                <Link to="/clinics">{t('See all clinics', 'सभी क्लिनिक देखें')}</Link>
              </p>
            )}
            {m.visits?.map((v) => (
              <Link className="doc-row" key={v.id} to={`/app/appointments/${v.id}`}>
                <span>
                  <b>{v.doctor_name}</b>
                  <br />
                  {date(v.starts_at, prefs.lang)}, {time(v.starts_at, prefs.lang)}
                  {v.token_no && ` · ${t('Token', 'टोकन')} ${v.token_no}`}
                </span>
                <Badge s={v.status} />
              </Link>
            ))}
            {go[m.action] && (
              <p>
                <Link className="btn" to={go[m.action][0]}>
                  {t(go[m.action][1], go[m.action][2])}
                </Link>
              </p>
            )}
          </div>
        ))}
        {busy && (
          <div className="msg typing" aria-label={t('Saathi is writing', 'साथी लिख रहा है')}>
            <i />
            <i />
            <i />
          </div>
        )}
        <div ref={end} />
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <VoiceButton onText={send} />
        <label className="sr" htmlFor="chat-in">
          {t('Your message', 'आपका संदेश')}
        </label>
        <input
          id="chat-in"
          ref={input}
          value={text}
          maxLength="1000"
          autoComplete="off"
          placeholder={t('Type here', 'यहाँ लिखें')}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="btn primary" disabled={busy || !text.trim()} aria-label={t('Send', 'भेजें')}>
          <Send size={19} />
        </button>
      </form>
    </section>
  );
}
