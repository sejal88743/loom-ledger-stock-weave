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
import { buildItemWiseYarnAndGreySummary, formatINR, formatNumber, round2 } from "@/lib/erp-math";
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

export const DashboardModule: React.FC<{ onNavigate: (id: MenuModuleId) => void }> = ({
  onNavigate,
}) => {
  const { masters, vouchers, beams, takas, stockLedger, ledgerEntries, operations, itemStockMap } =
    useERP();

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

  const monthPrefix = today ? today.slice(0, 7) : "";

  const activeVouchers = useMemo(
    () => vouchers.filter((v) => v.status !== "cancelled" && v.status !== "draft"),
    [vouchers],
  );

  const rangeVouchers = useMemo(
    () => activeVouchers.filter((v) => v.voucherDate >= range.from && v.voucherDate <= range.to),
    [activeVouchers, range],
  );

  // Financial Metrics
  const financials = useMemo(() => {
    const sumType = (list: typeof activeVouchers, type: string) =>
      round2(list.filter((v) => v.voucherType === type).reduce((s, v) => s + v.grandTotal, 0));

    const todayPurchase = sumType(
      activeVouchers.filter((v) => v.voucherDate === today),
      "purchase",
    );
    const todaySales = sumType(
      activeVouchers.filter((v) => v.voucherDate === today),
      "sales",
    );
    const monthlyPurchase = sumType(
      activeVouchers.filter((v) => v.voucherDate.startsWith(monthPrefix)),
      "purchase",
    );
    const monthlySales = sumType(
      activeVouchers.filter((v) => v.voucherDate.startsWith(monthPrefix)),
      "sales",
    );
    const totalSalesReturn = sumType(rangeVouchers, "sales_return");
    const totalPurchaseReturn = sumType(rangeVouchers, "purchase_return");

    const totalReceivable = round2(
      activeVouchers
        .filter((v) => v.voucherType === "sales")
        .reduce((s, v) => s + v.balanceAmount, 0),
    );
    const totalPayable = round2(
      activeVouchers
        .filter((v) => v.voucherType === "purchase")
        .reduce((s, v) => s + v.balanceAmount, 0),
    );

    const cashBalance = round2(
      ledgerEntries
        .filter((l) => l.accountGroup === "Cash")
        .reduce((s, l) => s + l.debit - l.credit, 0),
    );
    const bankBalance = round2(
      ledgerEntries
        .filter((l) => l.accountGroup === "Bank")
        .reduce((s, l) => s + l.debit - l.credit, 0),
    );

    const totalExpenses = round2(
      rangeVouchers
        .filter((v) => v.voucherType === "expense")
        .reduce((s, v) => s + v.grandTotal, 0),
    );
    const periodSales = sumType(rangeVouchers, "sales") - totalSalesReturn;
    const periodPurchase = sumType(rangeVouchers, "purchase") - totalPurchaseReturn;
    const netProfit = round2(periodSales - periodPurchase - totalExpenses);

    const gstPayable = round2(
      rangeVouchers
        .filter((v) => v.voucherType === "sales")
        .reduce(
          (s, v) =>
            s +
            Number(v.details?.["cgstTotal"] ?? 0) +
            Number(v.details?.["sgstTotal"] ?? 0) +
            Number(v.details?.["igstTotal"] ?? 0),
          0,
        ),
    );
    const gstReceivable = round2(
      rangeVouchers
        .filter((v) => v.voucherType === "purchase")
        .reduce(
          (s, v) =>
            s +
            Number(v.details?.["cgstTotal"] ?? 0) +
            Number(v.details?.["sgstTotal"] ?? 0) +
            Number(v.details?.["igstTotal"] ?? 0),
          0,
        ),
    );

    return {
      todayPurchase,
      todaySales,
      monthlyPurchase,
      monthlySales,
      totalSalesReturn,
      totalPurchaseReturn,
      totalReceivable,
      totalPayable,
      cashBalance,
      bankBalance,
      totalExpenses,
      netProfit,
      gstPayable,
      gstReceivable,
    };
  }, [activeVouchers, ledgerEntries, monthPrefix, rangeVouchers, today]);

  // Item-wise Yarn & Grey Stock + Usage (Finished Fabric removed per workflow)
  const itemWiseStock = useMemo(
    () => buildItemWiseYarnAndGreySummary(masters, stockLedger, itemStockMap),
    [itemStockMap, masters, stockLedger],
  );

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

    const totalTakaStock = takas.filter((t) =>
      ["In Stock", "Approved", "Produced", "Quality Checking"].includes(t.status),
    ).length;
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
      totalBeamStock,
      stockValue: round2(stockValue),
      lowStock,
      outOfStock,
      pendingProduction,
      pendingChallan,
      pendingDelivery,
    };
  }, [activeVouchers, beams, itemStockMap, itemWiseStock, masters, operations, takas]);

  // Production Metrics
  const production = useMemo(() => {
    const prodOps = operations.filter((o) => o.opType === "production");
    const todayProd = round2(
      prodOps
        .filter((o) => o.opDate === today)
        .reduce((s, o) => s + Number(o.details?.["meterProduced"] ?? 0), 0),
    );
    const monthlyProd = round2(
      prodOps
        .filter((o) => o.opDate.startsWith(monthPrefix))
        .reduce((s, o) => s + Number(o.details?.["meterProduced"] ?? 0), 0),
    );
    const totalMeterProduced = round2(
      prodOps.reduce((s, o) => s + Number(o.details?.["meterProduced"] ?? 0), 0) +
        takas.reduce((s, t) => s + Number(t.meter || 0), 0),
    );
    const totalTakaProduced = takas.length;
    const activeMachines = new Set(
      prodOps.map((o) => String(o.details?.["machineNumber"] || "")).filter(Boolean),
    ).size;
    const activeBeams = beams.filter((b) => b.status === "Running").length;
    const jobWorkPending = operations.filter(
      (o) => o.opType === "job_work" && o.status !== "Completed",
    ).length;

    const effList = prodOps
      .map((o) => Number(o.details?.["efficiencyPct"] ?? 0))
      .filter((n) => n > 0);
    const efficiency = effList.length
      ? round2(effList.reduce((a, b) => a + b, 0) / effList.length)
      : 0;
    const totalWaste = prodOps.reduce((s, o) => s + Number(o.details?.["wastageKg"] ?? 0), 0);
    const totalWeight = prodOps.reduce((s, o) => s + Number(o.details?.["weightKg"] ?? 0), 0);
    const wastagePct = totalWeight > 0 ? round2((totalWaste / totalWeight) * 100) : 0;

    return {
      todayProd,
      monthlyProd,
      totalMeterProduced,
      totalTakaProduced,
      activeMachines,
      activeBeams,
      jobWorkPending,
      efficiency,
      wastagePct,
    };
  }, [beams, monthPrefix, operations, takas, today]);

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
    for (const o of operations.filter((op) => op.opType === "production")) {
      const curr = map.get(o.opDate) ?? { date: o.opDate, meters: 0, stockIn: 0, stockOut: 0 };
      curr.meters = round2(curr.meters + Number(o.details?.["meterProduced"] ?? 0));
      map.set(o.opDate, curr);
    }
    for (const sl of stockLedger) {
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
  }, [operations, stockLedger]);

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
        .slice(0, 6);

    if (activityTab === "purchases")
      return sortDesc(activeVouchers.filter((v) => v.voucherType === "purchase")).map((v) => ({
        date: v.voucherDate,
        ref: v.voucherNumber,
        party: v.partyName || "-",
        amount: formatINR(v.grandTotal),
        status: v.status,
      }));
    if (activityTab === "sales")
      return sortDesc(activeVouchers.filter((v) => v.voucherType === "sales")).map((v) => ({
        date: v.voucherDate,
        ref: v.voucherNumber,
        party: v.partyName || "-",
        amount: formatINR(v.grandTotal),
        status: v.status,
      }));
    if (activityTab === "challans")
      return sortDesc(activeVouchers.filter((v) => v.voucherType === "challan")).map((v) => ({
        date: v.voucherDate,
        ref: v.voucherNumber,
        party: v.partyName || "-",
        amount: v.details?.["totalMeters"]
          ? `${String(v.details?.["quality"] || "Challan")} · ${formatNumber(Number(v.details["totalMeters"]))} m`
          : String(v.details?.["quality"] || "Delivery Challan"),
        status: v.status,
      }));
    if (activityTab === "receipts")
      return sortDesc(activeVouchers.filter((v) => v.voucherType === "receipt")).map((v) => ({
        date: v.voucherDate,
        ref: v.voucherNumber,
        party: v.partyName || "-",
        amount: formatINR(v.grandTotal),
        status: v.status,
      }));
    if (activityTab === "payments")
      return sortDesc(activeVouchers.filter((v) => v.voucherType === "payment")).map((v) => ({
        date: v.voucherDate,
        ref: v.voucherNumber,
        party: v.partyName || "-",
        amount: formatINR(v.grandTotal),
        status: v.status,
      }));
    if (activityTab === "production")
      return sortDesc(operations.filter((o) => o.opType === "production")).map((o) => ({
        date: o.opDate,
        ref: o.refNumber,
        party: String(o.details?.["machineNumber"] || "-"),
        amount: `${formatNumber(Number(o.details?.["meterProduced"] ?? 0))} m`,
        status: o.status,
      }));
    return sortDesc(stockLedger).map((sl) => ({
      date: sl.entryDate,
      ref: sl.voucherNumber,
      party: sl.itemName,
      amount: sl.stockIn > 0 ? `+${sl.stockIn}` : `-${sl.stockOut}`,
      status: sl.voucherType,
    }));
  }, [activeVouchers, activityTab, operations, stockLedger]);

  return (
    <div className="space-y-6">
      {/* Date Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3">
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              ["today", "Today"],
              ["yesterday", "Yesterday"],
              ["this_week", "This Week"],
              ["this_month", "This Month"],
              ["prev_month", "Previous Month"],
              ["fy", "Financial Year"],
              ["custom", "Custom Range"],
            ] as [DatePreset, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setPreset(key)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                preset === key
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {preset === "custom" && (
          <div className="flex items-center gap-2">
            <Input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="h-8 w-36 text-xs"
            />
            <span className="text-xs text-muted-foreground">to</span>
            <Input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="h-8 w-36 text-xs"
            />
          </div>
        )}

        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => onNavigate("purchase")}>
            + Purchase
          </Button>
          <Button size="sm" variant="outline" onClick={() => onNavigate("challan")}>
            + Challan
          </Button>
        </div>
      </div>

      {/* Section A: Financial Cards */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-foreground">Financial Overview</h2>
          <span className="text-xs text-muted-foreground font-mono tabular-nums">
            {range.from} / {range.to}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-7 gap-3">
          {[
            ["Today's Purchase", formatINR(financials.todayPurchase)],
            ["Today's Sales", formatINR(financials.todaySales)],
            ["Monthly Purchase", formatINR(financials.monthlyPurchase)],
            ["Monthly Sales", formatINR(financials.monthlySales)],
            ["Sales Return", formatINR(financials.totalSalesReturn)],
            ["Purchase Return", formatINR(financials.totalPurchaseReturn)],
            ["Total Receivable", formatINR(financials.totalReceivable)],
            ["Total Payable", formatINR(financials.totalPayable)],
            ["Cash Balance", formatINR(financials.cashBalance)],
            ["Bank Balance", formatINR(financials.bankBalance)],
            ["Total Expenses", formatINR(financials.totalExpenses)],
            ["Net Profit", formatINR(financials.netProfit)],
            ["GST Payable", formatINR(financials.gstPayable)],
            ["GST Receivable", formatINR(financials.gstReceivable)],
          ].map(([label, val]) => (
            <div key={label} className="rounded-lg border bg-card p-3">
              <div className="text-[11px] font-medium text-muted-foreground truncate">{label}</div>
              <div className="mt-1 text-sm font-semibold font-mono tabular-nums text-foreground">
                {val}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Section B & C: Inventory & Production Cards */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="space-y-2.5">
          <h2 className="text-sm font-semibold text-foreground">Inventory &amp; Stock Status</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[
              ["Yarn Stock", `${formatNumber(inventory.yarnStock)} kg`],
              ["Yarn Used", `${formatNumber(inventory.yarnUsed)} kg`],
              ["Grey Fabric Stock", `${formatNumber(inventory.greyStock)} m`],
              ["Grey Used / Issued", `${formatNumber(inventory.greyUsed)} m`],
              ["Total Taka Stock", `${inventory.totalTakaStock} pcs`],
              ["Total Beam Stock", `${inventory.totalBeamStock} beams`],
              ["Stock Value", formatINR(inventory.stockValue)],
              ["Low Stock Items", `${inventory.lowStock}`],
              ["Out of Stock", `${inventory.outOfStock}`],
              ["Pending Production", `${inventory.pendingProduction}`],
              ["Pending Challan", `${inventory.pendingChallan}`],
            ].map(([label, val]) => (
              <div key={label} className="rounded-lg border bg-card p-3">
                <div className="text-[11px] font-medium text-muted-foreground truncate">
                  {label}
                </div>
                <div className="mt-1 text-sm font-semibold font-mono tabular-nums text-foreground">
                  {val}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-sm font-semibold text-foreground">
            Production &amp; Loom Performance
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[
              ["Today's Production", `${formatNumber(production.todayProd)} m`],
              ["Monthly Production", `${formatNumber(production.monthlyProd)} m`],
              ["Total Meter Produced", `${formatNumber(production.totalMeterProduced)} m`],
              ["Total Taka Produced", `${production.totalTakaProduced} takas`],
              ["Active Machines", `${production.activeMachines}`],
              ["Running Beams", `${production.activeBeams}`],
              ["Job Work Pending", `${production.jobWorkPending}`],
              ["Production Efficiency", `${formatNumber(production.efficiency, 1)}%`],
              ["Wastage Percentage", `${formatNumber(production.wastagePct, 2)}%`],
            ].map(([label, val]) => (
              <div key={label} className="rounded-lg border bg-card p-3">
                <div className="text-[11px] font-medium text-muted-foreground truncate">
                  {label}
                </div>
                <div className="mt-1 text-sm font-semibold font-mono tabular-nums text-foreground">
                  {val}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Section B2: Item-wise Yarn & Grey Fabric Stock + Used Quantity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-lg border bg-card p-4 space-y-3">
          <div className="flex items-center justify-between border-b pb-2">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Item-wise Yarn Stock &amp; Usage
              </h2>
              <p className="text-[11px] text-muted-foreground">
                Available yarn stock along with quantity used / issued
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={() => onNavigate("stock")}
            >
              Stock Ledger
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 pr-2 font-medium">Yarn Item</th>
                  <th className="py-2 px-2 text-right font-medium">Total In</th>
                  <th className="py-2 px-2 text-right font-medium">Used / Out</th>
                  <th className="py-2 pl-2 text-right font-medium">Balance Stock</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {itemWiseStock.yarnItems.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-muted-foreground">
                      No Yarn Stock items yet. Scan Yarn Carton challan in Purchase or add in
                      Masters.
                    </td>
                  </tr>
                ) : (
                  itemWiseStock.yarnItems.map((row) => (
                    <tr key={row.key} className="hover:bg-muted/30">
                      <td className="py-2 pr-2">
                        <div className="font-medium text-foreground">{row.itemName}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {[row.itemCode, row.category].filter(Boolean).join(" · ")}
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        {formatNumber(round2(row.opening + row.received))} {row.unit}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-amber-600">
                        <div>
                          {formatNumber(row.used)} {row.unit}
                        </div>
                        {row.usedRefs.length > 0 && (
                          <div className="text-[10px] text-muted-foreground truncate max-w-[130px] ml-auto">
                            Used in: {row.usedRefs.slice(-2).join(", ")}
                          </div>
                        )}
                      </td>
                      <td
                        className={`py-2 pl-2 text-right font-mono tabular-nums font-semibold ${
                          row.available <= 0 ? "text-destructive" : "text-emerald-600"
                        }`}
                      >
                        {formatNumber(row.available)} {row.unit}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-lg border bg-card p-4 space-y-3">
          <div className="flex items-center justify-between border-b pb-2">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Item-wise Grey Fabric Stock &amp; Usage
              </h2>
              <p className="text-[11px] text-muted-foreground">
                Available grey stock along with challan / sales usage
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={() => onNavigate("taka")}
            >
              Taka Stock
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 pr-2 font-medium">Grey Item / Quality</th>
                  <th className="py-2 px-2 text-right font-medium">Total In</th>
                  <th className="py-2 px-2 text-right font-medium">Used / Issued</th>
                  <th className="py-2 pl-2 text-right font-medium">Balance Stock</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {itemWiseStock.greyItems.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-muted-foreground">
                      No Grey Fabric items yet. Add Grey items in Masters or record Purchases.
                    </td>
                  </tr>
                ) : (
                  itemWiseStock.greyItems.map((row) => (
                    <tr key={row.key} className="hover:bg-muted/30">
                      <td className="py-2 pr-2">
                        <div className="font-medium text-foreground">{row.itemName}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {[row.itemCode, row.category].filter(Boolean).join(" · ")}
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        {formatNumber(round2(row.opening + row.received))} {row.unit}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-amber-600">
                        <div>
                          {formatNumber(row.used)} {row.unit}
                        </div>
                        {row.usedRefs.length > 0 && (
                          <div className="text-[10px] text-muted-foreground truncate max-w-[130px] ml-auto">
                            Used in: {row.usedRefs.slice(-2).join(", ")}
                          </div>
                        )}
                      </td>
                      <td
                        className={`py-2 pl-2 text-right font-mono tabular-nums font-semibold ${
                          row.available <= 0 ? "text-destructive" : "text-emerald-600"
                        }`}
                      >
                        {formatNumber(row.available)} {row.unit}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Section D: Analytics Graphs */}
      <section className="rounded-lg border bg-card p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
          <h2 className="text-sm font-semibold text-foreground">Business Analytics</h2>
          <div className="flex flex-wrap gap-1">
            {(
              [
                ["trade", "Sales vs Purchase"],
                ["cash_pl", "Cash Flow & P&L"],
                ["prod_stock", "Production & Stock Movement"],
                ["top_parties", "Top Customers, Suppliers & Items"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setChartTab(k)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  chartTab === k
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-accent"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {chartTab === "trade" && (
          <div className="h-72 w-full">
            {!mounted || monthlySeries.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                Post Purchase or Sales vouchers to visualize Sales vs Purchase trends.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="period" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="sales" name="Sales" fill="#2563EB" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="purchase" name="Purchase" fill="#16A34A" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="expense" name="Expenses" fill="#D97706" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        )}

        {chartTab === "cash_pl" && (
          <div className="h-72 w-full">
            {!mounted || monthlySeries.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                Record Receipts, Payments, and Vouchers to inspect Cash Flow.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="period" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey="cashIn"
                    name="Receipts (In)"
                    stroke="#16A34A"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey="cashOut"
                    name="Payments (Out)"
                    stroke="#DC2626"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey="sales"
                    name="Revenue"
                    stroke="#2563EB"
                    strokeWidth={2}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        )}

        {chartTab === "prod_stock" && (
          <div className="h-72 w-full">
            {!mounted || prodTrendSeries.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                Log Production runs or Stock movements to visualize output & inventory flow.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={prodTrendSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="meters" name="Produced (m)" fill="#2563EB" />
                  <Bar dataKey="stockIn" name="Stock In" fill="#16A34A" />
                  <Bar dataKey="stockOut" name="Stock Out" fill="#D97706" />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        )}

        {chartTab === "top_parties" && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div>
              <h3 className="text-xs font-semibold text-muted-foreground mb-2">Top Customers</h3>
              <div className="space-y-1.5">
                {topCustomers.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No sales recorded yet.</p>
                ) : (
                  topCustomers.map((c) => (
                    <div key={c.name} className="flex justify-between text-xs border-b py-1">
                      <span className="truncate pr-2">{c.name}</span>
                      <span className="font-mono tabular-nums font-medium">
                        {formatINR(c.value)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div>
              <h3 className="text-xs font-semibold text-muted-foreground mb-2">Top Suppliers</h3>
              <div className="space-y-1.5">
                {topSuppliers.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No purchases recorded yet.</p>
                ) : (
                  topSuppliers.map((s) => (
                    <div key={s.name} className="flex justify-between text-xs border-b py-1">
                      <span className="truncate pr-2">{s.name}</span>
                      <span className="font-mono tabular-nums font-medium">
                        {formatINR(s.value)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div className="h-56">
              <h3 className="text-xs font-semibold text-muted-foreground mb-2">
                Item-wise Sales Mix
              </h3>
              {!mounted || itemSalesPie.length === 0 ? (
                <p className="text-xs text-muted-foreground">No item sales data yet.</p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={itemSalesPie} dataKey="value" nameKey="name" outerRadius={72} label>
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
      <section className="rounded-lg border bg-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
          <h2 className="text-sm font-semibold text-foreground">Recent Activity</h2>
          <div className="flex flex-wrap gap-1">
            {(
              [
                ["sales", "Latest Sales"],
                ["purchases", "Latest Purchases"],
                ["challans", "Latest Challans"],
                ["receipts", "Latest Receipts"],
                ["payments", "Latest Payments"],
                ["production", "Latest Production"],
                ["stock", "Stock Adjustments"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setActivityTab(k)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  activityTab === k
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-accent"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Date</th>
                <th className="py-2 pr-3 font-medium">Voucher / Ref</th>
                <th className="py-2 pr-3 font-medium">Party / Item / Machine</th>
                <th className="py-2 pr-3 text-right font-medium">Amount / Qty</th>
                <th className="py-2 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {recentRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-muted-foreground">
                    No activity recorded yet in this category.
                  </td>
                </tr>
              ) : (
                recentRows.map((row, idx) => (
                  <tr key={idx} className="border-b last:border-0 hover:bg-muted/40">
                    <td className="py-2 pr-3 font-mono tabular-nums">{row.date}</td>
                    <td className="py-2 pr-3 font-mono font-medium">{row.ref}</td>
                    <td className="py-2 pr-3">{row.party}</td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">{row.amount}</td>
                    <td className="py-2 text-right capitalize">{row.status}</td>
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
