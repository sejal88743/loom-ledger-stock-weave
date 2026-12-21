import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";

import type {
  BeamRecord,
  CompanyProfile,
  LedgerEntry,
  MasterRecord,
  OperationRecord,
  StaffMember,
  StockLedgerEntry,
  TakaRecord,
  VoucherLineItem,
  VoucherRecord,
  Workspace,
} from "@/types/erp";

export interface SyncableDBState {
  workspace: Workspace;
  companies: CompanyProfile[];
  activeCompanyId: string;
  staff: StaffMember[];
  masters: MasterRecord[];
  vouchers: VoucherRecord[];
  beams: BeamRecord[];
  takas: TakaRecord[];
  stockLedger: StockLedgerEntry[];
  ledgerEntries: LedgerEntry[];
  operations: OperationRecord[];
}

export interface SupabaseRealtimePayload {
  table:
    | "workspaces"
    | "companies"
    | "staff_members"
    | "masters"
    | "vouchers"
    | "beams"
    | "takas"
    | "stock_ledger"
    | "ledger_entries"
    | "operations";
  eventType: "INSERT" | "UPDATE" | "DELETE";
  newRow: Record<string, unknown> | null;
  oldRow: Record<string, unknown> | null;
}

const DEFAULT_PUBLIC_SUPABASE_URL = "https://qxsihbxefbgdqyjbybjn.supabase.co";
const DEFAULT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_BTbR4HWM8_WWNBUtUTG3PQ_EVmyf9F0";

const BUILD_SUPABASE_URL =
  (import.meta.env["VITE_SUPABASE_URL"] as string | undefined)?.trim() ?? "";
const BUILD_SUPABASE_PUBLISHABLE_KEY =
  (import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string | undefined)?.trim() ?? "";

let runtimeSupabaseUrl = "";
let runtimeSupabasePublishableKey = "";
let cachedClient: SupabaseClient | null = null;
let cachedClientKey = "";

export interface SupabaseTableCheck {
  table: (typeof SUPABASE_TABLE_NAMES)[number];
  ok: boolean;
  count: number | null;
  error?: string;
}

export const DIRECT_WORKSPACE_ID = "ws_main";
export const DIRECT_OWNER_ID = "direct_shared";

export const DIRECT_ACCESS_SQL = `-- LoomLedger Direct Access (No Sign-In Required)
-- Run once in: Supabase Dashboard -> SQL Editor -> New Query -> Run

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
to anon, authenticated;

do $$
declare
  tbl text;
  tables text[] := array[
    'workspaces', 'companies', 'staff_members', 'masters', 'vouchers',
    'beams', 'takas', 'stock_ledger', 'ledger_entries', 'operations'
  ];
begin
  foreach tbl in array tables loop
    execute format('drop policy if exists %I on public.%I', tbl || '_direct_access', tbl);
    execute format(
      'create policy %I on public.%I for all to anon, authenticated using (true) with check (true)',
      tbl || '_direct_access',
      tbl
    );
  end loop;
end $$;

notify pgrst, 'reload schema';`;

export interface SupabaseDiagnosticsResult {
  configured: boolean;
  projectHost: string;
  signedIn: boolean;
  userEmail: string | null;
  userId: string | null;
  workspaceFound: boolean;
  tables: SupabaseTableCheck[];
  summaryError: string | null;
}

export const SUPABASE_TABLE_NAMES = [
  "workspaces",
  "companies",
  "staff_members",
  "masters",
  "vouchers",
  "beams",
  "takas",
  "stock_ledger",
  "ledger_entries",
  "operations",
] as const;

function isSafePublishableKey(value: string): boolean {
  return Boolean(
    value && !value.startsWith("sb_secret_") && !value.toLowerCase().includes("service_role"),
  );
}

function isLovableCloudUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).host.toLowerCase();
    return host.endsWith(".lovable.cloud") || host === "lovable.cloud";
  } catch {
    return false;
  }
}

function getEffectiveSupabaseConfig(): { url: string; key: string } {
  if (
    runtimeSupabaseUrl &&
    !isLovableCloudUrl(runtimeSupabaseUrl) &&
    isSafePublishableKey(runtimeSupabasePublishableKey)
  ) {
    return { url: runtimeSupabaseUrl.trim(), key: runtimeSupabasePublishableKey.trim() };
  }
  if (
    BUILD_SUPABASE_URL &&
    !isLovableCloudUrl(BUILD_SUPABASE_URL) &&
    isSafePublishableKey(BUILD_SUPABASE_PUBLISHABLE_KEY)
  ) {
    return { url: BUILD_SUPABASE_URL.trim(), key: BUILD_SUPABASE_PUBLISHABLE_KEY.trim() };
  }
  return {
    url: DEFAULT_PUBLIC_SUPABASE_URL.trim(),
    key: DEFAULT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.trim(),
  };
}

export function setSupabaseRuntimeConfig(url: string, publishableKey: string): boolean {
  const cleanUrl = url.trim().replace(/\/+$/, "");
  const cleanKey = publishableKey.trim();
  if (!cleanUrl || isLovableCloudUrl(cleanUrl) || !isSafePublishableKey(cleanKey)) return false;
  if (runtimeSupabaseUrl !== cleanUrl || runtimeSupabasePublishableKey !== cleanKey) {
    runtimeSupabaseUrl = cleanUrl;
    runtimeSupabasePublishableKey = cleanKey;
    cachedClient = null;
    cachedClientKey = "";
  }
  return true;
}

export function isSupabaseConfigured(): boolean {
  const { url, key } = getEffectiveSupabaseConfig();
  return Boolean(url && isSafePublishableKey(key));
}

export function getSupabasePublicUrlHost(): string {
  const { url } = getEffectiveSupabaseConfig();
  if (!url) return "";
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

function isOpaqueSupabaseKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

function createBrowserFetch(publishableKey: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
    );
    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    }
    if (
      isOpaqueSupabaseKey(publishableKey) &&
      headers.get("Authorization") === `Bearer ${publishableKey}`
    ) {
      headers.delete("Authorization");
    }
    headers.set("apikey", publishableKey);
    return fetch(input, { ...init, headers });
  };
}

export function getSupabaseClient(): SupabaseClient | null {
  const { url, key } = getEffectiveSupabaseConfig();
  if (!url || !isSafePublishableKey(key)) return null;
  const cacheSignature = `${url}::${key}`;
  if (!cachedClient || cachedClientKey !== cacheSignature) {
    cachedClient = createClient(url, key, {
      global: {
        fetch: createBrowserFetch(key),
      },
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    });
    cachedClientKey = cacheSignature;
  }
  return cachedClient;
}

