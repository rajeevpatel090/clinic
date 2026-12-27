-- SehatSaathi schema. Safe to run more than once.
create table if not exists clinics (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null, name text not null, city text not null, address text not null,
  phone text not null, email text not null, about text not null default '', registration_no text not null,
  specialties text[] not null default '{}', accessibility text[] not null default '{}',
  status text not null default 'pending' check (status in ('pending','approved','rejected','suspended')),
  status_reason text, reviewed_at timestamptz,
  plan text not null default 'free' check (plan in ('free','pro')),
  stripe_customer_id text, stripe_subscription_id text,
  created_at timestamptz not null default now()
);
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null check (email = lower(email)), name text not null, phone text,
  role text not null check (role in ('patient','doctor','clinic_admin','super_admin')),
  clinic_id uuid references clinics(id),
  password_hash text not null, email_verified boolean not null default false,
  active boolean not null default true, consent_at timestamptz,
  created_at timestamptz not null default now(),
  check (role in ('patient','super_admin') or clinic_id is not null)
);
create table if not exists sessions (
  token_hash text primary key, user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null
);
create table if not exists doctors (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id), user_id uuid unique references users(id),
  email text unique not null, name text not null, specialty text not null, qualification text not null default '',
  languages text[] not null default '{}', fee_paise int not null check (fee_paise >= 5000 and fee_paise <= 10000000),
  slot_minutes int not null default 20 check (slot_minutes between 5 and 120),
  active boolean not null default true, created_at timestamptz not null default now()
);
create table if not exists tokens (
  token_hash text primary key, kind text not null check (kind in ('verify','reset','invite')),
  user_id uuid references users(id) on delete cascade, doctor_id uuid references doctors(id) on delete cascade,
  expires_at timestamptz not null, used_at timestamptz
);
create table if not exists availability (
  id uuid primary key default gen_random_uuid(), doctor_id uuid not null references doctors(id) on delete cascade,
  weekday int not null check (weekday between 0 and 6),
  start_min int not null check (start_min >= 0), end_min int not null check (end_min <= 1440), check (end_min > start_min)
);
create table if not exists appointments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id), doctor_id uuid not null references doctors(id),
  patient_id uuid not null references users(id),
  starts_at timestamptz not null, ends_at timestamptz not null check (ends_at > starts_at),
  status text not null check (status in ('pending_payment','confirmed','checked_in','completed','cancelled','expired','no_show')),
  payment_method text not null check (payment_method in ('online','at_clinic')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','paid','refund_pending','refunded')),
  amount_paise int not null, hold_expires_at timestamptz, token_no int,
  reason text not null default '', access_needs text not null default '', ai_consent boolean not null default false, ai_summary text,
  stripe_session_id text, stripe_payment_intent text, reminded_at timestamptz,
  created_at timestamptz not null default now()
);
-- Last line of defence against double booking, even if two servers race.
create unique index if not exists one_live_booking_per_slot on appointments (doctor_id, starts_at)
  where status in ('pending_payment','confirmed','checked_in','completed','no_show');
create index if not exists appt_patient on appointments (patient_id, starts_at);
create index if not exists appt_clinic on appointments (clinic_id, starts_at);
create table if not exists prescriptions (
  id uuid primary key default gen_random_uuid(), appointment_id uuid unique not null references appointments(id),
  diagnosis text not null, medicines jsonb not null, advice text not null default '', follow_up text,
  explain_en text not null, explain_hi text not null, published_at timestamptz not null default now()
);
create table if not exists requests (
  id uuid primary key default gen_random_uuid(), name text not null, email text not null,
  clinic_id uuid references clinics(id), subject text not null, message text not null,
  status text not null default 'open' check (status in ('open','answered')), reply text,
  created_at timestamptz not null default now()
);
create table if not exists emails (
  id uuid primary key default gen_random_uuid(), to_email text not null, subject text not null, body text not null,
  status text not null default 'queued' check (status in ('queued','sending','sent','failed')),
  attempts int not null default 0, last_error text, created_at timestamptz not null default now(), claimed_at timestamptz
);
create table if not exists stripe_events (id text primary key, created_at timestamptz not null default now());
create table if not exists audit_log (
  id bigint generated always as identity primary key, actor_id uuid, clinic_id uuid,
  action text not null, target text, created_at timestamptz not null default now()
);
-- Supabase exposes public tables through its own API. RLS with no policy blocks that API completely;
-- only this app's server (the table owner) can read the data.
do $$ declare t text; begin
  foreach t in array array['clinics','users','sessions','doctors','tokens','availability','appointments','prescriptions','requests','emails','stripe_events','audit_log']
  loop execute format('alter table %I enable row level security', t); end loop;
end $$;
