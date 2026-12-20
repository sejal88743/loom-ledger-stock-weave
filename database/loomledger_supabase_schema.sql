-- =============================================================================
-- LoomLedger Textile ERP — Complete Supabase / Lovable Cloud (PostgreSQL) Schema
-- Paste and run this script in Supabase SQL Editor or Lovable Cloud SQL Editor.
--
-- Covers:
--   • Workspaces & Cross-Device App Settings (logo, colors, print, model, rules)
--   • Staff RBAC
--   • Masters (Party, Item, Broker, Agent, Bank, Cash, Unit, Quality, Design,
--     Colour, Tax Slab, Yarn, Beam Template, Machine, Loom, Rack, Worker, Job Worker)
--   • Vouchers (Purchase, Purchase Return, Sales, Sales Return, Challan Sale/Pur,
--     Credit Note, Debit Note, Receipt, Payment, Journal, Contra, Expense, Income,
--     Opening Balance) with 1.5%/month Overdue Interest Tracking
--   • Beams & Takas
--   • Stock Ledger (Single-location inventory — multi-godown removed)
--   • Double-Entry Accounting Ledger (incl. GST & Interest Received/Paid A/c)
--   • Operations (Production, Job Work, QC, Dispatch, Documents, GST 2A/2B, Audit)
--
-- SECURITY NOTE:
--   Do NOT store API keys (such as GEMINI_API_KEY) in plaintext database tables.
--   Configure GEMINI_API_KEY in Supabase Edge Function Secrets or Lovable Cloud /
--   hosting environment Secrets.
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
-- 1. WORKSPACES & CROSS-DEVICE SETTINGS
-- -----------------------------------------------------------------------------
create table if not exists public.workspaces (
  id text primary key default ('ws_' || replace(gen_random_uuid()::text, '-', '')),
  owner_id text not null,
  company_name text not null,
  gstin text default '',
  state text default 'Gujarat',
  state_code text default '24',
  address text default '',
  phone text default '',
  email text default '',
  financial_year text default '2026-2027',
  taka_avg_weight_basis text not null default 'net' check (taka_avg_weight_basis in ('net', 'gross')),
  stock_valuation_method text not null default 'WEIGHTED_AVERAGE' check (stock_valuation_method in ('FIFO', 'WEIGHTED_AVERAGE', 'SPECIFIC')),
  allow_negative_stock boolean not null default false,
  bank_name text default '',
  bank_account_no text default '',
  bank_ifsc text default '',
  invoice_terms text default 'Subject to local jurisdiction. Interest @1.5% per month (18% p.a.) after due date.',
  -- Cross-device synced app settings (logo, colors, print rules, Gemini model, enabled modules, ERP toggles)
  app_preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_workspaces_updated_at on public.workspaces;
create trigger trg_workspaces_updated_at
  before update on public.workspaces
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. STAFF MEMBERS (RBAC)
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

drop trigger if exists trg_staff_updated_at on public.staff_members;
create trigger trg_staff_updated_at
  before update on public.staff_members
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. MASTERS (Party, Item, Broker, Agent, Bank, Cash, Quality, Loom, etc.)
-- -----------------------------------------------------------------------------
create table if not exists public.masters (
  id text primary key default ('mst_' || replace(gen_random_uuid()::text, '-', '')),
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id text not null,
  master_type text not null check (
    master_type in (
      'party',
      'item',
      'broker',
      'agent',
      'salesperson',
      'bank',
      'cash_account',
      'unit',
      'quality',
      'design',
      'colour',
      'tax_slab',
      'yarn',
      'beam_template',
      'machine',
      'loom',
      'rack',
      'worker',
      'job_worker',
      'transport',
      'account_head',
      'app_config'
    )
  ),
  code text not null,
  name text not null,
  sub_type text default '',
  active boolean not null default true,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_masters_ws_type on public.masters(workspace_id, master_type);
create index if not exists idx_masters_ws_code on public.masters(workspace_id, master_type, lower(code));

drop trigger if exists trg_masters_updated_at on public.masters;
create trigger trg_masters_updated_at
  before update on public.masters
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. VOUCHERS (Purchase, Sales, Challan, Returns, Credit/Debit Notes, Rec/Pay, etc.)
-- -----------------------------------------------------------------------------
create table if not exists public.vouchers (
  id text primary key default ('vch_' || replace(gen_random_uuid()::text, '-', '')),
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id text not null,
  voucher_type text not null check (
    voucher_type in (
      'purchase',
      'purchase_order',
      'purchase_return',
      'sales',
      'sales_order',
      'sales_return',
      'challan',
      'challan_return',
      'debit_note',
      'credit_note',
      'receipt',
      'payment',
      'journal',
      'contra',
      'expense',
      'income',
      'opening_balance'
    )
  ),
  voucher_number text not null,
  voucher_date date not null,
  due_date date,
  party_id text references public.masters(id) on delete set null,
  party_name text default '',
  broker_id text references public.masters(id) on delete set null,
  broker_name text default '',
  status text not null default 'posted' check (
    status in ('draft', 'posted', 'partially_paid', 'paid', 'cancelled', 'converted', 'returned')
  ),
  -- Amounts
  taxable_value numeric(14,2) not null default 0,
  cgst_total numeric(14,2) not null default 0,
  sgst_total numeric(14,2) not null default 0,
  igst_total numeric(14,2) not null default 0,
  grand_total numeric(14,2) not null default 0,
  paid_amount numeric(14,2) not null default 0,
  balance_amount numeric(14,2) not null default 0,
  -- Credit Note / Debit Note reference linkage
  note_origin text check (note_origin in ('purchase', 'sales') or note_origin is null),
  ref_bill_id text references public.vouchers(id) on delete set null,
  ref_bill_no text default '',
  note_reason text default '',
  -- 1.5%/month overdue interest tracking (for Receipt / Payment & Bills)
  interest_status text not null default 'none' check (interest_status in ('none', 'pending', 'paid')),
  interest_rate_pct numeric(6,2) not null default 1.50,
  interest_amount numeric(14,2) not null default 0,
  interest_paid_amount numeric(14,2) not null default 0,
  overdue_days integer not null default 0,
  -- Line items & flexible details
  items jsonb not null default '[]'::jsonb,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_vouchers_ws_type_no
  on public.vouchers(workspace_id, voucher_type, lower(voucher_number))
  where status <> 'cancelled';
create index if not exists idx_vouchers_ws_date on public.vouchers(workspace_id, voucher_date desc);
create index if not exists idx_vouchers_ws_party on public.vouchers(workspace_id, party_id);
create index if not exists idx_vouchers_ws_interest on public.vouchers(workspace_id, interest_status);

drop trigger if exists trg_vouchers_updated_at on public.vouchers;
create trigger trg_vouchers_updated_at
  before update on public.vouchers
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. WEAVING BEAMS
-- -----------------------------------------------------------------------------
create table if not exists public.beams (
  id text primary key default ('beam_' || replace(gen_random_uuid()::text, '-', '')),
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id text not null,
  beam_number text not null,
  beam_date date not null,
  status text not null default 'Ready' check (status in ('Ready', 'Running', 'Completed', 'Returned', 'Cancelled')),
  initial_meter numeric(14,2) not null default 0,
  current_meter numeric(14,2) not null default 0,
  net_weight numeric(14,3) not null default 0,
  gross_weight numeric(14,3) not null default 0,
  machine_number text default '',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_beams_ws_no on public.beams(workspace_id, lower(beam_number));

drop trigger if exists trg_beams_updated_at on public.beams;
create trigger trg_beams_updated_at
  before update on public.beams
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. TAKA ROLLS
-- -----------------------------------------------------------------------------
create table if not exists public.takas (
  id text primary key default ('taka_' || replace(gen_random_uuid()::text, '-', '')),
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id text not null,
  taka_number text not null,
  taka_date date not null,
  status text not null default 'In Stock' check (status in ('In Stock', 'Delivered', 'Sold', 'Returned', 'Job Work', 'Rejected', 'Split')),
  quality text default '',
  beam_number text default '',
  machine_number text default '',
  meter numeric(14,2) not null default 0,
  net_weight numeric(14,3) not null default 0,
  gross_weight numeric(14,3) not null default 0,
  average_wet numeric(14,2) not null default 0,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_takas_ws_no on public.takas(workspace_id, lower(taka_number));
create index if not exists idx_takas_ws_status on public.takas(workspace_id, status);

drop trigger if exists trg_takas_updated_at on public.takas;
create trigger trg_takas_updated_at
  before update on public.takas
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 7. STOCK LEDGER (Single-Location Inventory)
-- -----------------------------------------------------------------------------
create table if not exists public.stock_ledger (
  id text primary key default ('sl_' || replace(gen_random_uuid()::text, '-', '')),
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id text not null,
  entry_date date not null,
  voucher_type text not null,
  voucher_number text not null,
  voucher_id text references public.vouchers(id) on delete cascade,
  item_id text default '',
  item_name text not null,
  category text default '',
  stock_in numeric(14,3) not null default 0,
  stock_out numeric(14,3) not null default 0,
  rate numeric(14,2) not null default 0,
  value numeric(14,2) not null default 0,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_stock_ledger_ws_item on public.stock_ledger(workspace_id, item_id);
create index if not exists idx_stock_ledger_ws_date on public.stock_ledger(workspace_id, entry_date desc);

-- -----------------------------------------------------------------------------
-- 8. DOUBLE-ENTRY ACCOUNTING LEDGER (incl. GST & Interest A/c)
--    Standard Interest Accounts:
--      INC-INT-4102 -> Interest Received A/c (Indirect Income)
--      EXP-INT-5102 -> Interest Paid A/c     (Indirect Expenses)
-- -----------------------------------------------------------------------------
create table if not exists public.ledger_entries (
  id text primary key default ('le_' || replace(gen_random_uuid()::text, '-', '')),
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id text not null,
  entry_date date not null,
  voucher_type text not null,
  voucher_number text not null,
  voucher_id text references public.vouchers(id) on delete cascade,
  account_code text not null,
  account_name text not null,
  account_group text not null,
  debit numeric(14,2) not null default 0 check (debit >= 0),
  credit numeric(14,2) not null default 0 check (credit >= 0),
  narration text default '',
  reconciled boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_ledger_entries_ws_date on public.ledger_entries(workspace_id, entry_date desc);
create index if not exists idx_ledger_entries_ws_acct on public.ledger_entries(workspace_id, account_code);

-- -----------------------------------------------------------------------------
-- 9. OPERATIONS (Production, Job Work, QC, Dispatch, Documents, GST 2A/2B, Audit)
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
-- Enable RLS on all tables. Policies grant access to the workspace owner and
-- active staff members listed in public.staff_members when using Supabase Auth.
-- -----------------------------------------------------------------------------
create or replace function public.has_workspace_access(target_ws text)
returns boolean
language sql
stable
security definer
as $$
  select exists (
    select 1 from public.workspaces w
    where w.id = target_ws and w.owner_id = auth.uid()::text
  ) or exists (
    select 1 from public.staff_members s
    where s.workspace_id = target_ws and s.uid = auth.uid()::text and s.active = true
  );
$$;

alter table public.workspaces enable row level security;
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
  for all using (owner_id = auth.uid()::text or public.has_workspace_access(id))
  with check (owner_id = auth.uid()::text or public.has_workspace_access(id));

drop policy if exists staff_access on public.staff_members;
create policy staff_access on public.staff_members
  for all using (public.has_workspace_access(workspace_id))
  with check (public.has_workspace_access(workspace_id));

drop policy if exists masters_access on public.masters;
create policy masters_access on public.masters
  for all using (public.has_workspace_access(workspace_id))
  with check (public.has_workspace_access(workspace_id));

drop policy if exists vouchers_access on public.vouchers;
create policy vouchers_access on public.vouchers
  for all using (public.has_workspace_access(workspace_id))
  with check (public.has_workspace_access(workspace_id));

drop policy if exists beams_access on public.beams;
create policy beams_access on public.beams
  for all using (public.has_workspace_access(workspace_id))
  with check (public.has_workspace_access(workspace_id));

drop policy if exists takas_access on public.takas;
create policy takas_access on public.takas
  for all using (public.has_workspace_access(workspace_id))
  with check (public.has_workspace_access(workspace_id));

drop policy if exists stock_ledger_access on public.stock_ledger;
create policy stock_ledger_access on public.stock_ledger
  for all using (public.has_workspace_access(workspace_id))
  with check (public.has_workspace_access(workspace_id));

drop policy if exists ledger_entries_access on public.ledger_entries;
create policy ledger_entries_access on public.ledger_entries
  for all using (public.has_workspace_access(workspace_id))
  with check (public.has_workspace_access(workspace_id));

drop policy if exists operations_access on public.operations;
create policy operations_access on public.operations
  for all using (public.has_workspace_access(workspace_id))
  with check (public.has_workspace_access(workspace_id));