export async function setSupabaseRealtimeAuth(accessToken?: string | null): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase || !accessToken) return;
  try {
    await supabase.realtime.setAuth(accessToken);
  } catch {
    // Non-fatal: Realtime falls back to default auth token handling
  }
}

function formatSupabaseError(
  table: string,
  err: { message?: string; code?: string; hint?: string; details?: string },
): string {
  const parts = [err.message || "Unknown Supabase error"];
  if (err.code) parts.push(`[${err.code}]`);
  if (err.hint) parts.push(`Hint: ${err.hint}`);
  return `${table}: ${parts.join(" ")}`;
}

function asString(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : v == null ? fallback : String(v);
}

function asNumber(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function toIsoOrNow(v: unknown): string {
  if (typeof v === "string" && v.trim()) return v;
  return new Date().toISOString();
}

function toDateOnly(v: unknown): string {
  const s = asString(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return new Date().toISOString().slice(0, 10);
}

// -----------------------------------------------------------------------------
// Row Mappers (camelCase <-> snake_case)
// -----------------------------------------------------------------------------
function stripSecretPrefs(raw: Record<string, unknown>): Record<string, unknown> {
  const { geminiApiKey: _omit, ...safe } = raw;
  return safe;
}

export function mapWorkspaceRow(row: Record<string, unknown>): {
  workspace: Workspace;
  activeCompanyId: string;
} {
  const safeAppPrefs = stripSecretPrefs(asRecord(row["app_preferences"]));
  const ws: Workspace = {
    id: asString(row["id"]),
    ownerId: asString(row["owner_id"]),
    companyName: asString(row["company_name"], "LoomLedger Textile Mills"),
    gstin: asString(row["gstin"]),
    state: asString(row["state"], "Gujarat"),
    stateCode: asString(row["state_code"], "24"),
    address: asString(row["address"]),
    phone: asString(row["phone"]),
    email: asString(row["email"]),
    financialYear: asString(row["financial_year"], "2026-2027"),
    takaAvgWeightBasis: row["taka_avg_weight_basis"] === "gross" ? "gross" : "net",
    stockValuationMethod:
      row["stock_valuation_method"] === "FIFO" || row["stock_valuation_method"] === "SPECIFIC"
        ? (row["stock_valuation_method"] as "FIFO" | "SPECIFIC")
        : "WEIGHTED_AVERAGE",
    allowNegativeStock: Boolean(row["allow_negative_stock"]),
    bankName: asString(row["bank_name"]),
    bankAccountNo: asString(row["bank_account_no"]),
    bankIfsc: asString(row["bank_ifsc"]),
    invoiceTerms: asString(
      row["invoice_terms"],
      "Subject to local jurisdiction. Interest @1.5% per month (18% p.a.) after due date.",
    ),
    ...(Object.keys(safeAppPrefs).length > 0
      ? { appPreferences: safeAppPrefs as NonNullable<Workspace["appPreferences"]> }
      : {}),
    createdAt: row["created_at"],
    updatedAt: row["updated_at"],
  };
  return {
    workspace: ws,
    activeCompanyId: asString(row["active_company_id"], "comp_main"),
  };
}

export function workspaceToRow(
  ws: Workspace,
  workspaceId: string,
  ownerId: string,
  activeCompanyId: string,
): Record<string, unknown> {
  return {
    id: workspaceId,
    owner_id: ownerId,
    active_company_id: activeCompanyId || "comp_main",
    company_name: ws.companyName || "LoomLedger Textile Mills",
    gstin: ws.gstin ?? "",
    state: ws.state ?? "Gujarat",
    state_code: ws.stateCode ?? "24",
    address: ws.address ?? "",
    phone: ws.phone ?? "",
    email: ws.email ?? "",
    financial_year: ws.financialYear ?? "2026-2027",
    taka_avg_weight_basis: ws.takaAvgWeightBasis === "gross" ? "gross" : "net",
    stock_valuation_method: ws.stockValuationMethod || "WEIGHTED_AVERAGE",
    allow_negative_stock: Boolean(ws.allowNegativeStock),
    bank_name: ws.bankName ?? "",
    bank_account_no: ws.bankAccountNo ?? "",
    bank_ifsc: ws.bankIfsc ?? "",
    invoice_terms: ws.invoiceTerms ?? "",
    app_preferences: stripSecretPrefs(asRecord(ws.appPreferences)),
    updated_at: toIsoOrNow(ws.updatedAt),
  };
}

export function mapCompanyRow(row: Record<string, unknown>): CompanyProfile {
  const shortName = asString(row["short_name"]).trim();
  return {
    id: asString(row["id"]),
    companyName: asString(row["company_name"]),
    ...(shortName ? { shortName } : {}),
    gstin: asString(row["gstin"]),
    state: asString(row["state"], "Gujarat"),
    stateCode: asString(row["state_code"], "24"),
    address: asString(row["address"]),
    phone: asString(row["phone"]),
    email: asString(row["email"]),
    financialYear: asString(row["financial_year"], "2026-2027"),
    bankName: asString(row["bank_name"]),
    bankAccountNo: asString(row["bank_account_no"]),
    bankIfsc: asString(row["bank_ifsc"]),
    invoiceTerms: asString(row["invoice_terms"]),
    createdAt: row["created_at"],
    updatedAt: row["updated_at"],
  };
}

export function companyToRow(
  c: CompanyProfile,
  workspaceId: string,
  ownerId: string,
): Record<string, unknown> {
  return {
    id: c.id,
    workspace_id: workspaceId,
    owner_id: ownerId,
    company_name: c.companyName,
    short_name: c.shortName ?? "",
    gstin: c.gstin ?? "",
    state: c.state ?? "Gujarat",
    state_code: c.stateCode ?? "24",
    address: c.address ?? "",
    phone: c.phone ?? "",
    email: c.email ?? "",
    financial_year: c.financialYear ?? "2026-2027",
    bank_name: c.bankName ?? "",
    bank_account_no: c.bankAccountNo ?? "",
    bank_ifsc: c.bankIfsc ?? "",
    invoice_terms: c.invoiceTerms ?? "",
    created_at: toIsoOrNow(c.createdAt),
    updated_at: toIsoOrNow(c.updatedAt),
  };
}

export function mapStaffRow(row: Record<string, unknown>): StaffMember {
  const dept = asString(row["department"]).trim();
  const roleRaw = asString(row["role"], "viewer");
  const role: StaffMember["role"] =
    roleRaw === "admin" ||
    roleRaw === "manager" ||
    roleRaw === "accountant" ||
    roleRaw === "operator" ||
    roleRaw === "viewer"
      ? roleRaw
      : "admin";
  return {
    uid: asString(row["uid"]),
    workspaceId: asString(row["workspace_id"]),
    email: asString(row["email"]),
    displayName: asString(row["display_name"]),
    role,
    active: Boolean(row["active"]),
    ...(dept ? { department: dept } : {}),
    createdBy: asString(row["created_by"]),
    createdAt: row["created_at"],
    updatedAt: row["updated_at"],
  };
}

export function staffToRow(s: StaffMember, workspaceId: string): Record<string, unknown> {
  return {
    workspace_id: workspaceId,
    uid: s.uid,
    email: s.email,
    display_name: s.displayName,
    role: s.role,
    active: Boolean(s.active),
    department: s.department ?? "",
    created_by: s.createdBy ?? "",
    created_at: toIsoOrNow(s.createdAt),
    updated_at: toIsoOrNow(s.updatedAt),
  };
}

function sanitizeMasterDetails(m: MasterRecord): Record<string, unknown> {
  const details = asRecord(m.details);
  if (m.id === "app_config_master") {
    const safeTop = stripSecretPrefs(details);
    if ("appPrefs" in safeTop) {
      return { ...safeTop, appPrefs: stripSecretPrefs(asRecord(safeTop["appPrefs"])) };
    }
    return safeTop;
  }
  return details;
}

export function mapMasterRow(row: Record<string, unknown>): MasterRecord {
  const id = asString(row["id"]);
  const subType = asString(row["sub_type"]).trim();
  const rawDetails = asRecord(row["details"]);
  const details =
    id === "app_config_master"
      ? (() => {
          const safeTop = stripSecretPrefs(rawDetails);
          return "appPrefs" in safeTop
            ? { ...safeTop, appPrefs: stripSecretPrefs(asRecord(safeTop["appPrefs"])) }
            : safeTop;
        })()
      : rawDetails;
  return {
    id,
    workspaceId: asString(row["workspace_id"]),
    ownerId: asString(row["owner_id"]),
    masterType: asString(row["master_type"]) as MasterRecord["masterType"],
    code: asString(row["code"]),
    name: asString(row["name"]),
    active: Boolean(row["active"]),
    ...(subType ? { subType } : {}),
    details,
    createdAt: row["created_at"],
    updatedAt: row["updated_at"],
  };
}

export function masterToRow(
  m: MasterRecord,
  workspaceId: string,
  ownerId: string,
): Record<string, unknown> {
  return {
    id: m.id,
    workspace_id: workspaceId,
    owner_id: ownerId,
    master_type: m.masterType,
    code: m.code,
    name: m.name,
    sub_type: m.subType ?? "",
    active: Boolean(m.active),
    details: sanitizeMasterDetails(m),
    created_at: toIsoOrNow(m.createdAt),
    updated_at: toIsoOrNow(m.updatedAt),
  };
}

export function mapVoucherRow(row: Record<string, unknown>): VoucherRecord {
  const companyId = asString(row["company_id"]).trim();
  const partyId = asString(row["party_id"]).trim();
  const partyName = asString(row["party_name"]).trim();
  const statusRaw = asString(row["status"], "posted");
  const status: VoucherRecord["status"] =
    statusRaw === "partially_paid"
      ? "partial"
      : statusRaw === "paid"
        ? "settled"
        : (statusRaw as VoucherRecord["status"]);
  const details = asRecord(row["details"]);
  const rowItems = Array.isArray(row["items"]) ? (row["items"] as VoucherLineItem[]) : null;
  if (rowItems && rowItems.length > 0 && !Array.isArray(details["items"])) {
    details["items"] = rowItems;
  }
  return {
    id: asString(row["id"]),
    workspaceId: asString(row["workspace_id"]),
    ownerId: asString(row["owner_id"]),
    ...(companyId ? { companyId } : {}),
    voucherType: asString(row["voucher_type"]) as VoucherRecord["voucherType"],
    voucherNumber: asString(row["voucher_number"]),
    voucherDate: toDateOnly(row["voucher_date"]),
    ...(partyId ? { partyId } : {}),
    ...(partyName ? { partyName } : {}),
    status,
    grandTotal: asNumber(row["grand_total"]),
    paidAmount: asNumber(row["paid_amount"]),
    balanceAmount: asNumber(row["balance_amount"]),
    details,
    createdAt: row["created_at"],
    updatedAt: row["updated_at"],
  };
}

export function voucherToRow(
  v: VoucherRecord,
  workspaceId: string,
  ownerId: string,
): Record<string, unknown> {
  const d = asRecord(v.details);
  const items = Array.isArray(d["items"]) ? d["items"] : [];
  const noteOriginRaw = asString(d["noteOrigin"]);
  const noteOrigin =
    noteOriginRaw === "purchase" || noteOriginRaw === "sales" ? noteOriginRaw : null;
  const interestStatusRaw = asString(d["interestStatus"], "none");
  const interestStatus =
    interestStatusRaw === "pending" || interestStatusRaw === "paid" ? interestStatusRaw : "none";
  return {
    id: v.id,
    workspace_id: workspaceId,
    owner_id: ownerId,
    company_id: v.companyId || "comp_main",
    voucher_type: v.voucherType,
    voucher_number: v.voucherNumber,
    voucher_date: toDateOnly(v.voucherDate),
    party_id: v.partyId || null,
    party_name: v.partyName ?? "",
    broker_name: asString(d["brokerName"]),
    status: v.status,
    taxable_value: asNumber(d["taxableValue"]),
    cgst_total: asNumber(d["cgstTotal"]),
    sgst_total: asNumber(d["sgstTotal"]),
    igst_total: asNumber(d["igstTotal"]),
    grand_total: asNumber(v.grandTotal),
    paid_amount: asNumber(v.paidAmount),
    balance_amount: asNumber(v.balanceAmount),
    note_origin: noteOrigin,
    ref_bill_id: asString(d["refBillId"]) || null,
    ref_bill_no: asString(d["refBillNo"]),
    note_reason: asString(d["noteReason"]),
    interest_status: interestStatus,
    interest_rate_pct: asNumber(d["interestRatePct"], 1.5),
    interest_amount: asNumber(d["interestAmount"]),
    interest_paid_amount: asNumber(d["interestPaidAmount"]),
    overdue_days: Math.max(0, Math.round(asNumber(d["overdueDays"]))),
    items,
    details: d,
    created_at: toIsoOrNow(v.createdAt),
    updated_at: toIsoOrNow(v.updatedAt),
  };
}

export function mapBeamRow(row: Record<string, unknown>): BeamRecord {
  const machineNumber = asString(row["machine_number"]).trim();
  const godown = asString(row["godown"]).trim();
  return {
    id: asString(row["id"]),
    workspaceId: asString(row["workspace_id"]),
    ownerId: asString(row["owner_id"]),
    beamNumber: asString(row["beam_number"]),
    beamDate: toDateOnly(row["beam_date"]),
    status: asString(row["status"], "Ready") as BeamRecord["status"],
    initialMeter: asNumber(row["initial_meter"]),
    currentMeter: asNumber(row["current_meter"]),
    netWeight: asNumber(row["net_weight"]),
    ...(machineNumber ? { machineNumber } : {}),
    ...(godown ? { godown } : {}),
    details: asRecord(row["details"]),
    createdAt: row["created_at"],
    updatedAt: row["updated_at"],
  };
}

export function beamToRow(
  b: BeamRecord,
  workspaceId: string,
  ownerId: string,
): Record<string, unknown> {
  return {
    id: b.id,
    workspace_id: workspaceId,
    owner_id: ownerId,
    beam_number: b.beamNumber,
    beam_date: toDateOnly(b.beamDate),
    status: b.status,
    initial_meter: asNumber(b.initialMeter),
    current_meter: asNumber(b.currentMeter),
    net_weight: asNumber(b.netWeight),
    gross_weight: asNumber(asRecord(b.details)["grossWeight"]),
    machine_number: b.machineNumber ?? "",
    godown: b.godown ?? "",
    details: asRecord(b.details),
    created_at: toIsoOrNow(b.createdAt),
    updated_at: toIsoOrNow(b.updatedAt),
  };
}

export function mapTakaRow(row: Record<string, unknown>): TakaRecord {
  const machineNumber = asString(row["machine_number"]).trim();
  const beamNumber = asString(row["beam_number"]).trim();
  const quality = asString(row["quality"]).trim();
  const godown = asString(row["godown"]).trim();
  return {
    id: asString(row["id"]),
    workspaceId: asString(row["workspace_id"]),
    ownerId: asString(row["owner_id"]),
    takaNumber: asString(row["taka_number"]),
    takaDate: toDateOnly(row["taka_date"]),
    status: asString(row["status"], "In Stock") as TakaRecord["status"],
    meter: asNumber(row["meter"]),
    netWeight: asNumber(row["net_weight"]),
    averageWet: asNumber(row["average_wet"]),
    ...(machineNumber ? { machineNumber } : {}),
    ...(beamNumber ? { beamNumber } : {}),
    ...(quality ? { quality } : {}),
    ...(godown ? { godown } : {}),
    details: asRecord(row["details"]),
    createdAt: row["created_at"],
    updatedAt: row["updated_at"],
  };
}

export function takaToRow(
  t: TakaRecord,
  workspaceId: string,
  ownerId: string,
): Record<string, unknown> {
  return {
    id: t.id,
    workspace_id: workspaceId,
    owner_id: ownerId,
    taka_number: t.takaNumber,
    taka_date: toDateOnly(t.takaDate),
    status: t.status,
    quality: t.quality ?? "",
    beam_number: t.beamNumber ?? "",
    machine_number: t.machineNumber ?? "",
    godown: t.godown ?? "",
    meter: asNumber(t.meter),
    net_weight: asNumber(t.netWeight),
    gross_weight: asNumber(asRecord(t.details)["grossWeight"]),
    average_wet: asNumber(t.averageWet),
    details: asRecord(t.details),
    created_at: toIsoOrNow(t.createdAt),
    updated_at: toIsoOrNow(t.updatedAt),
  };
}

export function mapStockLedgerRow(row: Record<string, unknown>): StockLedgerEntry {
  return {
    id: asString(row["id"]),
    workspaceId: asString(row["workspace_id"]),
    ownerId: asString(row["owner_id"]),
    entryDate: toDateOnly(row["entry_date"]),
    voucherType: asString(row["voucher_type"]),
    voucherNumber: asString(row["voucher_number"]),
    voucherId: asString(row["voucher_id"]),
    itemId: asString(row["item_id"]),
    itemName: asString(row["item_name"]),
    category: asString(row["category"]),
    godown: asString(row["godown"], "Main Godown"),
    stockIn: asNumber(row["stock_in"]),
    stockOut: asNumber(row["stock_out"]),
    rate: asNumber(row["rate"]),
    value: asNumber(row["value"]),
    details: asRecord(row["details"]),
    createdAt: row["created_at"],
  };
}

export function stockLedgerToRow(
  sl: StockLedgerEntry,
  workspaceId: string,
  ownerId: string,
): Record<string, unknown> {
  const d = asRecord(sl.details);
  return {
    id: sl.id,
    workspace_id: workspaceId,
    owner_id: ownerId,
    company_id: asString(d["companyId"]),
    entry_date: toDateOnly(sl.entryDate),
    voucher_type: sl.voucherType,
    voucher_number: sl.voucherNumber,
    voucher_id: sl.voucherId ?? "",
    item_id: sl.itemId ?? "",
    item_name: sl.itemName,
    category: sl.category ?? "",
    godown: sl.godown || "Main Godown",
    stock_in: asNumber(sl.stockIn),
    stock_out: asNumber(sl.stockOut),
    rate: asNumber(sl.rate),
    value: asNumber(sl.value),
    details: d,
    created_at: toIsoOrNow(sl.createdAt),
  };
}

export function mapLedgerEntryRow(row: Record<string, unknown>): LedgerEntry {
  const companyId = asString(row["company_id"]).trim();
  const partyId = asString(row["party_id"]).trim();
  const narration = asString(row["narration"]).trim();
  return {
    id: asString(row["id"]),
    workspaceId: asString(row["workspace_id"]),
    ownerId: asString(row["owner_id"]),
    ...(companyId ? { companyId } : {}),
    entryDate: toDateOnly(row["entry_date"]),
    voucherType: asString(row["voucher_type"]),
    voucherNumber: asString(row["voucher_number"]),
    voucherId: asString(row["voucher_id"]),
    accountCode: asString(row["account_code"]),
    accountName: asString(row["account_name"]),
    accountGroup: asString(row["account_group"]),
    ...(partyId ? { partyId } : {}),
    debit: asNumber(row["debit"]),
    credit: asNumber(row["credit"]),
    reconciled: Boolean(row["reconciled"]),
    ...(narration ? { narration } : {}),
    createdAt: row["created_at"],
  };
}

export function ledgerEntryToRow(
  le: LedgerEntry,
  workspaceId: string,
  ownerId: string,
): Record<string, unknown> {
  return {
    id: le.id,
    workspace_id: workspaceId,
    owner_id: ownerId,
    company_id: le.companyId || "comp_main",
    entry_date: toDateOnly(le.entryDate),
    voucher_type: le.voucherType,
    voucher_number: le.voucherNumber,
    voucher_id: le.voucherId ?? "",
    account_code: le.accountCode,
    account_name: le.accountName,
    account_group: le.accountGroup,
    party_id: le.partyId ?? "",
    debit: asNumber(le.debit),
    credit: asNumber(le.credit),
    narration: le.narration ?? "",
    reconciled: Boolean(le.reconciled),
    created_at: toIsoOrNow(le.createdAt),
  };
}

export function mapOperationRow(row: Record<string, unknown>): OperationRecord {
  return {
    id: asString(row["id"]),
    workspaceId: asString(row["workspace_id"]),
    ownerId: asString(row["owner_id"]),
    opType: asString(row["op_type"]) as OperationRecord["opType"],
    refNumber: asString(row["ref_number"]),
    opDate: toDateOnly(row["op_date"]),
    status: asString(row["status"]),
    details: asRecord(row["details"]),
    createdAt: row["created_at"],
    updatedAt: row["updated_at"],
  };
}

export function operationToRow(
  op: OperationRecord,
  workspaceId: string,
  ownerId: string,
): Record<string, unknown> {
  return {
    id: op.id,
    workspace_id: workspaceId,
    owner_id: ownerId,
    op_type: op.opType,
    ref_number: op.refNumber ?? "",
    op_date: toDateOnly(op.opDate),
    status: op.status ?? "",
    details: asRecord(op.details),
    created_at: toIsoOrNow(op.createdAt),
    updated_at: toIsoOrNow(op.updatedAt),
  };
}

// -----------------------------------------------------------------------------
// Batch Helpers
// -----------------------------------------------------------------------------
async function upsertChunks(
  supabase: SupabaseClient,
  table: string,
  rows: Record<string, unknown>[],
  onConflict = "id",
): Promise<void> {
  if (rows.length === 0) return;
  const CHUNK_SIZE = 200;
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    const { error } = await supabase.from(table).upsert(chunk, { onConflict });
    if (error) throw new Error(formatSupabaseError(table, error));
  }
}

async function deleteByIds(
  supabase: SupabaseClient,
  table: string,
  ids: string[],
  idColumn = "id",
  workspaceId?: string,
): Promise<void> {
  if (ids.length === 0) return;
  const CHUNK_SIZE = 100;
  for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
    const chunk = ids.slice(i, i + CHUNK_SIZE);
    let q = supabase.from(table).delete().in(idColumn, chunk);
    if (workspaceId) q = q.eq("workspace_id", workspaceId);
    const { error } = await q;
    if (error) throw new Error(formatSupabaseError(table, error));
  }
}

