# SehatSaathi

SehatSaathi ("health companion") is a clinic booking web app for people who find forms and prescriptions hard to read. Patients say what is wrong in Hindi or English, book a doctor, and hear their prescription in plain words.

**Live demo:** https://sehatsaathi.embarko.app (made-up data, no real payments)

![SehatSaathi home page](docs/home.png)

## The problem

- Booking needs typing, and forms are often only in English.
- Prescriptions and codes like `1-0-1` are hard to follow at home.
- Clinics learn about a patient's access needs only when they arrive.
- Small clinics run on phone calls and paper.

## Features

- **Voice booking:** say the problem and get a matching type of doctor.
- **Plain-language prescriptions:** AI rewrites the prescription in simple Hindi and English, and the app reads it aloud. The doctor checks the text before it is sent.
- **AI safety check:** if the AI changes a medicine name or a number, the app uses its own fixed wording instead.
- **Chatbot:** answers questions about clinics and bookings. It does not suggest medicines or doses.
- **Accessibility:** Hindi and English, larger text, high contrast, keyboard support, and access needs shared with the clinic.
- **Clinic tools:** doctors, working hours, token numbers and a live queue.
- **Email:** confirmations, reminders, invitations and replies.

![A prescription explained in Hindi](docs/prescription.png)

## User roles

| Role           | What they do                                                     |
| -------------- | ---------------------------------------------------------------- |
| Patient        | Finds a doctor, books a slot, reads or hears the prescription    |
| Doctor         | Sees the queue, writes the prescription, checks the AI text      |
| Clinic admin   | Registers the clinic, adds doctors and hours, checks patients in |
| Platform admin | Approves clinics, replies to requests, manages users and emails  |

## Tech stack

| Layer    | Technology                                                  |
| -------- | ----------------------------------------------------------- |
| Frontend | React 19, Vite, React Router                                |
| Backend  | Node.js, Express 5                                          |
| Database | PostgreSQL on Supabase, or embedded PGlite on your computer |
| AI       | Google Gemini, with Claude as an optional replacement       |
| Email    | Gmail SMTP or Resend                                        |
| Payments | Stripe, with a demo mode                                    |
| Hosting  | Embarko                                                     |

## Run it on your computer

You need Node.js 20.19 or newer.

```bash
git clone https://github.com/rajeevpatel090/clinic.git
cd clinic
npm install
npm run dev
```

Open http://localhost:4000. No settings are needed: the app starts in demo mode with made-up data and its own database in `.data`. The sign-in page has a button for each demo role.

## Settings

Copy `.env.example` to `.env` and fill in what you need. Never commit `.env`.

| Setting                                      | Needed for                                                |
| -------------------------------------------- | --------------------------------------------------------- |
| `DATABASE_URL`                               | Supabase (Connect > Session pooler). Required when hosted |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`              | The first platform admin                                  |
| `GEMINI_API_KEY`                             | Chatbot, doctor search and prescriptions                  |
| `SMTP_USER`, `SMTP_PASS`                     | Email, using a Gmail app password                         |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Real payments                                             |
| `DEMO_MODE`                                  | `true` for demo data and pretend payments                 |

Without an AI key, the app uses simple built-in rules and templates. Tables are created on the first start.

For Stripe, add a webhook to `<your site>/api/stripe/webhook` with these events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`, `customer.subscription.updated` and `customer.subscription.deleted`.

## Commands

| Command                  | What it does                                         |
| ------------------------ | ---------------------------------------------------- |
| `npm run dev`            | Builds the site and starts the app                   |
| `npm test`               | Tests bookings, payments, AI safety and access rules |
| `npm run test:e2e`       | Tests the full journey and accessibility in Chrome   |
| `npm run admin:password` | Sets the admin password from `.env`                  |
| `npm run format`         | Formats the code                                     |

The browser tests need Google Chrome. They use their own temporary database, so they never touch your data.

## Automatic deploy

Every change on the `main` branch is tested by GitHub Actions. If all tests pass, the live site is updated. If a test fails, the live site stays as it is. Changes to Markdown files and `docs/` do not start a deploy.

One-time setup:

1. Create a shared workspace key at https://embarko.ai/app/tokens.
2. In this repository, open Settings > Secrets and variables > Actions and add it as `EMBARKO_TOKEN`.

To deploy by hand, open Actions > Test and deploy > Run workflow. Embarko's free plan has a daily deploy limit, which resets at 5:30 am India time.

## Project structure

```
db/schema.sql      Database tables and rules
server/app.js      API routes
server/ai.js       Chatbot, doctor search and prescription text
server/payments.js Stripe checkout, refunds and plans
server/lib.js      Passwords, sessions and email
server/seed.js     Demo data
src/Public.jsx     Pages anyone can open
src/Work.jsx       Pages for clinics, doctors and admins
src/Chat.jsx       Chatbot window
tests/             Backend and browser tests
.github/           Automatic tests and deploy
embarko.json       Hosting settings
```

## Security

- Passwords are hashed with scrypt. Sessions use HTTP-only cookies.
- Every route checks the user's role, and a clinic cannot open another clinic's bookings.
- A database rule stops two people from booking the same slot.
- Row Level Security blocks access through Supabase's public API.
- Sign-in, booking and AI routes have rate limits.

## Known limits

- Payments on the live site are a demo. Paying clinics out automatically would need Stripe Connect.
- All times are India time.
- Rate limits are kept in memory, so they count separately for each server process.
- Use only made-up data for now. Real patients would need a legal and privacy review, and a doctor and a Hindi speaker should check the wording.

## Future scope

- Real online payments
- More Indian languages
- WhatsApp and SMS reminders
- Video consultations
- A link to ABHA, India's health ID
