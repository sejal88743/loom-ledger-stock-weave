import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
  type Unsubscribe,
} from "firebase/firestore";
import { toast } from "sonner";

import {
  getFirebaseAuth,
  getFirebaseDb,
  handleFirestoreError,
  logOut,
  OperationType,
  signInWithGoogle,
  testFirestoreConnection,
} from "@/lib/firebase";
import {
  buildDoubleEntryPostings,
  buildStockLedgerMovements,
  calculateTakaAverageWet,
  computeBeamMeterAfterTakaChange,
  DEFAULT_APP_PREFERENCES,
  findPartyByGSTIN,
  mergeAppPreferences,
  normalizeGSTIN,
  round2,
} from "@/lib/erp-math";
import { SAMPLE_MASTERS } from "@/lib/sample-seed";
import type {
  AppPreferences,
  BeamRecord,
  ChallanMeterEntry,
  LedgerEntry,
  MasterRecord,
  MasterType,
  OperationRecord,
  OperationTypeKind,
  StaffMember,
  StockLedgerEntry,
  TakaRecord,
  VoucherLineItem,
  VoucherRecord,
  Workspace,
} from "@/types/erp";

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
  adjustedInvoices?: Array<{ voucherId: string; amount: number }>;
  fromChallanId?: string;
  fromPoId?: string;
}