// -----------------------------------------------------------------------------
// Workspace Boot, Load, Full Push, Diff Sync & Realtime
// -----------------------------------------------------------------------------
export function isRlsBlockedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return (
    msg.includes("42501") ||
    msg.toLowerCase().includes("row-level security") ||
    msg.toLowerCase().includes("permission denied")
  );
}

export async function findOrCreateDirectWorkspace(
  fallbackState: SyncableDBState,
  workspaceId = DIRECT_WORKSPACE_ID,
  ownerId = DIRECT_OWNER_ID,
): Promise<{ workspaceId: string; ownerId: string; isNew: boolean }> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  // 1. Check for existing shared workspace directly (no sign-in required)
  const { data: existingWs, error: selectErr } = await supabase
    .from("workspaces")
    .select("*")
    .eq("id", workspaceId)
    .maybeSingle();

  if (selectErr) {
    if (isRlsBlockedError(selectErr)) {
      throw new Error(
        "Supabase RLS is blocking direct access (42501). Run the 1-time Direct Access SQL in Supabase SQL Editor — no sign-in needed.",
      );
    }
    throw new Error(formatSupabaseError("workspaces", selectErr));
  }

  if (existingWs) {
    const row = existingWs as Record<string, unknown>;
    return {
      workspaceId: asString(row["id"], workspaceId),
      ownerId: asString(row["owner_id"], ownerId),
      isNew: false,
    };
  }

  // 2. Try creating the shared workspace directly (also verifies write permission)
  const wsRow = workspaceToRow(
    fallbackState.workspace,
    workspaceId,
    ownerId,
    fallbackState.activeCompanyId,
  );
  const { error: createErr } = await supabase
    .from("workspaces")
    .upsert(wsRow, { onConflict: "id" });

  if (createErr) {
    if (isRlsBlockedError(createErr)) {
      throw new Error(
        "Supabase RLS is blocking direct access (42501). Run the 1-time Direct Access SQL in Supabase SQL Editor — no sign-in needed.",
      );
    }
    throw new Error(formatSupabaseError("workspaces", createErr));
  }

  if (fallbackState.companies.length > 0) {
    await upsertChunks(
      supabase,
      "companies",
      fallbackState.companies.map((c) => companyToRow(c, workspaceId, ownerId)),
    );
  }

  return { workspaceId, ownerId, isNew: true };
}

