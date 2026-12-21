create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null default '',
  display_name text not null default '',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, update on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;
create policy profiles_select_own on public.profiles for select to authenticated using (user_id = (select auth.uid()));
create policy profiles_update_own on public.profiles for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (user_id, email, display_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'LoomLedger User')
  )
  on conflict (user_id) do update
    set email = excluded.email,
        display_name = case when public.profiles.display_name = '' then excluded.display_name else public.profiles.display_name end;
  return new;
end;
$$;
revoke all on function public.create_profile_for_new_user() from public, anon, authenticated;
grant execute on function public.create_profile_for_new_user() to supabase_auth_admin;
create trigger loomledger_create_profile_after_signup
after insert on auth.users
for each row execute function public.create_profile_for_new_user();

create table public.workspaces (
  id text primary key,
  owner_id uuid not null,
  company_name text not null default 'LoomLedger Textile Mills',
  gstin text not null default '',
  state text not null default 'Gujarat',
  state_code text not null default '24',
  address text not null default '',
  phone text not null default '',
  email text not null default '',
  financial_year text not null default '2026-2027',
  taka_avg_weight_basis text not null default 'net' check (taka_avg_weight_basis in ('net', 'gross')),
  stock_valuation_method text not null default 'WEIGHTED_AVERAGE' check (stock_valuation_method in ('FIFO', 'WEIGHTED_AVERAGE', 'SPECIFIC')),
  allow_negative_stock boolean not null default false,
  bank_name text not null default '',
  bank_account_no text not null default '',
  bank_ifsc text not null default '',
  invoice_terms text not null default 'Subject to local jurisdiction. Interest @1.5% per month (18% p.a.) after due date.',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index workspaces_owner_id_idx on public.workspaces (owner_id);
grant select, insert, update, delete on public.workspaces to authenticated;
grant all on public.workspaces to service_role;
alter table public.workspaces enable row level security;

create table public.staff_members (
  workspace_id text not null references public.workspaces(id) on delete cascade,
  uid text not null,
  email text not null,
  display_name text not null,
  role text not null check (role in ('admin', 'manager', 'accountant', 'operator', 'viewer')),
  active boolean not null default true,
  department text not null default '',
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, uid)
);
grant select, insert, update, delete on public.staff_members to authenticated;
grant all on public.staff_members to service_role;
alter table public.staff_members enable row level security;

create or replace function public.has_workspace_access(target_ws text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.workspaces w
    where w.id = target_ws and w.owner_id = (select auth.uid())
  ) or exists (
    select 1 from public.staff_members s
    where s.workspace_id = target_ws and s.uid = (select auth.uid())::text and s.active = true
  );
$$;
create or replace function public.has_workspace_write_access(target_ws text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.workspaces w
    where w.id = target_ws and w.owner_id = (select auth.uid())
  ) or exists (
    select 1 from public.staff_members s
    where s.workspace_id = target_ws
      and s.uid = (select auth.uid())::text
      and s.active = true
      and s.role in ('admin', 'manager', 'accountant', 'operator')
  );
$$;
create or replace function public.has_workspace_delete_access(target_ws text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.workspaces w
    where w.id = target_ws and w.owner_id = (select auth.uid())
  ) or exists (
    select 1 from public.staff_members s
    where s.workspace_id = target_ws
      and s.uid = (select auth.uid())::text
      and s.active = true
      and s.role in ('admin', 'manager')
  );
$$;
revoke all on function public.has_workspace_access(text) from public, anon;
revoke all on function public.has_workspace_write_access(text) from public, anon;
revoke all on function public.has_workspace_delete_access(text) from public, anon;
grant execute on function public.has_workspace_access(text) to authenticated, service_role;
grant execute on function public.has_workspace_write_access(text) to authenticated, service_role;
grant execute on function public.has_workspace_delete_access(text) to authenticated, service_role;

create policy workspaces_select_access on public.workspaces for select to authenticated using (owner_id = (select auth.uid()) or (select public.has_workspace_access(id)));
create policy workspaces_insert_owner on public.workspaces for insert to authenticated with check (owner_id = (select auth.uid()));
create policy workspaces_update_owner on public.workspaces for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy workspaces_delete_owner on public.workspaces for delete to authenticated using (owner_id = (select auth.uid()));
create policy staff_select_access on public.staff_members for select to authenticated using (
  exists (select 1 from public.workspaces w where w.id = workspace_id and w.owner_id = (select auth.uid()))
  or uid = (select auth.uid())::text
);
create policy staff_insert_owner on public.staff_members for insert to authenticated with check (
  exists (select 1 from public.workspaces w where w.id = workspace_id and w.owner_id = (select auth.uid()))
);
create policy staff_update_owner on public.staff_members for update to authenticated using (
  exists (select 1 from public.workspaces w where w.id = workspace_id and w.owner_id = (select auth.uid()))
) with check (
  exists (select 1 from public.workspaces w where w.id = workspace_id and w.owner_id = (select auth.uid()))
);
create policy staff_delete_owner on public.staff_members for delete to authenticated using (
  exists (select 1 from public.workspaces w where w.id = workspace_id and w.owner_id = (select auth.uid()))
);

