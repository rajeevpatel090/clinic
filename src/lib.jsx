import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Mic, Square, Volume2, X } from 'lucide-react';

export async function api(url, body, method) {
  let r;
  try {
    r = await fetch(`/api${url}`, {
      method: method || (body ? 'POST' : 'GET'),
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('No connection. Check your internet and try again.');
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok)
    throw Object.assign(new Error(d.error || 'Something went wrong. Please try again.'), {
      status: r.status,
    });
  return d;
}
const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);
const read = (k, d) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? d;
  } catch {
    return d;
  }
};
export function AppProvider({ children }) {
  const [user, setUser] = useState(undefined),
    [cfg, setCfg] = useState(null),
    [toast, setToast] = useState(null);
  const [prefs, setPrefs] = useState(() => ({
    lang: 'en',
    size: 0,
    contrast: false,
    ...read('ss_prefs', {}),
  }));
  const refresh = useCallback(
    () =>
      api('/me')
        .then((r) => setUser(r.user))
        .catch(() => setUser(null)),
    [],
  );
  useEffect(() => {
    refresh();
    api('/config')
      .then(setCfg)
      .catch(() => setCfg({ specialties: [], payments: 'off' }));
  }, [refresh]);
  useEffect(() => {
    const h = document.documentElement;
    h.lang = prefs.lang;
    h.style.fontSize = `${100 + prefs.size * 12.5}%`;
    h.dataset.contrast = prefs.contrast ? 'high' : '';
    try {
      localStorage.setItem('ss_prefs', JSON.stringify(prefs));
    } catch {
      /* private mode */
    }
  }, [prefs]);
  useEffect(() => {
    if (toast && !toast.bad) {
      const t = setTimeout(() => setToast(null), 5000);
      return () => clearTimeout(t);
    }
  }, [toast]);
  const t = (en, hi) => (prefs.lang === 'hi' && hi ? hi : en);
  const say = (msg, bad) => setToast({ msg, bad });
  return (
    <Ctx.Provider
      value={{
        user,
        setUser,
        refresh,
        cfg,
        prefs,
        setPrefs: (p) => setPrefs((o) => ({ ...o, ...p })),
        t,
        say,
      }}
    >
      {children}
      <div className="toast-wrap" role="status" aria-live="polite">
        {toast && (
          <div className={`toast ${toast.bad ? 'bad' : ''}`}>
            {toast.msg}
            <button className="icon" aria-label="Close message" onClick={() => setToast(null)}>
              <X size={18} />
            </button>
          </div>
        )}
      </div>
    </Ctx.Provider>
  );
}
export function useLoad(url, every) {
  const [s, set] = useState({ loading: true }),
    latest = useRef(url);
  latest.current = url;
  const reload = useCallback(() => {
    if (!url) return Promise.resolve();
    return api(url)
      .then((data) => latest.current === url && set({ data }))
      .catch((error) => latest.current === url && set((o) => ({ data: o.data, error })));
  }, [url]);
  useEffect(() => {
    set({ loading: true });
    reload();
    if (every) {
      const t = setInterval(() => !document.hidden && reload(), every);
      return () => clearInterval(t);
    }
  }, [reload, every]);
  return { ...s, reload };
}
export function useAct() {
  const { say } = useApp(),
    [busy, setBusy] = useState(false),
    lock = useRef(false);
  return [
    busy,
    async (fn, ok) => {
      if (lock.current) return;
      lock.current = true;
      setBusy(true);
      try {
        const r = await fn();
        if (ok) say(ok);
        return r ?? true;
      } catch (e) {
        say(e.message, true);
      } finally {
        lock.current = false;
        setBusy(false);
      }
    },
  ];
}
export const State = ({ s, empty, children }) => {
  const { t } = useApp();
  return s.data === undefined ? (
    s.error ? (
      <div className="empty" role="alert">
        <p>{s.error.message}</p>
        <button className="btn" onClick={s.reload}>
          {t('Try again', 'फिर कोशिश करें')}
        </button>
      </div>
    ) : (
      <p className="empty" role="status">
        {t('Loading…', 'लोड हो रहा है…')}
      </p>
    )
  ) : empty && Array.isArray(s.data) && !s.data.length ? (
    <div className="empty">{empty}</div>
  ) : (
    children(s.data)
  );
};
export const rupees = (p) => `₹${(p / 100).toLocaleString('en-IN')}`;
const fmt = (o) => (d, lang) =>
  new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', { timeZone: 'Asia/Kolkata', ...o }).format(
    new Date(d),
  );