export async function findOrCreateUserWorkspace(
  userId: string,
  userEmail: string,
  fallbackState: SyncableDBState,
): Promise<{ workspaceId: string; ownerId: string; isNew: boolean }> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  // 1. Existing workspace owned by this user
  const { data: ownedRows, error: ownedErr } = await supabase
    .from("workspaces")
    .select("*")
    .eq("owner_id", userId)
    .order("created_at", { ascending: true })
    .limit(1);
  if (ownedErr) throw ownedErr;
  if (ownedRows && ownedRows.length > 0) {
    const row = ownedRows[0] as Record<string, unknown>;
    return {
      workspaceId: asString(row["id"]),
      ownerId: asString(row["owner_id"], userId),
      isNew: false,
    };
  }

  // 2. Existing workspace shared via active staff membership
  const { data: staffByUid } = await supabase
    .from("staff_members")
    .select("workspace_id")
    .eq("uid", userId)
    .eq("active", true)
    .limit(1);
  let staffRows = staffByUid ?? [];
  if (staffRows.length === 0 && userEmail.trim()) {
    const { data: staffByEmail } = await supabase
      .from("staff_members")
      .select("workspace_id")
      .ilike("email", userEmail.trim())
      .eq("active", true)
      .limit(1);
    staffRows = staffByEmail ?? [];
  }
  if (staffRows && staffRows.length > 0) {
    const wsId = asString((staffRows[0] as Record<string, unknown>)["workspace_id"]);
    if (wsId) {
      const { data: wsRow } = await supabase
        .from("workspaces")
        .select("*")
        .eq("id", wsId)
        .maybeSingle();
      if (wsRow) {
        return {
          workspaceId: wsId,
          ownerId: asString((wsRow as Record<string, unknown>)["owner_id"], userId),
          isNew: false,
        };
      }
    }
  }

  // 3. Create initial workspace for this user
  const workspaceId = `ws_${userId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 20)}`;
  const wsRow = workspaceToRow(
    fallbackState.workspace,
    workspaceId,
    userId,
    fallbackState.activeCompanyId,
  );
  const { error: createErr } = await supabase
    .from("workspaces")
    .upsert(wsRow, { onConflict: "id" });
  if (createErr) throw createErr;

  if (fallbackState.companies.length > 0) {
    await upsertChunks(
      supabase,
      "companies",
      fallbackState.companies.map((c) => companyToRow(c, workspaceId, userId)),
    );
  }

  return { workspaceId, ownerId: userId, isNew: true };
}