create table public.masters (
  id text primary key,
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id uuid not null,
  master_type text not null,
  code text not null,
  name text not null,
  active boolean not null default true,
  sub_type text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index masters_workspace_type_idx on public.masters (workspace_id, master_type);
create index masters_workspace_code_idx on public.masters (workspace_id, master_type, lower(code));

create table public.vouchers (
  id text primary key,
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id uuid not null,
  voucher_type text not null,
  voucher_number text not null,
  voucher_date date not null,
  party_id text,
  party_name text,
  status text not null default 'posted',
  grand_total double precision not null default 0,
  paid_amount double precision not null default 0,
  balance_amount double precision not null default 0,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index vouchers_workspace_type_number_idx on public.vouchers (workspace_id, voucher_type, lower(voucher_number)) where status <> 'cancelled';
create index vouchers_workspace_date_idx on public.vouchers (workspace_id, voucher_date desc, id);
create index vouchers_workspace_party_idx on public.vouchers (workspace_id, party_id);

create table public.beams (
  id text primary key,
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id uuid not null,
  beam_number text not null,
  beam_date date not null,
  status text not null default 'Ready',
  initial_meter double precision not null default 0,
  current_meter double precision not null default 0,
  net_weight double precision not null default 0,
  machine_number text,
  godown text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index beams_workspace_number_idx on public.beams (workspace_id, lower(beam_number));

create table public.takas (
  id text primary key,
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id uuid not null,
  taka_number text not null,
  taka_date date not null,
  status text not null default 'In Stock',
  meter double precision not null default 0,
  net_weight double precision not null default 0,
  average_wet double precision not null default 0,
  machine_number text,
  beam_number text,
  quality text,
  godown text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index takas_workspace_number_idx on public.takas (workspace_id, lower(taka_number));
create index takas_workspace_status_idx on public.takas (workspace_id, status);

create table public.stock_ledger (
  id text primary key,
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id uuid not null,
  entry_date date not null,
  voucher_type text not null,
  voucher_number text not null,
  voucher_id text,
  item_id text not null default '',
  item_name text not null,
  category text not null default '',
  godown text not null default '',
  stock_in double precision not null default 0,
  stock_out double precision not null default 0,
  rate double precision not null default 0,
  value double precision not null default 0,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index stock_ledger_workspace_item_idx on public.stock_ledger (workspace_id, item_id);
create index stock_ledger_workspace_date_idx on public.stock_ledger (workspace_id, entry_date desc, id);

create table public.ledger_entries (
  id text primary key,
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id uuid not null,
  entry_date date not null,
  voucher_type text not null,
  voucher_number text not null,
  voucher_id text,
  account_code text not null,
  account_name text not null,
  account_group text not null,
  party_id text,
  debit double precision not null default 0 check (debit >= 0),
  credit double precision not null default 0 check (credit >= 0),
  reconciled boolean not null default false,
  narration text,
  created_at timestamptz not null default now()
);
create index ledger_entries_workspace_date_idx on public.ledger_entries (workspace_id, entry_date desc, id);
create index ledger_entries_workspace_account_idx on public.ledger_entries (workspace_id, account_code);

create table public.operations (
  id text primary key,
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id uuid not null,
  op_type text not null,
  ref_number text not null default '',
  op_date date not null,
  status text not null default '',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index operations_workspace_type_date_idx on public.operations (workspace_id, op_type, op_date desc, id);

create or replace function public.protect_workspace_record_identity()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.id is distinct from old.id or new.owner_id is distinct from old.owner_id or new.created_at is distinct from old.created_at then
    raise exception 'Record identity and ownership fields cannot be changed';
  end if;
  return new;
end;
$$;
create trigger protect_workspace_identity before update on public.workspaces for each row execute function public.protect_workspace_record_identity();

create or replace function public.protect_child_record_identity()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.id is distinct from old.id or new.workspace_id is distinct from old.workspace_id or new.owner_id is distinct from old.owner_id or new.created_at is distinct from old.created_at then
    raise exception 'Record identity, workspace and ownership fields cannot be changed';
  end if;
  return new;
end;
$$;
create trigger protect_master_identity before update on public.masters for each row execute function public.protect_child_record_identity();
create trigger protect_voucher_identity before update on public.vouchers for each row execute function public.protect_child_record_identity();
create trigger protect_beam_identity before update on public.beams for each row execute function public.protect_child_record_identity();
create trigger protect_taka_identity before update on public.takas for each row execute function public.protect_child_record_identity();
create trigger protect_stock_identity before update on public.stock_ledger for each row execute function public.protect_child_record_identity();
create trigger protect_ledger_identity before update on public.ledger_entries for each row execute function public.protect_child_record_identity();
create trigger protect_operation_identity before update on public.operations for each row execute function public.protect_child_record_identity();

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
create trigger touch_workspace_updated_at before update on public.workspaces for each row execute function public.touch_updated_at();
create trigger touch_staff_updated_at before update on public.staff_members for each row execute function public.touch_updated_at();
create trigger touch_master_updated_at before update on public.masters for each row execute function public.touch_updated_at();
create trigger touch_voucher_updated_at before update on public.vouchers for each row execute function public.touch_updated_at();
create trigger touch_beam_updated_at before update on public.beams for each row execute function public.touch_updated_at();
create trigger touch_taka_updated_at before update on public.takas for each row execute function public.touch_updated_at();
create trigger touch_operation_updated_at before update on public.operations for each row execute function public.touch_updated_at();

DO $$
DECLARE tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['masters', 'vouchers', 'beams', 'takas', 'stock_ledger', 'ledger_entries', 'operations'] LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', tab);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', tab);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tab);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING ((select public.has_workspace_access(workspace_id)))', tab || '_select_workspace', tab);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK ((select public.has_workspace_write_access(workspace_id)))', tab || '_insert_workspace', tab);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING ((select public.has_workspace_write_access(workspace_id))) WITH CHECK ((select public.has_workspace_write_access(workspace_id)))', tab || '_update_workspace', tab);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING ((select public.has_workspace_delete_access(workspace_id)))', tab || '_delete_workspace', tab);
  END LOOP;
END $$;