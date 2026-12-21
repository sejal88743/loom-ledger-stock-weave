-- =============================================================================
-- LoomLedger Textile ERP — Complete Supabase (PostgreSQL) Schema + Realtime
-- Paste and run this ENTIRE script once in:
--   Supabase Dashboard -> SQL Editor -> New Query -> Run
--
-- Covers ALL tables with Multi-Company support + Shared Stock & Production:
--   1. workspaces       (workspace settings, active company, synced UI preferences)
--   2. companies        (multiple companies — add / edit / switch)
--   3. staff_members    (team access & RBAC roles)
--   4. masters          (shared Parties, Items, Yarns, Looms, Machines, Brokers, etc.)
--   5. vouchers         (per-company Sales, Purchase, Receipt, Payment, Challans, etc.)
--   6. beams            (shared Beam stock & loom allocation)
--   7. takas            (shared Taka production stock, mtr & kg tracking)
--   8. stock_ledger     (shared inventory movement ledger)
--   9. ledger_entries   (per-company double-entry accounting & GST ledger)
--  10. operations       (shared Production, Job Work, QC, Dispatch, Audit, Docs)
--
-- Realtime:
--   Every table has REPLICA IDENTITY FULL and is added to the `supabase_realtime`
--   publication so changes sync live across tabs and devices.
--
-- SECURITY NOTE:
--   • Do NOT store API keys (GEMINI_API_KEY, SUPABASE_SECRET_KEY, etc.) inside
--     database tables or browser code.
--   • Row Level Security (RLS) is enabled on ALL tables and restricts access to
--     authenticated workspace owners and active staff members.
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- Utility trigger function for automatic updated_at timestamps
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1. WORKSPACES & SYNCED APP PREFERENCES
-- -----------------------------------------------------------------------------
create table if not exists public.workspaces (
  id text primary key default ('ws_' || replace(gen_random_uuid()::text, '-', '')),
  owner_id text not null,
  active_company_id text default 'comp_main',
  company_name text not null default 'LoomLedger Textile Mills',
  gstin text default '',
  state text default 'Gujarat',
  state_code text default '24',
  address text default '',
  phone text default '',
  email text default '',
  financial_year text default '2026-2027',
  taka_avg_weight_basis text not null default 'net'
    check (taka_avg_weight_basis in ('net', 'gross')),
  stock_valuation_method text not null default 'WEIGHTED_AVERAGE'
    check (stock_valuation_method in ('FIFO', 'WEIGHTED_AVERAGE', 'SPECIFIC')),
  allow_negative_stock boolean not null default false,
  bank_name text default '',
  bank_account_no text default '',
  bank_ifsc text default '',
  invoice_terms text default 'Subject to local jurisdiction. Interest @1.5% per month (18% p.a.) after due date.',
  app_preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.workspaces
  add column if not exists active_company_id text default 'comp_main',
  add column if not exists app_preferences jsonb not null default '{}'::jsonb;

drop trigger if exists trg_workspaces_updated_at on public.workspaces;
create trigger trg_workspaces_updated_at
  before update on public.workspaces
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. COMPANIES (Multi-Company Profiles — separate trade/accounting per company)
-- -----------------------------------------------------------------------------
create table if not exists public.companies (
  id text primary key default ('comp_' || replace(gen_random_uuid()::text, '-', '')),
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id text not null,
  company_name text not null,
  short_name text default '',
  gstin text default '',
  state text default 'Gujarat',
  state_code text default '24',
  address text default '',
  phone text default '',
  email text default '',
  financial_year text default '2026-2027',
  bank_name text default '',
  bank_account_no text default '',
  bank_ifsc text default '',
  invoice_terms text default 'Subject to local jurisdiction. Interest @1.5% per month (18% p.a.) after due date.',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_companies_ws on public.companies(workspace_id);

drop trigger if exists trg_companies_updated_at on public.companies;
create trigger trg_companies_updated_at
  before update on public.companies
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. STAFF MEMBERS (RBAC)
-- -----------------------------------------------------------------------------
create table if not exists public.staff_members (
  workspace_id text not null references public.workspaces(id) on delete cascade,
  uid text not null,
  email text not null,
  display_name text not null,
  role text not null check (role in ('owner', 'admin', 'manager', 'accountant', 'operator', 'viewer')),
  active boolean not null default true,
  department text default '',
  created_by text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, uid)
);

create index if not exists idx_staff_uid on public.staff_members(uid);
create index if not exists idx_staff_email on public.staff_members(lower(email));

drop trigger if exists trg_staff_updated_at on public.staff_members;
create trigger trg_staff_updated_at
  before update on public.staff_members
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. MASTERS (Shared across all companies in the workspace)
-- -----------------------------------------------------------------------------
create table if not exists public.masters (
  id text primary key default ('mst_' || replace(gen_random_uuid()::text, '-', '')),
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id text not null,
  master_type text not null,
  code text not null,
  name text not null,
  sub_type text default '',
  active boolean not null default true,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Drop narrow check constraint if an older version of the table existed
do $$
begin
  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.masters'::regclass
      and conname = 'masters_master_type_check'
  ) then
    alter table public.masters drop constraint masters_master_type_check;
  end if;
end $$;

alter table public.masters
  add constraint masters_master_type_check check (
    master_type in (
      'party', 'item', 'yarn', 'beam_template', 'machine', 'loom', 'godown',
      'rack', 'worker', 'job_worker', 'broker', 'agent', 'salesperson',
      'expense_head', 'income_head', 'bank', 'cash_account', 'gst_tax',
      'tax_slab', 'unit', 'quality', 'design', 'colour', 'process',
      'department', 'company', 'transport', 'account_head', 'app_config'
    )
  );

create index if not exists idx_masters_ws_type on public.masters(workspace_id, master_type);
create index if not exists idx_masters_ws_code on public.masters(workspace_id, master_type, lower(code));

drop trigger if exists trg_masters_updated_at on public.masters;
create trigger trg_masters_updated_at
  before update on public.masters
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. VOUCHERS (Per-company Sales, Purchase, Receipt, Payment, Challans, etc.)
-- -----------------------------------------------------------------------------
create table if not exists public.vouchers (
  id text primary key default ('vch_' || replace(gen_random_uuid()::text, '-', '')),
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id text not null,
  company_id text default 'comp_main',
  voucher_type text not null,
  voucher_number text not null,
  voucher_date date not null,
  due_date date,
  party_id text,
  party_name text default '',
  broker_id text,
  broker_name text default '',
  status text not null default 'posted',
  taxable_value numeric(14,2) not null default 0,
  cgst_total numeric(14,2) not null default 0,
  sgst_total numeric(14,2) not null default 0,
  igst_total numeric(14,2) not null default 0,
  grand_total numeric(14,2) not null default 0,
  paid_amount numeric(14,2) not null default 0,
  balance_amount numeric(14,2) not null default 0,
  note_origin text check (note_origin in ('purchase', 'sales') or note_origin is null),
  ref_bill_id text,
  ref_bill_no text default '',
  note_reason text default '',
  interest_status text not null default 'none'
    check (interest_status in ('none', 'pending', 'paid')),
  interest_rate_pct numeric(6,2) not null default 1.50,
  interest_amount numeric(14,2) not null default 0,
  interest_paid_amount numeric(14,2) not null default 0,
  overdue_days integer not null default 0,
  items jsonb not null default '[]'::jsonb,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.vouchers
  add column if not exists company_id text default 'comp_main',
  add column if not exists broker_name text default '',
  add column if not exists note_origin text,
  add column if not exists ref_bill_id text,
  add column if not exists ref_bill_no text default '',
  add column if not exists note_reason text default '',
  add column if not exists interest_status text not null default 'none',
  add column if not exists interest_rate_pct numeric(6,2) not null default 1.50,
  add column if not exists interest_amount numeric(14,2) not null default 0,
  add column if not exists interest_paid_amount numeric(14,2) not null default 0,
  add column if not exists overdue_days integer not null default 0,
  add column if not exists items jsonb not null default '[]'::jsonb,
  add column if not exists details jsonb not null default '{}'::jsonb;

do $$
begin
  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.vouchers'::regclass
      and conname = 'vouchers_status_check'
  ) then
    alter table public.vouchers drop constraint vouchers_status_check;
  end if;
end $$;

alter table public.vouchers
  add constraint vouchers_status_check check (
    status in (
      'draft', 'posted', 'partial', 'partially_paid', 'settled',
      'paid', 'converted', 'returned', 'cancelled'
    )
  );

drop index if exists public.idx_vouchers_ws_type_no;
create index if not exists idx_vouchers_ws_company on public.vouchers(workspace_id, company_id);
create index if not exists idx_vouchers_ws_date on public.vouchers(workspace_id, voucher_date desc);
create index if not exists idx_vouchers_ws_party on public.vouchers(workspace_id, party_id);
create index if not exists idx_vouchers_ws_type_no
  on public.vouchers(workspace_id, coalesce(company_id, 'comp_main'), voucher_type, lower(voucher_number));

drop trigger if exists trg_vouchers_updated_at on public.vouchers;
create trigger trg_vouchers_updated_at
  before update on public.vouchers
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. BEAMS (Shared Stock & Production Pool across all companies)
-- -----------------------------------------------------------------------------
create table if not exists public.beams (
  id text primary key default ('beam_' || replace(gen_random_uuid()::text, '-', '')),
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id text not null,
  beam_number text not null,
  beam_date date not null,
  status text not null default 'Ready',
  initial_meter numeric(14,2) not null default 0,
  current_meter numeric(14,2) not null default 0,
  net_weight numeric(14,3) not null default 0,
  gross_weight numeric(14,3) not null default 0,
  machine_number text default '',
  godown text default '',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.beams
  add column if not exists gross_weight numeric(14,3) not null default 0,
  add column if not exists godown text default '',
  add column if not exists details jsonb not null default '{}'::jsonb;

do $$
begin
  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.beams'::regclass
      and conname = 'beams_status_check'
  ) then
    alter table public.beams drop constraint beams_status_check;
  end if;
end $$;

alter table public.beams
  add constraint beams_status_check check (
    status in (
      'New', 'Ready', 'Issued', 'Running', 'Completed',
      'Returned', 'Damaged', 'Closed', 'Cancelled'
    )
  );

create index if not exists idx_beams_ws on public.beams(workspace_id, lower(beam_number));

drop trigger if exists trg_beams_updated_at on public.beams;
create trigger trg_beams_updated_at
  before update on public.beams
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 7. TAKAS (Shared Taka Production Stock — mtr & kg across all companies)
-- -----------------------------------------------------------------------------
create table if not exists public.takas (
  id text primary key default ('taka_' || replace(gen_random_uuid()::text, '-', '')),
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id text not null,
  taka_number text not null,
  taka_date date not null,
  status text not null default 'In Stock',
  quality text default '',
  beam_number text default '',
  machine_number text default '',
  godown text default '',
  meter numeric(14,2) not null default 0,
  net_weight numeric(14,3) not null default 0,
  gross_weight numeric(14,3) not null default 0,
  average_wet numeric(14,2) not null default 0,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.takas
  add column if not exists gross_weight numeric(14,3) not null default 0,
  add column if not exists average_wet numeric(14,2) not null default 0,
  add column if not exists godown text default '',
  add column if not exists details jsonb not null default '{}'::jsonb;

do $$
begin
  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.takas'::regclass
      and conname = 'takas_status_check'
  ) then
    alter table public.takas drop constraint takas_status_check;
  end if;
end $$;

alter table public.takas
  add constraint takas_status_check check (
    status in (
      'Produced', 'Quality Checking', 'Approved', 'Rejected',
      'In Stock', 'Issued', 'Delivered', 'Sold', 'Returned',
      'Damaged', 'Cancelled', 'Job Work', 'Split'
    )
  );

create index if not exists idx_takas_ws_status on public.takas(workspace_id, status);
create index if not exists idx_takas_ws_no on public.takas(workspace_id, lower(taka_number));

drop trigger if exists trg_takas_updated_at on public.takas;
create trigger trg_takas_updated_at
  before update on public.takas
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 8. STOCK LEDGER (Shared Stock Pool — tracks company inside details/company_id)
-- -----------------------------------------------------------------------------
create table if not exists public.stock_ledger (
  id text primary key default ('sl_' || replace(gen_random_uuid()::text, '-', '')),
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id text not null,
  company_id text default '',
  entry_date date not null,
  voucher_type text not null,
  voucher_number text not null,
  voucher_id text default '',
  item_id text default '',
  item_name text not null,
  category text default '',
  godown text default 'Main Godown',
  stock_in numeric(14,3) not null default 0,
  stock_out numeric(14,3) not null default 0,
  rate numeric(14,2) not null default 0,
  value numeric(14,2) not null default 0,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.stock_ledger
  add column if not exists company_id text default '',
  add column if not exists godown text default 'Main Godown',
  add column if not exists details jsonb not null default '{}'::jsonb;

create index if not exists idx_stock_ledger_ws_item on public.stock_ledger(workspace_id, item_id);
create index if not exists idx_stock_ledger_ws_date on public.stock_ledger(workspace_id, entry_date desc);

-- -----------------------------------------------------------------------------
-- 9. DOUBLE-ENTRY ACCOUNTING LEDGER (Per-Company)
-- -----------------------------------------------------------------------------
create table if not exists public.ledger_entries (
  id text primary key default ('le_' || replace(gen_random_uuid()::text, '-', '')),
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id text not null,
  company_id text default 'comp_main',
  entry_date date not null,
  voucher_type text not null,
  voucher_number text not null,
  voucher_id text default '',
  account_code text not null,
  account_name text not null,
  account_group text not null,
  party_id text default '',
  debit numeric(14,2) not null default 0 check (debit >= 0),
  credit numeric(14,2) not null default 0 check (credit >= 0),
  narration text default '',
  reconciled boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.ledger_entries
  add column if not exists company_id text default 'comp_main',
  add column if not exists party_id text default '',
  add column if not exists reconciled boolean not null default false;

create index if not exists idx_ledger_entries_ws_company on public.ledger_entries(workspace_id, company_id);
create index if not exists idx_ledger_entries_ws_date on public.ledger_entries(workspace_id, entry_date desc);
create index if not exists idx_ledger_entries_ws_acct on public.ledger_entries(workspace_id, account_code);

-- -----------------------------------------------------------------------------
-- 10. OPERATIONS (Shared Production, Job Work, QC, Dispatch, Docs, Audit)
-- -----------------------------------------------------------------------------
create table if not exists public.operations (
  id text primary key default ('op_' || replace(gen_random_uuid()::text, '-', '')),
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id text not null,
  op_type text not null check (
    op_type in (
      'production',
      'job_work',
      'quality_control',
      'dispatch',
      'document',
      'gst_portal_record',
      'notification',
      'audit_log'
    )
  ),
  ref_number text default '',
  op_date date not null,
  status text default '',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_operations_ws_type on public.operations(workspace_id, op_type, op_date desc);

drop trigger if exists trg_operations_updated_at on public.operations;
create trigger trg_operations_updated_at
  before update on public.operations
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- ROW LEVEL SECURITY (RLS)
-- Authenticated users only: workspace owner or active staff member.
-- -----------------------------------------------------------------------------
create or replace function public.has_workspace_access(target_ws text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and (
    exists (
      select 1 from public.workspaces w
      where w.id = target_ws and w.owner_id = auth.uid()::text
    )
    or exists (
      select 1 from public.staff_members s
      where s.workspace_id = target_ws
        and (s.uid = auth.uid()::text or lower(s.email) = lower(coalesce(auth.jwt()->>'email', '')))
        and s.active = true
    )
  );
$$;

alter table public.workspaces enable row level security;
alter table public.companies enable row level security;
alter table public.staff_members enable row level security;
alter table public.masters enable row level security;
alter table public.vouchers enable row level security;
alter table public.beams enable row level security;
alter table public.takas enable row level security;
alter table public.stock_ledger enable row level security;
alter table public.ledger_entries enable row level security;
alter table public.operations enable row level security;

drop policy if exists ws_access on public.workspaces;
create policy ws_access on public.workspaces
  for all
  using (auth.uid() is not null and (owner_id = auth.uid()::text or public.has_workspace_access(id)))
  with check (auth.uid() is not null and (owner_id = auth.uid()::text or public.has_workspace_access(id)));

drop policy if exists companies_access on public.companies;
create policy companies_access on public.companies
  for all
  using (public.has_workspace_access(workspace_id))
  with check (public.has_workspace_access(workspace_id));

drop policy if exists staff_access on public.staff_members;
create policy staff_access on public.staff_members
  for all
  using (public.has_workspace_access(workspace_id))
  with check (public.has_workspace_access(workspace_id));

drop policy if exists masters_access on public.masters;
create policy masters_access on public.masters
  for all
  using (public.has_workspace_access(workspace_id))
  with check (public.has_workspace_access(workspace_id));

drop policy if exists vouchers_access on public.vouchers;
create policy vouchers_access on public.vouchers
  for all
  using (public.has_workspace_access(workspace_id))
  with check (public.has_workspace_access(workspace_id));

drop policy if exists beams_access on public.beams;
create policy beams_access on public.beams
  for all
  using (public.has_workspace_access(workspace_id))
  with check (public.has_workspace_access(workspace_id));

drop policy if exists takas_access on public.takas;
create policy takas_access on public.takas
  for all
  using (public.has_workspace_access(workspace_id))
  with check (public.has_workspace_access(workspace_id));

drop policy if exists stock_ledger_access on public.stock_ledger;
create policy stock_ledger_access on public.stock_ledger
  for all
  using (public.has_workspace_access(workspace_id))
  with check (public.has_workspace_access(workspace_id));

drop policy if exists ledger_entries_access on public.ledger_entries;
create policy ledger_entries_access on public.ledger_entries
  for all
  using (public.has_workspace_access(workspace_id))
  with check (public.has_workspace_access(workspace_id));

drop policy if exists operations_access on public.operations;
create policy operations_access on public.operations
  for all
  using (public.has_workspace_access(workspace_id))
  with check (public.has_workspace_access(workspace_id));

-- -----------------------------------------------------------------------------
-- ENABLE SUPABASE REALTIME ON ALL TABLES (Idempotent)
-- -----------------------------------------------------------------------------
alter table public.workspaces replica identity full;
alter table public.companies replica identity full;
alter table public.staff_members replica identity full;
alter table public.masters replica identity full;
alter table public.vouchers replica identity full;
alter table public.beams replica identity full;
alter table public.takas replica identity full;
alter table public.stock_ledger replica identity full;
alter table public.ledger_entries replica identity full;
alter table public.operations replica identity full;

do $$
declare
  tbl text;
  tables text[] := array[
    'workspaces',
    'companies',
    'staff_members',
    'masters',
    'vouchers',
    'beams',
    'takas',
    'stock_ledger',
    'ledger_entries',
    'operations'
  ];
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;

  foreach tbl in array tables loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end $$;

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table
  public.workspaces,
  public.companies,
  public.staff_members,
  public.masters,
  public.vouchers,
  public.beams,
  public.takas,
  public.stock_ledger,
  public.ledger_entries,
  public.operations
to authenticated;

notify pgrst, 'reload schema';

-- =============================================================================
-- Done! All 10 tables, indexes, triggers, RLS policies, grants, and Realtime enabled.
-- =============================================================================