export const time = fmt({ hour: 'numeric', minute: '2-digit' }),
  date = fmt({ weekday: 'short', day: 'numeric', month: 'short' }),
  full = fmt({ day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
export const today = (n = 0) => new Date(Date.now() + 19800e3 + n * 864e5).toISOString().slice(0, 10);
const ST = {
  pending_payment: ['Payment needed', 'भुगतान बाकी', 'warn'],
  confirmed: ['Confirmed', 'पक्का', 'ok'],
  checked_in: ['At the clinic', 'क्लिनिक में', 'info'],
  completed: ['Completed', 'पूरा हुआ', ''],
  cancelled: ['Cancelled', 'रद्द', 'bad'],
  expired: ['Expired', 'समय समाप्त', 'bad'],
  no_show: ['Did not come', 'नहीं आए', 'bad'],
  pending: ['Waiting for review', 'समीक्षा बाकी', 'warn'],
  approved: ['Approved', 'स्वीकृत', 'ok'],
  rejected: ['Rejected', 'अस्वीकृत', 'bad'],
  suspended: ['Paused', 'रोका गया', 'bad'],
  paid: ['Paid', 'भुगतान हुआ', 'ok'],
  unpaid: ['Not paid', 'भुगतान नहीं हुआ', 'warn'],
  refund_pending: ['Refund in progress', 'वापसी जारी', 'info'],
  refunded: ['Refunded', 'पैसे वापस', ''],
  open: ['Open', 'खुला', 'warn'],
  answered: ['Answered', 'जवाब दिया', 'ok'],
  sent: ['Sent', 'भेजा', 'ok'],
  queued: ['Saved', 'सहेजा', 'warn'],
  sending: ['Sending', '', 'info'],
  failed: ['Failed', 'विफल', 'bad'],
};
export const Badge = ({ s }) => {
  const { t } = useApp(),
    x = ST[s] || [s, s, ''];
  return <span className={`badge ${x[2]}`}>{t(x[0], x[1])}</span>;
};
export const Field = ({ label, hint, as: As = 'input', children, ...p }) => (
  <label className="field">
    <span>{label}</span>
    {hint && <small>{hint}</small>}
    <As {...p}>{children}</As>
  </label>
);
export const form = (e) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget));
};
export const Checks = ({ legend, options, value, onChange }) => (
  <fieldset className="checks">
    <legend>{legend}</legend>
    {options.map((o) => (
      <label key={o}>
        <input
          type="checkbox"
          checked={value.includes(o)}
          onChange={(e) => onChange(e.target.checked ? [...value, o] : value.filter((x) => x !== o))}
        />
        {o}
      </label>
    ))}
  </fieldset>
);
export const ACCESS = [
  'Wheelchair ramp',
  'Lift',
  'Sign language',
  'Audio guidance',
  'Large-print forms',
  'Quiet waiting area',
  'Hindi support',
];
export function Dialog({ title, onClose, children }) {
  const r = useRef();
  useEffect(() => {
    const d = r.current;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={r}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="row between">
        <h2>{title}</h2>
        <button type="button" className="icon" aria-label="Close" onClick={onClose}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function VoiceButton({ onText }) {
  const { prefs, t, say } = useApp(),
    [on, setOn] = useState(false),
    ref = useRef();
  useEffect(() => () => ref.current?.abort(), []);
  const go = () => {
    if (on) return ref.current?.stop();
    const R = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!R)
      return say(
        t(
          'This browser cannot listen. Use Chrome or Edge, or type instead.',
          'यह ब्राउज़र सुन नहीं सकता। Chrome या Edge इस्तेमाल करें, या लिखें।',
        ),
        true,
      );
    const r = (ref.current = new R());
    r.lang = prefs.lang === 'hi' ? 'hi-IN' : 'en-IN';
    r.interimResults = false;
    r.onresult = (e) => onText([...e.results].map((x) => x[0].transcript).join(' '));
    r.onend = () => setOn(false);
    r.onerror = (e) => {
      setOn(false);
      if (e.error !== 'aborted')
        say(
          e.error === 'not-allowed'
            ? t('Allow the microphone, or type instead.', 'माइक्रोफ़ोन की अनुमति दें, या लिखें।')
            : t('I did not hear that. Try again.', 'सुनाई नहीं दिया। फिर कोशिश करें।'),
          true,
        );
    };
    r.start();
    setOn(true);
  };
  return (
    <button type="button" className={`mic ${on ? 'on' : ''}`} onClick={go} aria-pressed={on}>
      {on ? <Square size={22} /> : <Mic size={24} />}
      <span>{on ? t('Listening… tap to stop', 'सुन रहे हैं… रोकने के लिए दबाएँ') : t('Speak', 'बोलें')}</span>
    </button>
  );
}
export function Listen({ text, lang, label }) {
  const { t, say } = useApp(),
    [on, setOn] = useState(false);
  useEffect(() => () => window.speechSynthesis?.cancel(), []);
  const go = () => {
    const s = window.speechSynthesis;
    if (!s) return say(t('This browser cannot read aloud.', 'यह ब्राउज़र पढ़कर नहीं सुना सकता।'), true);
    if (on) {
      s.cancel();
      return setOn(false);
    }
    const v = s.getVoices().find((x) => x.lang.toLowerCase().startsWith(lang));
    if (lang === 'hi' && s.getVoices().length && !v)
      return say(
        t(
          'No Hindi voice on this device. Add one in your device settings.',
          'इस डिवाइस पर हिंदी आवाज़ नहीं है। सेटिंग में जोड़ें।',
        ),
        true,
      );
    s.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
    if (v) u.voice = v;
    u.rate = 0.9;
    u.onend = u.onerror = () => setOn(false);
    s.speak(u);
    setOn(true);
  };
  return (
    <button type="button" className="btn primary" onClick={go} aria-pressed={on}>
      {on ? <Square size={18} /> : <Volume2 size={20} />}
      {on ? t('Stop', 'रोकें') : label}
    </button>
  );
}
