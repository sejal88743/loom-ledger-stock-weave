import React, { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  Edit2,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { todayISO, useERP } from "@/contexts/ERPContext";
import {
  calculateWeftYarnUsage,
  formatINR,
  formatNumber,
  getSelectableWeftYarnItems,
  getWeftYarnRecipeForItem,
  isWeftCartonUnit,
  round2,
  round3,
} from "@/lib/erp-math";
import { downloadCSV } from "@/lib/export-utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { MasterRecord, OperationRecord } from "@/types/erp";

type StoreTab = "items" | "inward" | "issue" | "return" | "weft";
type StoreTxType = "inward" | "issue" | "return";

const STORE_CATEGORIES = [
  "Yarn / Carton",
  "Spare Parts",
  "Consumables",
  "Packing Material",
  "Oil / Grease",
  "Bobbin / Cone",
  "Tools",
  "Electrical",
  "Other",
] as const;

const STORE_UNITS = [
  "Carton",
  "kg",
  "Box",
  "Bag",
  "Piece",
  "Litre",
  "Packet",
  "Roll",
  "Set",
  "Pair",
  "mtr",
] as const;

function fmtQty(val: number): string {
  const n = Number.isFinite(val) ? val : 0;
  if (Math.abs(n - Math.round(n)) < 0.0005) return formatNumber(n, 0);
  if (Math.abs(round2(n) - round3(n)) < 0.0005) return formatNumber(n, 2);
  return formatNumber(n, 3);
}

interface StoreItemSummary {
  record: MasterRecord;
  category: string;
  unit: string;
  rack: string;
  supplier: string;
  opening: number;
  inward: number;
  issued: number;
  returned: number;
  balance: number;
  kgPerCarton: number;
  minStock: number;
  rate: number;
  value: number;
  status: "out" | "low" | "ok";
}

interface StoreTxView {
  op: OperationRecord;
  txType: StoreTxType;
  autoWeft: boolean;
  takaNumber: string;
  meter: number;
  weftKgUsed: number;
  fabricItemName: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  unit: string;
  qty: number;
  rate: number;
  total: number;
  target: string;
  worker: string;
  note: string;
}

export const StoreModule: React.FC = () => {
  const {
    masters,
    operations,
    workspace,
    saveMaster,
    deleteMaster,
    saveOperation,
    deleteOperation,
    nextVoucherNumber,
  } = useERP();

  const [tab, setTab] = useState<StoreTab>("items");
  const [search, setSearch] = useState("");
  const [lowOnly, setLowOnly] = useState(false);

  // Item modal state
  const [itemModal, setItemModal] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemCode, setItemCode] = useState("");
  const [itemName, setItemName] = useState("");
  const [itemCat, setItemCat] = useState<string>(STORE_CATEGORIES[0]);
  const [itemUnit, setItemUnit] = useState<string>(STORE_UNITS[0]);
  const [itemRack, setItemRack] = useState("");
  const [itemSupplier, setItemSupplier] = useState("");
  const [itemOpening, setItemOpening] = useState("0");
  const [itemMin, setItemMin] = useState("0");
  const [itemRate, setItemRate] = useState("0");
  const [itemKgPerCarton, setItemKgPerCarton] = useState("0");

  // Inline weft recipe drafts (by fabric itemId)
  const [weftDrafts, setWeftDrafts] = useState<
    Record<
      string,
      {
        yarnItemId: string;
        perMeter: string;
        perMeterUnit: "g" | "kg";
        wastagePct: string;
      }
    >
  >({});

  // Tx modal state
  const [txModal, setTxModal] = useState(false);
  const [txType, setTxType] = useState<StoreTxType>("inward");
  const [txDate, setTxDate] = useState(todayISO());
  const [txRef, setTxRef] = useState("");
  const [txItemId, setTxItemId] = useState("");
  const [txQty, setTxQty] = useState("");
  const [txRate, setTxRate] = useState("0");
  const [txTarget, setTxTarget] = useState("");
  const [txWorker, setTxWorker] = useState("");
  const [txNote, setTxNote] = useState("");

  const storeItemRecords = useMemo(
    () => masters.filter((m) => m.masterType === "item" && m.subType === "store"),
    [masters],
  );

  const fabricItems = useMemo(
    () =>
      masters
        .filter((m) => m.masterType === "item" && m.subType !== "store" && m.active !== false)
        .filter((m) => {
          const cat = String(m.details?.["category"] || "").toLowerCase();
          return !cat.includes("yarn") && !cat.includes("cone") && !cat.includes("packing");
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    [masters],
  );

  const selectableWeftYarns = useMemo(() => getSelectableWeftYarnItems(masters), [masters]);

  const partyNames = useMemo(
    () => masters.filter((m) => m.masterType === "party" && m.active).map((p) => p.name),
    [masters],
  );

  const machineDeptNames = useMemo(
    () =>
      masters
        .filter(
          (m) =>
            m.masterType === "loom" || m.masterType === "machine" || m.masterType === "department",
        )
        .map((m) => m.name),
    [masters],
  );

  const workerNames = useMemo(
    () => masters.filter((m) => m.masterType === "worker" && m.active).map((w) => w.name),
    [masters],
  );

  const storeTxs = useMemo<StoreTxView[]>(() => {
    return operations
      .filter((o) => o.opType === "document" && o.details?.["recordKind"] === "store_tx")
      .map((op) => {
        const d = op.details || {};
        const rawType = String(d["txType"] || "inward");
        const resolvedType: StoreTxType =
          rawType === "issue" || rawType === "return" ? rawType : "inward";
        return {
          op,
          txType: resolvedType,
          autoWeft: Boolean(d["autoWeft"]),
          takaNumber: String(d["takaNumber"] || ""),
          meter: Number(d["meter"] ?? 0),
          weftKgUsed: Number(d["weftKgUsed"] ?? 0),
          fabricItemName: String(d["fabricItemName"] || ""),
          itemId: String(d["itemId"] || ""),
          itemCode: String(d["itemCode"] || ""),
          itemName: String(d["itemName"] || ""),
          unit: String(d["unit"] || "Piece"),
          qty: Number(d["qty"] ?? 0),
          rate: Number(d["rate"] ?? 0),
          total: Number(d["total"] ?? 0),
          target: String(d["target"] || ""),
          worker: String(d["worker"] || ""),
          note: String(d["note"] || ""),
        };
      })
      .sort((a, b) => b.op.opDate.localeCompare(a.op.opDate));
  }, [operations]);

  const itemSummaries = useMemo<StoreItemSummary[]>(() => {
    const agg = new Map<string, { inward: number; issued: number; returned: number }>();
    for (const tx of storeTxs) {
      const curr = agg.get(tx.itemId) ?? { inward: 0, issued: 0, returned: 0 };
      if (tx.txType === "inward") curr.inward = round3(curr.inward + tx.qty);
      else if (tx.txType === "issue") curr.issued = round3(curr.issued + tx.qty);
      else curr.returned = round3(curr.returned + tx.qty);
      agg.set(tx.itemId, curr);
    }

    return storeItemRecords.map((record) => {
      const d = record.details || {};
      const opening = Number(d["openingStock"] ?? 0);
      const minStock = Number(d["minStock"] ?? 0);
      const rate = Number(d["rate"] ?? 0);
      const kgPerCarton = Number(d["kgPerCarton"] ?? 0);
      const mov = agg.get(record.id) ?? { inward: 0, issued: 0, returned: 0 };
      const balance = round3(opening + mov.inward + mov.returned - mov.issued);
      const status: StoreItemSummary["status"] =
        balance <= 0 ? "out" : minStock > 0 && balance < minStock ? "low" : "ok";
      return {
        record,
        category: String(d["category"] || "Spare Parts"),
        unit: String(d["unit"] || "Piece"),
        rack: String(d["rack"] || ""),
        supplier: String(d["supplier"] || ""),
        opening,
        inward: mov.inward,
        issued: mov.issued,
        returned: mov.returned,
        balance,
        kgPerCarton,
        minStock,
        rate,
        value: round2(Math.max(0, balance) * rate),
        status,
      };
    });
  }, [storeItemRecords, storeTxs]);

  const autoWeftSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        itemId: string;
        itemName: string;
        unit: string;
        txCount: number;
        totalMeter: number;
        totalKg: number;
        totalDeductQty: number;
      }
    >();
    for (const tx of storeTxs) {
      if (!tx.autoWeft || tx.txType !== "issue") continue;
      const prev = map.get(tx.itemId) ?? {
        itemId: tx.itemId,
        itemName: tx.itemName,
        unit: tx.unit,
        txCount: 0,
        totalMeter: 0,
        totalKg: 0,
        totalDeductQty: 0,
      };
      prev.txCount += 1;
      prev.totalMeter = round2(prev.totalMeter + tx.meter);
      prev.totalKg = round3(prev.totalKg + tx.weftKgUsed);
      prev.totalDeductQty = round3(prev.totalDeductQty + tx.qty);
      map.set(tx.itemId, prev);
    }
    return [...map.values()].sort((a, b) => b.totalKg - a.totalKg);
  }, [storeTxs]);

  const kpis = useMemo(() => {
    const totalItems = itemSummaries.length;
    const totalValue = round2(itemSummaries.reduce((s, i) => s + i.value, 0));
    const lowCount = itemSummaries.filter((i) => i.status === "low").length;
    const outCount = itemSummaries.filter((i) => i.status === "out").length;
    return { totalItems, totalValue, lowCount, outCount };
  }, [itemSummaries]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return itemSummaries.filter((it) => {
      if (lowOnly && it.status === "ok") return false;
      if (!q) return true;
      return (
        it.record.name.toLowerCase().includes(q) ||
        it.record.code.toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q) ||
        it.rack.toLowerCase().includes(q)
      );
    });
  }, [itemSummaries, lowOnly, search]);

  const filteredTxs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return storeTxs.filter((tx) => {
      if (tab !== "items" && tx.txType !== tab) return false;
      if (!q) return true;
      return (
        tx.itemName.toLowerCase().includes(q) ||
        tx.itemCode.toLowerCase().includes(q) ||
        tx.op.refNumber.toLowerCase().includes(q) ||
        tx.target.toLowerCase().includes(q) ||
        tx.worker.toLowerCase().includes(q)
      );
    });
  }, [search, storeTxs, tab]);

  const selectedTxItem = useMemo(
    () => itemSummaries.find((i) => i.record.id === txItemId),
    [itemSummaries, txItemId],
  );

  const openNewItem = () => {
    setEditingItemId(null);
    setItemCode(nextVoucherNumber("STR", "store_item"));
    setItemName("");
    setItemCat(STORE_CATEGORIES[0]);
    setItemUnit(STORE_UNITS[0]);
    setItemRack("");
    setItemSupplier("");
    setItemOpening("0");
    setItemMin("0");
    setItemRate("0");
    setItemKgPerCarton("25");
    setItemModal(true);
  };

  const openEditItem = (it: StoreItemSummary) => {
    setEditingItemId(it.record.id);
    setItemCode(it.record.code);
    setItemName(it.record.name);
    setItemCat(it.category);
    setItemUnit(it.unit);
    setItemRack(it.rack);
    setItemSupplier(it.supplier);
    setItemOpening(String(it.opening));
    setItemMin(String(it.minStock));
    setItemRate(String(it.rate));
    setItemKgPerCarton(String(it.kgPerCarton || 0));
    setItemModal(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemName.trim()) {
      toast.error("Enter item name");
      return;
    }
    try {
      const existing = editingItemId
        ? storeItemRecords.find((r) => r.id === editingItemId)
        : undefined;
      await saveMaster({
        ...(editingItemId ? { id: editingItemId } : {}),
        masterType: "item",
        subType: "store",
        code: itemCode.trim() || `STR-${Date.now().toString().slice(-4)}`,
        name: itemName.trim(),
        active: true,
        details: {
          ...(existing?.details ?? {}),
          category: itemCat,
          unit: itemUnit,
          rack: itemRack.trim(),
          supplier: itemSupplier.trim(),
          openingStock: Number(itemOpening) || 0,
          minStock: Number(itemMin) || 0,
          rate: Number(itemRate) || 0,
          kgPerCarton: Math.max(0, Number(itemKgPerCarton) || 0),
        },
      });
      toast.success(editingItemId ? "Store item updated" : "Store item added");
      setItemModal(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save store item");
    }
  };

  const handleSaveWeftRecipe = async (fabric: MasterRecord) => {
    const existing = fabric.details ?? {};
    const draft = weftDrafts[fabric.id] ?? {
      yarnItemId: String(existing["weftYarnItemId"] ?? ""),
      perMeter: String(existing["weftYarnPerMeter"] ?? ""),
      perMeterUnit: (existing["weftYarnPerMeterUnit"] === "kg" ? "kg" : "g") as "g" | "kg",
      wastagePct: String(existing["weftWastagePct"] ?? "0"),
    };
    const yarnRec = masters.find((m) => m.id === draft.yarnItemId);
    try {
      await saveMaster({
        id: fabric.id,
        masterType: "item",
        ...(fabric.subType ? { subType: fabric.subType } : {}),
        code: fabric.code,
        name: fabric.name,
        active: fabric.active,
        details: {
          ...existing,
          weftYarnItemId: draft.yarnItemId,
          weftYarnItemName: yarnRec?.name || "",
          weftYarnSource: yarnRec?.subType === "store" ? "store" : "stock",
          weftYarnUnit: yarnRec ? String(yarnRec.details?.["unit"] || "kg") : "",
          weftKgPerCarton: yarnRec ? Number(yarnRec.details?.["kgPerCarton"] ?? 0) : 0,
          weftYarnPerMeter: draft.yarnItemId ? Number(draft.perMeter) || 0 : 0,
          weftYarnPerMeterUnit: draft.perMeterUnit,
          weftWastagePct: Number(draft.wastagePct) || 0,
        },
      });
      toast.success(`Weft recipe saved for ${fabric.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save weft recipe");
    }
  };

  const openTx = (type: StoreTxType, item?: StoreItemSummary) => {
    if (itemSummaries.length === 0) {
      toast.error("Add a store item first");
      return;
    }
    const chosen = item ?? itemSummaries[0];
    if (!chosen) return;
    const prefix = type === "inward" ? "SIN" : type === "issue" ? "SIS" : "SRT";
    setTxType(type);
    setTxDate(todayISO());
    setTxRef(nextVoucherNumber(prefix, `store_${type}`));
    setTxItemId(chosen.record.id);
    setTxQty("");
    setTxRate(String(chosen.rate));
    setTxTarget(type === "inward" ? chosen.supplier : "");
    setTxWorker("");
    setTxNote("");
    setTxModal(true);
  };

  const handleSaveTx = async (e: React.FormEvent) => {
    e.preventDefault();
    const item = itemSummaries.find((i) => i.record.id === txItemId);
    if (!item) {
      toast.error("Select item");
      return;
    }
    const qty = round2(Number(txQty) || 0);
    if (qty <= 0) {
      toast.error("Enter qty > 0");
      return;
    }
    if (txType === "issue" && !workspace?.allowNegativeStock && qty > item.balance) {
      toast.error(`Only ${item.balance} ${item.unit} available`);
      return;
    }
    const rate = round2(Number(txRate) || 0);
    const total = round2(qty * rate);
    try {
      await saveOperation({
        opType: "document",
        refNumber:
          txRef.trim() ||
          nextVoucherNumber(txType === "inward" ? "SIN" : txType === "issue" ? "SIS" : "SRT"),
        opDate: txDate,
        status: txType === "inward" ? "Inward" : txType === "issue" ? "Issued" : "Returned",
        details: {
          recordKind: "store_tx",
          txType,
          itemId: item.record.id,
          itemCode: item.record.code,
          itemName: item.record.name,
          unit: item.unit,
          qty,
          rate,
          total,
          target: txTarget.trim(),
          worker: txWorker.trim(),
          note: txNote.trim(),
        },
      });
      toast.success(`Store ${txType} saved`);
      setTxModal(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Failed to save store ${txType}`);
    }
  };

  const handleDeleteItem = async (it: StoreItemSummary) => {
    try {
      await deleteMaster(it.record.id);
      toast.success("Store item deleted");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete store item");
    }
  };

  const handleDeleteTx = async (tx: StoreTxView) => {
    try {
      await deleteOperation(tx.op.id);
      toast.success("Entry deleted");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete entry");
    }
  };

  const handleExportCsv = () => {
    if (tab === "items") {
      downloadCSV(
        "store-stock",
        [
          "Code",
          "Item",
          "Category",
          "Rack",
          "Unit",
          "Open",
          "In",
          "Issue",
          "Return",
          "Balance",
          "Min",
          "Rate",
          "Value",
        ],
        filteredItems.map((i) => [
          i.record.code,
          i.record.name,
          i.category,
          i.rack,
          i.unit,
          i.opening,
          i.inward,
          i.issued,
          i.returned,
          i.balance,
          i.minStock,
          i.rate,
          i.value,
        ]),
      );
    } else {
      downloadCSV(
        `store-${tab}`,
        [
          "Date",
          "Ref",
          "Type",
          "Code",
          "Item",
          "Qty",
          "Unit",
          "Rate",
          "Total",
          "Loom/Party",
          "Worker",
          "Note",
        ],
        filteredTxs.map((t) => [
          t.op.opDate,
          t.op.refNumber,
          t.txType,
          t.itemCode,
          t.itemName,
          t.qty,
          t.unit,
          t.rate,
          t.total,
          t.target,
          t.worker,
          t.note,
        ]),
      );
    }
  };

  return (
    <div className="space-y-1">
      {/* Top Action Bar */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-1 rounded border bg-card p-1 no-print">
        <div className="grid grid-cols-5 sm:flex sm:flex-wrap items-center gap-1 w-full sm:w-auto">
          {(
            [
              ["items", `Items (${itemSummaries.length})`],
              ["inward", `In (${storeTxs.filter((t) => t.txType === "inward").length})`],
              ["issue", `Iss (${storeTxs.filter((t) => t.txType === "issue").length})`],
              ["return", `Ret (${storeTxs.filter((t) => t.txType === "return").length})`],
              ["weft", `Weft Setup (${fabricItems.length})`],
            ] as [StoreTab, string][]
          ).map(([key, label]) => (
            <Button
              key={key}
              type="button"
              variant={tab === key ? "default" : "outline"}
              size="sm"
              className="h-7 text-[11px] px-1.5 truncate"
              onClick={() => setTab(key)}
            >
              {label}
            </Button>
          ))}
        </div>

        <div className="grid grid-cols-4 sm:flex sm:flex-wrap items-center gap-1 w-full sm:w-auto">
          <Button size="sm" className="h-7 text-[11px] px-1 gap-0.5" onClick={openNewItem}>
            <Plus className="h-3 w-3 shrink-0" /> Item
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-[11px] px-1 gap-0.5"
            onClick={() => openTx("inward")}
          >
            <ArrowDownLeft className="h-3 w-3 shrink-0" /> In
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-[11px] px-1 gap-0.5"
            onClick={() => openTx("issue")}
          >
            <ArrowUpRight className="h-3 w-3 shrink-0" /> Iss
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-[11px] px-1 gap-0.5"
            onClick={handleExportCsv}
          >
            <Download className="h-3 w-3 shrink-0" /> CSV
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1">
        {[
          ["Items", `${kpis.totalItems}`, "from-blue-600 to-indigo-700 border-blue-400/40"],
          [
            "Value",
            formatINR(kpis.totalValue),
            "from-emerald-600 to-teal-700 border-emerald-400/40",
          ],
          ["Low", `${kpis.lowCount}`, "from-amber-500 to-orange-600 border-amber-300/50"],
          ["Out", `${kpis.outCount}`, "from-rose-600 to-red-700 border-rose-400/40"],
        ].map(([label, val, colors]) => (
          <div
            key={label}
            className={`rounded-lg border bg-gradient-to-br ${colors} text-white px-[10px] py-[8px] shadow-xs min-w-0`}
          >
            <div className="text-[10px] leading-tight font-semibold text-white/85 uppercase truncate">
              {label}
            </div>
            <div className="text-sm leading-tight font-bold font-mono tabular-nums truncate">
              {val}
            </div>
          </div>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="flex items-center justify-between gap-1 rounded border bg-card p-1 no-print">
        <div className="relative flex-1 max-w-xs">
          <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search store..."
            className="h-7 pl-8 text-xs"
          />
        </div>
        {tab === "items" && (
          <Button
            type="button"
            variant={lowOnly ? "default" : "outline"}
            size="sm"
            className="h-7 text-[11px] px-1"
            onClick={() => setLowOnly((p) => !p)}
          >
            Low/Out
          </Button>
        )}
      </div>

      {/* Store Items Table */}
      {tab === "items" ? (
        <div className="rounded border bg-card overflow-x-auto">
          <table className="w-full text-[11px]">
            <thead className="bg-muted/50 border-b text-muted-foreground">
              <tr>
                <th className="text-left font-medium">Code</th>
                <th className="text-left font-medium">Item</th>
                <th className="text-left font-medium">Cat</th>
                <th className="text-left font-medium">Rack</th>
                <th className="text-right font-medium">Open</th>
                <th className="text-right font-medium">In</th>
                <th className="text-right font-medium">Iss</th>
                <th className="text-right font-medium">Ret</th>
                <th className="text-right font-medium">Bal</th>
                <th className="text-right font-medium">Min</th>
                <th className="text-right font-medium">Rate</th>
                <th className="text-right font-medium">Val</th>
                <th className="text-center font-medium no-print">Act</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={13} className="text-center py-4 text-muted-foreground">
                    No store items yet. Click + Item to add spare parts, oil, or consumables.
                  </td>
                </tr>
              ) : (
                filteredItems.map((it) => (
                  <tr key={it.record.id} className="hover:bg-muted/30">
                    <td className="font-mono whitespace-nowrap">{it.record.code}</td>
                    <td className="font-medium truncate max-w-[160px]">{it.record.name}</td>
                    <td className="whitespace-nowrap">{it.category}</td>
                    <td className="whitespace-nowrap">{it.rack || "-"}</td>
                    <td className="text-right font-mono tabular-nums">{fmtQty(it.opening)}</td>
                    <td className="text-right font-mono tabular-nums text-emerald-600">
                      {fmtQty(it.inward)}
                    </td>
                    <td className="text-right font-mono tabular-nums text-amber-600">
                      {fmtQty(it.issued)}
                    </td>
                    <td className="text-right font-mono tabular-nums">{fmtQty(it.returned)}</td>
                    <td
                      className={`text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                        it.status === "out"
                          ? "text-destructive"
                          : it.status === "low"
                            ? "text-amber-600"
                            : "text-emerald-600"
                      }`}
                    >
                      <div>
                        {fmtQty(it.balance)} {it.unit}
                      </div>
                      {isWeftCartonUnit(it.unit) && it.kgPerCarton > 0 && (
                        <div className="text-[10px] font-normal text-muted-foreground">
                          ≈ {formatNumber(it.balance * it.kgPerCarton, 2)} kg ({it.kgPerCarton}/ctn)
                        </div>
                      )}
                    </td>
                    <td className="text-right font-mono tabular-nums">
                      {formatNumber(it.minStock)}
                    </td>
                    <td className="text-right font-mono tabular-nums">{formatNumber(it.rate)}</td>
                    <td className="text-right font-mono tabular-nums">{formatINR(it.value)}</td>
                    <td className="text-center no-print">
                      <div className="inline-flex items-center gap-0.5">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-6 px-1 text-[10px]"
                          title="Inward"
                          onClick={() => openTx("inward", it)}
                        >
                          +In
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-6 px-1 text-[10px]"
                          title="Issue"
                          onClick={() => openTx("issue", it)}
                        >
                          -Iss
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          title="Return"
                          onClick={() => openTx("return", it)}
                        >
                          <RotateCcw className="h-3 w-3" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          title="Edit"
                          onClick={() => openEditItem(it)}
                        >
                          <Edit2 className="h-3 w-3" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6 text-destructive"
                          title="Delete"
                          onClick={() => void handleDeleteItem(it)}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : tab === "weft" ? (
        <div className="space-y-2">
          <div className="rounded border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/40 dark:bg-indigo-950/20 p-2 text-[11px]">
            <div className="font-semibold text-indigo-900 dark:text-indigo-200">
              Item-Wise Weft Yarn Setup (Auto Store Room Carton Deduction)
            </div>
            <div className="text-muted-foreground">
              Har fabric item ke liye set karein ki weft me kaunsa yarn lagega aur per meter kitna
              use hoga (g/mtr ya kg/mtr). Taka / meter production entry save hote hi machine-wise
              beam se meter aur total meter ke hisab se yarn carton Store Room se automatic less
              hoga.
            </div>
          </div>

          <div className="rounded border bg-card overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead className="bg-muted/50 border-b text-muted-foreground">
                <tr>
                  <th className="p-2 text-left font-medium">Fabric Item</th>
                  <th className="p-2 text-left font-medium">Weft Yarn (Store / Stock)</th>
                  <th className="p-2 text-right font-medium">Use / mtr</th>
                  <th className="p-2 text-right font-medium">Wastage %</th>
                  <th className="p-2 text-left font-medium">1,000 mtr Preview</th>
                  <th className="p-2 text-center font-medium no-print">Save</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {fabricItems.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-4 text-center text-muted-foreground">
                      No fabric items found in Item Master.
                    </td>
                  </tr>
                ) : (
                  fabricItems.map((fab) => {
                    const ex = fab.details ?? {};
                    const draft = weftDrafts[fab.id] ?? {
                      yarnItemId: String(ex["weftYarnItemId"] ?? ""),
                      perMeter: String(ex["weftYarnPerMeter"] ?? ""),
                      perMeterUnit: (ex["weftYarnPerMeterUnit"] === "kg" ? "kg" : "g") as
                        "g" | "kg",
                      wastagePct: String(ex["weftWastagePct"] ?? "0"),
                    };
                    const setRowDraft = (patch: Partial<typeof draft>) =>
                      setWeftDrafts((prev) => ({ ...prev, [fab.id]: { ...draft, ...patch } }));
                    const previewRecipe = getWeftYarnRecipeForItem(
                      {
                        ...fab,
                        details: {
                          ...ex,
                          weftYarnItemId: draft.yarnItemId,
                          weftYarnPerMeter: Number(draft.perMeter) || 0,
                          weftYarnPerMeterUnit: draft.perMeterUnit,
                          weftWastagePct: Number(draft.wastagePct) || 0,
                        },
                      },
                      masters,
                    );
                    const preview = calculateWeftYarnUsage(1000, previewRecipe);
                    return (
                      <tr key={fab.id} className="hover:bg-muted/20">
                        <td className="p-2">
                          <div className="font-medium">{fab.name}</div>
                          <div className="text-[10px] font-mono text-muted-foreground">
                            {fab.code}
                            {ex["quality"] ? ` · ${String(ex["quality"])}` : ""}
                          </div>
                        </td>
                        <td className="p-2 min-w-[200px]">
                          <select
                            value={draft.yarnItemId}
                            onChange={(e) => setRowDraft({ yarnItemId: e.target.value })}
                            className="h-7 w-full rounded border bg-background px-1.5 text-[11px]"
                          >
                            <option value="">-- Select Yarn --</option>
                            {selectableWeftYarns.storeYarns.length > 0 && (
                              <optgroup label="Store Room (Auto-Less from Store)">
                                {selectableWeftYarns.storeYarns.map((y) => (
                                  <option key={y.id} value={y.id}>
                                    {y.name} ({String(y.details?.["unit"] || "Carton")}
                                    {Number(y.details?.["kgPerCarton"] ?? 0) > 0
                                      ? ` · ${Number(y.details?.["kgPerCarton"])} kg/ctn`
                                      : ""}
                                    )
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {selectableWeftYarns.stockYarns.length > 0 && (
                              <optgroup label="Main Inventory Stock">
                                {selectableWeftYarns.stockYarns.map((y) => (
                                  <option key={y.id} value={y.id}>
                                    {y.name} ({String(y.details?.["unit"] || "kg")})
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>
                        </td>
                        <td className="p-2">
                          <div className="flex items-center justify-end gap-1">
                            <Input
                              type="number"
                              step="0.001"
                              value={draft.perMeter}
                              onChange={(e) => setRowDraft({ perMeter: e.target.value })}
                              placeholder="85"
                              className="h-7 w-20 text-[11px] font-mono text-right"
                            />
                            <select
                              value={draft.perMeterUnit}
                              onChange={(e) =>
                                setRowDraft({ perMeterUnit: e.target.value === "kg" ? "kg" : "g" })
                              }
                              className="h-7 rounded border bg-background px-1 text-[10px]"
                            >
                              <option value="g">g/m</option>
                              <option value="kg">kg/m</option>
                            </select>
                          </div>
                        </td>
                        <td className="p-2 text-right">
                          <Input
                            type="number"
                            step="0.1"
                            value={draft.wastagePct}
                            onChange={(e) => setRowDraft({ wastagePct: e.target.value })}
                            className="h-7 w-16 ml-auto text-[11px] font-mono text-right"
                          />
                        </td>
                        <td className="p-2 font-mono text-[10px]">
                          {preview ? (
                            <div>
                              <span className="font-semibold">
                                {formatNumber(preview.totalKg, 3)} kg
                              </span>
                              {preview.isCartonConverted ? (
                                <span className="text-emerald-700 dark:text-emerald-400">
                                  {" "}
                                  = {formatNumber(preview.cartonsUsed, 3)} {preview.deductUnit}
                                </span>
                              ) : preview.needsKgPerCarton ? (
                                <span className="text-amber-700 dark:text-amber-400">
                                  {" "}
                                  (set kg/ctn)
                                </span>
                              ) : null}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">Not configured</span>
                          )}
                        </td>
                        <td className="p-2 text-center no-print">
                          <Button
                            type="button"
                            size="sm"
                            className="h-7 text-[11px] px-2"
                            onClick={() => void handleSaveWeftRecipe(fab)}
                          >
                            Save
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {autoWeftSummary.length > 0 && (
            <div className="rounded border bg-card overflow-x-auto">
              <div className="border-b px-2.5 py-1.5 text-[11px] font-semibold">
                Auto Weft Consumption Summary (Deducted from Store Room)
              </div>
              <table className="w-full text-[11px] font-mono">
                <thead className="bg-muted/40 border-b font-sans text-muted-foreground">
                  <tr>
                    <th className="p-2 text-left">Yarn Item</th>
                    <th className="p-2 text-right">Takas</th>
                    <th className="p-2 text-right">Total Meters</th>
                    <th className="p-2 text-right">Total Weft (kg)</th>
                    <th className="p-2 text-right">Total Deducted</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {autoWeftSummary.map((row) => (
                    <tr key={row.itemId}>
                      <td className="p-2 font-sans font-medium">{row.itemName}</td>
                      <td className="p-2 text-right">{row.txCount}</td>
                      <td className="p-2 text-right">{formatNumber(row.totalMeter)} mtr</td>
                      <td className="p-2 text-right">{formatNumber(row.totalKg, 3)} kg</td>
                      <td className="p-2 text-right font-semibold text-amber-700 dark:text-amber-400">
                        -{fmtQty(row.totalDeductQty)} {row.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded border bg-card overflow-x-auto">
          <table className="w-full text-[11px]">
            <thead className="bg-muted/50 border-b text-muted-foreground">
              <tr>
                <th className="text-left font-medium">Date</th>
                <th className="text-left font-medium">Ref</th>
                <th className="text-left font-medium">Type</th>
                <th className="text-left font-medium">Item</th>
                <th className="text-right font-medium">Qty</th>
                <th className="text-right font-medium">Rate</th>
                <th className="text-right font-medium">Total</th>
                <th className="text-left font-medium">
                  {tab === "inward" ? "Supplier" : "Loom / Party"}
                </th>
                <th className="text-left font-medium">Worker</th>
                <th className="text-left font-medium">Note</th>
                <th className="text-center font-medium no-print">Del</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredTxs.length === 0 ? (
                <tr>
                  <td colSpan={11} className="text-center py-4 text-muted-foreground">
                    No {tab} entries yet.
                  </td>
                </tr>
              ) : (
                filteredTxs.map((tx) => (
                  <tr key={tx.op.id} className="hover:bg-muted/30">
                    <td className="font-mono whitespace-nowrap">{tx.op.opDate}</td>
                    <td className="font-mono whitespace-nowrap">{tx.op.refNumber}</td>
                    <td className="capitalize whitespace-nowrap">
                      {tx.txType}
                      {tx.autoWeft && (
                        <span className="ml-1 inline-block rounded bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 px-1 py-0.5 text-[9px] font-semibold uppercase">
                          Auto Weft
                        </span>
                      )}
                    </td>
                    <td className="font-medium truncate max-w-[150px]">{tx.itemName}</td>
                    <td className="text-right font-mono tabular-nums whitespace-nowrap">
                      {fmtQty(tx.qty)} {tx.unit}
                      {tx.autoWeft && tx.weftKgUsed > 0 && tx.unit !== "kg" && (
                        <div className="text-[9px] text-muted-foreground">
                          {formatNumber(tx.weftKgUsed, 3)} kg
                        </div>
                      )}
                    </td>
                    <td className="text-right font-mono tabular-nums">{formatNumber(tx.rate)}</td>
                    <td className="text-right font-mono tabular-nums">{formatINR(tx.total)}</td>
                    <td className="truncate max-w-[120px]">{tx.target || "-"}</td>
                    <td className="truncate max-w-[100px]">{tx.worker || "-"}</td>
                    <td className="truncate max-w-[180px]" title={tx.note}>
                      {tx.note || "-"}
                    </td>
                    <td className="text-center no-print">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-destructive"
                        title={
                          tx.autoWeft
                            ? "Delete Taka to reverse auto-weft entry cleanly"
                            : "Delete entry"
                        }
                        onClick={() => void handleDeleteTx(tx)}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Add / Edit Store Item Modal */}
      <Dialog open={itemModal} onOpenChange={setItemModal}>
        <DialogContent className="max-w-md p-1">
          <DialogHeader>
            <DialogTitle className="text-sm">
              {editingItemId ? "Edit Store Item" : "New Store Item"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => void handleSaveItem(e)} className="grid grid-cols-2 gap-1">
            <div>
              <Label className="text-[10px]">Code</Label>
              <Input
                value={itemCode}
                onChange={(e) => setItemCode(e.target.value)}
                className="h-7 text-xs font-mono"
              />
            </div>
            <div>
              <Label className="text-[10px]">Category</Label>
              <select
                value={itemCat}
                onChange={(e) => setItemCat(e.target.value)}
                className="h-7 w-full rounded border bg-background px-1 text-xs"
              >
                {STORE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-2">
              <Label className="text-[10px]">Item Name *</Label>
              <Input
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                placeholder="Bearing, Oil, Reed, Shuttle, Tape..."
                className="h-7 text-xs"
                required
              />
            </div>
            <div>
              <Label className="text-[10px]">Unit</Label>
              <select
                value={itemUnit}
                onChange={(e) => setItemUnit(e.target.value)}
                className="h-7 w-full rounded border bg-background px-1 text-xs"
              >
                {STORE_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label className="text-[10px]">Rack / Bin</Label>
              <Input
                value={itemRack}
                onChange={(e) => setItemRack(e.target.value)}
                placeholder="R-01"
                className="h-7 text-xs"
              />
            </div>
            <div className="col-span-2">
              <Label className="text-[10px]">Supplier</Label>
              <Input
                list="store_suppliers"
                value={itemSupplier}
                onChange={(e) => setItemSupplier(e.target.value)}
                className="h-7 text-xs"
              />
              <datalist id="store_suppliers">
                {partyNames.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>
            <div>
              <Label className="text-[10px]">Open Qty</Label>
              <Input
                type="number"
                step="0.01"
                value={itemOpening}
                onChange={(e) => setItemOpening(e.target.value)}
                className="no-spin h-7 text-xs font-mono text-right"
              />
            </div>
            <div>
              <Label className="text-[10px]">Min Alert</Label>
              <Input
                type="number"
                step="0.01"
                value={itemMin}
                onChange={(e) => setItemMin(e.target.value)}
                className="no-spin h-7 text-xs font-mono text-right"
              />
            </div>
            <div>
              <Label className="text-[10px]">Std Rate (INR)</Label>
              <Input
                type="number"
                step="0.01"
                value={itemRate}
                onChange={(e) => setItemRate(e.target.value)}
                className="no-spin h-7 text-xs font-mono text-right"
              />
            </div>
            <div>
              <Label className="text-[10px]">Kg / Carton (Weft Auto-Less)</Label>
              <Input
                type="number"
                step="0.01"
                value={itemKgPerCarton}
                onChange={(e) => setItemKgPerCarton(e.target.value)}
                placeholder="e.g. 25"
                className="no-spin h-7 text-xs font-mono text-right"
              />
            </div>
            <div className="col-span-2 flex justify-end gap-1 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => setItemModal(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" className="h-7 text-xs">
                Save
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Store Inward / Issue / Return Modal */}
      <Dialog open={txModal} onOpenChange={setTxModal}>
        <DialogContent className="max-w-md p-1">
          <DialogHeader>
            <DialogTitle className="text-sm capitalize">Store {txType}</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => void handleSaveTx(e)} className="grid grid-cols-2 gap-1">
            <div>
              <Label className="text-[10px]">Type</Label>
              <select
                value={txType}
                onChange={(e) => setTxType(e.target.value as StoreTxType)}
                className="h-7 w-full rounded border bg-background px-1 text-xs"
              >
                <option value="inward">Inward</option>
                <option value="issue">Issue</option>
                <option value="return">Return</option>
              </select>
            </div>
            <div>
              <Label className="text-[10px]">Date</Label>
              <Input
                type="date"
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="h-7 text-xs"
              />
            </div>
            <div>
              <Label className="text-[10px]">Ref No</Label>
              <Input
                value={txRef}
                onChange={(e) => setTxRef(e.target.value)}
                className="h-7 text-xs font-mono"
              />
            </div>
            <div>
              <Label className="text-[10px]">
                Item {selectedTxItem ? `(Bal: ${selectedTxItem.balance})` : ""}
              </Label>
              <select
                value={txItemId}
                onChange={(e) => {
                  const id = e.target.value;
                  setTxItemId(id);
                  const found = itemSummaries.find((i) => i.record.id === id);
                  if (found) setTxRate(String(found.rate));
                }}
                className="h-7 w-full rounded border bg-background px-1 text-xs"
              >
                {itemSummaries.map((i) => (
                  <option key={i.record.id} value={i.record.id}>
                    {i.record.code} · {i.record.name} ({i.balance} {i.unit})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label className="text-[10px]">Qty</Label>
              <Input
                type="number"
                step="0.01"
                value={txQty}
                onChange={(e) => setTxQty(e.target.value)}
                className="no-spin h-7 text-xs font-mono text-right"
                required
              />
            </div>
            <div>
              <Label className="text-[10px]">Rate (INR)</Label>
              <Input
                type="number"
                step="0.01"
                value={txRate}
                onChange={(e) => setTxRate(e.target.value)}
                className="no-spin h-7 text-xs font-mono text-right"
              />
            </div>
            <div>
              <Label className="text-[10px]">
                {txType === "inward" ? "Supplier" : "Loom / Dept"}
              </Label>
              <Input
                list={txType === "inward" ? "store_suppliers_tx" : "store_machines_tx"}
                value={txTarget}
                onChange={(e) => setTxTarget(e.target.value)}
                className="h-7 text-xs"
              />
              <datalist id="store_suppliers_tx">
                {partyNames.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
              <datalist id="store_machines_tx">
                {machineDeptNames.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>
            <div>
              <Label className="text-[10px]">Worker</Label>
              <Input
                list="store_workers_tx"
                value={txWorker}
                onChange={(e) => setTxWorker(e.target.value)}
                className="h-7 text-xs"
              />
              <datalist id="store_workers_tx">
                {workerNames.map((w) => (
                  <option key={w} value={w} />
                ))}
              </datalist>
            </div>
            <div className="col-span-2">
              <Label className="text-[10px]">Note</Label>
              <Input
                value={txNote}
                onChange={(e) => setTxNote(e.target.value)}
                className="h-7 text-xs"
              />
            </div>
            <div className="col-span-2 flex justify-end gap-1 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => setTxModal(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" className="h-7 text-xs">
                Save
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
