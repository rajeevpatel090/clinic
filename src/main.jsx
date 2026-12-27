import '@fontsource/mukta/400.css';
import '@fontsource/mukta/600.css';
import '@fontsource/baloo-2/700.css';
import './styles.css';
import { Component, lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  BrowserRouter,
  Link,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { Contrast, Languages, LogOut, Menu, X } from 'lucide-react';
import { api, AppProvider, useAct, useApp } from './lib.jsx';
import * as P from './Public.jsx';
const load = () => import('./Work.jsx'),
  Work = lazy(async () => {
    const W = await load();
    return { default: (p) => <WorkPage W={W} {...p} /> };
  });
const Chat = lazy(() => import('./Chat.jsx'));

const NAV = {
  patient: [
    ['/app', 'My visits', 'मेरी बुकिंग'],
    ['/clinics', 'Find a clinic', 'क्लिनिक खोजें'],
  ],
  clinic_admin: [
    ['/app', 'Overview', 'सारांश'],
    ['/app/queue', 'Queue', 'कतार'],
    ['/app/doctors', 'Doctors', 'डॉक्टर'],
    ['/app/requests', 'Requests', 'अनुरोध'],
    ['/app/clinic', 'Clinic', 'क्लिनिक'],
    ['/app/plan', 'Plan', 'प्लान'],
  ],
  doctor: [
    ['/app', 'Queue', 'कतार'],
    ['/app/doctors', 'My hours', 'मेरा समय'],
  ],
  super_admin: [
    ['/app', 'Overview', 'सारांश'],
    ['/app/clinics', 'Clinics', 'क्लिनिक'],
    ['/app/requests', 'Requests', 'अनुरोध'],
    ['/app/users', 'Users', 'लोग'],
    ['/app/emails', 'Emails', 'ईमेल'],
    ['/app/audit', 'Activity', 'गतिविधि'],
  ],
};
function Header() {
  const { t, user, setUser, prefs, setPrefs } = useApp(),
    [open, setOpen] = useState(false),
    loc = useLocation(),
    nav = useNavigate(),
    [busy, act] = useAct();
  useEffect(() => setOpen(false), [loc]);
  const links = user
    ? NAV[user.role]
    : [
        ['/clinics', 'Clinics', 'क्लिनिक'],
        ['/#how', 'How it works', 'कैसे काम करता है'],
        ['/for-clinics', 'For clinics', 'क्लिनिक के लिए'],
        ['/#faq', 'Questions', 'सवाल'],
        ['/#contact', 'Contact', 'संपर्क'],
      ];
  return (
    <header className="top">
      <a className="skip" href="#main">
        {t('Skip to content', 'सीधे सामग्री पर जाएँ')}
      </a>
      <div className="tools">
        <div className="wrap row">
          <button
            onClick={() => setPrefs({ lang: prefs.lang === 'hi' ? 'en' : 'hi' })}
            lang={prefs.lang === 'hi' ? 'en' : 'hi'}
          >
            <Languages size={17} aria-hidden />
            {prefs.lang === 'hi' ? 'English' : 'हिंदी'}
          </button>
          <button onClick={() => setPrefs({ size: (prefs.size + 1) % 4 })}>
            <b aria-hidden>A+</b>
            {t('Text size', 'अक्षर')}
            <span className="sr"> {prefs.size + 1}/4</span>
          </button>
          <button aria-pressed={prefs.contrast} onClick={() => setPrefs({ contrast: !prefs.contrast })}>
            <Contrast size={17} aria-hidden />
            {t('Contrast', 'कंट्रास्ट')}
          </button>
        </div>
      </div>
      <div className="wrap bar">
        <Link className="brand" to="/">
          <img src="/favicon.svg" alt="" width="36" height="36" />
          SehatSaathi
        </Link>
        <button
          className="icon menu"
          aria-expanded={open}
          aria-controls="nav"
          aria-label={t('Menu', 'मेन्यू')}
          onClick={() => setOpen(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
        <nav id="nav" className={open ? 'open' : ''} aria-label={t('Main', 'मुख्य')}>
          {links.map(([to, a, b]) =>
            to.includes('#') ? (
              <a key={to} href={to}>
                {t(a, b)}
              </a>
            ) : (
              <NavLink key={to} to={to} end>
                {t(a, b)}
              </NavLink>
            ),
          )}
          {user ? (
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await api('/logout', {});
                  setUser(null);
                  nav('/');
                })
              }
            >
              <LogOut size={17} aria-hidden />
              {t('Sign out', 'साइन आउट')}
            </button>
          ) : (
            user === null && (
              <>
                <Link to="/login">{t('Sign in', 'साइन इन')}</Link>
                <Link className="btn primary" to="/signup">
                  {t('Create account', 'खाता बनाएँ')}
                </Link>
              </>
            )
          )}
        </nav>
      </div>
    </header>
  );
}
function Page() {
  const loc = useLocation(),
    main = useRef(),
    first = useRef(true);
  useEffect(() => {
    if (loc.hash) {
      const go = () => document.getElementById(loc.hash.slice(1))?.scrollIntoView();
      const x = setTimeout(go, 150);
      return () => clearTimeout(x);
    }
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo(0, 0);
    main.current.focus({ preventScroll: true });
    const x = setTimeout(() => {
      const h = main.current?.querySelector('h1')?.textContent;
      document.title = h && loc.pathname !== '/' ? `${h} | SehatSaathi` : 'SehatSaathi';
    }, 300);
    return () => clearTimeout(x);
  }, [loc.pathname, loc.hash]);
  const { t } = useApp();
  return (
    <>
      <Header />
      <main id="main" tabIndex="-1" ref={main}>
        <Routes>
          <Route path="/" element={<P.Home />} />
          <Route path="/clinics" element={<P.Clinics />} />
          <Route path="/clinics/:slug" element={<P.Clinic />} />
          <Route path="/for-clinics" element={<P.Apply />} />
          <Route path="/login" element={<P.Login />} />
          <Route path="/signup" element={<P.Signup />} />
          <Route path="/forgot" element={<P.Forgot />} />
          <Route path="/reset" element={<P.TokenPage kind="reset" />} />
          <Route path="/verify" element={<P.TokenPage kind="verify" />} />
          <Route path="/invite" element={<P.TokenPage kind="invite" />} />
          <Route path="/privacy" element={<P.Privacy />} />
          <Route path="/app" element={<Guard page="home" />} />
          <Route path="/app/appointments/:id" element={<Guard page="visit" />} />
          <Route path="/app/:page" element={<Guard />} />
          <Route
            path="*"
            element={
              <div className="wrap page">
                <h1>{t('Page not found', 'पेज नहीं मिला')}</h1>
                <Link className="btn primary" to="/">
                  {t('Go home', 'होम पर जाएँ')}
                </Link>
              </div>
            }
          />
        </Routes>
      </main>
      <footer>
        <div className="wrap row between">
          <p>{t('Not for emergencies. Call 112 or 108.', 'आपातकाल के लिए नहीं। 112 या 108 पर कॉल करें।')}</p>
          <p>
            <Link to="/privacy">{t('Privacy and safety', 'गोपनीयता और सुरक्षा')}</Link>
          </p>
        </div>
      </footer>
      <Suspense fallback={null}>
        <Chat />
      </Suspense>
    </>
  );
}
function Guard({ page }) {
  const { user, t } = useApp(),
    loc = useLocation(),
    p = page || loc.pathname.split('/')[2];
  if (user === undefined)
    return (
      <p className="empty" role="status">
        {t('Loading…', 'लोड हो रहा है…')}
      </p>
    );
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return (
    <Suspense
      fallback={
        <p className="empty" role="status">
          {t('Loading…', 'लोड हो रहा है…')}
        </p>
      }
    >
      <Work p={p} user={user} />
    </Suspense>
  );
}
function WorkPage({ W, p, user }) {
  const X = (
    p === 'visit'
      ? { patient: W.Visit, doctor: W.Visit, clinic_admin: W.Visit }
      : {
          home: { patient: W.Visits, clinic_admin: W.ClinicHome, doctor: W.Queue, super_admin: W.AdminHome },
          queue: { clinic_admin: W.Queue, doctor: W.Queue },
          doctors: { clinic_admin: W.Doctors, doctor: W.Doctors },
          clinic: { clinic_admin: W.ClinicEdit },
          plan: { clinic_admin: W.Plan },
          requests: { clinic_admin: W.Requests, super_admin: W.Requests },
          clinics: { super_admin: W.Review },
          users: { super_admin: W.Users },
          emails: { super_admin: W.Emails },
          audit: { super_admin: W.Audit },
        }[p]
  )?.[user.role];
  return (
    <div className="wrap page">
      <W.Notices />
      {X ? <X /> : <Navigate to="/app" replace />}
    </div>
  );
}
class Catch extends Component {
  state = {};
  static getDerivedStateFromError() {
    return { bad: true };
  }
  componentDidCatch(e) {
    console.error(e);
  }
  render() {
    return this.state.bad ? (
      <div className="wrap page">
        <h1>Something went wrong</h1>
        <a className="btn primary" href="/">
          Reload
        </a>
      </div>
    ) : (
      this.props.children
    );
  }
}
createRoot(document.getElementById('root')).render(
  <Catch>
    <AppProvider>
      <BrowserRouter>
        <Page />
      </BrowserRouter>
    </AppProvider>
  </Catch>,
);