export type SyncTableName = Exclude<(typeof SUPABASE_TABLE_NAMES)[number], "workspaces">;

export interface PendingSyncOps {
  workspaceId: string;
  workspaceDirty: boolean;
  upserts: Record<SyncTableName, string[]>;
  deletes: Record<SyncTableName, string[]>;
}

const SYNC_DATA_TABLES: readonly SyncTableName[] = [
  "companies",
  "staff_members",
  "masters",
  "vouchers",
  "beams",
  "takas",
  "stock_ledger",
  "ledger_entries",
  "operations",
] as const;

export function createEmptyPendingSyncOps(workspaceId = ""): PendingSyncOps {
  return {
    workspaceId,
    workspaceDirty: false,
    upserts: {
      companies: [],
      staff_members: [],
      masters: [],
      vouchers: [],
      beams: [],
      takas: [],
      stock_ledger: [],
      ledger_entries: [],
      operations: [],
    },
    deletes: {
      companies: [],
      staff_members: [],
      masters: [],
      vouchers: [],
      beams: [],
      takas: [],
      stock_ledger: [],
      ledger_entries: [],
      operations: [],
    },
  };
}

export function countPendingSyncOps(ops: PendingSyncOps): number {
  let total = ops.workspaceDirty ? 1 : 0;
  for (const t of SYNC_DATA_TABLES) {
    total += ops.upserts[t].length + ops.deletes[t].length;
  }
  return total;
}

