-- Fundora mobile design (ADR-0004). Testnet only.
-- Adds invites, wallet challenges, sponsor grants, password reset codes, support cases and draft discard.
-- No row is deleted or rewritten. Two rules are relaxed: a program may have no verifier yet, and the
-- one-award-per-recipient rule ignores discarded drafts. Safe to run twice.
--
-- 1. Back up first (from the repository root, linked project):
--      npx supabase db dump -f backup-schema.sql
--      npx supabase db dump --data-only -f backup-data.sql
-- 2. Run it BEFORE deploying the web code that uses it, either:
--      npx supabase db push
--    or paste this whole file into the Supabase SQL editor and press Run
--    (then: npx supabase migration repair --status applied 20261202090000).

begin;

alter table public.award add column if not exists discarded_at timestamptz;
alter table public.award drop constraint if exists award_unique_recipient_per_program;
create unique index if not exists award_unique_recipient_per_program
  on public.award (program_id, recipient_member_id) where discarded_at is null;

alter table public.program alter column verifier_user_id drop not null;

create table if not exists public.program_invite (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.program (id),
  role text not null check (role in ('RECIPIENT', 'VERIFIER')),
  label varchar(80) not null,
  code_hash varchar(64) not null unique,
  created_by uuid not null references public.app_user (id),
  expires_at timestamptz not null,
  redeemed_by uuid references public.app_user (id),
  redeemed_at timestamptz,
  public_wallet varchar(56),
  proved_at timestamptz,
  member_id uuid references public.program_member (id),
  confirmed_by uuid references public.app_user (id),
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists program_invite_program_idx on public.program_invite (program_id);

-- invite_id is null for a first sponsor proving the wallet for their first program.
create table if not exists public.wallet_challenge (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.app_user (id),
  invite_id uuid references public.program_invite (id),
  public_wallet varchar(56) not null,
  message text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists wallet_challenge_user_idx on public.wallet_challenge (user_id);

create table if not exists public.sponsor_grant (
  user_id uuid primary key references public.app_user (id),
  granted_by uuid not null references public.app_user (id),
  created_at timestamptz not null default now()
);

create table if not exists public.password_reset_code (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.app_user (id),
  code_hash varchar(64) not null unique,
  issued_by uuid not null references public.app_user (id),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.support_case (
  id uuid primary key default gen_random_uuid(),
  award_id uuid not null references public.award (id),
  kind text not null check (kind in ('DISPUTE', 'REFUND_ESCALATION', 'SUPPORT')),
  status text not null default 'OPEN' check (status in ('OPEN', 'IN_REVIEW', 'RESOLVED')),
  note text not null,
  outcome text,
  outcome_note text,
  opened_by uuid not null references public.app_user (id),
  updated_by uuid references public.app_user (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_case_opened_by_idx on public.support_case (opened_by);

-- Deny-all, like every other table: only server route code reads or writes these.
alter table public.program_invite enable row level security;
alter table public.wallet_challenge enable row level security;
alter table public.sponsor_grant enable row level security;
alter table public.password_reset_code enable row level security;
alter table public.support_case enable row level security;

commit;
