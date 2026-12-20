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
  mergeAppPreferences,
  round2,
} from "@/lib/erp-math";
import { SAMPLE_MASTERS } from "@/lib/sample-seed";
import type {
  AppPreferences,
  BeamRecord,
  ChallanMeterEntry,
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
  staff: StaffMember[];
  masters: MasterRecord[];
  vouchers: VoucherRecord[];
  beams: BeamRecord[];
  takas: TakaRecord[];
  stockLedger: StockLedgerEntry[];
  ledgerEntries: LedgerEntry[];
  operations: OperationRecord[];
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
  return {
    workspace: createDefaultWorkspace(),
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
    return {
      workspace: parsed.workspace
        ? { ...createDefaultWorkspace(), ...parsed.workspace }
        : createDefaultWorkspace(),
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
  loading: boolean;
  staff: StaffMember[];
  masters: MasterRecord[];
  vouchers: VoucherRecord[];
  beams: BeamRecord[];
  takas: TakaRecord[];
  stockLedger: StockLedgerEntry[];
  ledgerEntries: LedgerEntry[];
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

  useEffect(() => {
    const loaded = loadLocalState();
    setState(loaded);
    hydratedRef.current = true;
    setLoading(false);
  }, []);

  const commit = useCallback((updater: (prev: LocalDBState) => LocalDBState) => {
    setState((prev) => {
      const next = updater(prev);
      if (hydratedRef.current) {
        persistLocalState(next);
      }
      return next;
    });
  }, []);

  const {
    workspace,
    staff,
    masters,
    vouchers,
    beams,
    takas,
    stockLedger,
    ledgerEntries,
    operations,
  } = state;
  const workspaceId = workspace.id || LOCAL_WORKSPACE_ID;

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
    return cfg ? mergeAppPreferences(cfg.details ?? null) : DEFAULT_APP_PREFERENCES;
  }, [masters]);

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
    root.dataset["compact"] = appPrefs.compactMode ? "true" : "false";
  }, [appPrefs.primaryColor, appPrefs.compactMode]);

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
            it.meter > 0 && it.unit === "Meter" ? it.meter : it.qty || it.meter || it.weight || 0,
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

      const stockRows: StockLedgerEntry[] = buildStockLedgerMovements({
        workspaceId,
        ownerId: LOCAL_OWNER_ID,
        voucher: voucherDoc,
        items,
      }).map((sl) => ({ ...sl, createdAt: nowIso }));

      const acctRows: LedgerEntry[] = buildDoubleEntryPostings({
        workspaceId,
        ownerId: LOCAL_OWNER_ID,
        voucher: voucherDoc,
      }).map((le) => ({ ...le, createdAt: nowIso }));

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
                  beamQuality: it.quality || it.itemName || "",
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
                    beamQuality:
                      it.quality || it.itemName || existingBeam.details?.["beamQuality"] || "",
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
        }).map((le) => ({ ...le, createdAt: nowIso }));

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
    [commit, workspaceId],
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
      commit((prev) => ({
        ...prev,
        workspace: {
          ...prev.workspace,
          ...patch,
          updatedAt: nowIso,
        },
        operations: [
          makeAuditOp("SETTINGS_UPDATE", "Updated company/ERP settings", workspaceId),
          ...prev.operations,
        ].slice(0, 500),
      }));
      toast.success("Workspace settings updated");
    },
    [commit, workspaceId],
  );

  const updateAppPrefs = useCallback(
    async (patch: Partial<AppPreferences>) => {
      const nowIso = new Date().toISOString();
      commit((prev) => {
        const existingCfg = prev.masters.find((m) => m.id === "app_config_master");
        const currPrefs = existingCfg
          ? mergeAppPreferences(existingCfg.details ?? null)
          : DEFAULT_APP_PREFERENCES;
        const merged: AppPreferences = {
          ...currPrefs,
          ...patch,
          enabledModules: {
            ...currPrefs.enabledModules,
            ...(patch.enabledModules ?? {}),
          },
        };
        const cfgMaster: MasterRecord = {
          id: "app_config_master",
          workspaceId,
          ownerId: existingCfg?.ownerId ?? LOCAL_OWNER_ID,
          masterType: "company",
          code: "APP_CONFIG",
          name: "Workspace App & Print Preferences",
          active: true,
          details: sanitizeDetails(merged as unknown as Record<string, unknown>, 48),
          createdAt: existingCfg?.createdAt ?? nowIso,
          updatedAt: nowIso,
        };
        return {
          ...prev,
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
    loading,
    staff,
    masters,
    vouchers,
    beams,
    takas,
    stockLedger,
    ledgerEntries,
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