export function mergePendingSyncOps(base: PendingSyncOps, delta: PendingSyncOps): PendingSyncOps {
  const next = createEmptyPendingSyncOps(delta.workspaceId || base.workspaceId);
  next.workspaceDirty = base.workspaceDirty || delta.workspaceDirty;

  for (const t of SYNC_DATA_TABLES) {
    const upsertSet = new Set(base.upserts[t]);
    const deleteSet = new Set(base.deletes[t]);

    for (const id of delta.upserts[t]) {
      upsertSet.add(id);
      deleteSet.delete(id);
    }
    for (const id of delta.deletes[t]) {
      deleteSet.add(id);
      upsertSet.delete(id);
    }

    next.upserts[t] = [...upsertSet];
    next.deletes[t] = [...deleteSet];
  }
  return next;
}

async function fetchAllTableRows(
  supabase: SupabaseClient,
  table: SyncTableName,
  workspaceId: string,
  orderColumn = "id",
): Promise<Record<string, unknown>[]> {
  const PAGE_SIZE = 1000;
  const rows: Record<string, unknown>[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .eq("workspace_id", workspaceId)
      .order(orderColumn, { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(formatSupabaseError(table, error));
    const batch = (data ?? []) as Record<string, unknown>[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return rows;
}

export async function loadWorkspaceBundle(workspaceId: string): Promise<SyncableDBState | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  const [wsRes, compRows, staffRows, mstRows, vchRows, bmRows, tkRows, slRows, leRows, opRows] =
    await Promise.all([
      supabase.from("workspaces").select("*").eq("id", workspaceId).maybeSingle(),
      fetchAllTableRows(supabase, "companies", workspaceId, "created_at"),
      fetchAllTableRows(supabase, "staff_members", workspaceId, "uid"),
      fetchAllTableRows(supabase, "masters", workspaceId, "id"),
      fetchAllTableRows(supabase, "vouchers", workspaceId, "id"),
      fetchAllTableRows(supabase, "beams", workspaceId, "id"),
      fetchAllTableRows(supabase, "takas", workspaceId, "id"),
      fetchAllTableRows(supabase, "stock_ledger", workspaceId, "id"),
      fetchAllTableRows(supabase, "ledger_entries", workspaceId, "id"),
      fetchAllTableRows(supabase, "operations", workspaceId, "id"),
    ]);

  if (wsRes.error) throw new Error(formatSupabaseError("workspaces", wsRes.error));
  if (!wsRes.data) return null;

  const { workspace, activeCompanyId } = mapWorkspaceRow(wsRes.data as Record<string, unknown>);
  const companies = compRows.map((r) => mapCompanyRow(r));
  const resolvedCompanies =
    companies.length > 0
      ? companies
      : [
          {
            id: activeCompanyId || "comp_main",
            companyName: workspace.companyName,
            gstin: workspace.gstin ?? "",
            state: workspace.state ?? "Gujarat",
            stateCode: workspace.stateCode ?? "24",
            address: workspace.address ?? "",
            phone: workspace.phone ?? "",
            email: workspace.email ?? "",
            financialYear: workspace.financialYear ?? "2026-2027",
            bankName: workspace.bankName ?? "",
            bankAccountNo: workspace.bankAccountNo ?? "",
            bankIfsc: workspace.bankIfsc ?? "",
            invoiceTerms: workspace.invoiceTerms ?? "",
            createdAt: workspace.createdAt,
            updatedAt: workspace.updatedAt,
          },
        ];

  const validActiveCompanyId = resolvedCompanies.some((c) => c.id === activeCompanyId)
    ? activeCompanyId
    : resolvedCompanies[0]!.id;

  return {
    workspace,
    companies: resolvedCompanies,
    activeCompanyId: validActiveCompanyId,
    staff: staffRows.map((r) => mapStaffRow(r)),
    masters: mstRows.map((r) => mapMasterRow(r)),
    vouchers: vchRows.map((r) => mapVoucherRow(r)),
    beams: bmRows.map((r) => mapBeamRow(r)),
    takas: tkRows.map((r) => mapTakaRow(r)),
    stockLedger: slRows.map((r) => mapStockLedgerRow(r)),
    ledgerEntries: leRows.map((r) => mapLedgerEntryRow(r)),
    operations: opRows.map((r) => mapOperationRow(r)),
  };
}

export async function pushFullWorkspaceBundle(
  state: SyncableDBState,
  workspaceId: string,
  ownerId: string,
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  await upsertChunks(supabase, "workspaces", [
    workspaceToRow(state.workspace, workspaceId, ownerId, state.activeCompanyId),
  ]);
  await upsertChunks(
    supabase,
    "companies",
    state.companies.map((c) => companyToRow(c, workspaceId, ownerId)),
  );
  await upsertChunks(
    supabase,
    "staff_members",
    state.staff.map((s) => staffToRow(s, workspaceId)),
    "workspace_id,uid",
  );
  await upsertChunks(
    supabase,
    "masters",
    state.masters.map((m) => masterToRow(m, workspaceId, ownerId)),
  );
  await upsertChunks(
    supabase,
    "vouchers",
    state.vouchers.map((v) => voucherToRow(v, workspaceId, ownerId)),
  );
  await upsertChunks(
    supabase,
    "beams",
    state.beams.map((b) => beamToRow(b, workspaceId, ownerId)),
  );
  await upsertChunks(
    supabase,
    "takas",
    state.takas.map((t) => takaToRow(t, workspaceId, ownerId)),
  );
  await upsertChunks(
    supabase,
    "stock_ledger",
    state.stockLedger.map((sl) => stockLedgerToRow(sl, workspaceId, ownerId)),
  );
  await upsertChunks(
    supabase,
    "ledger_entries",
    state.ledgerEntries.map((le) => ledgerEntryToRow(le, workspaceId, ownerId)),
  );
  await upsertChunks(
    supabase,
    "operations",
    state.operations.slice(0, 500).map((op) => operationToRow(op, workspaceId, ownerId)),
  );
}

function diffByKey<T>(
  prevArr: T[],
  nextArr: T[],
  getKey: (item: T) => string,
): { upserts: T[]; deletedIds: string[] } {
  if (prevArr === nextArr) return { upserts: [], deletedIds: [] };
  const prevMap = new Map<string, T>();
  for (const item of prevArr) prevMap.set(getKey(item), item);
  const nextKeys = new Set<string>();
  const upserts: T[] = [];
  for (const item of nextArr) {
    const key = getKey(item);
    nextKeys.add(key);
    const old = prevMap.get(key);
    if (!old || old !== item) {
      upserts.push(item);
    }
  }
  const deletedIds: string[] = [];
  for (const key of prevMap.keys()) {
    if (!nextKeys.has(key)) deletedIds.push(key);
  }
  return { upserts, deletedIds };
}

export function collectStateDiffOps(
  prev: SyncableDBState,
  next: SyncableDBState,
  workspaceId: string,
): PendingSyncOps {
  const ops = createEmptyPendingSyncOps(workspaceId);
  ops.workspaceDirty =
    prev.workspace !== next.workspace || prev.activeCompanyId !== next.activeCompanyId;

  const companiesDiff = diffByKey(prev.companies, next.companies, (c) => c.id);
  ops.upserts.companies = companiesDiff.upserts.map((c) => c.id);
  ops.deletes.companies = companiesDiff.deletedIds;

  const staffDiff = diffByKey(prev.staff, next.staff, (s) => s.uid);
  ops.upserts.staff_members = staffDiff.upserts.map((s) => s.uid);
  ops.deletes.staff_members = staffDiff.deletedIds;

  const mastersDiff = diffByKey(prev.masters, next.masters, (m) => m.id);
  ops.upserts.masters = mastersDiff.upserts.map((m) => m.id);
  ops.deletes.masters = mastersDiff.deletedIds;

  const vouchersDiff = diffByKey(prev.vouchers, next.vouchers, (v) => v.id);
  ops.upserts.vouchers = vouchersDiff.upserts.map((v) => v.id);
  ops.deletes.vouchers = vouchersDiff.deletedIds;

  const beamsDiff = diffByKey(prev.beams, next.beams, (b) => b.id);
  ops.upserts.beams = beamsDiff.upserts.map((b) => b.id);
  ops.deletes.beams = beamsDiff.deletedIds;

  const takasDiff = diffByKey(prev.takas, next.takas, (t) => t.id);
  ops.upserts.takas = takasDiff.upserts.map((t) => t.id);
  ops.deletes.takas = takasDiff.deletedIds;

  const stockDiff = diffByKey(prev.stockLedger, next.stockLedger, (sl) => sl.id);
  ops.upserts.stock_ledger = stockDiff.upserts.map((sl) => sl.id);
  ops.deletes.stock_ledger = stockDiff.deletedIds;

  const ledgerDiff = diffByKey(prev.ledgerEntries, next.ledgerEntries, (le) => le.id);
  ops.upserts.ledger_entries = ledgerDiff.upserts.map((le) => le.id);
  ops.deletes.ledger_entries = ledgerDiff.deletedIds;

  const opsDiff = diffByKey(prev.operations, next.operations, (o) => o.id);
  ops.upserts.operations = opsDiff.upserts.map((o) => o.id);
  ops.deletes.operations = opsDiff.deletedIds;

  return ops;
}

export async function flushPendingOpsToSupabase(
  state: SyncableDBState,
  ops: PendingSyncOps,
  workspaceId: string,
  ownerId: string,
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  if (ops.workspaceDirty) {
    await upsertChunks(supabase, "workspaces", [
      workspaceToRow(state.workspace, workspaceId, ownerId, state.activeCompanyId),
    ]);
  }

  const syncTable = async <T>(
    table: SyncTableName,
    list: T[],
    getKey: (item: T) => string,
    toRow: (item: T) => Record<string, unknown>,
    idColumn = "id",
    onConflict = "id",
  ) => {
    const upIds = new Set(ops.upserts[table]);
    const delIds = ops.deletes[table];
    if (upIds.size > 0) {
      const rows = list.filter((item) => upIds.has(getKey(item))).map(toRow);
      if (rows.length > 0) {
        await upsertChunks(supabase, table, rows, onConflict);
      }
    }
    if (delIds.length > 0) {
      await deleteByIds(supabase, table, delIds, idColumn, workspaceId);
    }
  };

  await syncTable(
    "companies",
    state.companies,
    (c) => c.id,
    (c) => companyToRow(c, workspaceId, ownerId),
  );
  await syncTable(
    "staff_members",
    state.staff,
    (s) => s.uid,
    (s) => staffToRow(s, workspaceId),
    "uid",
    "workspace_id,uid",
  );
  await syncTable(
    "masters",
    state.masters,
    (m) => m.id,
    (m) => masterToRow(m, workspaceId, ownerId),
  );
  await syncTable(
    "vouchers",
    state.vouchers,
    (v) => v.id,
    (v) => voucherToRow(v, workspaceId, ownerId),
  );
  await syncTable(
    "beams",
    state.beams,
    (b) => b.id,
    (b) => beamToRow(b, workspaceId, ownerId),
  );
  await syncTable(
    "takas",
    state.takas,
    (t) => t.id,
    (t) => takaToRow(t, workspaceId, ownerId),
  );
  await syncTable(
    "stock_ledger",
    state.stockLedger,
    (sl) => sl.id,
    (sl) => stockLedgerToRow(sl, workspaceId, ownerId),
  );
  await syncTable(
    "ledger_entries",
    state.ledgerEntries,
    (le) => le.id,
    (le) => ledgerEntryToRow(le, workspaceId, ownerId),
  );
  await syncTable(
    "operations",
    state.operations,
    (o) => o.id,
    (o) => operationToRow(o, workspaceId, ownerId),
  );
}

export async function syncStateDiffToSupabase(
  prev: SyncableDBState,
  next: SyncableDBState,
  workspaceId: string,
  ownerId: string,
): Promise<void> {
  const ops = collectStateDiffOps(prev, next, workspaceId);
  if (countPendingSyncOps(ops) === 0) return;
  await flushPendingOpsToSupabase(next, ops, workspaceId, ownerId);
}

let realtimeChannelSeq = 0;

export function subscribeWorkspaceRealtime(
  workspaceId: string,
  onEvent: (payload: SupabaseRealtimePayload) => void,
  onStatus?: (status: "SUBSCRIBED" | "CLOSED" | "CHANNEL_ERROR" | "TIMED_OUT") => void,
): RealtimeChannel | null {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  realtimeChannelSeq += 1;
  let channel = supabase.channel(`loomledger_ws_${workspaceId}_${realtimeChannelSeq}`);
  for (const table of SUPABASE_TABLE_NAMES) {
    const filter =
      table === "workspaces" ? `id=eq.${workspaceId}` : `workspace_id=eq.${workspaceId}`;
    channel = channel.on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table,
        filter,
      },
      (raw) => {
        onEvent({
          table,
          eventType: raw.eventType as "INSERT" | "UPDATE" | "DELETE",
          newRow:
            raw.new && Object.keys(raw.new).length > 0
              ? (raw.new as Record<string, unknown>)
              : null,
          oldRow:
            raw.old && Object.keys(raw.old).length > 0
              ? (raw.old as Record<string, unknown>)
              : null,
        });
      },
    );
  }

  channel.subscribe((status) => {
    if (
      status === "SUBSCRIBED" ||
      status === "CLOSED" ||
      status === "CHANNEL_ERROR" ||
      status === "TIMED_OUT"
    ) {
      onStatus?.(status);
    }
  });

  return channel;
}

export function subscribeWorkspaceBroadcast(
  workspaceId: string,
  clientId: string,
  onSignal: () => void,
): RealtimeChannel | null {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  const channel = supabase.channel(`loomledger_live_${workspaceId}`, {
    config: {
      broadcast: { self: false },
    },
  });

  channel
    .on("broadcast", { event: "data_sync" }, (msg) => {
      const rawPayload = msg?.["payload"];
      const senderId =
        rawPayload && typeof rawPayload === "object"
          ? (rawPayload as Record<string, unknown>)["senderId"]
          : null;
      if (senderId === clientId) return;
      onSignal();
    })
    .subscribe();

  return channel;
}

export function sendWorkspaceBroadcast(channel: RealtimeChannel | null, clientId: string): void {
  if (!channel) return;
  try {
    void channel
      .send({
        type: "broadcast",
        event: "data_sync",
        payload: { senderId: clientId, at: Date.now() },
      })
      .catch(() => {
        // Fallback postgres_changes and polling still deliver updates
      });
  } catch {
    // Ignore send errors on closed/reconnecting channels
  }
}

export async function runSupabaseDiagnostics(
  workspaceId?: string | null,
): Promise<SupabaseDiagnosticsResult> {
  const projectHost = getSupabasePublicUrlHost();
  const supabase = getSupabaseClient();
  if (!supabase) {
    return {
      configured: false,
      projectHost,
      signedIn: false,
      userEmail: null,
      userId: null,
      workspaceFound: false,
      tables: [],
      summaryError:
        "Supabase URL / Publishable Key environment variables are not set (VITE_SUPABASE_URL & VITE_SUPABASE_PUBLISHABLE_KEY or SUPABASE_URL & SUPABASE_PUBLISHABLE_KEY).",
    };
  }

  const targetWorkspaceId = workspaceId || DIRECT_WORKSPACE_ID;

  const REQUIRED_COLS: Record<(typeof SUPABASE_TABLE_NAMES)[number], string> = {
    workspaces: "id,owner_id,active_company_id,app_preferences",
    companies: "id,workspace_id,owner_id,company_name",
    staff_members: "workspace_id,uid,email,role,active",
    masters: "id,workspace_id,master_type,code,name,details",
    vouchers: "id,workspace_id,company_id,voucher_type,voucher_number,details",
    beams: "id,workspace_id,beam_number,godown,details",
    takas: "id,workspace_id,taka_number,godown,details",
    stock_ledger: "id,workspace_id,company_id,godown,item_name",
    ledger_entries: "id,workspace_id,company_id,party_id,account_code",
    operations: "id,workspace_id,op_type,op_date,details",
  };

  const checks: SupabaseTableCheck[] = await Promise.all(
    SUPABASE_TABLE_NAMES.map(async (table) => {
      try {
        let query = supabase
          .from(table)
          .select(REQUIRED_COLS[table], { count: "exact", head: true });
        query =
          table === "workspaces"
            ? query.eq("id", targetWorkspaceId)
            : query.eq("workspace_id", targetWorkspaceId);
        const { count, error } = await query;
        if (error) {
          return {
            table,
            ok: false,
            count: null,
            error: formatSupabaseError(table, error),
          };
        }
        return {
          table,
          ok: true,
          count: count ?? 0,
        };
      } catch (err) {
        return {
          table,
          ok: false,
          count: null,
          error: err instanceof Error ? err.message : "Request failed",
        };
      }
    }),
  );

  const failed = checks.filter((c) => !c.ok);
  const wsCheck = checks.find((c) => c.table === "workspaces");
  const workspaceFound = Boolean(wsCheck?.ok && (wsCheck.count ?? 0) > 0);
  let summaryError: string | null = null;
  if (failed.length > 0) {
    summaryError = failed[0]?.error || "One or more tables failed.";
  } else if (!workspaceFound) {
    // Non-destructive check: confirm direct insert permission isn't blocked by RLS
    const { error: probeErr } = await supabase.from("workspaces").upsert(
      {
        id: targetWorkspaceId,
        owner_id: DIRECT_OWNER_ID,
        company_name: "LoomLedger Textile Mills",
      },
      { onConflict: "id" },
    );
    if (probeErr) {
      summaryError = isRlsBlockedError(probeErr)
        ? "Supabase RLS is blocking direct access (42501). Run the 1-time Direct Access SQL in Supabase SQL Editor — no sign-in needed."
        : formatSupabaseError("workspaces", probeErr);
    }
  }

  return {
    configured: true,
    projectHost,
    signedIn: false,
    userEmail: null,
    userId: DIRECT_OWNER_ID,
    workspaceFound: workspaceFound || !summaryError,
    tables: checks,
    summaryError,
  };
}
