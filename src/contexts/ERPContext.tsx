import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import {
  buildDoubleEntryPostings,
  buildStockLedgerMovements,
  calculateTakaAverageWet,
  computeBeamMeterAfterTakaChange,
  DEFAULT_APP_PREFERENCES,
  isMeterUnit,
  mergeAppPreferences,
  round2,
} from "@/lib/erp-math";
import { SAMPLE_MASTERS } from "@/lib/sample-seed";
import {
  findOrCreateUserWorkspace,
  getSupabaseClient,
  getSupabasePublicUrlHost,
  isSupabaseConfigured,
  loadWorkspaceBundle,
  mapBeamRow,
  mapCompanyRow,
  mapLedgerEntryRow,
  mapMasterRow,
  mapOperationRow,
  mapStaffRow,
  mapStockLedgerRow,
  mapTakaRow,
  mapVoucherRow,
  mapWorkspaceRow,
  pushFullWorkspaceBundle,
  runSupabaseDiagnostics,
  setSupabaseRealtimeAuth,
  setSupabaseRuntimeConfig,
  subscribeWorkspaceRealtime,
  syncStateDiffToSupabase,
  type SupabaseDiagnosticsResult,
  type SupabaseRealtimePayload,
} from "@/lib/supabase-sync";
import type {
  AppPreferences,
  BeamRecord,
  ChallanMeterEntry,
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

const STORAGE_KEY = "loomledger_local_db_v1";
const LOCAL_WORKSPACE_ID = "ws_local_main";
const LOCAL_OWNER_ID = "local_owner";
const DEFAULT_COMPANY_ID = "comp_main";

export function makeSafeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 24);
  const rand =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto
          .randomUUID()
          .replace(/[^a-zA-Z0-9]/g, "")
          .slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${cleanPrefix}_${rand}`;
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

interface LocalDBState {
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

function createCompanyFromWorkspace(ws: Workspace, id = DEFAULT_COMPANY_ID): CompanyProfile {
  const nowIso = new Date().toISOString();
  return {
    id,
    companyName: ws.companyName || "LoomLedger Textile Mills",
    gstin: ws.gstin || "",
    state: ws.state || "Gujarat",
    stateCode: ws.stateCode || "24",
    address: ws.address || "",
    phone: ws.phone || "",
    email: ws.email || "",
    financialYear: ws.financialYear || "2026-2027",
    bankName: ws.bankName || "",
    bankAccountNo: ws.bankAccountNo || "",
    bankIfsc: ws.bankIfsc || "",
    invoiceTerms:
      ws.invoiceTerms ||
      "Subject to local jurisdiction. Interest @1.5% per month (18% p.a.) after due date.",
    createdAt: ws.createdAt ?? nowIso,
    updatedAt: ws.updatedAt ?? nowIso,
  };
}

function createDefaultWorkspace(): Workspace {
  const nowIso = new Date().toISOString();
  return {
    id: LOCAL_WORKSPACE_ID,
    ownerId: LOCAL_OWNER_ID,
    companyName: "LoomLedger Textile Mills",
    gstin: "",
    state: "Gujarat",
    stateCode: "24",
    address: "",
    phone: "",
    email: "",
    financialYear: "2026-2027",
    takaAvgWeightBasis: "net",
    stockValuationMethod: "WEIGHTED_AVERAGE",
    allowNegativeStock: false,
    bankName: "",
    bankAccountNo: "",
    bankIfsc: "",
    invoiceTerms:
      "Subject to local jurisdiction. Interest @1.5% per month (18% p.a.) after due date.",
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

function createInitialLocalState(): LocalDBState {
  const ws = createDefaultWorkspace();
  return {
    workspace: ws,
    companies: [createCompanyFromWorkspace(ws, DEFAULT_COMPANY_ID)],
    activeCompanyId: DEFAULT_COMPANY_ID,
    staff: [],
    masters: [],
    vouchers: [],
    beams: [],
    takas: [],
    stockLedger: [],
    ledgerEntries: [],
    operations: [],
  };
}

function loadLocalState(): LocalDBState {
  if (typeof window === "undefined") return createInitialLocalState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialLocalState();
    const parsed = JSON.parse(raw) as Partial<LocalDBState>;
    const workspace = parsed.workspace
      ? { ...createDefaultWorkspace(), ...parsed.workspace }
      : createDefaultWorkspace();
    const companies =
      Array.isArray(parsed.companies) && parsed.companies.length > 0
        ? parsed.companies
        : [createCompanyFromWorkspace(workspace, DEFAULT_COMPANY_ID)];
    const activeCompanyId =
      typeof parsed.activeCompanyId === "string" &&
      companies.some((c) => c.id === parsed.activeCompanyId)
        ? parsed.activeCompanyId
        : companies[0]!.id;
    return {
      workspace,
      companies,
      activeCompanyId,
      staff: Array.isArray(parsed.staff) ? parsed.staff : [],
      masters: Array.isArray(parsed.masters) ? parsed.masters : [],
      vouchers: Array.isArray(parsed.vouchers) ? parsed.vouchers : [],
      beams: Array.isArray(parsed.beams) ? parsed.beams : [],
      takas: Array.isArray(parsed.takas) ? parsed.takas : [],
      stockLedger: Array.isArray(parsed.stockLedger) ? parsed.stockLedger : [],
      ledgerEntries: Array.isArray(parsed.ledgerEntries) ? parsed.ledgerEntries : [],
      operations: Array.isArray(parsed.operations) ? parsed.operations : [],
    };
  } catch {
    return createInitialLocalState();
  }
}

function persistLocalState(state: LocalDBState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn("Unable to persist workspace data to localStorage:", err);
  }
}

interface SaveVoucherInput {
  id?: string;
  voucherType: VoucherRecord["voucherType"];
  voucherNumber: string;
  voucherDate: string;
  partyId?: string;
  partyName?: string;
  status: VoucherRecord["status"];
  grandTotal: number;
  paidAmount: number;
  balanceAmount: number;
  details: Record<string, unknown>;
  items?: VoucherLineItem[];
  adjustedInvoices?: Array<{
    voucherId: string;
    amount: number;
    interestStatus?: "paid" | "pending" | "none";
    interestAmount?: number;
    interestPaidAmount?: number;
    overdueDays?: number;
  }>;
  fromChallanId?: string;
  fromPoId?: string;
}

interface ERPContextValue {
  workspace: Workspace | null;
  companies: CompanyProfile[];
  activeCompanyId: string;
  activeCompany: CompanyProfile;
  switchCompany: (companyId: string) => void;
  saveCompany: (
    data: Omit<CompanyProfile, "id" | "createdAt" | "updatedAt"> & { id?: string },
    switchToNew?: boolean,
  ) => Promise<string>;
  deleteCompany: (companyId: string) => Promise<void>;
  cloudSync: {
    configured: boolean;
    connected: boolean;
    realtimeLive: boolean;
    syncing: boolean;
    projectHost: string;
    userEmail: string | null;
    workspaceId: string | null;
    lastSyncedAt: string | null;
    error: string | null;
  };
  signInSupabase: (email: string, password: string) => Promise<void>;
  signUpSupabase: (email: string, password: string) => Promise<void>;
  signOutSupabase: () => Promise<void>;
  syncNowWithSupabase: () => Promise<void>;
  pushLocalToSupabase: () => Promise<void>;
  runCloudDiagnostics: () => Promise<SupabaseDiagnosticsResult>;
  loading: boolean;
  staff: StaffMember[];
  masters: MasterRecord[];
  vouchers: VoucherRecord[];
  allVouchers: VoucherRecord[];
  beams: BeamRecord[];
  takas: TakaRecord[];
  stockLedger: StockLedgerEntry[];
  ledgerEntries: LedgerEntry[];
  allLedgerEntries: LedgerEntry[];
  operations: OperationRecord[];
  itemStockMap: Map<string, number>;
  appPrefs: AppPreferences;
  nextVoucherNumber: (prefix: string, voucherType?: string) => string;
  saveMaster: (
    data: Omit<MasterRecord, "id" | "workspaceId" | "ownerId" | "createdAt" | "updatedAt"> & {
      id?: string;
    },
  ) => Promise<string>;
  deleteMaster: (id: string) => Promise<void>;
  saveVoucher: (input: SaveVoucherInput) => Promise<string>;
  cancelVoucher: (voucher: VoucherRecord) => Promise<void>;
  updateVoucherInterestStatus: (
    voucherId: string,
    status: "paid" | "pending" | "none",
    interestPaidAmount?: number,
  ) => Promise<void>;
  saveBeam: (
    data: Omit<BeamRecord, "id" | "workspaceId" | "ownerId" | "createdAt" | "updatedAt"> & {
      id?: string;
    },
  ) => Promise<string>;
  deleteBeam: (id: string) => Promise<void>;
  saveTaka: (
    data: Omit<TakaRecord, "id" | "workspaceId" | "ownerId" | "createdAt" | "updatedAt"> & {
      id?: string;
    },
  ) => Promise<string>;
  bulkSaveTakas: (
    items: Array<Omit<TakaRecord, "workspaceId" | "ownerId" | "createdAt" | "updatedAt" | "id">>,
  ) => Promise<number>;
  deleteTaka: (id: string) => Promise<void>;
  saveOperation: (
    data: Omit<OperationRecord, "id" | "workspaceId" | "ownerId" | "createdAt" | "updatedAt"> & {
      id?: string;
    },
  ) => Promise<string>;
  deleteOperation: (id: string) => Promise<void>;
  toggleLedgerReconciled: (entry: LedgerEntry) => Promise<void>;
  updateWorkspaceSettings: (patch: Partial<Workspace>) => Promise<void>;
  updateAppPrefs: (patch: Partial<AppPreferences>) => Promise<void>;
  saveStaffMember: (
    member: Omit<StaffMember, "workspaceId" | "createdBy" | "createdAt" | "updatedAt">,
  ) => Promise<void>;
  deleteStaffMember: (uid: string) => Promise<void>;
  loadSampleMillData: () => Promise<void>;
  restoreSnapshot: (snapshot: {
    masters?: MasterRecord[];
    beams?: BeamRecord[];
    takas?: TakaRecord[];
    vouchers?: VoucherRecord[];
    operations?: OperationRecord[];
  }) => Promise<void>;
}

const ERPContext = createContext<ERPContextValue | null>(null);

export function useERP(): ERPContextValue {
  const ctx = useContext(ERPContext);
  if (!ctx) throw new Error("useERP must be used within ERPProvider");
  return ctx;
}

function sanitizeDetails(obj: Record<string, unknown>, maxKeys = 60): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const entries = Object.entries(obj).slice(0, maxKeys);
  for (const [k, v] of entries) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function makeAuditOp(action: string, summary: string, workspaceId: string): OperationRecord {
  const nowIso = new Date().toISOString();
  return {
    id: makeSafeId("aud"),
    workspaceId,
    ownerId: LOCAL_OWNER_ID,
    opType: "audit_log",
    refNumber: action.slice(0, 64),
    opDate: todayISO(),
    status: "Logged",
    details: { summary: summary.slice(0, 240) },
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export const ERPProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<LocalDBState>(() => createInitialLocalState());
  const [loading, setLoading] = useState(true);
  const hydratedRef = useRef(false);
  const stateRef = useRef<LocalDBState>(state);
  const cloudMetaRef = useRef<{ workspaceId: string; ownerId: string; connected: boolean }>({
    workspaceId: LOCAL_WORKSPACE_ID,
    ownerId: LOCAL_OWNER_ID,
    connected: false,
  });
  const syncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const realtimeChannelRef = useRef<ReturnType<typeof subscribeWorkspaceRealtime>>(null);
  const connectingUidRef = useRef<string | null>(null);
  const lastSyncToastAtRef = useRef(0);
  const refreshingRemoteRef = useRef(false);
  const realtimeDroppedRef = useRef(false);

  const [cloudSync, setCloudSync] = useState<ERPContextValue["cloudSync"]>(() => ({
    configured: isSupabaseConfigured(),
    connected: false,
    realtimeLive: false,
    syncing: false,
    projectHost: getSupabasePublicUrlHost(),
    userEmail: null,
    workspaceId: null,
    lastSyncedAt: null,
    error: null,
  }));

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const applyRemoteRealtimeEvent = useCallback((payload: SupabaseRealtimePayload) => {
    const toMs = (v: unknown): number => {
      if (typeof v === "string" && v.trim()) {
        const t = Date.parse(v);
        return Number.isFinite(t) ? t : 0;
      }
      return 0;
    };

    setState((prev) => {
      let next: LocalDBState = prev;
      const { table, eventType, newRow, oldRow } = payload;

      const upsertById = <T extends { id: string; updatedAt?: unknown }>(arr: T[], rec: T): T[] => {
        const idx = arr.findIndex((x) => x.id === rec.id);
        if (idx === -1) return [rec, ...arr];
        const existing = arr[idx]!;
        const inMs = toMs(rec.updatedAt);
        const curMs = toMs(existing.updatedAt);
        if (inMs > 0 && curMs > 0 && inMs < curMs) return arr;
        const copy = [...arr];
        copy[idx] = rec;
        return copy;
      };

      if (table === "workspaces" && newRow && eventType !== "DELETE") {
        const mapped = mapWorkspaceRow(newRow);
        const inMs = toMs(mapped.workspace.updatedAt);
        const curMs = toMs(prev.workspace.updatedAt);
        if (inMs === 0 || curMs === 0 || inMs >= curMs) {
          const validActive = prev.companies.some((c) => c.id === mapped.activeCompanyId)
            ? mapped.activeCompanyId
            : prev.activeCompanyId;
          next = { ...prev, workspace: mapped.workspace, activeCompanyId: validActive };
        }
      } else if (table === "companies") {
        if (eventType === "DELETE" && oldRow?.["id"]) {
          const delId = String(oldRow["id"]);
          const filtered = prev.companies.filter((c) => c.id !== delId);
          if (filtered.length > 0) {
            next = {
              ...prev,
              companies: filtered,
              activeCompanyId:
                prev.activeCompanyId === delId ? filtered[0]!.id : prev.activeCompanyId,
            };
          }
        } else if (newRow) {
          next = { ...prev, companies: upsertById(prev.companies, mapCompanyRow(newRow)) };
        }
      } else if (table === "staff_members") {
        if (eventType === "DELETE" && oldRow?.["uid"]) {
          const delUid = String(oldRow["uid"]);
          next = { ...prev, staff: prev.staff.filter((s) => s.uid !== delUid) };
        } else if (newRow) {
          const rec = mapStaffRow(newRow);
          const idx = prev.staff.findIndex((s) => s.uid === rec.uid);
          if (idx === -1) {
            next = { ...prev, staff: [...prev.staff, rec] };
          } else {
            const existing = prev.staff[idx]!;
            const inMs = toMs(rec.updatedAt);
            const curMs = toMs(existing.updatedAt);
            if (inMs === 0 || curMs === 0 || inMs >= curMs) {
              const nextStaff = prev.staff.map((s, i) => (i === idx ? rec : s));
              next = { ...prev, staff: nextStaff };
            }
          }
        }
      } else if (table === "masters") {
        if (eventType === "DELETE" && oldRow?.["id"]) {
          next = { ...prev, masters: prev.masters.filter((m) => m.id !== String(oldRow["id"])) };
        } else if (newRow) {
          next = { ...prev, masters: upsertById(prev.masters, mapMasterRow(newRow)) };
        }
      } else if (table === "vouchers") {
        if (eventType === "DELETE" && oldRow?.["id"]) {
          next = { ...prev, vouchers: prev.vouchers.filter((v) => v.id !== String(oldRow["id"])) };
        } else if (newRow) {
          next = { ...prev, vouchers: upsertById(prev.vouchers, mapVoucherRow(newRow)) };
        }
      } else if (table === "beams") {
        if (eventType === "DELETE" && oldRow?.["id"]) {
          next = { ...prev, beams: prev.beams.filter((b) => b.id !== String(oldRow["id"])) };
        } else if (newRow) {
          next = { ...prev, beams: upsertById(prev.beams, mapBeamRow(newRow)) };
        }
      } else if (table === "takas") {
        if (eventType === "DELETE" && oldRow?.["id"]) {
          next = { ...prev, takas: prev.takas.filter((t) => t.id !== String(oldRow["id"])) };
        } else if (newRow) {
          next = { ...prev, takas: upsertById(prev.takas, mapTakaRow(newRow)) };
        }
      } else if (table === "stock_ledger") {
        if (eventType === "DELETE" && oldRow?.["id"]) {
          next = {
            ...prev,
            stockLedger: prev.stockLedger.filter((s) => s.id !== String(oldRow["id"])),
          };
        } else if (newRow) {
          next = {
            ...prev,
            stockLedger: upsertById(prev.stockLedger, mapStockLedgerRow(newRow)),
          };
        }
      } else if (table === "ledger_entries") {
        if (eventType === "DELETE" && oldRow?.["id"]) {
          next = {
            ...prev,
            ledgerEntries: prev.ledgerEntries.filter((l) => l.id !== String(oldRow["id"])),
          };
        } else if (newRow) {
          next = {
            ...prev,
            ledgerEntries: upsertById(prev.ledgerEntries, mapLedgerEntryRow(newRow)),
          };
        }
      } else if (table === "operations") {
        if (eventType === "DELETE" && oldRow?.["id"]) {
          next = {
            ...prev,
            operations: prev.operations.filter((o) => o.id !== String(oldRow["id"])),
          };
        } else if (newRow) {
          next = { ...prev, operations: upsertById(prev.operations, mapOperationRow(newRow)) };
        }
      }

      if (next !== prev) {
        stateRef.current = next;
        persistLocalState(next);
      }
      return next;
    });
    setCloudSync((prev) => ({ ...prev, lastSyncedAt: new Date().toISOString() }));
  }, []);

  const refreshRemoteSilently = useCallback(async () => {
    if (!cloudMetaRef.current.connected || refreshingRemoteRef.current) return;
    refreshingRemoteRef.current = true;
    try {
      const remote = await loadWorkspaceBundle(cloudMetaRef.current.workspaceId);
      if (remote) {
        stateRef.current = remote;
        setState(remote);
        persistLocalState(remote);
        setCloudSync((prev) => ({
          ...prev,
          lastSyncedAt: new Date().toISOString(),
          error: null,
        }));
      }
    } catch {
      // Keep current state intact if background refresh fails temporarily
    } finally {
      refreshingRemoteRef.current = false;
    }
  }, []);

  const connectSupabaseSession = useCallback(
    async (userId: string, userEmail: string | null, accessToken?: string | null) => {
      const supabase = getSupabaseClient();
      if (!supabase) return;
      if (connectingUidRef.current === userId) return;
      connectingUidRef.current = userId;
      setCloudSync((prev) => ({
        ...prev,
        configured: true,
        projectHost: getSupabasePublicUrlHost(),
        syncing: true,
        userEmail,
        error: null,
      }));
      try {
        if (accessToken) {
          await setSupabaseRealtimeAuth(accessToken);
        }
        const wsMeta = await findOrCreateUserWorkspace(userId, userEmail ?? "", stateRef.current);
        cloudMetaRef.current = {
          workspaceId: wsMeta.workspaceId,
          ownerId: wsMeta.ownerId,
          connected: true,
        };

        if (wsMeta.isNew) {
          await pushFullWorkspaceBundle(stateRef.current, wsMeta.workspaceId, wsMeta.ownerId);
        } else {
          const remote = await loadWorkspaceBundle(wsMeta.workspaceId);
          if (remote) {
            stateRef.current = remote;
            setState(remote);
            persistLocalState(remote);
          }
        }

        if (realtimeChannelRef.current) {
          await supabase.removeChannel(realtimeChannelRef.current);
          realtimeChannelRef.current = null;
        }
        realtimeChannelRef.current = subscribeWorkspaceRealtime(
          wsMeta.workspaceId,
          applyRemoteRealtimeEvent,
          (status) => {
            const isLive = status === "SUBSCRIBED";
            if (!isLive) {
              realtimeDroppedRef.current = true;
            } else if (realtimeDroppedRef.current) {
              realtimeDroppedRef.current = false;
              void refreshRemoteSilently();
            }
            setCloudSync((prev) => ({
              ...prev,
              realtimeLive: isLive,
            }));
          },
        );

        setCloudSync((prev) => ({
          ...prev,
          connected: true,
          syncing: false,
          projectHost: getSupabasePublicUrlHost(),
          userEmail,
          workspaceId: wsMeta.workspaceId,
          lastSyncedAt: new Date().toISOString(),
          error: null,
        }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to connect to Supabase";
        cloudMetaRef.current = { ...cloudMetaRef.current, connected: false };
        setCloudSync((prev) => ({
          ...prev,
          connected: false,
          realtimeLive: false,
          syncing: false,
          error: msg,
        }));
        toast.error(`Supabase sync failed: ${msg}`);
      } finally {
        if (connectingUidRef.current === userId) {
          connectingUidRef.current = null;
        }
      }
    },
    [applyRemoteRealtimeEvent, refreshRemoteSilently],
  );

  useEffect(() => {
    const loaded = loadLocalState();
    stateRef.current = loaded;
    setState(loaded);
    hydratedRef.current = true;
    setLoading(false);

    let active = true;
    let authUnsub: (() => void) | null = null;

    const attachSupabase = () => {
      const supabase = getSupabaseClient();
      if (!supabase || !active) return;

      setCloudSync((prev) => ({
        ...prev,
        configured: true,
        projectHost: getSupabasePublicUrlHost(),
      }));

      void supabase.auth.getSession().then(({ data }) => {
        if (!active) return;
        const session = data.session;
        if (session?.user) {
          void connectSupabaseSession(
            session.user.id,
            session.user.email ?? null,
            session.access_token,
          );
        }
      });

      const { data: authSub } = supabase.auth.onAuthStateChange((event, session) => {
        if (!active) return;
        if ((event === "SIGNED_IN" || event === "TOKEN_REFRESHED") && session?.user) {
          void setSupabaseRealtimeAuth(session.access_token);
          if (event === "SIGNED_IN" && !cloudMetaRef.current.connected) {
            void connectSupabaseSession(
              session.user.id,
              session.user.email ?? null,
              session.access_token,
            );
          }
        } else if (event === "SIGNED_OUT") {
          connectingUidRef.current = null;
          cloudMetaRef.current = {
            workspaceId: LOCAL_WORKSPACE_ID,
            ownerId: LOCAL_OWNER_ID,
            connected: false,
          };
          if (realtimeChannelRef.current) {
            void supabase.removeChannel(realtimeChannelRef.current);
            realtimeChannelRef.current = null;
          }
          setCloudSync((prev) => ({
            ...prev,
            connected: false,
            realtimeLive: false,
            userEmail: null,
            workspaceId: null,
            error: null,
          }));
        }
      });
      authUnsub = () => authSub.subscription.unsubscribe();
    };

    if (isSupabaseConfigured()) {
      attachSupabase();
    } else {
      void fetch("/api/supabase-status")
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            cfg: {
              configured?: boolean;
              supabaseUrl?: string;
              publishableKey?: string;
              projectHost?: string;
            } | null,
          ) => {
            if (!active || !cfg) return;
            if (cfg.configured && cfg.supabaseUrl && cfg.publishableKey) {
              const applied = setSupabaseRuntimeConfig(cfg.supabaseUrl, cfg.publishableKey);
              if (applied) {
                attachSupabase();
                return;
              }
            }
            setCloudSync((prev) => ({
              ...prev,
              configured: false,
              projectHost: cfg.projectHost || "",
            }));
          },
        )
        .catch(() => {
          // Stay cleanly in offline/localStorage mode
        });
    }

    const handleOnlineOrVisible = () => {
      if (document.visibilityState === "hidden") return;
      if (cloudMetaRef.current.connected) {
        void refreshRemoteSilently();
      }
    };
    window.addEventListener("online", handleOnlineOrVisible);
    document.addEventListener("visibilitychange", handleOnlineOrVisible);

    return () => {
      active = false;
      window.removeEventListener("online", handleOnlineOrVisible);
      document.removeEventListener("visibilitychange", handleOnlineOrVisible);
      authUnsub?.();
      const supabase = getSupabaseClient();
      if (supabase && realtimeChannelRef.current) {
        void supabase.removeChannel(realtimeChannelRef.current);
        realtimeChannelRef.current = null;
      }
    };
  }, [connectSupabaseSession, refreshRemoteSilently]);

  const signInSupabase = useCallback(async (email: string, password: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      throw new Error("Supabase env vars are not configured yet.");
    }
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
    toast.success("Signed in to Supabase");
  }, []);

  const signUpSupabase = useCallback(async (email: string, password: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      throw new Error("Supabase env vars are not configured yet.");
    }
    const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
    if (error) throw error;
    if (data.session) {
      toast.success("Account created & connected to Supabase");
    } else {
      toast.success("Check your email to confirm your Supabase account");
    }
  }, []);

  const signOutSupabase = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    await supabase.auth.signOut();
    toast.success("Signed out — working from local cache");
  }, []);

  const syncNowWithSupabase = useCallback(async () => {
    if (!cloudMetaRef.current.connected) {
      throw new Error("Not signed in to Supabase.");
    }
    setCloudSync((prev) => ({ ...prev, syncing: true, error: null }));
    try {
      const remote = await loadWorkspaceBundle(cloudMetaRef.current.workspaceId);
      if (remote) {
        stateRef.current = remote;
        setState(remote);
        persistLocalState(remote);
      }
      setCloudSync((prev) => ({
        ...prev,
        syncing: false,
        lastSyncedAt: new Date().toISOString(),
        error: null,
      }));
      toast.success("Synced latest data from Supabase");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Sync failed";
      setCloudSync((prev) => ({ ...prev, syncing: false, error: msg }));
      toast.error(msg);
    }
  }, []);

  const pushLocalToSupabase = useCallback(async () => {
    if (!cloudMetaRef.current.connected) {
      throw new Error("Not signed in to Supabase.");
    }
    setCloudSync((prev) => ({ ...prev, syncing: true, error: null }));
    try {
      await pushFullWorkspaceBundle(
        stateRef.current,
        cloudMetaRef.current.workspaceId,
        cloudMetaRef.current.ownerId,
      );
      setCloudSync((prev) => ({
        ...prev,
        syncing: false,
        lastSyncedAt: new Date().toISOString(),
        error: null,
      }));
      toast.success("Uploaded all local data to Supabase");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Upload failed";
      setCloudSync((prev) => ({ ...prev, syncing: false, error: msg }));
      toast.error(msg);
    }
  }, []);

  const runCloudDiagnostics = useCallback(async (): Promise<SupabaseDiagnosticsResult> => {
    const targetWs = cloudMetaRef.current.connected ? cloudMetaRef.current.workspaceId : null;
    const result = await runSupabaseDiagnostics(targetWs);
    setCloudSync((prev) => ({
      ...prev,
      configured: result.configured,
      projectHost: result.projectHost,
      error: result.summaryError,
    }));
    return result;
  }, []);

  const commit = useCallback((updater: (prev: LocalDBState) => LocalDBState) => {
    const prev = stateRef.current;
    const next = updater(prev);
    stateRef.current = next;
    setState(next);
    if (hydratedRef.current) {
      persistLocalState(next);
      if (cloudMetaRef.current.connected) {
        const wsId = cloudMetaRef.current.workspaceId;
        const ownerId = cloudMetaRef.current.ownerId;
        setCloudSync((c) => ({ ...c, syncing: true, error: null }));
        syncQueueRef.current = syncQueueRef.current
          .then(() => syncStateDiffToSupabase(prev, next, wsId, ownerId))
          .then(() => {
            setCloudSync((c) => ({
              ...c,
              syncing: false,
              lastSyncedAt: new Date().toISOString(),
              error: null,
            }));
          })
          .catch((err) => {
            const msg = err instanceof Error ? err.message : "Supabase sync error";
            console.warn("Supabase diff sync failed:", msg);
            setCloudSync((c) => ({ ...c, syncing: false, error: msg }));
            const now = Date.now();
            if (now - lastSyncToastAtRef.current > 4000) {
              lastSyncToastAtRef.current = now;
              toast.error(`Supabase save failed: ${msg}`);
            }
          });
      }
    }
  }, []);

  const {
    workspace: baseWorkspace,
    companies,
    activeCompanyId,
    staff,
    masters,
    vouchers: allVouchers,
    beams,
    takas,
    stockLedger,
    ledgerEntries: allLedgerEntries,
    operations,
  } = state;
  const defaultCompanyId = companies[0]?.id ?? DEFAULT_COMPANY_ID;
  const activeCompany = useMemo<CompanyProfile>(
    () =>
      companies.find((c) => c.id === activeCompanyId) ??
      companies[0] ??
      createCompanyFromWorkspace(baseWorkspace, DEFAULT_COMPANY_ID),
    [activeCompanyId, baseWorkspace, companies],
  );
  const workspace = useMemo<Workspace>(
    () => ({
      ...baseWorkspace,
      companyName: activeCompany.companyName,
      gstin: activeCompany.gstin ?? "",
      state: activeCompany.state ?? "Gujarat",
      stateCode: activeCompany.stateCode ?? "24",
      address: activeCompany.address ?? "",
      phone: activeCompany.phone ?? "",
      email: activeCompany.email ?? "",
      financialYear: activeCompany.financialYear ?? "2026-2027",
      bankName: activeCompany.bankName ?? "",
      bankAccountNo: activeCompany.bankAccountNo ?? "",
      bankIfsc: activeCompany.bankIfsc ?? "",
      invoiceTerms:
        activeCompany.invoiceTerms ??
        "Subject to local jurisdiction. Interest @1.5% per month (18% p.a.) after due date.",
    }),
    [activeCompany, baseWorkspace],
  );
  const workspaceId = baseWorkspace.id || LOCAL_WORKSPACE_ID;

  // Strictly separate Sales, Purchase, Receipt, Payment, Challans, Returns & Accounting Ledger per company
  // Stock (stockLedger, itemStockMap) & Production (beams, takas, operations) stay ONE shared pool across all companies.
  const vouchers = useMemo(
    () => allVouchers.filter((v) => (v.companyId || defaultCompanyId) === activeCompany.id),
    [activeCompany.id, allVouchers, defaultCompanyId],
  );
  const ledgerEntries = useMemo(
    () => allLedgerEntries.filter((l) => (l.companyId || defaultCompanyId) === activeCompany.id),
    [activeCompany.id, allLedgerEntries, defaultCompanyId],
  );

  const switchCompany = useCallback(
    (companyId: string) => {
      const target = companies.find((c) => c.id === companyId);
      if (!target) return;
      commit((prev) => ({
        ...prev,
        activeCompanyId: companyId,
      }));
      toast.success(`Switched to ${target.companyName}`);
    },
    [commit, companies],
  );

  const saveCompany: ERPContextValue["saveCompany"] = useCallback(
    async (data, switchToNew = true) => {
      const cleanName = data.companyName.trim();
      if (!cleanName) throw new Error("Company name is required.");
      const id = data.id || makeSafeId("comp");
      const nowIso = new Date().toISOString();
      let created = false;
      commit((prev) => {
        const existing = prev.companies.find((c) => c.id === id);
        created = !existing;
        const record: CompanyProfile = {
          id,
          companyName: cleanName.slice(0, 160),
          ...(data.shortName?.trim() ? { shortName: data.shortName.trim().slice(0, 24) } : {}),
          gstin: (data.gstin ?? "").trim().toUpperCase().slice(0, 15),
          state: (data.state ?? "Gujarat").trim().slice(0, 80),
          stateCode: (data.stateCode ?? "24").trim().slice(0, 4),
          address: (data.address ?? "").trim().slice(0, 400),
          phone: (data.phone ?? "").trim().slice(0, 30),
          email: (data.email ?? "").trim().slice(0, 160),
          financialYear: (data.financialYear ?? "2026-2027").trim().slice(0, 20),
          bankName: (data.bankName ?? "").trim().slice(0, 120),
          bankAccountNo: (data.bankAccountNo ?? "").trim().slice(0, 40),
          bankIfsc: (data.bankIfsc ?? "").trim().toUpperCase().slice(0, 20),
          invoiceTerms: (
            data.invoiceTerms ??
            "Subject to local jurisdiction. Interest @1.5% per month (18% p.a.) after due date."
          )
            .trim()
            .slice(0, 1000),
          createdAt: existing?.createdAt ?? nowIso,
          updatedAt: nowIso,
        };
        const nextCompanies = existing
          ? prev.companies.map((c) => (c.id === id ? record : c))
          : [...prev.companies, record];
        return {
          ...prev,
          companies: nextCompanies,
          activeCompanyId: created && switchToNew ? id : prev.activeCompanyId,
          operations: [
            makeAuditOp(
              existing ? "COMPANY_UPDATE" : "COMPANY_CREATE",
              `Company: ${record.companyName}`,
              workspaceId,
            ),
            ...prev.operations,
          ].slice(0, 500),
        };
      });
      toast.success(created ? `Company "${cleanName}" added` : `Company "${cleanName}" updated`);
      return id;
    },
    [commit, workspaceId],
  );

  const deleteCompany = useCallback(
    async (companyId: string) => {
      if (companies.length <= 1) {
        throw new Error("At least one company must remain active.");
      }
      const linkedVouchers = allVouchers.filter(
        (v) => (v.companyId || defaultCompanyId) === companyId,
      ).length;
      if (linkedVouchers > 0) {
        throw new Error(
          `Cannot delete company with ${linkedVouchers} linked voucher(s). Remove or cancel them first.`,
        );
      }
      const target = companies.find((c) => c.id === companyId);
      commit((prev) => {
        const nextCompanies = prev.companies.filter((c) => c.id !== companyId);
        const nextActive =
          prev.activeCompanyId === companyId
            ? (nextCompanies[0]?.id ?? DEFAULT_COMPANY_ID)
            : prev.activeCompanyId;
        return {
          ...prev,
          companies: nextCompanies,
          activeCompanyId: nextActive,
          operations: [
            makeAuditOp(
              "COMPANY_DELETE",
              `Deleted company ${target?.companyName || companyId}`,
              workspaceId,
            ),
            ...prev.operations,
          ].slice(0, 500),
        };
      });
      toast.success(`Deleted company ${target?.companyName || ""}`);
    },
    [allVouchers, commit, companies, defaultCompanyId, workspaceId],
  );

  const itemStockMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of masters) {
      if (m.masterType === "item") {
        const opening = Number(m.details?.["openingStock"] ?? 0);
        map.set(m.id, round2(opening));
      }
    }
    for (const sl of stockLedger) {
      const curr = map.get(sl.itemId) ?? 0;
      map.set(sl.itemId, round2(curr + Number(sl.stockIn || 0) - Number(sl.stockOut || 0)));
    }
    return map;
  }, [masters, stockLedger]);

  const appPrefs = useMemo<AppPreferences>(() => {
    const cfg = masters.find((m) => m.id === "app_config_master");
    const wsPrefs = (baseWorkspace.appPreferences ?? {}) as Record<string, unknown>;
    const cfgDetails = (cfg?.details ?? {}) as Record<string, unknown>;
    if (Object.keys(wsPrefs).length === 0 && Object.keys(cfgDetails).length === 0) {
      return DEFAULT_APP_PREFERENCES;
    }
    return mergeAppPreferences({ ...cfgDetails, ...wsPrefs });
  }, [baseWorkspace.appPreferences, masters]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    if (appPrefs.primaryColor) {
      root.style.setProperty("--primary", appPrefs.primaryColor);
      root.style.setProperty("--ring", appPrefs.primaryColor);
      root.style.setProperty("--sidebar-primary", appPrefs.primaryColor);
      try {
        window.localStorage.setItem("loomledger_primary_color", appPrefs.primaryColor);
      } catch {
        // Ignore storage restrictions
      }
    }
    if (typeof appPrefs.darkMode === "boolean") {
      root.classList.toggle("dark", appPrefs.darkMode);
      try {
        window.localStorage.setItem("ll_theme", appPrefs.darkMode ? "dark" : "light");
      } catch {
        // Ignore storage restrictions
      }
    }
    root.dataset["compact"] = appPrefs.compactMode ? "true" : "false";
  }, [appPrefs.primaryColor, appPrefs.darkMode, appPrefs.compactMode]);

  const nextVoucherNumber = useCallback(
    (prefix: string, voucherType?: string) => {
      const filtered = voucherType
        ? vouchers.filter((v) => v.voucherType === voucherType)
        : vouchers;
      const count = filtered.length + 1;
      return `${prefix}-${String(count).padStart(4, "0")}`;
    },
    [vouchers],
  );

  const saveMaster: ERPContextValue["saveMaster"] = useCallback(
    async (data) => {
      const id = data.id || makeSafeId(`mst_${data.masterType.slice(0, 4)}`);
      const existingMaster = masters.find((m) => m.id === id);

      if (data.masterType === "party" || data.masterType === "item") {
        const dup = masters.find(
          (m) =>
            m.masterType === data.masterType &&
            m.code.trim().toLowerCase() === data.code.trim().toLowerCase() &&
            m.id !== id,
        );
        if (dup) {
          throw new Error(`Duplicate code "${data.code}" already exists in ${data.masterType}.`);
        }
      }

      const nowIso = new Date().toISOString();
      const payload: MasterRecord = {
        id,
        workspaceId,
        ownerId: existingMaster?.ownerId ?? LOCAL_OWNER_ID,
        masterType: data.masterType,
        code: data.code.trim().slice(0, 64),
        name: data.name.trim().slice(0, 160),
        active: Boolean(data.active),
        ...(data.subType ? { subType: data.subType.slice(0, 64) } : {}),
        details: sanitizeDetails(data.details ?? {}),
        createdAt: existingMaster?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };

      commit((prev) => ({
        ...prev,
        masters: existingMaster
          ? prev.masters.map((m) => (m.id === id ? payload : m))
          : [...prev.masters, payload],
        operations: [
          makeAuditOp(
            existingMaster ? "MASTER_UPDATE" : "MASTER_CREATE",
            `${data.masterType}: ${data.name} (${data.code})`,
            workspaceId,
          ),
          ...prev.operations,
        ].slice(0, 500),
      }));
      return id;
    },
    [commit, masters, workspaceId],
  );

  const deleteMaster = useCallback(
    async (id: string) => {
      commit((prev) => ({
        ...prev,
        masters: prev.masters.filter((m) => m.id !== id),
        operations: [
          makeAuditOp("MASTER_DELETE", `Deleted master ${id}`, workspaceId),
          ...prev.operations,
        ].slice(0, 500),
      }));
    },
    [commit, workspaceId],
  );

  const saveVoucher: ERPContextValue["saveVoucher"] = useCallback(
    async (input) => {
      const id = input.id || makeSafeId(`vch_${input.voucherType.slice(0, 4)}`);

      const dup = vouchers.find(
        (v) =>
          v.voucherType === input.voucherType &&
          v.voucherNumber.trim().toLowerCase() === input.voucherNumber.trim().toLowerCase() &&
          v.id !== id &&
          v.status !== "cancelled",
      );
      if (dup) {
        throw new Error(
          `Duplicate ${input.voucherType} number "${input.voucherNumber}" already exists.`,
        );
      }

      const existingV = vouchers.find((v) => v.id === id);

      if (
        appPrefs.requireChallanForSales &&
        !existingV &&
        input.voucherType === "sales" &&
        input.status !== "draft" &&
        input.status !== "cancelled" &&
        !input.fromChallanId
      ) {
        throw new Error(
          "Sales Invoice cannot be created directly without a Delivery Challan. Create a Challan first and convert it to a Sales Bill.",
        );
      }

      const items =
        input.items ??
        (Array.isArray(input.details["items"])
          ? (input.details["items"] as VoucherLineItem[])
          : []);

      if (
        !workspace.allowNegativeStock &&
        input.status !== "draft" &&
        input.status !== "cancelled" &&
        (input.voucherType === "sales" ||
          input.voucherType === "purchase_return" ||
          input.voucherType === "challan") &&
        !input.fromChallanId
      ) {
        for (const it of items) {
          if (!it.itemId) continue;
          const reqQty = Number(
            it.meter > 0 && isMeterUnit(it.unit) ? it.meter : it.qty || it.meter || it.weight || 0,
          );
          const avail = itemStockMap.get(it.itemId) ?? 0;
          if (reqQty > avail + 0.001) {
            throw new Error(
              `Insufficient stock for "${it.itemName}": Available ${avail}, Requested ${reqQty}. Enable Negative Stock in Settings to override.`,
            );
          }
        }
      }

      const nowIso = new Date().toISOString();
      const cleanDetails = sanitizeDetails({
        ...input.details,
        ...(input.fromChallanId ? { fromChallanId: input.fromChallanId } : {}),
        ...(input.fromPoId ? { fromPoId: input.fromPoId } : {}),
        ...(items.length > 0 ? { items: items.slice(0, 80) } : {}),
      });

      const voucherDoc: VoucherRecord = {
        id,
        workspaceId,
        ownerId: existingV?.ownerId ?? LOCAL_OWNER_ID,
        companyId: existingV?.companyId ?? activeCompany.id,
        voucherType: input.voucherType,
        voucherNumber: input.voucherNumber.trim().slice(0, 64),
        voucherDate: input.voucherDate,
        ...(input.partyId ? { partyId: input.partyId } : {}),
        ...(input.partyName ? { partyName: input.partyName.slice(0, 160) } : {}),
        status: input.status,
        grandTotal: round2(input.grandTotal),
        paidAmount: round2(input.paidAmount),
        balanceAmount: round2(input.balanceAmount),
        details: cleanDetails,
        createdAt: existingV?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };

      const activeCid = voucherDoc.companyId || activeCompany.id;

      const stockRows: StockLedgerEntry[] = buildStockLedgerMovements({
        workspaceId,
        ownerId: LOCAL_OWNER_ID,
        voucher: voucherDoc,
        items,
      }).map((sl) => ({
        ...sl,
        details: {
          ...sl.details,
          companyId: activeCid,
          companyName: activeCompany.companyName,
        },
        createdAt: nowIso,
      }));

      const acctRows: LedgerEntry[] = buildDoubleEntryPostings({
        workspaceId,
        ownerId: LOCAL_OWNER_ID,
        voucher: voucherDoc,
      }).map((le) => ({ ...le, companyId: activeCid, createdAt: nowIso }));

      commit((prev) => {
        let nextVouchers = existingV
          ? prev.vouchers.map((v) => (v.id === id ? voucherDoc : v))
          : [...prev.vouchers, voucherDoc];

        // Bill-wise invoice adjustment for Receipt / Payment (+ Credit/Debit Note adjustment against bill)
        if (input.adjustedInvoices && input.adjustedInvoices.length > 0) {
          nextVouchers = nextVouchers.map((target) => {
            const adj = input.adjustedInvoices?.find((a) => a.voucherId === target.id);
            if (!adj || (adj.amount <= 0 && !adj.interestStatus)) return target;
            const newPaid =
              adj.amount > 0 ? round2(target.paidAmount + adj.amount) : target.paidAmount;
            const newBal = Math.max(0, round2(target.grandTotal - newPaid));
            const nextDetails: Record<string, unknown> = {
              ...(target.details ?? {}),
              ...(adj.interestStatus ? { interestStatus: adj.interestStatus } : {}),
              ...(adj.interestAmount !== undefined
                ? { lastInterestAmount: round2(adj.interestAmount) }
                : {}),
              ...(adj.interestPaidAmount !== undefined
                ? {
                    interestPaidAmount: round2(
                      Number(target.details["interestPaidAmount"] ?? 0) + adj.interestPaidAmount,
                    ),
                  }
                : {}),
              ...(adj.overdueDays !== undefined ? { lastOverdueDays: adj.overdueDays } : {}),
              ...(input.voucherType === "receipt" || input.voucherType === "payment"
                ? {
                    lastPaymentDate: input.voucherDate,
                    lastPaymentVoucherNo: input.voucherNumber.trim(),
                  }
                : {}),
            };
            return {
              ...target,
              paidAmount: newPaid,
              balanceAmount: newBal,
              status: newBal <= 0.01 ? "settled" : newPaid > 0 ? "partial" : target.status,
              details: nextDetails,
              updatedAt: nowIso,
            };
          });
        }

        // Mark source Challan or PO as converted
        if (input.fromChallanId) {
          nextVouchers = nextVouchers.map((v) =>
            v.id === input.fromChallanId ? { ...v, status: "converted", updatedAt: nowIso } : v,
          );
        }
        if (input.fromPoId) {
          nextVouchers = nextVouchers.map((v) =>
            v.id === input.fromPoId ? { ...v, status: "converted", updatedAt: nowIso } : v,
          );
        }

        // Auto-update Taka statuses linked to line items or Challan meter entries
        let nextTakas = prev.takas;
        if (input.status !== "draft" && input.status !== "cancelled") {
          const shouldMarkDelivered =
            input.voucherType === "challan" && appPrefs.autoMarkTakaDeliveredOnChallan;
          const targetTakaStatus =
            input.voucherType === "sales"
              ? "Sold"
              : shouldMarkDelivered
                ? "Delivered"
                : input.voucherType === "sales_return"
                  ? "In Stock"
                  : null;

          if (targetTakaStatus) {
            const resolveLinkedTakaIds = (
              lineList: VoucherLineItem[],
              challanEntriesRaw: unknown,
              voucherIdRef?: string,
            ): Set<string> => {
              const matched = new Set<string>();
              for (const it of lineList) {
                if (it.takaId) {
                  matched.add(it.takaId);
                } else if (it.takaNumber) {
                  const norm = it.takaNumber.trim().toLowerCase();
                  const tRec = prev.takas.find((t) => t.takaNumber.trim().toLowerCase() === norm);
                  if (tRec) matched.add(tRec.id);
                }
              }
              if (Array.isArray(challanEntriesRaw)) {
                for (const ce of challanEntriesRaw as ChallanMeterEntry[]) {
                  if (ce?.takaId) {
                    matched.add(ce.takaId);
                  } else if (ce?.takaNumber) {
                    const norm = ce.takaNumber.trim().toLowerCase();
                    const tRec = prev.takas.find((t) => t.takaNumber.trim().toLowerCase() === norm);
                    if (tRec) matched.add(tRec.id);
                  }
                }
              }
              if (voucherIdRef) {
                for (const t of prev.takas) {
                  if (t.details?.["challanId"] === voucherIdRef) matched.add(t.id);
                }
              }
              return matched;
            };

            const newLinkedIds = resolveLinkedTakaIds(
              items,
              cleanDetails["challanEntries"],
              input.fromChallanId,
            );
            let prevLinkedIds = new Set<string>();
            if (existingV && input.voucherType === "challan") {
              const prevItems = Array.isArray(existingV.details?.["items"])
                ? (existingV.details["items"] as VoucherLineItem[])
                : [];
              prevLinkedIds = resolveLinkedTakaIds(
                prevItems,
                existingV.details?.["challanEntries"],
                existingV.id,
              );
            }

            nextTakas = prev.takas.map((tRec) => {
              if (
                prevLinkedIds.has(tRec.id) &&
                !newLinkedIds.has(tRec.id) &&
                tRec.status === "Delivered"
              ) {
                const nextDet = { ...(tRec.details ?? {}) };
                delete nextDet["challanId"];
                delete nextDet["challanNumber"];
                delete nextDet["deliveredDate"];
                delete nextDet["deliveredParty"];
                return {
                  ...tRec,
                  status: "In Stock",
                  details: sanitizeDetails(nextDet),
                  updatedAt: nowIso,
                };
              }
              if (!newLinkedIds.has(tRec.id) || tRec.status === "Cancelled") return tRec;
              const nextDet: Record<string, unknown> = { ...(tRec.details ?? {}) };
              if (targetTakaStatus === "Delivered") {
                nextDet["challanId"] = id;
                nextDet["challanNumber"] = input.voucherNumber.trim();
                nextDet["deliveredDate"] = input.voucherDate;
                nextDet["deliveredParty"] = input.partyName ?? "";
              } else if (targetTakaStatus === "Sold") {
                nextDet["salesInvoiceId"] = id;
                nextDet["salesInvoiceNo"] = input.voucherNumber.trim();
                nextDet["soldDate"] = input.voucherDate;
              } else if (targetTakaStatus === "In Stock") {
                delete nextDet["challanId"];
                delete nextDet["challanNumber"];
                delete nextDet["deliveredDate"];
                delete nextDet["deliveredParty"];
              }
              return {
                ...tRec,
                status: targetTakaStatus,
                details: sanitizeDetails(nextDet),
                updatedAt: nowIso,
              };
            });
          }
        }

        // Auto-create or update Beam records from Purchase lines containing Beam Number
        const nextBeams = [...prev.beams];
        if (
          appPrefs.autoBeamFromPurchase &&
          input.voucherType === "purchase" &&
          input.status !== "draft" &&
          input.status !== "cancelled"
        ) {
          const seenBeamNos = new Set<string>();
          const voucherGodown = String(cleanDetails["godown"] || "Main Godown").slice(0, 120);
          const scannedChallan = cleanDetails["scannedChallan"] as
            | {
                docCategory?: string;
                items?: Array<{
                  beamNo?: string;
                  beamMeter?: number;
                  netWeight?: number;
                  quality?: string;
                  itemName?: string;
                  yarnCount?: string;
                }>;
              }
            | undefined;
          const beamSources: Array<{
            beamId?: string;
            beamNumber: string;
            meter: number;
            weight: number;
            quality: string;
            category: string;
            design: string;
          }> =
            scannedChallan?.docCategory === "beam" && Array.isArray(scannedChallan.items)
              ? scannedChallan.items
                  .filter((sc) => (sc.beamNo || "").trim() !== "")
                  .map((sc) => ({
                    beamNumber: (sc.beamNo || "").trim(),
                    meter: round2(Number(sc.beamMeter || 0)),
                    weight: round2(Number(sc.netWeight || 0)),
                    quality: sc.quality || sc.itemName || "",
                    category: "Beam Stock",
                    design: sc.yarnCount || "",
                  }))
              : items.map((it) => ({
                  ...(it.beamId ? { beamId: it.beamId } : {}),
                  beamNumber: (it.beamNumber || "").trim(),
                  meter: round2(Number(it.meter || 0)),
                  weight: round2(Number(it.weight || 0)),
                  quality: it.quality || it.itemName || "",
                  category: it.category || "Beam Stock",
                  design: it.design || "",
                }));

          for (const it of beamSources) {
            const rawBeamNo = (it.beamNumber || "").trim();
            if (!rawBeamNo) continue;
            const beamKey = rawBeamNo.toLowerCase();
            if (seenBeamNos.has(beamKey)) continue;
            seenBeamNos.add(beamKey);

            const idxBeam = nextBeams.findIndex(
              (b) => b.beamNumber.trim().toLowerCase() === beamKey,
            );
            const itemMeter = round2(Number(it.meter || 0));
            const itemWeight = round2(Number(it.weight || 0));

            if (idxBeam === -1) {
              const beamId = it.beamId || makeSafeId("beam");
              nextBeams.push({
                id: beamId,
                workspaceId,
                ownerId: LOCAL_OWNER_ID,
                beamNumber: rawBeamNo.slice(0, 64),
                beamDate: input.voucherDate,
                status: "New",
                initialMeter: itemMeter,
                currentMeter: itemMeter,
                netWeight: itemWeight,
                godown: voucherGodown,
                details: sanitizeDetails({
                  beamQuality: it.quality || "",
                  yarnType: it.category || "Beam Stock",
                  yarnCount: it.design || "",
                  supplierName: input.partyName || "",
                  supplierGstin: String(cleanDetails["partyGstin"] || ""),
                  purchaseVoucherId: id,
                  purchaseVoucherNo: input.voucherNumber.trim(),
                  source: "purchase",
                }),
                createdAt: nowIso,
                updatedAt: nowIso,
              });
            } else {
              const existingBeam = nextBeams[idxBeam]!;
              if (existingBeam.details?.["purchaseVoucherId"] === id) {
                const deltaInit = round2(itemMeter - existingBeam.initialMeter);
                const nextCurrent = Math.max(0, round2(existingBeam.currentMeter + deltaInit));
                nextBeams[idxBeam] = {
                  ...existingBeam,
                  beamDate: input.voucherDate,
                  initialMeter: itemMeter,
                  currentMeter: nextCurrent,
                  netWeight: itemWeight > 0 ? itemWeight : existingBeam.netWeight,
                  godown: voucherGodown,
                  details: sanitizeDetails({
                    ...existingBeam.details,
                    beamQuality: it.quality || existingBeam.details?.["beamQuality"] || "",
                    supplierName: input.partyName || "",
                    purchaseVoucherNo: input.voucherNumber.trim(),
                  }),
                  updatedAt: nowIso,
                };
              }
            }
          }
        }

        return {
          ...prev,
          vouchers: nextVouchers,
          stockLedger: [...prev.stockLedger.filter((s) => s.voucherId !== id), ...stockRows],
          ledgerEntries: [...prev.ledgerEntries.filter((l) => l.voucherId !== id), ...acctRows],
          takas: nextTakas,
          beams: nextBeams,
          operations: [
            makeAuditOp(
              existingV ? "VOUCHER_EDIT" : "VOUCHER_POST",
              `${input.voucherType.toUpperCase()} ${input.voucherNumber} · ₹${round2(input.grandTotal)}`,
              workspaceId,
            ),
            ...prev.operations,
          ].slice(0, 500),
        };
      });

      return id;
    },
    [
      activeCompany.companyName,
      activeCompany.id,
      appPrefs.autoBeamFromPurchase,
      appPrefs.autoMarkTakaDeliveredOnChallan,
      appPrefs.requireChallanForSales,
      commit,
      itemStockMap,
      vouchers,
      workspace.allowNegativeStock,
      workspaceId,
    ],
  );

  const cancelVoucher = useCallback(
    async (voucher: VoucherRecord) => {
      const nowIso = new Date().toISOString();
      commit((prev) => {
        const items = (voucher.details?.["items"] as VoucherLineItem[] | undefined) ?? [];
        const challanEntries =
          (voucher.details?.["challanEntries"] as ChallanMeterEntry[] | undefined) ?? [];
        const takaIdsToRevert = new Set<string>();
        for (const it of items) {
          if (it.takaId) takaIdsToRevert.add(it.takaId);
        }
        for (const ce of challanEntries) {
          if (ce.takaId) takaIdsToRevert.add(ce.takaId);
        }
        for (const t of prev.takas) {
          if (
            t.details?.["challanId"] === voucher.id ||
            t.details?.["salesInvoiceId"] === voucher.id
          ) {
            takaIdsToRevert.add(t.id);
          }
        }

        const nextTakas = prev.takas.map((tRec) => {
          if (!takaIdsToRevert.has(tRec.id)) return tRec;
          const nextDet = { ...(tRec.details ?? {}) };
          delete nextDet["challanId"];
          delete nextDet["challanNumber"];
          delete nextDet["deliveredDate"];
          delete nextDet["deliveredParty"];
          delete nextDet["salesInvoiceId"];
          delete nextDet["salesInvoiceNo"];
          return {
            ...tRec,
            status: "In Stock" as const,
            details: sanitizeDetails(nextDet),
            updatedAt: nowIso,
          };
        });

        return {
          ...prev,
          vouchers: prev.vouchers.map((v) =>
            v.id === voucher.id ? { ...v, status: "cancelled", updatedAt: nowIso } : v,
          ),
          stockLedger: prev.stockLedger.filter((s) => s.voucherId !== voucher.id),
          ledgerEntries: prev.ledgerEntries.filter((l) => l.voucherId !== voucher.id),
          takas: nextTakas,
          operations: [
            makeAuditOp(
              "VOUCHER_CANCEL",
              `Cancelled ${voucher.voucherType} ${voucher.voucherNumber}`,
              workspaceId,
            ),
            ...prev.operations,
          ].slice(0, 500),
        };
      });
    },
    [commit, workspaceId],
  );

  const updateVoucherInterestStatus: ERPContextValue["updateVoucherInterestStatus"] = useCallback(
    async (voucherId, interestStatus, interestPaidAmount) => {
      const nowIso = new Date().toISOString();
      commit((prev) => {
        const target = prev.vouchers.find((v) => v.id === voucherId);
        if (!target) return prev;
        const computedAmt =
          interestPaidAmount !== undefined
            ? round2(interestPaidAmount)
            : Number(target.details["interestAmount"] ?? target.details["lastInterestAmount"] ?? 0);
        const updatedVoucher: VoucherRecord = {
          ...target,
          details: {
            ...target.details,
            interestStatus,
            interestPaid: interestStatus === "paid",
            interestPaidAmount: interestStatus === "paid" ? computedAmt : 0,
            ...(interestStatus === "paid" ? { interestPaidDate: todayISO() } : {}),
          },
          updatedAt: nowIso,
        };
        const acctRows: LedgerEntry[] = buildDoubleEntryPostings({
          workspaceId,
          ownerId: LOCAL_OWNER_ID,
          voucher: updatedVoucher,
        }).map((le) => ({
          ...le,
          companyId: updatedVoucher.companyId ?? activeCompany.id,
          createdAt: nowIso,
        }));

        const linkedIds = Array.isArray(target.details["adjustedInvoiceIds"])
          ? (target.details["adjustedInvoiceIds"] as string[])
          : [];
        const updatedVouchers = prev.vouchers.map((v) => {
          if (v.id === voucherId) return updatedVoucher;
          if (linkedIds.includes(v.id)) {
            const billInterest = Number(v.details["lastInterestAmount"] ?? computedAmt);
            return {
              ...v,
              details: {
                ...v.details,
                interestStatus,
                interestPaid: interestStatus === "paid",
                interestPaidAmount:
                  interestStatus === "paid"
                    ? linkedIds.length === 1
                      ? computedAmt
                      : billInterest
                    : 0,
              },
              updatedAt: nowIso,
            };
          }
          return v;
        });

        return {
          ...prev,
          vouchers: updatedVouchers,
          ledgerEntries:
            updatedVoucher.voucherType === "receipt" || updatedVoucher.voucherType === "payment"
              ? [...prev.ledgerEntries.filter((l) => l.voucherId !== voucherId), ...acctRows]
              : prev.ledgerEntries,
          operations: [
            makeAuditOp(
              "INTEREST_STATUS",
              `${target.voucherNumber} interest marked ${interestStatus.toUpperCase()}`,
              workspaceId,
            ),
            ...prev.operations,
          ].slice(0, 500),
        };
      });
    },
    [activeCompany.id, commit, workspaceId],
  );

  const saveBeam: ERPContextValue["saveBeam"] = useCallback(
    async (data) => {
      const id = data.id || makeSafeId("beam");
      const dup = beams.find(
        (b) =>
          b.beamNumber.trim().toLowerCase() === data.beamNumber.trim().toLowerCase() && b.id !== id,
      );
      if (dup) throw new Error(`Duplicate Beam Number "${data.beamNumber}" already exists.`);

      const existingBeam = beams.find((b) => b.id === id);
      const nowIso = new Date().toISOString();
      const record: BeamRecord = {
        id,
        workspaceId,
        ownerId: existingBeam?.ownerId ?? LOCAL_OWNER_ID,
        beamNumber: data.beamNumber.trim().slice(0, 64),
        beamDate: data.beamDate,
        status: data.status,
        initialMeter: round2(data.initialMeter),
        currentMeter: round2(data.currentMeter),
        netWeight: round2(data.netWeight),
        ...(data.machineNumber ? { machineNumber: data.machineNumber.slice(0, 64) } : {}),
        ...(data.godown ? { godown: data.godown.slice(0, 120) } : {}),
        details: sanitizeDetails(data.details ?? {}),
        createdAt: existingBeam?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };
      commit((prev) => ({
        ...prev,
        beams: existingBeam
          ? prev.beams.map((b) => (b.id === id ? record : b))
          : [...prev.beams, record],
        operations: [
          makeAuditOp(
            existingBeam ? "BEAM_UPDATE" : "BEAM_CREATE",
            `Beam ${data.beamNumber} (${data.status})`,
            workspaceId,
          ),
          ...prev.operations,
        ].slice(0, 500),
      }));
      return id;
    },
    [beams, commit, workspaceId],
  );

  const deleteBeam = useCallback(
    async (id: string) => {
      commit((prev) => ({
        ...prev,
        beams: prev.beams.filter((b) => b.id !== id),
        operations: [
          makeAuditOp("BEAM_DELETE", `Deleted beam ${id}`, workspaceId),
          ...prev.operations,
        ].slice(0, 500),
      }));
    },
    [commit, workspaceId],
  );

  const saveTaka: ERPContextValue["saveTaka"] = useCallback(
    async (data) => {
      const id = data.id || makeSafeId("taka");
      const dup = takas.find(
        (t) =>
          t.takaNumber.trim().toLowerCase() === data.takaNumber.trim().toLowerCase() && t.id !== id,
      );
      if (dup) throw new Error(`Duplicate Taka Number "${data.takaNumber}" detected.`);

      const existingTaka = takas.find((t) => t.id === id);
      const grossWeight = Number(data.details?.["grossWeight"] ?? data.netWeight);
      const basisWeight = workspace.takaAvgWeightBasis === "gross" ? grossWeight : data.netWeight;
      const avgWet = calculateTakaAverageWet(basisWeight, data.meter);
      const cleanMeter = round2(data.meter);
      const newBeamNo = (data.beamNumber || "").trim();
      const oldBeamNo = (existingTaka?.beamNumber || "").trim();
      const nowIso = new Date().toISOString();

      const record: TakaRecord = {
        id,
        workspaceId,
        ownerId: existingTaka?.ownerId ?? LOCAL_OWNER_ID,
        takaNumber: data.takaNumber.trim().slice(0, 64),
        takaDate: data.takaDate,
        status: data.status,
        meter: cleanMeter,
        netWeight: round2(data.netWeight),
        averageWet: avgWet,
        ...(data.machineNumber ? { machineNumber: data.machineNumber.slice(0, 64) } : {}),
        ...(newBeamNo ? { beamNumber: newBeamNo.slice(0, 64) } : {}),
        ...(data.quality ? { quality: data.quality.slice(0, 120) } : {}),
        ...(data.godown ? { godown: data.godown.slice(0, 120) } : {}),
        details: sanitizeDetails(data.details ?? {}),
        createdAt: existingTaka?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };

      commit((prev) => {
        const nextBeams = [...prev.beams];
        const adjustBeam = (beamNo: string, delta: number, machine?: string) => {
          const idx = nextBeams.findIndex(
            (b) => b.beamNumber.trim().toLowerCase() === beamNo.toLowerCase(),
          );
          if (idx === -1) return;
          const bm = nextBeams[idx]!;
          const { nextMeter, nextStatus } = computeBeamMeterAfterTakaChange(
            bm.currentMeter,
            delta,
            bm.status,
          );
          nextBeams[idx] = {
            ...bm,
            currentMeter:
              delta < 0 && bm.initialMeter > 0 ? Math.min(bm.initialMeter, nextMeter) : nextMeter,
            status: nextStatus,
            ...(!bm.machineNumber && machine ? { machineNumber: machine.slice(0, 64) } : {}),
            updatedAt: nowIso,
          };
        };

        if (appPrefs.autoDeductBeamOnTaka && !existingTaka && newBeamNo && cleanMeter > 0) {
          adjustBeam(newBeamNo, cleanMeter, data.machineNumber);
        } else if (appPrefs.autoDeductBeamOnTaka && existingTaka) {
          if (oldBeamNo.toLowerCase() === newBeamNo.toLowerCase()) {
            const delta = round2(cleanMeter - existingTaka.meter);
            if (newBeamNo && Math.abs(delta) > 0.001) adjustBeam(newBeamNo, delta);
          } else {
            if (oldBeamNo && existingTaka.meter > 0) adjustBeam(oldBeamNo, -existingTaka.meter);
            if (newBeamNo && cleanMeter > 0) adjustBeam(newBeamNo, cleanMeter);
          }
        }

        return {
          ...prev,
          takas: existingTaka
            ? prev.takas.map((t) => (t.id === id ? record : t))
            : [...prev.takas, record],
          beams: nextBeams,
          operations: [
            makeAuditOp(
              existingTaka ? "TAKA_UPDATE" : "TAKA_CREATE",
              `Taka ${data.takaNumber} · ${cleanMeter}m${newBeamNo ? ` (Beam ${newBeamNo})` : ""}`,
              workspaceId,
            ),
            ...prev.operations,
          ].slice(0, 500),
        };
      });
      return id;
    },
    [appPrefs.autoDeductBeamOnTaka, commit, takas, workspace.takaAvgWeightBasis, workspaceId],
  );

  const bulkSaveTakas: ERPContextValue["bulkSaveTakas"] = useCallback(
    async (items) => {
      let count = 0;
      const nowIso = new Date().toISOString();
      const seenNumbers = new Set(takas.map((t) => t.takaNumber.trim().toLowerCase()));
      const newRecords: TakaRecord[] = [];
      const beamDeductions = new Map<string, { meter: number; machine: string }>();

      for (const data of items) {
        const normNo = data.takaNumber.trim().toLowerCase();
        if (!normNo || seenNumbers.has(normNo)) continue;
        seenNumbers.add(normNo);

        const id = makeSafeId("taka");
        const cleanMeter = round2(data.meter);
        const grossWeight = Number(data.details?.["grossWeight"] ?? data.netWeight);
        const basisWeight = workspace.takaAvgWeightBasis === "gross" ? grossWeight : data.netWeight;
        const avgWet = calculateTakaAverageWet(basisWeight, cleanMeter);
        const cleanBeam = (data.beamNumber || "").trim();

        newRecords.push({
          id,
          workspaceId,
          ownerId: LOCAL_OWNER_ID,
          takaNumber: data.takaNumber.trim().slice(0, 64),
          takaDate: data.takaDate,
          status: data.status,
          meter: cleanMeter,
          netWeight: round2(data.netWeight),
          averageWet: avgWet,
          ...(data.machineNumber ? { machineNumber: data.machineNumber.slice(0, 64) } : {}),
          ...(cleanBeam ? { beamNumber: cleanBeam.slice(0, 64) } : {}),
          ...(data.quality ? { quality: data.quality.slice(0, 120) } : {}),
          ...(data.godown ? { godown: data.godown.slice(0, 120) } : {}),
          details: sanitizeDetails(data.details ?? {}),
          createdAt: nowIso,
          updatedAt: nowIso,
        });

        if (cleanBeam && cleanMeter > 0) {
          const bKey = cleanBeam.toLowerCase();
          const prev = beamDeductions.get(bKey) ?? {
            meter: 0,
            machine: (data.machineNumber || "").trim(),
          };
          prev.meter = round2(prev.meter + cleanMeter);
          if (!prev.machine && data.machineNumber) prev.machine = data.machineNumber.trim();
          beamDeductions.set(bKey, prev);
        }
        count++;
      }

      commit((prev) => {
        const nextBeams = appPrefs.autoDeductBeamOnTaka
          ? prev.beams.map((bm) => {
              const ded = beamDeductions.get(bm.beamNumber.trim().toLowerCase());
              if (!ded) return bm;
              const { nextMeter, nextStatus } = computeBeamMeterAfterTakaChange(
                bm.currentMeter,
                ded.meter,
                bm.status,
              );
              return {
                ...bm,
                currentMeter: nextMeter,
                status: nextStatus,
                ...(!bm.machineNumber && ded.machine
                  ? { machineNumber: ded.machine.slice(0, 64) }
                  : {}),
                updatedAt: nowIso,
              };
            })
          : prev.beams;
        return {
          ...prev,
          takas: [...prev.takas, ...newRecords],
          beams: nextBeams,
          operations: [
            makeAuditOp("TAKA_BULK_IMPORT", `Added ${count} Taka records`, workspaceId),
            ...prev.operations,
          ].slice(0, 500),
        };
      });
      return count;
    },
    [appPrefs.autoDeductBeamOnTaka, commit, takas, workspace.takaAvgWeightBasis, workspaceId],
  );

  const deleteTaka = useCallback(
    async (id: string) => {
      const nowIso = new Date().toISOString();
      commit((prev) => {
        const target = prev.takas.find((t) => t.id === id);
        const nextBeams =
          target?.beamNumber && target.meter > 0
            ? prev.beams.map((bm) => {
                if (
                  bm.beamNumber.trim().toLowerCase() !== target.beamNumber!.trim().toLowerCase()
                ) {
                  return bm;
                }
                const { nextMeter, nextStatus } = computeBeamMeterAfterTakaChange(
                  bm.currentMeter,
                  -target.meter,
                  bm.status,
                );
                return {
                  ...bm,
                  currentMeter:
                    bm.initialMeter > 0 ? Math.min(bm.initialMeter, nextMeter) : nextMeter,
                  status: nextStatus,
                  updatedAt: nowIso,
                };
              })
            : prev.beams;

        return {
          ...prev,
          takas: prev.takas.filter((t) => t.id !== id),
          beams: nextBeams,
          operations: [
            makeAuditOp("TAKA_DELETE", `Deleted taka ${target?.takaNumber || id}`, workspaceId),
            ...prev.operations,
          ].slice(0, 500),
        };
      });
    },
    [commit, workspaceId],
  );

  const saveOperation: ERPContextValue["saveOperation"] = useCallback(
    async (data) => {
      const id = data.id || makeSafeId(`op_${data.opType.slice(0, 4)}`);
      const existingOp = operations.find((o) => o.id === id);
      const nowIso = new Date().toISOString();
      const record: OperationRecord = {
        id,
        workspaceId,
        ownerId: existingOp?.ownerId ?? LOCAL_OWNER_ID,
        opType: data.opType,
        refNumber: data.refNumber.trim().slice(0, 64),
        opDate: data.opDate,
        status: data.status.slice(0, 48),
        details: sanitizeDetails(data.details ?? {}),
        createdAt: existingOp?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };
      commit((prev) => ({
        ...prev,
        operations: existingOp
          ? prev.operations.map((o) => (o.id === id ? record : o))
          : data.opType !== "audit_log"
            ? [
                makeAuditOp(
                  `OP_${data.opType.toUpperCase()}`,
                  `${data.refNumber} (${data.status})`,
                  workspaceId,
                ),
                record,
                ...prev.operations,
              ].slice(0, 500)
            : [record, ...prev.operations].slice(0, 500),
      }));
      return id;
    },
    [commit, operations, workspaceId],
  );

  const deleteOperation = useCallback(
    async (id: string) => {
      commit((prev) => ({
        ...prev,
        operations: prev.operations.filter((o) => o.id !== id),
      }));
    },
    [commit],
  );

  const toggleLedgerReconciled = useCallback(
    async (entry: LedgerEntry) => {
      commit((prev) => ({
        ...prev,
        ledgerEntries: prev.ledgerEntries.map((l) =>
          l.id === entry.id ? { ...l, reconciled: !l.reconciled } : l,
        ),
      }));
    },
    [commit],
  );

  const updateWorkspaceSettings = useCallback(
    async (patch: Partial<Workspace>) => {
      const nowIso = new Date().toISOString();
      commit((prev) => {
        const nextCompanies = prev.companies.map((c) => {
          if (c.id !== prev.activeCompanyId) return c;
          return {
            ...c,
            ...(patch.companyName !== undefined ? { companyName: patch.companyName } : {}),
            ...(patch.gstin !== undefined ? { gstin: patch.gstin } : {}),
            ...(patch.state !== undefined ? { state: patch.state } : {}),
            ...(patch.stateCode !== undefined ? { stateCode: patch.stateCode } : {}),
            ...(patch.address !== undefined ? { address: patch.address } : {}),
            ...(patch.phone !== undefined ? { phone: patch.phone } : {}),
            ...(patch.email !== undefined ? { email: patch.email } : {}),
            ...(patch.financialYear !== undefined ? { financialYear: patch.financialYear } : {}),
            ...(patch.bankName !== undefined ? { bankName: patch.bankName } : {}),
            ...(patch.bankAccountNo !== undefined ? { bankAccountNo: patch.bankAccountNo } : {}),
            ...(patch.bankIfsc !== undefined ? { bankIfsc: patch.bankIfsc } : {}),
            ...(patch.invoiceTerms !== undefined ? { invoiceTerms: patch.invoiceTerms } : {}),
            updatedAt: nowIso,
          };
        });
        return {
          ...prev,
          workspace: {
            ...prev.workspace,
            ...patch,
            updatedAt: nowIso,
          },
          companies: nextCompanies,
          operations: [
            makeAuditOp("SETTINGS_UPDATE", "Updated company/ERP settings", workspaceId),
            ...prev.operations,
          ].slice(0, 500),
        };
      });
      toast.success("Workspace settings updated");
    },
    [commit, workspaceId],
  );

  const updateAppPrefs = useCallback(
    async (patch: Partial<AppPreferences>) => {
      const nowIso = new Date().toISOString();
      commit((prev) => {
        const existingCfg = prev.masters.find((m) => m.id === "app_config_master");
        const currPrefs = mergeAppPreferences({
          ...((existingCfg?.details ?? {}) as Record<string, unknown>),
          ...((prev.workspace.appPreferences ?? {}) as Record<string, unknown>),
        });
        const merged: AppPreferences = {
          ...currPrefs,
          ...patch,
          enabledModules: {
            ...currPrefs.enabledModules,
            ...(patch.enabledModules ?? {}),
          },
        };
        const safePrefs = sanitizeDetails(
          merged as unknown as Record<string, unknown>,
          48,
        ) as unknown as AppPreferences;
        const cfgMaster: MasterRecord = {
          id: "app_config_master",
          workspaceId,
          ownerId: existingCfg?.ownerId ?? LOCAL_OWNER_ID,
          masterType: "company",
          code: "APP_CONFIG",
          name: "Workspace App & Print Preferences",
          active: true,
          details: safePrefs as unknown as Record<string, unknown>,
          createdAt: existingCfg?.createdAt ?? nowIso,
          updatedAt: nowIso,
        };
        return {
          ...prev,
          workspace: {
            ...prev.workspace,
            appPreferences: safePrefs,
            updatedAt: nowIso,
          },
          masters: existingCfg
            ? prev.masters.map((m) => (m.id === "app_config_master" ? cfgMaster : m))
            : [...prev.masters, cfgMaster],
        };
      });
      toast.success("App preferences saved");
    },
    [commit, workspaceId],
  );

  const saveStaffMember: ERPContextValue["saveStaffMember"] = useCallback(
    async (member) => {
      const staffUid = member.uid
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, "_")
        .slice(0, 128);
      const nowIso = new Date().toISOString();
      commit((prev) => {
        const existingStaff = prev.staff.find((s) => s.uid === staffUid);
        const rec: StaffMember = {
          uid: staffUid,
          workspaceId,
          email: member.email.trim().slice(0, 200),
          displayName: member.displayName.trim().slice(0, 120),
          role: member.role,
          active: member.active,
          ...(member.department ? { department: member.department.slice(0, 80) } : {}),
          createdBy: existingStaff?.createdBy ?? LOCAL_OWNER_ID,
          createdAt: existingStaff?.createdAt ?? nowIso,
          updatedAt: nowIso,
        };
        return {
          ...prev,
          staff: existingStaff
            ? prev.staff.map((s) => (s.uid === staffUid ? rec : s))
            : [...prev.staff, rec],
          operations: [
            makeAuditOp(
              "STAFF_UPDATE",
              `Staff ${member.displayName} (${member.role})`,
              workspaceId,
            ),
            ...prev.operations,
          ].slice(0, 500),
        };
      });
    },
    [commit, workspaceId],
  );

  const deleteStaffMember = useCallback(
    async (staffUid: string) => {
      commit((prev) => ({
        ...prev,
        staff: prev.staff.filter((s) => s.uid !== staffUid),
        operations: [
          makeAuditOp("STAFF_DELETE", `Removed staff ${staffUid}`, workspaceId),
          ...prev.operations,
        ].slice(0, 500),
      }));
    },
    [commit, workspaceId],
  );

  const loadSampleMillData = useCallback(async () => {
    const nowIso = new Date().toISOString();
    commit((prev) => {
      const sampleMasters: MasterRecord[] = SAMPLE_MASTERS.map((sm) => ({
        id: sm.id,
        workspaceId,
        ownerId: LOCAL_OWNER_ID,
        masterType: sm.masterType,
        code: sm.code,
        name: sm.name,
        active: true,
        ...(sm.subType ? { subType: sm.subType } : {}),
        details: sm.details,
        createdAt: nowIso,
        updatedAt: nowIso,
      }));
      const masterMap = new Map(prev.masters.map((m) => [m.id, m]));
      for (const sm of sampleMasters) masterMap.set(sm.id, sm);

      const beamSample: BeamRecord = {
        id: "beam_sample_01",
        workspaceId,
        ownerId: LOCAL_OWNER_ID,
        beamNumber: "BM-1001",
        beamDate: todayISO(),
        status: "Running",
        initialMeter: 3500,
        currentMeter: 2940,
        netWeight: 420,
        machineNumber: "LM-01",
        godown: "Main Godown",
        details: {
          beamQuality: "60x60 Cotton Cambric",
          yarnType: "Combed Cotton",
          yarnCount: "60s",
          totalEnds: 4048,
        },
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const takaSample: TakaRecord = {
        id: "taka_sample_01",
        workspaceId,
        ownerId: LOCAL_OWNER_ID,
        takaNumber: "TK-0001",
        takaDate: todayISO(),
        status: "In Stock",
        meter: 120,
        netWeight: 11.76,
        averageWet: 98,
        machineNumber: "LM-01",
        beamNumber: "BM-1001",
        quality: "60x60 92x88",
        godown: "Main Godown",
        details: {
          design: "Plain Weave",
          colour: "Grey (RFD)",
          grossWeight: 12.1,
          tareWeight: 0.34,
          fabricType: "Cotton Cambric",
        },
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      return {
        ...prev,
        masters: [...masterMap.values()],
        beams: prev.beams.some((b) => b.id === beamSample.id)
          ? prev.beams
          : [...prev.beams, beamSample],
        takas: prev.takas.some((t) => t.id === takaSample.id)
          ? prev.takas
          : [...prev.takas, takaSample],
        operations: [
          makeAuditOp(
            "SAMPLE_MILL_LOAD",
            "Loaded baseline textile mill masters, beam & taka",
            workspaceId,
          ),
          ...prev.operations,
        ].slice(0, 500),
      };
    });
    toast.success("Sample textile mill masters & loom data loaded");
  }, [commit, workspaceId]);

  const restoreSnapshot: ERPContextValue["restoreSnapshot"] = useCallback(
    async (snapshot) => {
      const nowIso = new Date().toISOString();
      let count = 0;
      commit((prev) => {
        const masterMap = new Map(prev.masters.map((m) => [m.id, m]));
        for (const m of (snapshot.masters ?? []).slice(0, 200)) {
          const id = m.id.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128);
          masterMap.set(id, { ...m, id, workspaceId, ownerId: LOCAL_OWNER_ID, updatedAt: nowIso });
          count++;
        }
        const beamMap = new Map(prev.beams.map((b) => [b.id, b]));
        for (const b of (snapshot.beams ?? []).slice(0, 200)) {
          const id = b.id.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128);
          beamMap.set(id, { ...b, id, workspaceId, ownerId: LOCAL_OWNER_ID, updatedAt: nowIso });
          count++;
        }
        const takaMap = new Map(prev.takas.map((t) => [t.id, t]));
        for (const t of (snapshot.takas ?? []).slice(0, 200)) {
          const id = t.id.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128);
          takaMap.set(id, { ...t, id, workspaceId, ownerId: LOCAL_OWNER_ID, updatedAt: nowIso });
          count++;
        }
        const voucherMap = new Map(prev.vouchers.map((v) => [v.id, v]));
        for (const v of (snapshot.vouchers ?? []).slice(0, 200)) {
          const id = v.id.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128);
          voucherMap.set(id, { ...v, id, workspaceId, ownerId: LOCAL_OWNER_ID, updatedAt: nowIso });
          count++;
        }
        const opMap = new Map(prev.operations.map((o) => [o.id, o]));
        for (const o of (snapshot.operations ?? []).slice(0, 200)) {
          const id = o.id.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128);
          opMap.set(id, { ...o, id, workspaceId, ownerId: LOCAL_OWNER_ID, updatedAt: nowIso });
          count++;
        }
        return {
          ...prev,
          masters: [...masterMap.values()],
          beams: [...beamMap.values()],
          takas: [...takaMap.values()],
          vouchers: [...voucherMap.values()],
          operations: [
            makeAuditOp(
              "BACKUP_RESTORE",
              `Restored ${count} records from JSON snapshot`,
              workspaceId,
            ),
            ...opMap.values(),
          ].slice(0, 500),
        };
      });
      toast.success(`Restored ${count} records`);
    },
    [commit, workspaceId],
  );

  const value: ERPContextValue = {
    workspace,
    companies,
    activeCompanyId: activeCompany.id,
    activeCompany,
    switchCompany,
    saveCompany,
    deleteCompany,
    cloudSync,
    signInSupabase,
    signUpSupabase,
    signOutSupabase,
    syncNowWithSupabase,
    pushLocalToSupabase,
    runCloudDiagnostics,
    loading,
    staff,
    masters,
    vouchers,
    allVouchers,
    beams,
    takas,
    stockLedger,
    ledgerEntries,
    allLedgerEntries,
    operations,
    itemStockMap,
    appPrefs,
    nextVoucherNumber,
    saveMaster,
    deleteMaster,
    saveVoucher,
    cancelVoucher,
    updateVoucherInterestStatus,
    saveBeam,
    deleteBeam,
    saveTaka,
    bulkSaveTakas,
    deleteTaka,
    saveOperation,
    deleteOperation,
    toggleLedgerReconciled,
    updateWorkspaceSettings,
    updateAppPrefs,
    saveStaffMember,
    deleteStaffMember,
    loadSampleMillData,
    restoreSnapshot,
  };

  return <ERPContext.Provider value={value}>{children}</ERPContext.Provider>;
};
