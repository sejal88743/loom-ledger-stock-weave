import React, { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { useERP } from "@/contexts/ERPContext";
import {
  buildItemWiseYarnAndGreySummary,
  formatINR,
  formatNumber,
  formatUnitLabel,
  round2,
} from "@/lib/erp-math";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import type { MenuModuleId } from "@/types/erp";

type DatePreset =
  "today" | "yesterday" | "this_week" | "this_month" | "prev_month" | "fy" | "custom";

function getDateRange(preset: DatePreset, customFrom: string, customTo: string, todayIso: string) {
  if (!todayIso) {
    return { from: customFrom || "2026-04-01", to: customTo || "2027-03-31" };
  }
  const now = new Date(`${todayIso}T00:00:00Z`);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const today = todayIso;

  if (preset === "today") return { from: today, to: today };
  if (preset === "yesterday") {
    const y = new Date(now);
    y.setUTCDate(y.getUTCDate() - 1);
    const ys = iso(y);
    return { from: ys, to: ys };
  }
  if (preset === "this_week") {
    const start = new Date(now);
    start.setUTCDate(start.getUTCDate() - start.getUTCDay());
    return { from: iso(start), to: today };
  }
  if (preset === "this_month") {
    return { from: `${today.slice(0, 7)}-01`, to: today };
  }
  if (preset === "prev_month") {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
    return { from: iso(start), to: iso(end) };
  }
  if (preset === "fy") {
    const fyStartYear = now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
    return { from: `${fyStartYear}-04-01`, to: `${fyStartYear + 1}-03-31` };
  }
  return { from: customFrom || "2000-01-01", to: customTo || "2099-12-31" };
}

const CHART_COLORS = ["#2563EB", "#16A34A", "#D97706", "#DC2626", "#0284C7", "#7C3AED"];

const PRESET_LABELS: Record<DatePreset, string> = {
  today: "Today",
  yesterday: "Yday",
  this_week: "Week",
  this_month: "Month",
  prev_month: "Prev",
  fy: "FY",
  custom: "Cust",
};

const FINANCE_CARD_COLORS = [
  "from-blue-600 to-indigo-700 border-blue-400/40",
  "from-emerald-600 to-teal-700 border-emerald-400/40",
  "from-violet-600 to-purple-700 border-violet-400/40",
  "from-rose-600 to-red-700 border-rose-400/40",
  "from-amber-500 to-orange-600 border-amber-300/50",
  "from-cyan-600 to-sky-700 border-cyan-400/40",
] as const;

const STOCK_CARD_COLORS = [
  "from-indigo-600 to-blue-700 border-indigo-400/40",
  "from-fuchsia-600 to-pink-700 border-fuchsia-400/40",
  "from-teal-600 to-emerald-700 border-teal-400/40",
  "from-orange-500 to-amber-600 border-orange-300/50",
  "from-sky-600 to-blue-700 border-sky-400/40",
  "from-purple-600 to-violet-700 border-purple-400/40",
  "from-green-600 to-emerald-700 border-green-400/40",
  "from-amber-500 to-yellow-600 border-amber-300/50",
  "from-red-600 to-rose-700 border-red-400/40",
  "from-pink-600 to-rose-600 border-pink-400/40",
  "from-cyan-600 to-teal-700 border-cyan-400/40",
] as const;

const PRODUCTION_CARD_COLORS = [
  "from-blue-600 to-cyan-700 border-blue-400/40",
  "from-emerald-600 to-green-700 border-emerald-400/40",
  "from-purple-600 to-indigo-700 border-purple-400/40",
  "from-teal-600 to-cyan-700 border-teal-400/40",
  "from-orange-500 to-red-600 border-orange-300/50",
  "from-rose-600 to-pink-700 border-rose-400/40",
] as const;

export const DashboardModule: React.FC<{ onNavigate: (id: MenuModuleId) => void }> = ({
  onNavigate,
}) => {
  const {
    activeCompany,
    companies,
    masters,
    vouchers,
    beams,
    takas,
    stockLedger,
    ledgerEntries,
    operations,
    itemStockMap,
  } = useERP();

  const [mounted, setMounted] = useState(false);
  const [today, setToday] = useState("");
  const [preset, setPreset] = useState<DatePreset>("fy");
  const [customFrom, setCustomFrom] = useState("2026-04-01");
  const [customTo, setCustomTo] = useState("");
  const [chartTab, setChartTab] = useState<"trade" | "cash_pl" | "prod_stock" | "top_parties">(
    "trade",
  );
  const [activityTab, setActivityTab] = useState<
    "purchases" | "sales" | "challans" | "receipts" | "payments" | "production" | "stock"
  >("sales");

  useEffect(() => {
    const isoToday = new Date().toISOString().slice(0, 10);
    setToday(isoToday);
    setCustomTo(isoToday);
    setMounted(true);
  }, []);

  const range = useMemo(
    () => getDateRange(preset, customFrom, customTo, today),
    [preset, customFrom, customTo, today],
  );

  const activeVouchers = useMemo(
    () => vouchers.filter((v) => v.status !== "cancelled" && v.status !== "draft"),
    [vouchers],
  );

  const rangeVouchers = useMemo(
    () => activeVouchers.filter((v) => v.voucherDate >= range.from && v.voucherDate <= range.to),
    [activeVouchers, range],
  );

  const rangeLedger = useMemo(
    () => ledgerEntries.filter((l) => l.entryDate >= range.from && l.entryDate <= range.to),
    [ledgerEntries, range],
  );

  const rangeOps = useMemo(
    () => operations.filter((o) => o.opDate >= range.from && o.opDate <= range.to),
    [operations, range],
  );

  const rangeTakas = useMemo(
    () => takas.filter((t) => t.takaDate >= range.from && t.takaDate <= range.to),
    [takas, range],
  );

  const rangeStockLedger = useMemo(
    () => stockLedger.filter((sl) => sl.entryDate >= range.from && sl.entryDate <= range.to),
    [stockLedger, range],
  );

  // Financial Metrics (strictly scoped to selected period)
  const financials = useMemo(() => {
    const sumType = (list: typeof activeVouchers, type: string) =>
      round2(list.filter((v) => v.voucherType === type).reduce((s, v) => s + v.grandTotal, 0));

    const periodPurchase = sumType(rangeVouchers, "purchase");
    const periodSales = sumType(rangeVouchers, "sales");

    const totalReceivable = round2(
      rangeVouchers
        .filter((v) => v.voucherType === "sales")
        .reduce((s, v) => s + v.balanceAmount, 0),
    );
    const totalPayable = round2(
      rangeVouchers
        .filter((v) => v.voucherType === "purchase")
        .reduce((s, v) => s + v.balanceAmount, 0),
    );

    const cashBalance = round2(
      rangeLedger
        .filter((l) => l.accountGroup === "Cash")
        .reduce((s, l) => s + l.debit - l.credit, 0),
    );
    const bankBalance = round2(
      rangeLedger
        .filter((l) => l.accountGroup === "Bank")
        .reduce((s, l) => s + l.debit - l.credit, 0),
    );

    return {
      periodPurchase,
      periodSales,
      totalReceivable,
      totalPayable,
      cashBalance,
      bankBalance,
    };
  }, [rangeLedger, rangeVouchers]);

  // Item-wise Yarn & Grey Stock + Usage (Finished Fabric removed per workflow)
  const itemWiseStock = useMemo(
    () => buildItemWiseYarnAndGreySummary(masters, stockLedger, itemStockMap),
    [itemStockMap, masters, stockLedger],
  );

  // Item-wise Scan Taka total meters merged into Grey Stock & Use section
  const greyStockWithScanTakas = useMemo(() => {
    const scanByItemId = new Map<string, { name: string; count: number; meters: number }>();
    const scanByName = new Map<string, { name: string; count: number; meters: number }>();
    let totalScanMeters = 0;
    let totalScanCount = 0;

    for (const t of takas) {
      if (t.status === "Cancelled") continue;
      if (String(t.details?.["source"] || "") !== "scan") continue;
      const mtr = Number(t.meter || 0);
      totalScanMeters = round2(totalScanMeters + mtr);
      totalScanCount += 1;

      const itemId = String(t.details?.["itemId"] || "").trim();
      const itemName =
        String(t.details?.["itemName"] || t.quality || "General").trim() || "General";
      if (itemId) {
        const prev = scanByItemId.get(itemId) ?? { name: itemName, count: 0, meters: 0 };
        prev.count += 1;
        prev.meters = round2(prev.meters + mtr);
        scanByItemId.set(itemId, prev);
      } else {
        const key = itemName.toLowerCase();
        const prev = scanByName.get(key) ?? { name: itemName, count: 0, meters: 0 };
        prev.count += 1;
        prev.meters = round2(prev.meters + mtr);
        scanByName.set(key, prev);
      }
    }

    const matchedIds = new Set<string>();
    const matchedNames = new Set<string>();
    const rows = itemWiseStock.greyItems.map((row) => {
      const byId = scanByItemId.get(row.key);
      const nameKey = row.itemName.trim().toLowerCase();
      const byName = scanByName.get(nameKey);
      if (byId) matchedIds.add(row.key);
      if (byName) matchedNames.add(nameKey);
      return {
        ...row,
        scanMeters: round2((byId?.meters ?? 0) + (byName?.meters ?? 0)),
        scanCount: (byId?.count ?? 0) + (byName?.count ?? 0),
      };
    });

    // Also include scanned Taka items whose item isn't in greyItems yet so nothing is hidden
    for (const [itemId, stat] of scanByItemId.entries()) {
      if (matchedIds.has(itemId)) continue;
      const masterItem = masters.find((m) => m.id === itemId);
      rows.push({
        key: `scan_id_${itemId}`,
        itemCode: masterItem?.code || "",
        itemName: masterItem?.name || stat.name,
        category: String(masterItem?.details?.["category"] || "Grey Fabric Stock"),
        unit: formatUnitLabel(masterItem?.details?.["unit"] || "mtr"),
        opening: 0,
        received: 0,
        used: 0,
        available: round2(itemStockMap.get(itemId) ?? 0),
        usedRefs: [],
        scanMeters: stat.meters,
        scanCount: stat.count,
      });
    }
    for (const [nameKey, stat] of scanByName.entries()) {
      if (matchedNames.has(nameKey)) continue;
      rows.push({
        key: `scan_name_${nameKey}`,
        itemCode: "",
        itemName: stat.name,
        category: "Scan Taka",
        unit: "mtr",
        opening: 0,
        received: 0,
        used: 0,
        available: 0,
        usedRefs: [],
        scanMeters: stat.meters,
        scanCount: stat.count,
      });
    }

    rows.sort((a, b) => {
      if (b.scanMeters !== a.scanMeters) return b.scanMeters - a.scanMeters;
      return a.itemName.localeCompare(b.itemName);
    });

    const totalIn = round2(rows.reduce((s, r) => s + r.opening + r.received, 0));
    const totalUsed = round2(rows.reduce((s, r) => s + r.used, 0));
    const totalBal = round2(rows.reduce((s, r) => s + r.available, 0));

    return {
      rows,
      totalScanMeters,
      totalScanCount,
      totalIn,
      totalUsed,
      totalBal,
    };
  }, [itemStockMap, itemWiseStock.greyItems, masters, takas]);

  // Inventory Metrics
  const inventory = useMemo(() => {
    const items = masters.filter((m) => m.masterType === "item");
    const yarnStock = round2(itemWiseStock.yarnItems.reduce((s, r) => s + r.available, 0));
    const yarnUsed = round2(itemWiseStock.yarnItems.reduce((s, r) => s + r.used, 0));
    const greyStock = round2(itemWiseStock.greyItems.reduce((s, r) => s + r.available, 0));
    const greyUsed = round2(itemWiseStock.greyItems.reduce((s, r) => s + r.used, 0));
    let stockValue = 0;
    let lowStock = 0;
    let outOfStock = 0;

    for (const item of items) {
      const cat = String(item.details?.["category"] || item.subType || "").toLowerCase();
      if (cat.includes("finished")) continue;
      const qty = itemStockMap.get(item.id) ?? 0;
      const rate = Number(item.details?.["purchaseRate"] ?? 0);
      const min = Number(item.details?.["minStock"] ?? 0);
      stockValue += Math.max(0, qty) * rate;
      if (qty <= 0) outOfStock++;
      else if (min > 0 && qty < min) lowStock++;
    }

    const inStockTakas = takas.filter((t) =>
      ["In Stock", "Approved", "Produced", "Quality Checking"].includes(t.status),
    );
    const totalTakaStock = inStockTakas.length;
    const totalTakaStockMeters = round2(inStockTakas.reduce((s, t) => s + Number(t.meter || 0), 0));
    const totalTakaStockWeight = round2(
      inStockTakas.reduce((s, t) => s + Number(t.netWeight || 0), 0),
    );
    const takaQualityMap = new Map<
      string,
      { quality: string; count: number; meters: number; weight: number }
    >();
    for (const t of inStockTakas) {
      const qName = (t.quality || "General").trim() || "General";
      const key = qName.toLowerCase();
      const prev = takaQualityMap.get(key) ?? { quality: qName, count: 0, meters: 0, weight: 0 };
      prev.count += 1;
      prev.meters = round2(prev.meters + Number(t.meter || 0));
      prev.weight = round2(prev.weight + Number(t.netWeight || 0));
      takaQualityMap.set(key, prev);
    }
    const takaStockByQuality = [...takaQualityMap.values()].sort((a, b) => b.meters - a.meters);

    const totalBeamStock = beams.filter((b) =>
      ["New", "Ready", "Issued", "Running"].includes(b.status),
    ).length;
    const pendingProduction = operations.filter(
      (o) => o.opType === "production" && o.status !== "Completed",
    ).length;
    const pendingChallan = activeVouchers.filter(
      (v) => v.voucherType === "challan" && v.status === "posted",
    ).length;
    const pendingDelivery = operations.filter(
      (o) => o.opType === "dispatch" && o.status !== "Delivered",
    ).length;

    return {
      yarnStock,
      yarnUsed,
      greyStock,
      greyUsed,
      totalTakaStock,
      totalTakaStockMeters,
      totalTakaStockWeight,
      takaStockByQuality,
      totalBeamStock,
      stockValue: round2(stockValue),
      lowStock,
      outOfStock,
      pendingProduction,
      pendingChallan,
      pendingDelivery,
    };
  }, [activeVouchers, beams, itemStockMap, itemWiseStock, masters, operations, takas]);

  // Production Metrics (strictly scoped to selected period)
  const production = useMemo(() => {
    const prodOps = rangeOps.filter((o) => o.opType === "production");
    const periodProd = round2(
      prodOps.reduce((s, o) => s + Number(o.details?.["meterProduced"] ?? 0), 0),
    );
    const totalMeterProduced = round2(
      periodProd + rangeTakas.reduce((s, t) => s + Number(t.meter || 0), 0),
    );
    const totalTakaProduced = rangeTakas.length;
    const activeMachines = new Set(
      prodOps.map((o) => String(o.details?.["machineNumber"] || "")).filter(Boolean),
    ).size;
    const activeBeams = beams.filter((b) => b.status === "Running").length;
    const totalWaste = prodOps.reduce((s, o) => s + Number(o.details?.["wastageKg"] ?? 0), 0);
    const totalWeight = prodOps.reduce((s, o) => s + Number(o.details?.["weightKg"] ?? 0), 0);
    const wastagePct = totalWeight > 0 ? round2((totalWaste / totalWeight) * 100) : 0;

    return {
      periodProd,
      totalMeterProduced,
      totalTakaProduced,
      activeMachines,
      activeBeams,
      wastagePct,
    };
  }, [beams, rangeOps, rangeTakas]);

  // Chart Series
  const monthlySeries = useMemo(() => {
    const map = new Map<
      string,
      {
        period: string;
        sales: number;
        purchase: number;
        expense: number;
        cashIn: number;
        cashOut: number;
      }
    >();
    for (const v of rangeVouchers) {
      const key = v.voucherDate.slice(0, 7);
      const curr = map.get(key) ?? {
        period: key,
        sales: 0,
        purchase: 0,
        expense: 0,
        cashIn: 0,
        cashOut: 0,
      };
      if (v.voucherType === "sales") curr.sales = round2(curr.sales + v.grandTotal);
      if (v.voucherType === "purchase") curr.purchase = round2(curr.purchase + v.grandTotal);
      if (v.voucherType === "expense") curr.expense = round2(curr.expense + v.grandTotal);
      if (v.voucherType === "receipt") curr.cashIn = round2(curr.cashIn + v.grandTotal);
      if (v.voucherType === "payment") curr.cashOut = round2(curr.cashOut + v.grandTotal);
      map.set(key, curr);
    }
    return [...map.values()].sort((a, b) => a.period.localeCompare(b.period));
  }, [rangeVouchers]);

  const prodTrendSeries = useMemo(() => {
    const map = new Map<
      string,
      { date: string; meters: number; stockIn: number; stockOut: number }
    >();
    for (const o of rangeOps.filter((op) => op.opType === "production")) {
      const curr = map.get(o.opDate) ?? { date: o.opDate, meters: 0, stockIn: 0, stockOut: 0 };
      curr.meters = round2(curr.meters + Number(o.details?.["meterProduced"] ?? 0));
      map.set(o.opDate, curr);
    }
    for (const sl of rangeStockLedger) {
      const curr = map.get(sl.entryDate) ?? {
        date: sl.entryDate,
        meters: 0,
        stockIn: 0,
        stockOut: 0,
      };
      curr.stockIn = round2(curr.stockIn + sl.stockIn);
      curr.stockOut = round2(curr.stockOut + sl.stockOut);
      map.set(sl.entryDate, curr);
    }
    return [...map.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-14);
  }, [rangeOps, rangeStockLedger]);

  const topCustomers = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of rangeVouchers.filter((x) => x.voucherType === "sales")) {
      const name = v.partyName || "Cash Sale";
      map.set(name, round2((map.get(name) ?? 0) + v.grandTotal));
    }
    return [...map.entries()]
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10);
  }, [rangeVouchers]);

  const topSuppliers = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of rangeVouchers.filter((x) => x.voucherType === "purchase")) {
      const name = v.partyName || "General Supplier";
      map.set(name, round2((map.get(name) ?? 0) + v.grandTotal));
    }
    return [...map.entries()]
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10);
  }, [rangeVouchers]);

  const itemSalesPie = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of rangeVouchers.filter((x) => x.voucherType === "sales")) {
      const items =
        (v.details?.["items"] as Array<{ itemName?: string; netAmount?: number }>) ?? [];
      for (const it of items) {
        const key = it.itemName || "Fabric";
        map.set(key, round2((map.get(key) ?? 0) + Number(it.netAmount ?? 0)));
      }
    }
    return [...map.entries()]
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [rangeVouchers]);

  const recentRows = useMemo(() => {
    const sortDesc = <T extends { voucherDate?: string; opDate?: string; entryDate?: string }>(
      arr: T[],
    ) =>
      [...arr]
        .sort((a, b) =>
          (b.voucherDate || b.opDate || b.entryDate || "").localeCompare(
            a.voucherDate || a.opDate || a.entryDate || "",
          ),
        )
        .slice(0, 10);

    if (activityTab === "purchases")
      return sortDesc(rangeVouchers.filter((v) => v.voucherType === "purchase")).map((v) => ({
        date: v.voucherDate,
        ref: v.voucherNumber,
        party: v.partyName || "-",
        amount: formatINR(v.grandTotal),
        status: v.status,
      }));
    if (activityTab === "sales")
      return sortDesc(rangeVouchers.filter((v) => v.voucherType === "sales")).map((v) => ({
        date: v.voucherDate,
        ref: v.voucherNumber,
        party: v.partyName || "-",
        amount: formatINR(v.grandTotal),
        status: v.status,
      }));
    if (activityTab === "challans")
      return sortDesc(rangeVouchers.filter((v) => v.voucherType === "challan")).map((v) => ({
        date: v.voucherDate,
        ref: v.voucherNumber,
        party: v.partyName || "-",
        amount: v.details?.["totalMeters"]
          ? `${String(v.details?.["quality"] || "Challan")} · ${formatNumber(Number(v.details["totalMeters"]))} mtr`
          : String(v.details?.["quality"] || "Delivery Challan"),
        status: v.status,
      }));
    if (activityTab === "receipts")
      return sortDesc(rangeVouchers.filter((v) => v.voucherType === "receipt")).map((v) => ({
        date: v.voucherDate,
        ref: v.voucherNumber,
        party: v.partyName || "-",
        amount: formatINR(v.grandTotal),
        status: v.status,
      }));
    if (activityTab === "payments")
      return sortDesc(rangeVouchers.filter((v) => v.voucherType === "payment")).map((v) => ({
        date: v.voucherDate,
        ref: v.voucherNumber,
        party: v.partyName || "-",
        amount: formatINR(v.grandTotal),
        status: v.status,
      }));
    if (activityTab === "production")
      return sortDesc(rangeOps.filter((o) => o.opType === "production")).map((o) => ({
        date: o.opDate,
        ref: o.refNumber,
        party: String(o.details?.["machineNumber"] || "-"),
        amount: `${formatNumber(Number(o.details?.["meterProduced"] ?? 0))} mtr`,
        status: o.status,
      }));
    return sortDesc(rangeStockLedger).map((sl) => ({
      date: sl.entryDate,
      ref: sl.voucherNumber,
      party: sl.itemName,
      amount: sl.stockIn > 0 ? `+${sl.stockIn}` : `-${sl.stockOut}`,
      status: sl.voucherType,
    }));
  }, [activityTab, rangeOps, rangeStockLedger, rangeVouchers]);

  return (
    <div className="flex flex-col gap-[10px]">
      {/* Date Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-[6px] rounded-lg border border-blue-200/80 dark:border-blue-800/50 bg-gradient-to-r from-blue-50 via-indigo-50/60 to-violet-50/60 dark:from-blue-950/40 dark:via-indigo-950/30 dark:to-violet-950/30 p-[6px]">
        <div className="grid grid-cols-4 sm:flex sm:flex-wrap items-center gap-1 w-full sm:w-auto">
          {(
            [
              ["today", "Today"],
              ["yesterday", "Yday"],
              ["this_week", "Week"],
              ["this_month", "Month"],
              ["prev_month", "Prev"],
              ["fy", "FY"],
              ["custom", "Cust"],
            ] as [DatePreset, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setPreset(key)}
              className={`rounded px-1 h-6 text-[10px] font-medium transition-colors whitespace-nowrap text-center truncate ${
                preset === key
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted/60 text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {preset === "custom" && (
          <div className="flex items-center gap-1">
            <Input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="h-6 w-28 text-[10px]"
            />
            <span className="text-[10px] text-muted-foreground">-</span>
            <Input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="h-6 w-28 text-[10px]"
            />
          </div>
        )}

        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="outline"
            className="h-6 text-[10px] px-1"
            onClick={() => onNavigate("purchase")}
          >
            + Pur
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-6 text-[10px] px-1"
            onClick={() => onNavigate("challan")}
          >
            + Chln
          </Button>
        </div>
      </div>

      {/* Section A: Financial Cards */}
      <section className="flex flex-col gap-[6px]">
        <div className="flex items-center justify-between px-[4px]">
          <h2 className="text-xs sm:text-sm font-bold text-foreground">
            Finance · {activeCompany.shortName || activeCompany.companyName} ·{" "}
            {PRESET_LABELS[preset]}
          </h2>
          <span className="text-[10px] sm:text-xs text-muted-foreground font-mono tabular-nums">
            {range.from} / {range.to}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-[8px]">
          {[
            ["Pur", formatINR(financials.periodPurchase)],
            ["Sale", formatINR(financials.periodSales)],
            ["Recv", formatINR(financials.totalReceivable)],
            ["Payable", formatINR(financials.totalPayable)],
            ["Cash", formatINR(financials.cashBalance)],
            ["Bank", formatINR(financials.bankBalance)],
          ].map(([label, val], idx) => (
            <div
              key={label}
              className={`rounded-xl border bg-gradient-to-br ${FINANCE_CARD_COLORS[idx % FINANCE_CARD_COLORS.length]} text-white px-[12px] py-[12px] min-h-[78px] sm:min-h-[88px] flex flex-col justify-between shadow-sm min-w-0`}
            >
              <div className="text-[11px] sm:text-xs font-semibold text-white/85 uppercase tracking-wide truncate">
                {label}
              </div>
              <div className="text-base sm:text-lg leading-tight font-bold font-mono tabular-nums text-white truncate">
                {val}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Section B: Stock & Inventory Cards */}
      <section className="flex flex-col gap-[6px]">
        <div className="flex items-center justify-between px-[4px]">
          <h2 className="text-xs sm:text-sm font-bold text-foreground">Stock &amp; Inventory</h2>
          {companies.length > 1 && (
            <span className="text-[10px] font-medium text-muted-foreground">
              Shared across all {companies.length} companies
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-[8px]">
          {[
            ["Yarn Stk", `${formatNumber(inventory.yarnStock)} kg`],
            ["Yarn Use", `${formatNumber(inventory.yarnUsed)} kg`],
            ["Grey Stk", `${formatNumber(inventory.greyStock)} mtr`],
            ["Grey Use", `${formatNumber(inventory.greyUsed)} mtr`],
            ["Taka mtr", `${formatNumber(inventory.totalTakaStockMeters)} mtr`],
            ["Taka Cnt", `${inventory.totalTakaStock}`],
            ["Beam", `${inventory.totalBeamStock}`],
            ["Value", formatINR(inventory.stockValue)],
            ["Low Stk", `${inventory.lowStock}`],
            ["Out Stk", `${inventory.outOfStock}`],
            ["Pend Prd", `${inventory.pendingProduction}`],
            ["Pend Chl", `${inventory.pendingChallan}`],
          ].map(([label, val], idx) => (
            <div
              key={label}
              className={`rounded-xl border bg-gradient-to-br ${STOCK_CARD_COLORS[idx % STOCK_CARD_COLORS.length]} text-white px-[12px] py-[12px] min-h-[76px] sm:min-h-[86px] flex flex-col justify-between shadow-sm min-w-0`}
            >
              <div className="text-[11px] sm:text-xs font-semibold text-white/85 uppercase tracking-wide truncate">
                {label}
              </div>
              <div className="text-base sm:text-lg leading-tight font-bold font-mono tabular-nums text-white truncate">
                {val}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Section C: Production Cards */}
      <section className="flex flex-col gap-[6px]">
        <div className="flex items-center justify-between px-[4px]">
          <h2 className="text-xs sm:text-sm font-bold text-foreground">
            Production · {PRESET_LABELS[preset]}
          </h2>
          {companies.length > 1 && (
            <span className="text-[10px] font-medium text-muted-foreground">
              Shared across all {companies.length} companies
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-[8px]">
          {[
            ["Prod", `${formatNumber(production.periodProd)} mtr`],
            ["Tot mtr", `${formatNumber(production.totalMeterProduced)} mtr`],
            ["Takas", `${production.totalTakaProduced}`],
            ["Looms", `${production.activeMachines}`],
            ["Run Bm", `${production.activeBeams}`],
            ["Waste %", `${formatNumber(production.wastagePct, 2)}%`],
          ].map(([label, val], idx) => (
            <div
              key={label}
              className={`rounded-xl border bg-gradient-to-br ${PRODUCTION_CARD_COLORS[idx % PRODUCTION_CARD_COLORS.length]} text-white px-[12px] py-[12px] min-h-[76px] sm:min-h-[86px] flex flex-col justify-between shadow-sm min-w-0`}
            >
              <div className="text-[11px] sm:text-xs font-semibold text-white/85 uppercase tracking-wide truncate">
                {label}
              </div>
              <div className="text-base sm:text-lg leading-tight font-bold font-mono tabular-nums text-white truncate">
                {val}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Section B2: Item-wise Yarn & Grey Fabric Stock + Used Quantity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-[8px]">
        <section className="rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-gradient-to-br from-indigo-50/90 to-blue-50/60 dark:from-indigo-950/35 dark:to-blue-950/20 p-[10px] flex flex-col gap-[6px] shadow-sm">
          <div className="flex items-center justify-between border-b border-indigo-200/80 dark:border-indigo-800/50 pb-[4px]">
            <h2 className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
              Yarn Stock &amp; Use
            </h2>
            <Button
              size="sm"
              variant="outline"
              className="h-5 text-[10px] px-1"
              onClick={() => onNavigate("stock")}
            >
              Ledger
            </Button>
          </div>
          <div className="overflow-x-auto max-h-44 overflow-y-auto">
            <table className="w-full text-[10px]">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-0.5 pr-1 font-medium">Item</th>
                  <th className="py-0.5 px-1 text-right font-medium">In</th>
                  <th className="py-0.5 px-1 text-right font-medium">Used</th>
                  <th className="py-0.5 pl-1 text-right font-medium">Bal</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {itemWiseStock.yarnItems.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-2 text-center text-muted-foreground">
                      No yarn stock yet.
                    </td>
                  </tr>
                ) : (
                  itemWiseStock.yarnItems.map((row) => (
                    <tr key={row.key} className="hover:bg-muted/30">
                      <td className="py-0.5 pr-1">
                        <div className="font-medium text-foreground leading-tight truncate max-w-[140px]">
                          {row.itemName}
                        </div>
                        <div className="text-[9px] text-muted-foreground leading-tight truncate max-w-[140px]">
                          {[row.itemCode, row.category].filter(Boolean).join(" · ")}
                        </div>
                      </td>
                      <td className="py-0.5 px-1 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatNumber(round2(row.opening + row.received))}{" "}
                        {formatUnitLabel(row.unit)}
                      </td>
                      <td className="py-0.5 px-1 text-right font-mono tabular-nums text-amber-600 whitespace-nowrap">
                        <div>
                          {formatNumber(row.used)} {formatUnitLabel(row.unit)}
                        </div>
                        {row.usedRefs.length > 0 && (
                          <div className="text-[9px] text-muted-foreground truncate max-w-[100px] ml-auto">
                            {row.usedRefs.slice(-2).join(", ")}
                          </div>
                        )}
                      </td>
                      <td
                        className={`py-0.5 pl-1 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                          row.available <= 0 ? "text-destructive" : "text-emerald-600"
                        }`}
                      >
                        {formatNumber(row.available)} {formatUnitLabel(row.unit)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-xl border border-teal-200 dark:border-teal-800/60 bg-gradient-to-br from-teal-50/90 to-emerald-50/60 dark:from-teal-950/35 dark:to-emerald-950/20 p-[10px] flex flex-col gap-[6px] shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-1 border-b border-teal-200/80 dark:border-teal-800/50 pb-[4px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <h2 className="text-xs font-bold text-teal-900 dark:text-teal-200">
                Grey Stock &amp; Use
              </h2>
              <span className="rounded bg-teal-600/15 px-1.5 py-0.5 text-[10px] font-bold text-teal-800 dark:text-teal-200 tabular-nums">
                Scan: {formatNumber(greyStockWithScanTakas.totalScanMeters)} mtr (
                {greyStockWithScanTakas.totalScanCount} tk)
              </span>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="h-5 text-[10px] px-1"
              onClick={() => onNavigate("taka")}
            >
              Taka
            </Button>
          </div>
          <div className="overflow-x-auto max-h-48 overflow-y-auto">
            <table className="w-full text-[10px]">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-0.5 pr-1 font-bold">Grey / Item</th>
                  <th className="py-0.5 px-1 text-right font-bold">Scan Taka</th>
                  <th className="py-0.5 px-1 text-right font-bold">In</th>
                  <th className="py-0.5 px-1 text-right font-bold">Used</th>
                  <th className="py-0.5 pl-1 text-right font-bold">Bal</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {greyStockWithScanTakas.rows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-2 text-center text-muted-foreground">
                      No grey stock or scanned takas yet.
                    </td>
                  </tr>
                ) : (
                  greyStockWithScanTakas.rows.map((row) => (
                    <tr key={row.key} className="hover:bg-muted/30">
                      <td className="py-0.5 pr-1">
                        <div className="font-bold text-foreground leading-tight truncate max-w-[140px]">
                          {row.itemName}
                        </div>
                        <div className="text-[9px] text-muted-foreground leading-tight truncate max-w-[140px]">
                          {[row.itemCode, row.category].filter(Boolean).join(" · ")}
                        </div>
                      </td>
                      <td className="py-0.5 px-1 text-right tabular-nums text-cyan-700 dark:text-cyan-300 whitespace-nowrap">
                        <div className="font-bold">{formatNumber(row.scanMeters)} mtr</div>
                        {row.scanCount > 0 && (
                          <div className="text-[9px] text-muted-foreground">{row.scanCount} tk</div>
                        )}
                      </td>
                      <td className="py-0.5 px-1 text-right tabular-nums whitespace-nowrap">
                        {formatNumber(round2(row.opening + row.received))}{" "}
                        {formatUnitLabel(row.unit)}
                      </td>
                      <td className="py-0.5 px-1 text-right tabular-nums text-amber-600 whitespace-nowrap">
                        <div>
                          {formatNumber(row.used)} {formatUnitLabel(row.unit)}
                        </div>
                        {row.usedRefs.length > 0 && (
                          <div className="text-[9px] text-muted-foreground truncate max-w-[100px] ml-auto">
                            {row.usedRefs.slice(-2).join(", ")}
                          </div>
                        )}
                      </td>
                      <td
                        className={`py-0.5 pl-1 text-right tabular-nums font-bold whitespace-nowrap ${
                          row.available <= 0 ? "text-destructive" : "text-emerald-600"
                        }`}
                      >
                        {formatNumber(row.available)} {formatUnitLabel(row.unit)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {greyStockWithScanTakas.rows.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 font-bold bg-teal-100/60 dark:bg-teal-900/30">
                    <td className="py-1 pr-1">Total</td>
                    <td className="py-1 px-1 text-right tabular-nums text-cyan-800 dark:text-cyan-200 whitespace-nowrap">
                      {formatNumber(greyStockWithScanTakas.totalScanMeters)} mtr (
                      {greyStockWithScanTakas.totalScanCount})
                    </td>
                    <td className="py-1 px-1 text-right tabular-nums whitespace-nowrap">
                      {formatNumber(greyStockWithScanTakas.totalIn)} mtr
                    </td>
                    <td className="py-1 px-1 text-right tabular-nums text-amber-700 dark:text-amber-300 whitespace-nowrap">
                      {formatNumber(greyStockWithScanTakas.totalUsed)} mtr
                    </td>
                    <td className="py-1 pl-1 text-right tabular-nums whitespace-nowrap">
                      {formatNumber(greyStockWithScanTakas.totalBal)} mtr
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>

        <section className="lg:col-span-2 rounded-xl border border-cyan-200 dark:border-cyan-800/60 bg-gradient-to-br from-cyan-50/90 to-sky-50/60 dark:from-cyan-950/35 dark:to-sky-950/20 p-[10px] flex flex-col gap-[6px] shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cyan-200/80 dark:border-cyan-800/50 pb-[4px]">
            <h2 className="text-xs font-bold text-cyan-900 dark:text-cyan-200">
              Taka Production Stock · {inventory.totalTakaStock} Taka ·{" "}
              {formatNumber(inventory.totalTakaStockMeters)} mtr
            </h2>
            <Button
              size="sm"
              variant="outline"
              className="h-5 text-[10px] px-1"
              onClick={() => onNavigate("stock")}
            >
              Stock Table
            </Button>
          </div>
          <div className="overflow-x-auto max-h-48 overflow-y-auto">
            <table className="w-full text-[10px]">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-0.5 pr-1 font-medium">Quality</th>
                  <th className="py-0.5 px-1 text-right font-medium">Taka Count</th>
                  <th className="py-0.5 px-1 text-right font-medium">Total mtr</th>
                  <th className="py-0.5 pl-1 text-right font-medium">Net Wt (kg)</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {inventory.takaStockByQuality.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-2 text-center text-muted-foreground">
                      No in-stock takas yet.
                    </td>
                  </tr>
                ) : (
                  inventory.takaStockByQuality.map((row) => (
                    <tr key={row.quality} className="hover:bg-muted/30">
                      <td className="py-0.5 pr-1 font-medium text-foreground truncate max-w-[200px]">
                        {row.quality}
                      </td>
                      <td className="py-0.5 px-1 text-right font-mono tabular-nums font-semibold">
                        {row.count}
                      </td>
                      <td className="py-0.5 px-1 text-right font-mono tabular-nums font-semibold text-cyan-700 dark:text-cyan-300 whitespace-nowrap">
                        {formatNumber(row.meters)} mtr
                      </td>
                      <td className="py-0.5 pl-1 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatNumber(row.weight)} kg
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {inventory.takaStockByQuality.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 font-bold bg-cyan-100/50 dark:bg-cyan-900/30">
                    <td className="py-1 pr-1">Total</td>
                    <td className="py-1 px-1 text-right font-mono tabular-nums">
                      {inventory.totalTakaStock}
                    </td>
                    <td className="py-1 px-1 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatNumber(inventory.totalTakaStockMeters)} mtr
                    </td>
                    <td className="py-1 pl-1 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatNumber(inventory.totalTakaStockWeight)} kg
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>
      </div>

      {/* Section D: Analytics Graphs */}
      <section className="rounded-xl border border-violet-200 dark:border-violet-800/60 bg-gradient-to-br from-violet-50/80 to-fuchsia-50/50 dark:from-violet-950/30 dark:to-fuchsia-950/20 p-[10px] flex flex-col gap-[6px] shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-[6px] border-b border-violet-200/80 dark:border-violet-800/50 pb-[6px]">
          <h2 className="text-xs font-bold text-violet-900 dark:text-violet-200">Analytics</h2>
          <div className="grid grid-cols-4 sm:flex gap-1 w-full sm:w-auto">
            {(
              [
                ["trade", "Trade"],
                ["cash_pl", "Cash/P&L"],
                ["prod_stock", "Prod/Stk"],
                ["top_parties", "Top"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setChartTab(k)}
                className={`rounded px-1 h-6 text-[10px] font-medium transition-colors whitespace-nowrap truncate ${
                  chartTab === k
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted/60 text-muted-foreground hover:bg-accent"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {chartTab === "trade" && (
          <div className="h-44 w-full">
            {!mounted || monthlySeries.length === 0 ? (
              <div className="flex h-full items-center justify-center text-[11px] text-muted-foreground">
                No Purchase or Sales vouchers yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} width={48} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 10 }} />
                  <Bar dataKey="sales" name="Sales" fill="#2563EB" radius={[2, 2, 0, 0]} />
                  <Bar dataKey="purchase" name="Purchase" fill="#16A34A" radius={[2, 2, 0, 0]} />
                  <Bar dataKey="expense" name="Expenses" fill="#D97706" radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        )}

        {chartTab === "cash_pl" && (
          <div className="h-44 w-full">
            {!mounted || monthlySeries.length === 0 ? (
              <div className="flex h-full items-center justify-center text-[11px] text-muted-foreground">
                No Receipts or Payments yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} width={48} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 10 }} />
                  <Line
                    type="monotone"
                    dataKey="cashIn"
                    name="In"
                    stroke="#16A34A"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey="cashOut"
                    name="Out"
                    stroke="#DC2626"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey="sales"
                    name="Sale"
                    stroke="#2563EB"
                    strokeWidth={2}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        )}

        {chartTab === "prod_stock" && (
          <div className="h-44 w-full">
            {!mounted || prodTrendSeries.length === 0 ? (
              <div className="flex h-full items-center justify-center text-[11px] text-muted-foreground">
                No Production or Stock data yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={prodTrendSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="date" tick={{ fontSize: 9 }} />
                  <YAxis tick={{ fontSize: 10 }} width={42} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 10 }} />
                  <Bar dataKey="meters" name="Prod (mtr)" fill="#2563EB" />
                  <Bar dataKey="stockIn" name="In" fill="#16A34A" />
                  <Bar dataKey="stockOut" name="Out" fill="#D97706" />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        )}

        {chartTab === "top_parties" && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-[8px]">
            <div className="border border-blue-200 dark:border-blue-800/60 bg-blue-50/80 dark:bg-blue-950/30 rounded-lg p-[8px]">
              <h3 className="text-[11px] font-bold text-blue-800 dark:text-blue-200 border-b border-blue-200/70 pb-[4px]">
                Customers
              </h3>
              <div className="divide-y max-h-40 overflow-y-auto">
                {topCustomers.length === 0 ? (
                  <p className="text-[10px] text-muted-foreground py-1">No sales yet.</p>
                ) : (
                  topCustomers.map((c) => (
                    <div key={c.name} className="flex justify-between text-[10px] py-0.5 gap-1">
                      <span className="truncate">{c.name}</span>
                      <span className="font-mono tabular-nums font-medium shrink-0">
                        {formatINR(c.value)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div className="border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/80 dark:bg-emerald-950/30 rounded-lg p-[8px]">
              <h3 className="text-[11px] font-bold text-emerald-800 dark:text-emerald-200 border-b border-emerald-200/70 pb-[4px]">
                Suppliers
              </h3>
              <div className="divide-y max-h-40 overflow-y-auto">
                {topSuppliers.length === 0 ? (
                  <p className="text-[10px] text-muted-foreground py-1">No purchases yet.</p>
                ) : (
                  topSuppliers.map((s) => (
                    <div key={s.name} className="flex justify-between text-[10px] py-0.5 gap-1">
                      <span className="truncate">{s.name}</span>
                      <span className="font-mono tabular-nums font-medium shrink-0">
                        {formatINR(s.value)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div className="border border-pink-200 dark:border-pink-800/60 bg-pink-50/80 dark:bg-pink-950/30 rounded-lg p-[8px] h-44">
              <h3 className="text-[11px] font-bold text-pink-800 dark:text-pink-200">Sales Mix</h3>
              {!mounted || itemSalesPie.length === 0 ? (
                <p className="text-[10px] text-muted-foreground py-1">No item sales yet.</p>
              ) : (
                <ResponsiveContainer width="100%" height="90%">
                  <PieChart>
                    <Pie data={itemSalesPie} dataKey="value" nameKey="name" outerRadius={50} label>
                      {itemSalesPie.map((_, i) => (
                        <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Section E: Recent Activity */}
      <section className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-gradient-to-br from-amber-50/80 to-orange-50/50 dark:from-amber-950/30 dark:to-orange-950/20 p-[10px] flex flex-col gap-[6px] shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-[6px] border-b border-amber-200/80 dark:border-amber-800/50 pb-[6px]">
          <h2 className="text-xs font-bold text-amber-900 dark:text-amber-200">Activity</h2>
          <div className="grid grid-cols-4 sm:flex gap-1 w-full sm:w-auto">
            {(
              [
                ["sales", "Sales"],
                ["purchases", "Pur"],
                ["challans", "Chln"],
                ["receipts", "Rcpt"],
                ["payments", "Pay"],
                ["production", "Prod"],
                ["stock", "Stock"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setActivityTab(k)}
                className={`rounded px-1 h-6 text-[10px] font-medium transition-colors whitespace-nowrap truncate ${
                  activityTab === k
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted/60 text-muted-foreground hover:bg-accent"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto max-h-56 overflow-y-auto">
          <table className="w-full text-[10px]">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="py-0.5 pr-1 font-medium">Date</th>
                <th className="py-0.5 pr-1 font-medium">Ref</th>
                <th className="py-0.5 pr-1 font-medium">Party / Item</th>
                <th className="py-0.5 pr-1 text-right font-medium">Amt / Qty</th>
                <th className="py-0.5 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {recentRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-2 text-center text-muted-foreground">
                    No activity yet.
                  </td>
                </tr>
              ) : (
                recentRows.map((row, idx) => (
                  <tr key={idx} className="border-b last:border-0 hover:bg-muted/40">
                    <td className="py-0.5 pr-1 font-mono tabular-nums whitespace-nowrap">
                      {row.date}
                    </td>
                    <td className="py-0.5 pr-1 font-mono font-medium whitespace-nowrap">
                      {row.ref}
                    </td>
                    <td className="py-0.5 pr-1 truncate max-w-[140px]">{row.party}</td>
                    <td className="py-0.5 pr-1 text-right font-mono tabular-nums whitespace-nowrap">
                      {row.amount}
                    </td>
                    <td className="py-0.5 text-right capitalize whitespace-nowrap">{row.status}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
