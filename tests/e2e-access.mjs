// Axe scan of every page, and no sideways scrolling on a small phone with the largest text.
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';
const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  B = process.env.BASE || 'http://localhost:4100',
  b = await chromium.launch({ channel: 'chrome' });
let bad = 0,
  n = 0;
const JOBS = {
  '': ['/', '/clinics', '/clinics/aarogya-demo', '/for-clinics', '/login', '/signup', '/forgot', '/privacy'],
  patient: ['/app', 'VISIT'],
  clinic1: ['/app', '/app/queue', '/app/doctors', '/app/requests', '/app/clinic', '/app/plan'],
  meera: ['/app', '/app/doctors', 'VISIT'],
  admin: ['/app', '/app/clinics', '/app/requests', '/app/users', '/app/emails', '/app/audit'],
};
const run = async ([who, urls]) => {
  const c = await b.newContext();
  if (who) {
    const r = await c.request.post(`${B}/api/login`, {
      data: { email: `${who}@example.com`, password: 'Demo@12345' },
    });
    if (!r.ok()) throw new Error(`login ${who}`);
  }
  const list = await (await c.request.get(`${B}/api/appointments`)).json();
  const p = await c.newPage();
  await p.goto(B);
  for (let u of urls) {
    if (u === 'VISIT') u = `/app/appointments/${list.find((a) => a.has_rx).id}`;
    for (const [w, prefs] of [
      [1280, { lang: 'en', size: 0 }],
      [360, { lang: 'hi', size: 3 }],
      [1280, { lang: 'en', size: 0, contrast: true }],
    ]) {
      await p.setViewportSize({ width: w, height: 800 });
      await p.evaluate((x) => localStorage.setItem('ss_prefs', JSON.stringify(x)), prefs);
      await p.goto(B + u);
      await p.waitForLoadState('networkidle');
      if (u === '/login') await p.locator('.chat-open').click();
      await p.addScriptTag({ path: axe });
      const r = await p.evaluate(async () => ({
        v: (
          await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })
        ).violations.map(
          (x) =>
            `${x.id}: ${x.nodes
              .slice(0, 3)
              .map((y) => y.html.slice(0, 110))
              .join(' | ')}`,
        ),
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }));
      n++;
      if (r.v.length || r.over > 0) {
        bad++;
        console.log(
          'FAIL',
          who || 'visitor',
          u,
          w,
          prefs.contrast ? 'contrast' : prefs.lang,
          r.over > 0 ? `overflow ${r.over}px` : '',
          r.v.join('\n   '),
        );
      }
    }
  }
};
try {
  await Promise.all(Object.entries(JOBS).map(run));
} finally {
  await b.close();
}
console.log(`${n} page views checked, ${bad} with problems`);
process.exit(bad ? 1 : 0);