interface ERPContextValue {
  authReady: boolean;
  user: User | null;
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
  loginWithGoogle: () => Promise<void>;
  logoutUser: () => Promise<void>;
  nextVoucherNumber: (prefix: string, voucherType?: string) => string;
  saveMaster: (
    data: Omit<MasterRecord, "id" | "workspaceId" | "ownerId" | "createdAt" | "updatedAt"> & {
      id?: string;
    },
  ) => Promise<string>;
  deleteMaster: (id: string) => Promise<void>;
  saveVoucher: (input: SaveVoucherInput) => Promise<string>;
  cancelVoucher: (voucher: VoucherRecord) => Promise<void>;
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

function sanitizeDetails(obj: Record<string, unknown>, maxKeys = 48): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const entries = Object.entries(obj).slice(0, maxKeys);
  for (const [k, v] of entries) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export const ERPProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [loading, setLoading] = useState(true);

  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [masters, setMasters] = useState<MasterRecord[]>([]);
  const [vouchers, setVouchers] = useState<VoucherRecord[]>([]);
  const [beams, setBeams] = useState<BeamRecord[]>([]);
  const [takas, setTakas] = useState<TakaRecord[]>([]);
  const [stockLedger, setStockLedger] = useState<StockLedgerEntry[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<LedgerEntry[]>([]);
  const [operations, setOperations] = useState<OperationRecord[]>([]);

  const bootstrappedUidRef = useRef<string | null>(null);
  const loadedWorkspaceOwnerRef = useRef<string | null>(null);
  const userRef = useRef<User | null>(null);

  useEffect(() => {
    void testFirestoreConnection();
    const unsub = onAuthStateChanged(getFirebaseAuth(), (u) => {
      userRef.current = u;
      setUser((prev) => {
        if (
          prev?.uid === u?.uid &&
          prev?.email === u?.email &&
          prev?.displayName === u?.displayName
        ) {
          return prev;
        }
        return u;
      });
      setAuthReady(true);
      if (!u) {
        bootstrappedUidRef.current = null;
        loadedWorkspaceOwnerRef.current = null;
        setWorkspace(null);
        setLoading(false);
      }
    });
    return unsub;
  }, []);

  const uid = user?.uid ?? "";

  // Bootstrap user profile & workspace once per authenticated user UID (never refresh mid-session)
  useEffect(() => {
    if (!authReady || !uid) return;
    if (bootstrappedUidRef.current === uid) return;

    const currentUser = userRef.current;
    if (!currentUser) return;

    bootstrappedUidRef.current = uid;
    let cancelled = false;

    const bootstrap = async () => {
      if (!loadedWorkspaceOwnerRef.current) {
        setLoading(true);
      }
      const db = getFirebaseDb();
      const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128);
      const defaultWsId = `ws_${safeUid}`.slice(0, 128);
      const userRefDoc = doc(db, "users", safeUid);

      let currentOp = OperationType.GET;
      let currentPath = `users/${safeUid}`;
      try {
        const userSnap = await getDoc(userRefDoc);
        let wsId = defaultWsId;

        if (!userSnap.exists()) {
          currentOp = OperationType.CREATE;
          await setDoc(userRefDoc, {
            uid: safeUid,
            email: currentUser.email ?? `${safeUid}@loomledger.local`,
            displayName: (currentUser.displayName || currentUser.email || "Mill Owner").slice(
              0,
              120,
            ),
            defaultWorkspaceId: defaultWsId,
            role: "owner",
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const data = userSnap.data();
          if (typeof data["defaultWorkspaceId"] === "string" && data["defaultWorkspaceId"]) {
            wsId = data["defaultWorkspaceId"];
          }
        }

        const wsRef = doc(db, "workspaces", wsId);
        currentOp = OperationType.GET;
        currentPath = `workspaces/${wsId}`;
        const wsSnap = await getDoc(wsRef);
        if (!wsSnap.exists()) {
          currentOp = OperationType.CREATE;
          await setDoc(wsRef, {
            id: wsId,
            ownerId: safeUid,
            companyName: `${currentUser.displayName ? `${currentUser.displayName}'s ` : ""}Textile Mills`,
            gstin: "",
            state: "Gujarat",
            stateCode: "24",
            address: "",
            phone: "",
            email: currentUser.email ?? "",
            financialYear: "2026-2027",
            takaAvgWeightBasis: "net",
            stockValuationMethod: "WEIGHTED_AVERAGE",
            allowNegativeStock: false,
            bankName: "",
            bankAccountNo: "",
            bankIfsc: "",
            invoiceTerms: "Subject to local jurisdiction. Interest @18% p.a. after due date.",
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        currentOp = OperationType.GET;
        const finalWsSnap = await getDoc(wsRef);
        if (!cancelled && finalWsSnap.exists()) {
          loadedWorkspaceOwnerRef.current = safeUid;
          setWorkspace(finalWsSnap.data() as Workspace);
        }
      } catch (err) {
        bootstrappedUidRef.current = null;
        handleFirestoreError(err, currentOp, currentPath);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [authReady, uid]);

  // Real-time Firestore subscriptions gated on authReady && uid && workspaceId
  const workspaceId = workspace?.id ?? "";

  useEffect(() => {
    if (!authReady || !uid || !workspaceId) return;
    const db = getFirebaseDb();
    const unsubs: Unsubscribe[] = [];

    const subscribeCol = <T,>(
      colName: string,
      setter: React.Dispatch<React.SetStateAction<T[]>>,
    ) => {
      const path = `workspaces/${workspaceId}/${colName}`;
      const q = query(collection(db, path), limit(500));
      const u = onSnapshot(
        q,
        (snap) => {
          setter(snap.docs.map((d) => d.data() as T));
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, path);
        },
      );
      unsubs.push(u);
    };

    const wsPath = `workspaces/${workspaceId}`;
    unsubs.push(
      onSnapshot(
        doc(db, wsPath),
        (snap) => {
          if (snap.exists()) setWorkspace(snap.data() as Workspace);
        },
        (err) => handleFirestoreError(err, OperationType.GET, wsPath),
      ),
    );

    subscribeCol<StaffMember>("staff", setStaff);
    subscribeCol<MasterRecord>("masters", setMasters);
    subscribeCol<VoucherRecord>("vouchers", setVouchers);
    subscribeCol<BeamRecord>("beams", setBeams);
    subscribeCol<TakaRecord>("takas", setTakas);
    subscribeCol<StockLedgerEntry>("stock_ledger", setStockLedger);
    subscribeCol<LedgerEntry>("ledger_entries", setLedgerEntries);
    subscribeCol<OperationRecord>("operations", setOperations);

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, uid, workspaceId]);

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
    return mergeAppPreferences(cfg?.details ?? null);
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

  const loginWithGoogle = useCallback(async () => {
    await signInWithGoogle();
  }, []);

  const logoutUser = useCallback(async () => {
    await logOut();
  }, []);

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

  const appendAudit = (batch: ReturnType<typeof writeBatch>, action: string, summary: string) => {
    if (!workspaceId || !uid) return;
    const db = getFirebaseDb();
    const auditId = makeSafeId("aud");
    const ref = doc(db, "workspaces", workspaceId, "operations", auditId);
    batch.set(ref, {
      id: auditId,
      workspaceId,
      ownerId: uid,
      opType: "audit_log" as OperationTypeKind,
      refNumber: action.slice(0, 64),
      opDate: todayISO(),
      status: "Recorded",
      details: {
        userEmail: user?.email ?? "",
        summary: summary.slice(0, 240),
      },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  };

  const saveMaster: ERPContextValue["saveMaster"] = useCallback(
    async (data) => {
      if (!workspaceId || !uid) throw new Error("Not signed in");
      const db = getFirebaseDb();
      const id = data.id || makeSafeId(`mst_${data.masterType.slice(0, 4)}`);

      const dup = masters.find(
        (m) =>
          m.masterType === data.masterType &&
          m.code.trim().toLowerCase() === data.code.trim().toLowerCase() &&
          m.id !== id,
      );
      if (dup) {
        throw new Error(`Duplicate code "${data.code}" already exists in ${data.masterType}.`);
      }

      if (data.masterType === "party") {
        const normGstin = normalizeGSTIN(String(data.details?.["gstin"] ?? ""));
        if (normGstin) {
          const dupGstin = findPartyByGSTIN(
            masters.filter((m) => m.id !== id),
            normGstin,
          );
          if (dupGstin) {
            throw new Error(
              `Party "${dupGstin.name}" already exists with GSTIN ${normGstin}. Duplicate GSTIN is not allowed.`,
            );
          }
        }
      }

      const batch = writeBatch(db);
      const ref = doc(db, "workspaces", workspaceId, "masters", id);
      const existingMaster = masters.find((m) => m.id === id);

      const payload: Record<string, unknown> = {
        id,
        workspaceId,
        ownerId: existingMaster?.ownerId ?? uid,
        masterType: data.masterType,
        code: data.code.trim().slice(0, 64),
        name: data.name.trim().slice(0, 160),
        active: Boolean(data.active),
        ...(data.subType ? { subType: data.subType.slice(0, 64) } : {}),
        details: sanitizeDetails(data.details ?? {}),
        createdAt: existingMaster?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      batch.set(ref, payload);
      appendAudit(
        batch,
        existingMaster ? "MASTER_UPDATE" : "MASTER_CREATE",
        `${data.masterType}: ${data.name} (${data.code})`,
      );

      try {
        await batch.commit();
        return id;
      } catch (err) {
        handleFirestoreError(
          err,
          existingMaster ? OperationType.UPDATE : OperationType.CREATE,
          `workspaces/${workspaceId}/masters/${id}`,
        );
      }
    },
    [masters, uid, user?.email, workspaceId],
  );

  const deleteMaster = useCallback(
    async (id: string) => {
      if (!workspaceId) return;
      const db = getFirebaseDb();
      const batch = writeBatch(db);
      batch.delete(doc(db, "workspaces", workspaceId, "masters", id));
      appendAudit(batch, "MASTER_DELETE", `Deleted master ${id}`);
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `workspaces/${workspaceId}/masters/${id}`);
      }
    },
    [uid, user?.email, workspaceId],
  );

  const saveVoucher: ERPContextValue["saveVoucher"] = useCallback(
    async (input) => {
      if (!workspaceId || !uid || !workspace) throw new Error("Not signed in");
      const db = getFirebaseDb();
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

      // Sales Invoice cannot be created directly without a Delivery Challan when enforced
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

      // Negative stock check on outward entries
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

      const batch = writeBatch(db);
      const vRef = doc(db, "workspaces", workspaceId, "vouchers", id);

      const cleanDetails = sanitizeDetails({
        ...input.details,
        ...(input.fromChallanId ? { fromChallanId: input.fromChallanId } : {}),
        ...(input.fromPoId ? { fromPoId: input.fromPoId } : {}),
        ...(items.length > 0 ? { items: items.slice(0, 80) } : {}),
      });

      const voucherDoc: VoucherRecord = {
        id,
        workspaceId,
        ownerId: existingV?.ownerId ?? uid,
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
      };

      batch.set(vRef, {
        ...voucherDoc,
        createdAt: existingV?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Remove prior linked stock_ledger & ledger_entries to guarantee zero duplicates on edit
      for (const sl of stockLedger.filter((s) => s.voucherId === id)) {
        batch.delete(doc(db, "workspaces", workspaceId, "stock_ledger", sl.id));
      }
      for (const le of ledgerEntries.filter((l) => l.voucherId === id)) {
        batch.delete(doc(db, "workspaces", workspaceId, "ledger_entries", le.id));
      }

      // Write fresh stock movements
      const stockRows = buildStockLedgerMovements({
        workspaceId,
        ownerId: uid,
        voucher: voucherDoc,
        items,
      });
      for (const sl of stockRows) {
        batch.set(doc(db, "workspaces", workspaceId, "stock_ledger", sl.id), {
          ...sl,
          createdAt: serverTimestamp(),
        });
      }

      // Write balanced double-entry accounting postings
      const acctRows = buildDoubleEntryPostings({
        workspaceId,
        ownerId: uid,
        voucher: voucherDoc,
      });
      for (const le of acctRows) {
        batch.set(doc(db, "workspaces", workspaceId, "ledger_entries", le.id), {
          ...le,
          createdAt: serverTimestamp(),
        });
      }

      // Auto-update Taka statuses linked to line items or Challan meter entries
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
          const resolveLinkedTakas = (
            lineList: VoucherLineItem[],
            challanEntriesRaw: unknown,
            voucherIdRef?: string,
          ): TakaRecord[] => {
            const matched = new Map<string, TakaRecord>();
            for (const it of lineList) {
              if (it.takaId) {
                const tRec = takas.find((t) => t.id === it.takaId);
                if (tRec) matched.set(tRec.id, tRec);
              } else if (it.takaNumber) {
                const norm = it.takaNumber.trim().toLowerCase();
                const tRec = takas.find((t) => t.takaNumber.trim().toLowerCase() === norm);
                if (tRec) matched.set(tRec.id, tRec);
              }
            }
            if (Array.isArray(challanEntriesRaw)) {
              for (const ce of challanEntriesRaw as ChallanMeterEntry[]) {
                if (ce?.takaId) {
                  const tRec = takas.find((t) => t.id === ce.takaId);
                  if (tRec) matched.set(tRec.id, tRec);
                } else if (ce?.takaNumber) {
                  const norm = ce.takaNumber.trim().toLowerCase();
                  const tRec = takas.find((t) => t.takaNumber.trim().toLowerCase() === norm);
                  if (tRec) matched.set(tRec.id, tRec);
                }
              }
            }
            if (voucherIdRef) {
              for (const t of takas) {
                if (t.details?.["challanId"] === voucherIdRef) {
                  matched.set(t.id, t);
                }
              }
            }
            return [...matched.values()];
          };

          const newLinked = resolveLinkedTakas(
            items,
            cleanDetails["challanEntries"],
            input.fromChallanId,
          );
          const newLinkedIds = new Set(newLinked.map((t) => t.id));

          // If editing an existing challan, revert any unlinked Takas back to In Stock
          if (existingV && input.voucherType === "challan") {
            const prevItems = Array.isArray(existingV.details?.["items"])
              ? (existingV.details["items"] as VoucherLineItem[])
              : [];
            const prevLinked = resolveLinkedTakas(
              prevItems,
              existingV.details?.["challanEntries"],
              existingV.id,
            );
            for (const prevT of prevLinked) {
              if (!newLinkedIds.has(prevT.id) && prevT.status === "Delivered") {
                const nextDet = { ...(prevT.details ?? {}) };
                delete nextDet["challanId"];
                delete nextDet["challanNumber"];
                delete nextDet["deliveredDate"];
                delete nextDet["deliveredParty"];
                batch.update(doc(db, "workspaces", workspaceId, "takas", prevT.id), {
                  status: "In Stock",
                  details: sanitizeDetails(nextDet),
                  updatedAt: serverTimestamp(),
                });
              }
            }
          }

          for (const tRec of newLinked) {
            if (tRec.status === "Cancelled") continue;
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
            batch.update(doc(db, "workspaces", workspaceId, "takas", tRec.id), {
              status: targetTakaStatus,
              details: sanitizeDetails(nextDet),
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      // Bill-wise invoice adjustment for Receipt / Payment
      if (input.adjustedInvoices && input.adjustedInvoices.length > 0) {
        for (const adj of input.adjustedInvoices) {
          if (adj.amount <= 0) continue;
          const target = vouchers.find((v) => v.id === adj.voucherId);
          if (!target) continue;
          const newPaid = round2(target.paidAmount + adj.amount);
          const newBal = Math.max(0, round2(target.grandTotal - newPaid));
          batch.update(doc(db, "workspaces", workspaceId, "vouchers", target.id), {
            paidAmount: newPaid,
            balanceAmount: newBal,
            status: newBal <= 0.01 ? "settled" : "partial",
            updatedAt: serverTimestamp(),
          });
        }
      }

      // Auto-create or update Beam records from Purchase lines containing Beam Number
      if (
        appPrefs.autoBeamFromPurchase &&
        input.voucherType === "purchase" &&
        input.status !== "draft" &&
        input.status !== "cancelled"
      ) {
        const seenBeamNos = new Set<string>();
        const voucherGodown = String(cleanDetails["godown"] || "Main Godown").slice(0, 120);
        for (const it of items) {
          const rawBeamNo = (it.beamNumber || "").trim();
          if (!rawBeamNo) continue;
          const beamKey = rawBeamNo.toLowerCase();
          if (seenBeamNos.has(beamKey)) continue;
          seenBeamNos.add(beamKey);

          const existingBeam = beams.find((b) => b.beamNumber.trim().toLowerCase() === beamKey);
          const itemMeter = round2(Number(it.meter || 0));
          const itemWeight = round2(Number(it.weight || 0));

          if (!existingBeam) {
            const beamId = it.beamId || makeSafeId("beam");
            batch.set(doc(db, "workspaces", workspaceId, "beams", beamId), {
              id: beamId,
              workspaceId,
              ownerId: uid,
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
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else if (existingBeam.details?.["purchaseVoucherId"] === id) {
            const deltaInit = round2(itemMeter - existingBeam.initialMeter);
            const nextCurrent = Math.max(0, round2(existingBeam.currentMeter + deltaInit));
            batch.update(doc(db, "workspaces", workspaceId, "beams", existingBeam.id), {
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
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      // Mark source Challan or PO as converted
      if (input.fromChallanId) {
        batch.update(doc(db, "workspaces", workspaceId, "vouchers", input.fromChallanId), {
          status: "converted",
          updatedAt: serverTimestamp(),
        });
      }
      if (input.fromPoId) {
        batch.update(doc(db, "workspaces", workspaceId, "vouchers", input.fromPoId), {
          status: "converted",
          updatedAt: serverTimestamp(),
        });
      }

      appendAudit(
        batch,
        existingV ? "VOUCHER_EDIT" : "VOUCHER_POST",
        `${input.voucherType.toUpperCase()} ${input.voucherNumber} · ₹${round2(input.grandTotal)}`,
      );

      try {
        await batch.commit();
        return id;
      } catch (err) {
        handleFirestoreError(
          err,
          existingV ? OperationType.UPDATE : OperationType.CREATE,
          `workspaces/${workspaceId}/vouchers/${id}`,
        );
      }
    },
    [
      appPrefs.autoBeamFromPurchase,
      appPrefs.autoMarkTakaDeliveredOnChallan,
      appPrefs.requireChallanForSales,
      beams,
      itemStockMap,
      ledgerEntries,
      stockLedger,
      takas,
      uid,
      user?.email,
      vouchers,
      workspace,
      workspaceId,
    ],
  );

  const cancelVoucher = useCallback(
    async (voucher: VoucherRecord) => {
      if (!workspaceId || !uid) return;
      const db = getFirebaseDb();
      const batch = writeBatch(db);
      batch.update(doc(db, "workspaces", workspaceId, "vouchers", voucher.id), {
        status: "cancelled",
        updatedAt: serverTimestamp(),
      });
      for (const sl of stockLedger.filter((s) => s.voucherId === voucher.id)) {
        batch.delete(doc(db, "workspaces", workspaceId, "stock_ledger", sl.id));
      }
      for (const le of ledgerEntries.filter((l) => l.voucherId === voucher.id)) {
        batch.delete(doc(db, "workspaces", workspaceId, "ledger_entries", le.id));
      }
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
      for (const t of takas) {
        if (
          t.details?.["challanId"] === voucher.id ||
          t.details?.["salesInvoiceId"] === voucher.id
        ) {
          takaIdsToRevert.add(t.id);
        }
      }
      for (const tid of takaIdsToRevert) {
        const tRec = takas.find((t) => t.id === tid);
        const nextDet = { ...(tRec?.details ?? {}) };
        delete nextDet["challanId"];
        delete nextDet["challanNumber"];
        delete nextDet["deliveredDate"];
        delete nextDet["deliveredParty"];
        delete nextDet["salesInvoiceId"];
        delete nextDet["salesInvoiceNo"];
        batch.update(doc(db, "workspaces", workspaceId, "takas", tid), {
          status: "In Stock",
          details: sanitizeDetails(nextDet),
          updatedAt: serverTimestamp(),
        });
      }
      appendAudit(
        batch,
        "VOUCHER_CANCEL",
        `Cancelled ${voucher.voucherType} ${voucher.voucherNumber}`,
      );
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.UPDATE,
          `workspaces/${workspaceId}/vouchers/${voucher.id}`,
        );
      }
    },
    [ledgerEntries, stockLedger, takas, uid, user?.email, workspaceId],
  );

  const saveBeam: ERPContextValue["saveBeam"] = useCallback(
    async (data) => {
      if (!workspaceId || !uid) throw new Error("Not signed in");
      const db = getFirebaseDb();
      const id = data.id || makeSafeId("beam");
      const dup = beams.find(
        (b) =>
          b.beamNumber.trim().toLowerCase() === data.beamNumber.trim().toLowerCase() && b.id !== id,
      );
      if (dup) throw new Error(`Duplicate Beam Number "${data.beamNumber}" already exists.`);

      const existingBeam = beams.find((b) => b.id === id);
      const batch = writeBatch(db);
      batch.set(doc(db, "workspaces", workspaceId, "beams", id), {
        id,
        workspaceId,
        ownerId: existingBeam?.ownerId ?? uid,
        beamNumber: data.beamNumber.trim().slice(0, 64),
        beamDate: data.beamDate,
        status: data.status,
        initialMeter: round2(data.initialMeter),
        currentMeter: round2(data.currentMeter),
        netWeight: round2(data.netWeight),
        ...(data.machineNumber ? { machineNumber: data.machineNumber.slice(0, 64) } : {}),
        ...(data.godown ? { godown: data.godown.slice(0, 120) } : {}),
        details: sanitizeDetails(data.details ?? {}),
        createdAt: existingBeam?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      appendAudit(
        batch,
        existingBeam ? "BEAM_UPDATE" : "BEAM_CREATE",
        `Beam ${data.beamNumber} (${data.status})`,
      );
      try {
        await batch.commit();
        return id;
      } catch (err) {
        handleFirestoreError(
          err,
          existingBeam ? OperationType.UPDATE : OperationType.CREATE,
          `workspaces/${workspaceId}/beams/${id}`,
        );
      }
    },
    [beams, uid, user?.email, workspaceId],
  );

  const deleteBeam = useCallback(
    async (id: string) => {
      if (!workspaceId) return;
      const db = getFirebaseDb();
      const batch = writeBatch(db);
      batch.delete(doc(db, "workspaces", workspaceId, "beams", id));
      appendAudit(batch, "BEAM_DELETE", `Deleted beam ${id}`);
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `workspaces/${workspaceId}/beams/${id}`);
      }
    },
    [uid, user?.email, workspaceId],
  );

  const saveTaka: ERPContextValue["saveTaka"] = useCallback(
    async (data) => {
      if (!workspaceId || !uid || !workspace) throw new Error("Not signed in");
      const db = getFirebaseDb();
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

      const batch = writeBatch(db);
      batch.set(doc(db, "workspaces", workspaceId, "takas", id), {
        id,
        workspaceId,
        ownerId: existingTaka?.ownerId ?? uid,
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
        createdAt: existingTaka?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Automatically deduct ("less") Taka meter from linked Beam's currentMeter
      if (appPrefs.autoDeductBeamOnTaka && !existingTaka && newBeamNo && cleanMeter > 0) {
        const bm = beams.find((b) => b.beamNumber.trim().toLowerCase() === newBeamNo.toLowerCase());
        if (bm) {
          const { nextMeter, nextStatus } = computeBeamMeterAfterTakaChange(
            bm.currentMeter,
            cleanMeter,
            bm.status,
          );
          batch.update(doc(db, "workspaces", workspaceId, "beams", bm.id), {
            currentMeter: nextMeter,
            status: nextStatus,
            ...(!bm.machineNumber && data.machineNumber
              ? { machineNumber: data.machineNumber.slice(0, 64) }
              : {}),
            updatedAt: serverTimestamp(),
          });
        }
      } else if (appPrefs.autoDeductBeamOnTaka && existingTaka) {
        if (oldBeamNo.toLowerCase() === newBeamNo.toLowerCase()) {
          const delta = round2(cleanMeter - existingTaka.meter);
          if (newBeamNo && Math.abs(delta) > 0.001) {
            const bm = beams.find(
              (b) => b.beamNumber.trim().toLowerCase() === newBeamNo.toLowerCase(),
            );
            if (bm) {
              const { nextMeter, nextStatus } = computeBeamMeterAfterTakaChange(
                bm.currentMeter,
                delta,
                bm.status,
              );
              batch.update(doc(db, "workspaces", workspaceId, "beams", bm.id), {
                currentMeter: nextMeter,
                status: nextStatus,
                updatedAt: serverTimestamp(),
              });
            }
          }
        } else {
          if (oldBeamNo && existingTaka.meter > 0) {
            const oldBm = beams.find(
              (b) => b.beamNumber.trim().toLowerCase() === oldBeamNo.toLowerCase(),
            );
            if (oldBm) {
              const { nextMeter, nextStatus } = computeBeamMeterAfterTakaChange(
                oldBm.currentMeter,
                -existingTaka.meter,
                oldBm.status,
              );
              batch.update(doc(db, "workspaces", workspaceId, "beams", oldBm.id), {
                currentMeter:
                  oldBm.initialMeter > 0 ? Math.min(oldBm.initialMeter, nextMeter) : nextMeter,
                status: nextStatus,
                updatedAt: serverTimestamp(),
              });
            }
          }
          if (newBeamNo && cleanMeter > 0) {
            const newBm = beams.find(
              (b) => b.beamNumber.trim().toLowerCase() === newBeamNo.toLowerCase(),
            );
            if (newBm) {
              const { nextMeter, nextStatus } = computeBeamMeterAfterTakaChange(
                newBm.currentMeter,
                cleanMeter,
                newBm.status,
              );
              batch.update(doc(db, "workspaces", workspaceId, "beams", newBm.id), {
                currentMeter: nextMeter,
                status: nextStatus,
                updatedAt: serverTimestamp(),
              });
            }
          }
        }
      }

      appendAudit(
        batch,
        existingTaka ? "TAKA_UPDATE" : "TAKA_CREATE",
        `Taka ${data.takaNumber} · ${cleanMeter}m${newBeamNo ? ` (Beam ${newBeamNo})` : ""}`,
      );
      try {
        await batch.commit();
        return id;
      } catch (err) {
        handleFirestoreError(
          err,
          existingTaka ? OperationType.UPDATE : OperationType.CREATE,
          `workspaces/${workspaceId}/takas/${id}`,
        );
      }
    },
    [appPrefs.autoDeductBeamOnTaka, beams, takas, uid, user?.email, workspace, workspaceId],
  );

  const bulkSaveTakas: ERPContextValue["bulkSaveTakas"] = useCallback(
    async (items) => {
      if (!workspaceId || !uid || !workspace) throw new Error("Not signed in");
      const db = getFirebaseDb();
      const batch = writeBatch(db);
      let count = 0;
      const seenNumbers = new Set(takas.map((t) => t.takaNumber.trim().toLowerCase()));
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

        batch.set(doc(db, "workspaces", workspaceId, "takas", id), {
          id,
          workspaceId,
          ownerId: uid,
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
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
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

      // Deduct aggregated Taka meters per Beam atomically
      if (appPrefs.autoDeductBeamOnTaka) {
        for (const [bKey, ded] of beamDeductions.entries()) {
          const bm = beams.find((b) => b.beamNumber.trim().toLowerCase() === bKey);
          if (!bm) continue;
          const { nextMeter, nextStatus } = computeBeamMeterAfterTakaChange(
            bm.currentMeter,
            ded.meter,
            bm.status,
          );
          batch.update(doc(db, "workspaces", workspaceId, "beams", bm.id), {
            currentMeter: nextMeter,
            status: nextStatus,
            ...(!bm.machineNumber && ded.machine
              ? { machineNumber: ded.machine.slice(0, 64) }
              : {}),
            updatedAt: serverTimestamp(),
          });
        }
      }

      appendAudit(batch, "TAKA_BULK_IMPORT", `Added ${count} Taka records`);
      try {
        await batch.commit();
        return count;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `workspaces/${workspaceId}/takas`);
      }
    },
    [appPrefs.autoDeductBeamOnTaka, beams, takas, uid, user?.email, workspace, workspaceId],
  );

  const deleteTaka = useCallback(
    async (id: string) => {
      if (!workspaceId) return;
      const db = getFirebaseDb();
      const batch = writeBatch(db);
      const target = takas.find((t) => t.id === id);
      batch.delete(doc(db, "workspaces", workspaceId, "takas", id));

      if (target?.beamNumber && target.meter > 0) {
        const bm = beams.find(
          (b) => b.beamNumber.trim().toLowerCase() === target.beamNumber!.trim().toLowerCase(),
        );
        if (bm) {
          const { nextMeter, nextStatus } = computeBeamMeterAfterTakaChange(
            bm.currentMeter,
            -target.meter,
            bm.status,
          );
          batch.update(doc(db, "workspaces", workspaceId, "beams", bm.id), {
            currentMeter: bm.initialMeter > 0 ? Math.min(bm.initialMeter, nextMeter) : nextMeter,
            status: nextStatus,
            updatedAt: serverTimestamp(),
          });
        }
      }

      appendAudit(batch, "TAKA_DELETE", `Deleted taka ${target?.takaNumber || id}`);
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `workspaces/${workspaceId}/takas/${id}`);
      }
    },
    [beams, takas, uid, user?.email, workspaceId],
  );

  const saveOperation: ERPContextValue["saveOperation"] = useCallback(
    async (data) => {
      if (!workspaceId || !uid) throw new Error("Not signed in");
      const db = getFirebaseDb();
      const id = data.id || makeSafeId(`op_${data.opType.slice(0, 4)}`);
      const existingOp = operations.find((o) => o.id === id);
      const batch = writeBatch(db);
      batch.set(doc(db, "workspaces", workspaceId, "operations", id), {
        id,
        workspaceId,
        ownerId: existingOp?.ownerId ?? uid,
        opType: data.opType,
        refNumber: data.refNumber.trim().slice(0, 64),
        opDate: data.opDate,
        status: data.status.slice(0, 48),
        details: sanitizeDetails(data.details ?? {}),
        createdAt: existingOp?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (data.opType !== "audit_log") {
        appendAudit(batch, `OP_${data.opType.toUpperCase()}`, `${data.refNumber} (${data.status})`);
      }
      try {
        await batch.commit();
        return id;
      } catch (err) {
        handleFirestoreError(
          err,
          existingOp ? OperationType.UPDATE : OperationType.CREATE,
          `workspaces/${workspaceId}/operations/${id}`,
        );
      }
    },
    [operations, uid, user?.email, workspaceId],
  );

  const deleteOperation = useCallback(
    async (id: string) => {
      if (!workspaceId) return;
      const db = getFirebaseDb();
      const batch = writeBatch(db);
      batch.delete(doc(db, "workspaces", workspaceId, "operations", id));
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.DELETE,
          `workspaces/${workspaceId}/operations/${id}`,
        );
      }
    },
    [workspaceId],
  );

  const toggleLedgerReconciled = useCallback(
    async (entry: LedgerEntry) => {
      if (!workspaceId) return;
      const db = getFirebaseDb();
      const batch = writeBatch(db);
      batch.update(doc(db, "workspaces", workspaceId, "ledger_entries", entry.id), {
        reconciled: !entry.reconciled,
      });
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.UPDATE,
          `workspaces/${workspaceId}/ledger_entries/${entry.id}`,
        );
      }
    },
    [workspaceId],
  );

  const updateWorkspaceSettings = useCallback(
    async (patch: Partial<Workspace>) => {
      if (!workspaceId || !workspace) return;
      const db = getFirebaseDb();
      const batch = writeBatch(db);
      const allowed: Record<string, unknown> = {};
      const keys: (keyof Workspace)[] = [
        "companyName",
        "gstin",
        "state",
        "stateCode",
        "address",
        "phone",
        "email",
        "financialYear",
        "takaAvgWeightBasis",
        "stockValuationMethod",
        "allowNegativeStock",
        "bankName",
        "bankAccountNo",
        "bankIfsc",
        "invoiceTerms",
      ];
      for (const k of keys) {
        if (patch[k] !== undefined) allowed[k] = patch[k];
      }
      allowed["updatedAt"] = serverTimestamp();
      batch.update(doc(db, "workspaces", workspaceId), allowed);
      appendAudit(batch, "SETTINGS_UPDATE", `Updated company/ERP settings`);
      try {
        await batch.commit();
        toast.success("Workspace settings updated");
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `workspaces/${workspaceId}`);
      }
    },
    [uid, user?.email, workspace, workspaceId],
  );

  const updateAppPrefs = useCallback(
    async (patch: Partial<AppPreferences>) => {
      if (!workspaceId || !uid) return;
      const db = getFirebaseDb();
      const existingCfg = masters.find((m) => m.id === "app_config_master");
      const merged: AppPreferences = {
        ...appPrefs,
        ...patch,
        enabledModules: {
          ...appPrefs.enabledModules,
          ...(patch.enabledModules ?? {}),
        },
      };
      const ref = doc(db, "workspaces", workspaceId, "masters", "app_config_master");
      try {
        await setDoc(ref, {
          id: "app_config_master",
          workspaceId,
          ownerId: existingCfg?.ownerId ?? uid,
          masterType: "company",
          code: "APP_CONFIG",
          name: "Workspace App & Print Preferences",
          active: true,
          details: sanitizeDetails(merged as unknown as Record<string, unknown>, 48),
          createdAt: existingCfg?.createdAt ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        toast.success("App preferences saved");
      } catch (err) {
        handleFirestoreError(
          err,
          existingCfg ? OperationType.UPDATE : OperationType.CREATE,
          `workspaces/${workspaceId}/masters/app_config_master`,
        );
      }
    },
    [appPrefs, masters, uid, workspaceId],
  );

  const saveStaffMember: ERPContextValue["saveStaffMember"] = useCallback(
    async (member) => {
      if (!workspaceId || !uid) return;
      const db = getFirebaseDb();
      const staffUid = member.uid
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, "_")
        .slice(0, 128);
      const existingStaff = staff.find((s) => s.uid === staffUid);
      const batch = writeBatch(db);
      batch.set(doc(db, "workspaces", workspaceId, "staff", staffUid), {
        uid: staffUid,
        workspaceId,
        email: member.email.trim().slice(0, 200),
        displayName: member.displayName.trim().slice(0, 120),
        role: member.role,
        active: member.active,
        ...(member.department ? { department: member.department.slice(0, 80) } : {}),
        createdBy: existingStaff?.createdBy ?? uid,
        createdAt: existingStaff?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      appendAudit(batch, "STAFF_UPDATE", `Staff ${member.displayName} (${member.role})`);
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.WRITE,
          `workspaces/${workspaceId}/staff/${staffUid}`,
        );
      }
    },
    [staff, uid, user?.email, workspaceId],
  );

  const deleteStaffMember = useCallback(
    async (staffUid: string) => {
      if (!workspaceId) return;
      const db = getFirebaseDb();
      const batch = writeBatch(db);
      batch.delete(doc(db, "workspaces", workspaceId, "staff", staffUid));
      appendAudit(batch, "STAFF_DELETE", `Removed staff ${staffUid}`);
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.DELETE,
          `workspaces/${workspaceId}/staff/${staffUid}`,
        );
      }
    },
    [uid, user?.email, workspaceId],
  );

  const loadSampleMillData = useCallback(async () => {
    if (!workspaceId || !uid) return;
    const db = getFirebaseDb();
    const batch = writeBatch(db);
    for (const sm of SAMPLE_MASTERS) {
      batch.set(doc(db, "workspaces", workspaceId, "masters", sm.id), {
        id: sm.id,
        workspaceId,
        ownerId: uid,
        masterType: sm.masterType,
        code: sm.code,
        name: sm.name,
        active: true,
        ...(sm.subType ? { subType: sm.subType } : {}),
        details: sm.details,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    const beamId = "beam_sample_01";
    batch.set(doc(db, "workspaces", workspaceId, "beams", beamId), {
      id: beamId,
      workspaceId,
      ownerId: uid,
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const takaId = "taka_sample_01";
    batch.set(doc(db, "workspaces", workspaceId, "takas", takaId), {
      id: takaId,
      workspaceId,
      ownerId: uid,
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    appendAudit(batch, "SAMPLE_MILL_LOAD", "Loaded baseline textile mill masters, beam & taka");
    try {
      await batch.commit();
      toast.success("Sample textile mill masters & loom data loaded");
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${workspaceId}`);
    }
  }, [uid, user?.email, workspaceId]);

  const restoreSnapshot: ERPContextValue["restoreSnapshot"] = useCallback(
    async (snapshot) => {
      if (!workspaceId || !uid) return;
      const db = getFirebaseDb();
      const batch = writeBatch(db);
      let count = 0;

      for (const m of (snapshot.masters ?? []).slice(0, 100)) {
        const id = m.id.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128);
        batch.set(doc(db, "workspaces", workspaceId, "masters", id), {
          ...m,
          id,
          workspaceId,
          ownerId: uid,
          details: sanitizeDetails(m.details ?? {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        count++;
      }
      for (const b of (snapshot.beams ?? []).slice(0, 100)) {
        const id = b.id.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128);
        batch.set(doc(db, "workspaces", workspaceId, "beams", id), {
          ...b,
          id,
          workspaceId,
          ownerId: uid,
          details: sanitizeDetails(b.details ?? {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        count++;
      }
      for (const t of (snapshot.takas ?? []).slice(0, 100)) {
        const id = t.id.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128);
        batch.set(doc(db, "workspaces", workspaceId, "takas", id), {
          ...t,
          id,
          workspaceId,
          ownerId: uid,
          details: sanitizeDetails(t.details ?? {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        count++;
      }
      appendAudit(batch, "BACKUP_RESTORE", `Restored ${count} records from JSON snapshot`);
      try {
        await batch.commit();
        toast.success(`Restored ${count} records`);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `workspaces/${workspaceId}`);
      }
    },
    [uid, user?.email, workspaceId],
  );

  const value: ERPContextValue = {
    authReady,
    user,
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
    loginWithGoogle,
    logoutUser,
    nextVoucherNumber,
    saveMaster,
    deleteMaster,
    saveVoucher,
    cancelVoucher,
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
