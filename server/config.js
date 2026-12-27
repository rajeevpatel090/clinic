import fs from 'node:fs';
if (process.env.NODE_ENV !== 'test' && fs.existsSync('.env')) process.loadEnvFile('.env');
const e = process.env;
export const isProd = e.NODE_ENV === 'production' || !!e.APP_NAME; // Embarko sets APP_NAME
export const config = {
  port: Number(e.PORT || 4000),
  appUrl: (
    e.APP_URL || (e.APP_NAME ? `https://${e.APP_NAME}.embarko.app` : `http://localhost:${e.PORT || 4000}`)
  ).replace(/\/$/, ''),
  demo: e.DEMO_MODE ? e.DEMO_MODE === 'true' : !isProd,
  stripeKey: e.STRIPE_SECRET_KEY || '',
  stripeWebhook: e.STRIPE_WEBHOOK_SECRET || '',
  proPaise: Number(e.PRO_PLAN_PAISE || 99900),
  geminiKey: e.GEMINI_API_KEY || '',
  geminiModel: e.GEMINI_MODEL || '',
  aiKey: e.ANTHROPIC_API_KEY || '',
  aiModel: e.AI_MODEL || 'claude-opus-5-6',
  mailFrom: e.MAIL_FROM || e.SMTP_USER || '',
  resendKey: e.RESEND_API_KEY || '',
  smtp:
    e.SMTP_USER && e.SMTP_PASS
      ? {
          host: e.SMTP_HOST || 'smtp.gmail.com',
          port: Number(e.SMTP_PORT || 465),
          user: e.SMTP_USER,
          pass: e.SMTP_PASS.replace(/\s/g, ''),
        }
      : null,
  cronSecret: e.CRON_SECRET || '',
  adminEmail: (e.ADMIN_EMAIL || '').trim().toLowerCase(),
  adminPassword: e.ADMIN_PASSWORD || '',
};
export const aiOn = () => !!(config.geminiKey || config.aiKey);
export const mailOn = () => !!(config.resendKey || config.smtp);
