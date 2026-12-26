import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  DatabaseBackup,
  Download,
  FileDown,
  FileUp,
  FolderArchive,
  ImagePlus,
  MessageSquare,
  Palette,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  ScanLine,
  Shield,
  Sliders,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { todayISO, useERP } from "@/contexts/ERPContext";
import {
  computeBeamShortagePct,
  computeOverdueInterest,
  DEFAULT_APP_PREFERENCES,
  DEFAULT_INTEREST_RATE_MONTHLY_PCT,
  formatINR,
  formatNumber,
  formatUnitLabel,
  formatWhatsAppPhone,
  NEWTECH_DEFAULT_ANNUAL_INTEREST_PCT,
  resolvePartyWhatsAppNumber,
  resolveVoucherDueDate,
  round2,
} from "@/lib/erp-math";
import {
  buildBarcodeBars,
  downloadCSV,
  downloadExcel,
  downloadJSON,
  generateQrDataUrl,
  triggerPrint,
} from "@/lib/export-utils";
import {
  buildBarcodeLabelsPdfFile,
  buildTableReportPdfFile,
  downloadPdfFile,
  sendPdfViaWhatsApp,
} from "@/lib/pdf-utils";
import { fetchScanServiceStatus, type ScanServiceStatus } from "@/lib/scan-client";
import type { AppPreferences, MenuModuleId, ScanGeminiModel, StaffRole } from "@/types/erp";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type ToolsMode = "reports" | "barcode" | "notifications" | "settings" | "backup";

const COLOR_PRESETS: Array<{ label: string; hex: string }> = [
  { label: "Royal Blue", hex: "#1d4ed8" },
  { label: "Emerald", hex: "#047857" },
  { label: "Crimson", hex: "#b91c1c" },
  { label: "Indigo", hex: "#4338ca" },
  { label: "Teal", hex: "#0f766e" },
  { label: "Slate", hex: "#334155" },
];

const TOGGLEABLE_MODULES: Array<{
  key: keyof AppPreferences["enabledModules"];
  label: string;
}> = [
  { key: "beam", label: "Beam Management" },
  { key: "taka", label: "Taka Management" },
  { key: "stock", label: "Stock & Inventory" },
  { key: "production", label: "Production Management" },
  { key: "quality_control", label: "Quality Control" },
  { key: "gst", label: "GST Management" },
  { key: "accounts", label: "Accounts & Finance" },
  { key: "barcode", label: "Barcode & Label" },
  { key: "notifications", label: "Notifications" },
];

export const ToolsAdminModule: React.FC<{
  mode: ToolsMode;
  onNavigate?: (id: MenuModuleId) => void;
}> = ({ mode, onNavigate }) => {
  const {
    workspace,
    staff,
    masters,
    vouchers,
    allVouchers,
    companies,
    activeCompany,
    beams,
    takas,
    stockLedger,
    ledgerEntries,
    allLedgerEntries,
    operations,
    itemStockMap,
    appPrefs,
    cloudSync,
    updateWorkspaceSettings,
    updateAppPrefs,
    saveStaffMember,
    deleteStaffMember,
    saveOperation,
    deleteOperation,
    restoreSnapshot,
  } = useERP();

  // Reports state
  const [reportType, setReportType] = useState<
    | "sales"
    | "purchase"
    | "sales_outstanding"
    | "purchase_outstanding"
    | "ageing"
    | "interest"
    | "stock"
    | "beam"
    | "taka"
    | "gst"
  >("sales");
  const [interestFilter, setInterestFilter] = useState<
    "all" | "pending" | "paid" | "receivable" | "payable"
  >("all");
  const [interestBasis, setInterestBasis] = useState<"monthly_30" | "annual_365">("monthly_30");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [partyFilter, setPartyFilter] = useState("");
  const [reportWaPhone, setReportWaPhone] = useState("");

  // Barcode & QR state
  const [labelTargetType, setLabelTargetType] = useState<"taka" | "beam" | "item" | "custom">(
    "taka",
  );
  const [selectedLabelId, setSelectedLabelId] = useState("");
  const [customLabelTitle, setCustomLabelTitle] = useState("60x60 Cotton Cambric");
  const [customLabelCode, setCustomLabelCode] = useState("TK-0001");
  const [customLabelSub, setCustomLabelSub] = useState("120.00 m · 11.76 kg");
  const [labelCopies, setLabelCopies] = useState(4);
  const [qrImg, setQrImg] = useState("");

  // Document state
  const [docTitle, setDocTitle] = useState("");
  const [docRef, setDocRef] = useState("");
  const [docCategory, setDocCategory] = useState("Tax Invoice / LR");
  const [docUrl, setDocUrl] = useState("");

  // Settings state
  const [companyName, setCompanyName] = useState(workspace?.companyName || "");
  const [gstin, setGstin] = useState(workspace?.gstin || "");
  const [state, setState] = useState(workspace?.state || "Gujarat");
  const [stateCode, setStateCode] = useState(workspace?.stateCode || "24");
  const [address, setAddress] = useState(workspace?.address || "");
  const [phone, setPhone] = useState(workspace?.phone || "");
  const [email, setEmail] = useState(workspace?.email || "");
  const [financialYear, setFinancialYear] = useState(workspace?.financialYear || "2026-2027");
  const [takaAvgWeightBasis, setTakaAvgWeightBasis] = useState<"net" | "gross">(
    workspace?.takaAvgWeightBasis || "net",
  );
  const [stockValuationMethod, setStockValuationMethod] = useState<
    "FIFO" | "WEIGHTED_AVERAGE" | "SPECIFIC"
  >(workspace?.stockValuationMethod || "WEIGHTED_AVERAGE");
  const [allowNegativeStock, setAllowNegativeStock] = useState(
    Boolean(workspace?.allowNegativeStock),
  );
  const [bankName, setBankName] = useState(workspace?.bankName || "");
  const [bankAccountNo, setBankAccountNo] = useState(workspace?.bankAccountNo || "");
  const [bankIfsc, setBankIfsc] = useState(workspace?.bankIfsc || "");
  const [invoiceTerms, setInvoiceTerms] = useState(workspace?.invoiceTerms || "");

  // App Customization & Feature Preferences draft
  const [prefsForm, setPrefsForm] = useState<AppPreferences>(appPrefs);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [scanStatus, setScanStatus] = useState<ScanServiceStatus | null>(null);
  const [scanStatusError, setScanStatusError] = useState("");

  // Staff RBAC form
  const [staffUid, setStaffUid] = useState("");
  const [staffEmail, setStaffEmail] = useState("");
  const [staffName, setStaffName] = useState("");
  const [staffRole, setStaffRole] = useState<StaffRole>("operator");
  const [staffDept, setStaffDept] = useState("Weaving");

  useEffect(() => {
    if (mode !== "reports") return;
    const q = partyFilter.trim().toLowerCase();
    if (!q) {
      setReportWaPhone("");
      return;
    }
    const parties = masters.filter((m) => m.masterType === "party");
    const exact =
      parties.find((p) => p.name.trim().toLowerCase() === q) ||
      parties.find((p) => p.name.toLowerCase().includes(q));
    if (exact) {
      const wa = resolvePartyWhatsAppNumber(masters, exact.id, exact.name);
      setReportWaPhone(wa.raw);
    }
  }, [masters, mode, partyFilter]);

  useEffect(() => {
    setPrefsForm(appPrefs);
  }, [appPrefs]);

  useEffect(() => {
    if (mode !== "settings") return;
    let cancelled = false;
    fetchScanServiceStatus(true)
      .then((s) => {
        if (!cancelled) {
          setScanStatus(s);
          setScanStatusError("");
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setScanStatusError(err instanceof Error ? err.message : "Unable to check API status");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [mode]);

  useEffect(() => {
    if (!workspace) return;
    setCompanyName(workspace.companyName);
    setGstin(workspace.gstin || "");
    setState(workspace.state || "Gujarat");
    setStateCode(workspace.stateCode || "24");
    setAddress(workspace.address || "");
    setPhone(workspace.phone || "");
    setEmail(workspace.email || "");
    setFinancialYear(workspace.financialYear || "2026-2027");
    setTakaAvgWeightBasis(workspace.takaAvgWeightBasis);
    setStockValuationMethod(workspace.stockValuationMethod);
    setAllowNegativeStock(workspace.allowNegativeStock);
    setBankName(workspace.bankName || "");
    setBankAccountNo(workspace.bankAccountNo || "");
    setBankIfsc(workspace.bankIfsc || "");
    setInvoiceTerms(workspace.invoiceTerms || "");
  }, [workspace]);

  const activeLabelPayload = useMemo(() => {
    if (labelTargetType === "taka") {
      const t = takas.find((x) => x.id === selectedLabelId) || takas[0];
      if (t) {
        return {
          title: t.quality || "Textile Taka",
          code: t.takaNumber,
          sub: `${t.meter} mtr · ${t.netWeight} kg · Avg ${t.averageWet}`,
        };
      }
    } else if (labelTargetType === "beam") {
      const b = beams.find((x) => x.id === selectedLabelId) || beams[0];
      if (b) {
        return {
          title: String(b.details["beamQuality"] || "Weaver Beam"),
          code: b.beamNumber,
          sub: `${b.currentMeter} mtr · ${b.netWeight} kg · ${b.machineNumber || ""}`,
        };
      }
    } else if (labelTargetType === "item") {
      const it =
        masters.find((m) => m.masterType === "item" && m.id === selectedLabelId) ||
        masters.find((m) => m.masterType === "item");
      if (it) {
        return {
          title: it.name,
          code: String(it.details["barcode"] || it.code),
          sub: `HSN ${String(it.details["hsn"] || "")} · ₹${Number(it.details["salesRate"] ?? 0)}`,
        };
      }
    }
    return { title: customLabelTitle, code: customLabelCode, sub: customLabelSub };
  }, [
    beams,
    customLabelCode,
    customLabelSub,
    customLabelTitle,
    labelTargetType,
    masters,
    selectedLabelId,
    takas,
  ]);

  useEffect(() => {
    if (mode !== "barcode") return;
    void generateQrDataUrl(
      `${activeLabelPayload.code}|${activeLabelPayload.title}|${activeLabelPayload.sub}`,
    ).then(setQrImg);
  }, [activeLabelPayload, mode]);

  // =========================================================================
  // REPORTS
  // =========================================================================
  if (mode === "reports") {
    const filteredVouchers = vouchers
      .filter((v) => v.status !== "cancelled")
      .filter(
        (v) => (!dateFrom || v.voucherDate >= dateFrom) && (!dateTo || v.voucherDate <= dateTo),
      )
      .filter((v) =>
        !partyFilter ? true : (v.partyName || "").toLowerCase().includes(partyFilter.toLowerCase()),
      );

    const reportParties = masters
      .filter((m) => m.masterType === "party" && m.active)
      .sort((a, b) => a.name.localeCompare(b.name));

    const daysSince = (isoDate: string): number => {
      const ms = Date.now() - new Date(isoDate).getTime();
      return Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 86400000)) : 0;
    };

    const rowsData: {
      title: string;
      headers: string[];
      rows: unknown[][];
      summaryText?: string;
    } = (() => {
      if (reportType === "sales" || reportType === "purchase") {
        const list = filteredVouchers.filter((v) => v.voucherType === reportType);
        const sumTotal = round2(list.reduce((s, v) => s + v.grandTotal, 0));
        const sumBal = round2(list.reduce((s, v) => s + v.balanceAmount, 0));
        return {
          title: reportType === "sales" ? "Sales Register Report" : "Purchase Register Report",
          headers: [
            "Date",
            "Voucher No",
            "Party",
            "Taxable",
            "GST",
            "Grand Total",
            "Balance",
            "Status",
          ],
          rows: list.map((v) => [
            v.voucherDate,
            v.voucherNumber,
            v.partyName || "",
            Number(v.details["taxableValue"] ?? v.grandTotal),
            Number(v.details["cgstTotal"] ?? 0) +
              Number(v.details["sgstTotal"] ?? 0) +
              Number(v.details["igstTotal"] ?? 0),
            v.grandTotal,
            v.balanceAmount,
            v.status,
          ]),
          summaryText: `Bills: ${list.length} | Total Value: ${formatINR(sumTotal)} | Total Balance: ${formatINR(sumBal)}`,
        };
      }
      if (reportType === "sales_outstanding") {
        const list = filteredVouchers.filter(
          (v) => v.voucherType === "sales" && v.balanceAmount > 0.01,
        );
        const sumTotal = round2(list.reduce((s, v) => s + v.grandTotal, 0));
        const sumPaid = round2(list.reduce((s, v) => s + v.paidAmount, 0));
        const sumDue = round2(list.reduce((s, v) => s + v.balanceAmount, 0));
        return {
          title: "Sales Outstanding Report (Receivable)",
          headers: [
            "Date",
            "Sales Bill No",
            "Customer / Party",
            "WhatsApp / Mobile",
            "Bill Total",
            "Received",
            "Balance Receivable",
            "Pending Days",
          ],
          rows: list.map((v) => {
            const wa = resolvePartyWhatsAppNumber(masters, v.partyId, v.partyName);
            return [
              v.voucherDate,
              v.voucherNumber,
              v.partyName || "",
              wa.raw || "—",
              v.grandTotal,
              v.paidAmount,
              v.balanceAmount,
              daysSince(v.voucherDate),
            ];
          }),
          summaryText: `Receivable Bills: ${list.length} | Billed: ${formatINR(sumTotal)} | Received: ${formatINR(sumPaid)} | Total Receivable: ${formatINR(sumDue)}`,
        };
      }
      if (reportType === "purchase_outstanding") {
        const list = filteredVouchers.filter(
          (v) => v.voucherType === "purchase" && v.balanceAmount > 0.01,
        );
        const sumTotal = round2(list.reduce((s, v) => s + v.grandTotal, 0));
        const sumPaid = round2(list.reduce((s, v) => s + v.paidAmount, 0));
        const sumDue = round2(list.reduce((s, v) => s + v.balanceAmount, 0));
        return {
          title: "Purchase Outstanding Report (Payable)",
          headers: [
            "Date",
            "Purchase Bill No",
            "Supplier / Party",
            "WhatsApp / Mobile",
            "Bill Total",
            "Paid",
            "Balance Payable",
            "Pending Days",
          ],
          rows: list.map((v) => {
            const wa = resolvePartyWhatsAppNumber(masters, v.partyId, v.partyName);
            return [
              v.voucherDate,
              v.voucherNumber,
              v.partyName || "",
              wa.raw || "—",
              v.grandTotal,
              v.paidAmount,
              v.balanceAmount,
              daysSince(v.voucherDate),
            ];
          }),
          summaryText: `Payable Bills: ${list.length} | Billed: ${formatINR(sumTotal)} | Paid: ${formatINR(sumPaid)} | Total Payable: ${formatINR(sumDue)}`,
        };
      }
      if (reportType === "ageing") {
        const asOf = dateTo || todayISO();
        const asOfMs = new Date(`${asOf}T00:00:00Z`).getTime();
        const partyById = new Map(
          masters.filter((m) => m.masterType === "party").map((m) => [m.id, m]),
        );
        const rows: (string | number)[][] = [];
        let b0 = 0;
        let b31 = 0;
        let b61 = 0;
        let b90 = 0;
        for (const v of filteredVouchers) {
          if (v.voucherType !== "sales" && v.voucherType !== "purchase") continue;
          if (v.balanceAmount <= 0.01) continue;
          const party = v.partyId ? partyById.get(v.partyId) : undefined;
          const dueDate = resolveVoucherDueDate(v, party);
          const billMs = new Date(`${v.voucherDate}T00:00:00Z`).getTime();
          const ageDays = Number.isNaN(billMs)
            ? 0
            : Math.max(0, Math.floor((asOfMs - billMs) / 86400000));
          const amt = round2(v.balanceAmount);
          const c0 = ageDays <= 30 ? amt : 0;
          const c31 = ageDays >= 31 && ageDays <= 60 ? amt : 0;
          const c61 = ageDays >= 61 && ageDays <= 90 ? amt : 0;
          const c90 = ageDays > 90 ? amt : 0;
          b0 = round2(b0 + c0);
          b31 = round2(b31 + c31);
          b61 = round2(b61 + c61);
          b90 = round2(b90 + c90);
          rows.push([
            v.voucherType === "sales" ? "Receivable" : "Payable",
            v.voucherNumber,
            v.voucherDate,
            dueDate,
            v.partyName || "",
            ageDays,
            c0,
            c31,
            c61,
            c90,
            amt,
          ]);
        }
        return {
          title: `Bill Ageing Report (as of ${asOf})`,
          headers: [
            "Kind",
            "Voucher No",
            "Bill Date",
            "Due Date",
            "Party",
            "Age Days",
            "0-30 Days",
            "31-60 Days",
            "61-90 Days",
            "90+ Days",
            "Total Due",
          ],
          rows,
          summaryText: `Bills: ${rows.length} | 0-30: ${formatINR(b0)} | 31-60: ${formatINR(b31)} | 61-90: ${formatINR(b61)} | 90+: ${formatINR(b90)} | Total: ${formatINR(round2(b0 + b31 + b61 + b90))}`,
        };
      }
      if (reportType === "interest") {
        const asOf = dateTo || todayISO();
        const partyById = new Map(
          masters.filter((m) => m.masterType === "party").map((m) => [m.id, m]),
        );

        type InterestRow = {
          kind: "Receivable" | "Payable";
          voucherNo: string;
          billDate: string;
          dueDate: string;
          partyName: string;
          paymentStatus: string;
          billAmount: number;
          balance: number;
          overdueDays: number;
          interestAmt: number;
          interestPaid: number;
          interestPending: number;
          interestStatus: "Paid" | "Pending";
        };

        const records: InterestRow[] = [];

        for (const v of filteredVouchers) {
          if (v.voucherType !== "sales" && v.voucherType !== "purchase") continue;
          const party = v.partyId ? partyById.get(v.partyId) : undefined;
          const dueDate = resolveVoucherDueDate(v, party);
          const isSettled = v.balanceAmount <= 0.01;
          const calcAsOf = isSettled ? String(v.details["lastPaymentDate"] || asOf) : asOf;
          const calcPrincipal = isSettled ? v.grandTotal : v.balanceAmount;
          const calc = computeOverdueInterest({
            principal: calcPrincipal,
            dueDate,
            asOfDate: calcAsOf,
            ...(interestBasis === "annual_365"
              ? { annualRatePct: NEWTECH_DEFAULT_ANNUAL_INTEREST_PCT, basis: "annual_365" }
              : { monthlyRatePct: DEFAULT_INTEREST_RATE_MONTHLY_PCT, basis: "monthly_30" }),
          });
          const recordedInterest = round2(Number(v.details["lastInterestAmount"] ?? 0));
          const recordedOverdue = Number(v.details["lastOverdueDays"] ?? 0);
          const interestAmt = Math.max(calc.interestAmount, recordedInterest);
          const overdueDays = Math.max(calc.overdueDays, recordedOverdue);
          const rawStatus = String(v.details["interestStatus"] || "");
          if (
            overdueDays <= 0 &&
            interestAmt <= 0 &&
            rawStatus !== "paid" &&
            rawStatus !== "pending"
          ) {
            continue;
          }
          const interestPaid = round2(Number(v.details["interestPaidAmount"] ?? 0));
          const interestPending = Math.max(0, round2(interestAmt - interestPaid));
          const interestStatus: "Paid" | "Pending" =
            rawStatus === "paid" || (interestAmt > 0 && interestPending <= 0.01)
              ? "Paid"
              : "Pending";
          const paymentStatus = isSettled ? "Paid" : v.paidAmount > 0.01 ? "Partial" : "Pending";

          records.push({
            kind: v.voucherType === "sales" ? "Receivable" : "Payable",
            voucherNo: v.voucherNumber,
            billDate: v.voucherDate,
            dueDate,
            partyName: v.partyName || "",
            paymentStatus,
            billAmount: v.grandTotal,
            balance: v.balanceAmount,
            overdueDays,
            interestAmt,
            interestPaid,
            interestPending,
            interestStatus,
          });
        }

        // Include on-account Receipt/Payment vouchers carrying explicit interest status
        for (const v of filteredVouchers) {
          if (v.voucherType !== "receipt" && v.voucherType !== "payment") continue;
          const adjIds = Array.isArray(v.details["adjustedInvoiceIds"])
            ? (v.details["adjustedInvoiceIds"] as string[])
            : [];
          if (adjIds.length > 0) continue;
          const rawStatus = String(v.details["interestStatus"] || "");
          const interestAmt = round2(Number(v.details["interestAmount"] ?? 0));
          if (rawStatus !== "paid" && rawStatus !== "pending" && interestAmt <= 0) continue;
          const interestPaid =
            rawStatus === "paid"
              ? round2(Number(v.details["interestPaidAmount"] ?? interestAmt))
              : 0;
          const interestPending = Math.max(0, round2(interestAmt - interestPaid));
          records.push({
            kind: v.voucherType === "receipt" ? "Receivable" : "Payable",
            voucherNo: v.voucherNumber,
            billDate: v.voucherDate,
            dueDate: v.voucherDate,
            partyName: v.partyName || "",
            paymentStatus: "On-Account",
            billAmount: v.grandTotal,
            balance: 0,
            overdueDays: Number(v.details["overdueDays"] ?? 0),
            interestAmt,
            interestPaid,
            interestPending,
            interestStatus: rawStatus === "paid" ? "Paid" : "Pending",
          });
        }

        const filteredInterest = records.filter((r) => {
          if (interestFilter === "pending") return r.interestStatus === "Pending";
          if (interestFilter === "paid") return r.interestStatus === "Paid";
          if (interestFilter === "receivable") return r.kind === "Receivable";
          if (interestFilter === "payable") return r.kind === "Payable";
          return true;
        });

        const recPending = round2(
          filteredInterest
            .filter((r) => r.kind === "Receivable")
            .reduce((s, r) => s + r.interestPending, 0),
        );
        const payPending = round2(
          filteredInterest
            .filter((r) => r.kind === "Payable")
            .reduce((s, r) => s + r.interestPending, 0),
        );
        const totalPaidInt = round2(filteredInterest.reduce((s, r) => s + r.interestPaid, 0));

        return {
          title: `Interest Report (${DEFAULT_INTEREST_RATE_MONTHLY_PCT}% / Month after Due Days)`,
          headers: [
            "Type",
            "Bill / Voucher",
            "Date",
            "Due Date",
            "Party",
            "Payment Status",
            "Bill Amt",
            "Balance",
            "Overdue Days",
            interestBasis === "annual_365" ? "Interest (24% p.a./365)" : "Interest (1.5%/mo)",
            "Interest Paid",
            "Interest Pending",
            "Interest Status",
          ],
          rows: filteredInterest.map((r) => [
            r.kind,
            r.voucherNo,
            r.billDate,
            r.dueDate,
            r.partyName,
            r.paymentStatus,
            r.billAmount,
            r.balance,
            r.overdueDays,
            r.interestAmt,
            r.interestPaid,
            r.interestPending,
            r.interestStatus,
          ]),
          summaryText: `Entries: ${filteredInterest.length} | Receivable Int. Pending: ${formatINR(recPending)} | Payable Int. Pending: ${formatINR(payPending)} | Interest Paid/Received: ${formatINR(totalPaidInt)}`,
        };
      }
      if (reportType === "stock") {
        const items = masters.filter((m) => m.masterType === "item");
        const sumVal = round2(
          items.reduce((s, it) => {
            const qty = itemStockMap.get(it.id) ?? 0;
            const rate = Number(it.details["purchaseRate"] ?? 0);
            return s + qty * rate;
          }, 0),
        );
        return {
          title: "Stock Valuation Report",
          headers: ["Code", "Item", "Category", "Closing Qty", "Unit", "Pur Rate", "Stock Value"],
          rows: items.map((it) => {
            const qty = itemStockMap.get(it.id) ?? 0;
            const rate = Number(it.details["purchaseRate"] ?? 0);
            return [
              it.code,
              it.name,
              String(it.details["category"] || ""),
              qty,
              formatUnitLabel(it.details["unit"] || "mtr"),
              rate,
              round2(qty * rate),
            ];
          }),
          summaryText: `Items: ${items.length} | Total Closing Stock Value: ${formatINR(sumVal)}`,
        };
      }
      if (reportType === "beam") {
        return {
          title: "Beam Utilization Report",
          headers: [
            "Beam No",
            "Date",
            "Quality",
            "Machine",
            "Initial mtr",
            "Current mtr",
            "Shortage %",
            "Net Wt (kg)",
            "Status",
          ],
          rows: beams.map((b) => [
            b.beamNumber,
            b.beamDate,
            String(b.details["beamQuality"] || ""),
            b.machineNumber || "",
            b.initialMeter,
            b.currentMeter,
            computeBeamShortagePct(b.initialMeter, Math.max(0, b.initialMeter - b.currentMeter)),
            b.netWeight,
            b.status,
          ]),
        };
      }
      if (reportType === "taka") {
        return {
          title: "Taka Production & Stock Report",
          headers: [
            "Taka No",
            "Date",
            "Quality",
            "Beam",
            "Loom",
            "mtr",
            "Net Wt (kg)",
            "Avg Wet",
            "Status",
          ],
          rows: takas.map((t) => [
            t.takaNumber,
            t.takaDate,
            t.quality || "",
            t.beamNumber || "",
            t.machineNumber || "",
            t.meter,
            t.netWeight,
            t.averageWet,
            t.status,
          ]),
        };
      }
      return {
        title: "GST Tax Register Report",
        headers: [
          "Date",
          "Type",
          "Voucher No",
          "Party",
          "GSTIN",
          "Taxable",
          "CGST",
          "SGST",
          "IGST",
        ],
        rows: filteredVouchers
          .filter((v) => v.voucherType === "sales" || v.voucherType === "purchase")
          .map((v) => [
            v.voucherDate,
            v.voucherType.toUpperCase(),
            v.voucherNumber,
            v.partyName || "",
            String(v.details["partyGstin"] || ""),
            Number(v.details["taxableValue"] ?? 0),
            Number(v.details["cgstTotal"] ?? 0),
            Number(v.details["sgstTotal"] ?? 0),
            Number(v.details["igstTotal"] ?? 0),
          ]),
      };
    })();

    const createReportPdf = () =>
      buildTableReportPdfFile({
        title: rowsData.title,
        subtitle: `Period: ${dateFrom || "All"} to ${dateTo || "Today"}${partyFilter ? ` | Party: ${partyFilter}` : ""}`,
        companyName: workspace?.companyName,
        accentHex: appPrefs.primaryColor,
        headers: rowsData.headers,
        rows: rowsData.rows,
        filename: `report_${reportType}_${todayISO()}`,
        ...(rowsData.summaryText ? { summaryText: rowsData.summaryText } : {}),
      });

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3 no-print">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value as typeof reportType)}
              className="h-8 rounded border bg-background px-2 text-xs font-medium"
            >
              <option value="sales">Sales Register Report</option>
              <option value="purchase">Purchase Register Report</option>
              <option value="sales_outstanding">Sales Outstanding (Receivable)</option>
              <option value="purchase_outstanding">Purchase Outstanding (Payable)</option>
              <option value="ageing">Bill Ageing (0-30 / 31-60 / 61-90 / 90+)</option>
              <option value="interest">Interest Report (1.5%/mo or 24% p.a.)</option>
              <option value="stock">Stock Valuation Report</option>
              <option value="beam">Beam Utilization Report</option>
              <option value="taka">Taka Production & Stock Report</option>
              <option value="gst">GST Tax Register Report</option>
            </select>
            {reportType === "interest" && (
              <>
                <select
                  value={interestBasis}
                  onChange={(e) => setInterestBasis(e.target.value as typeof interestBasis)}
                  className="h-8 rounded border bg-background px-2 text-xs font-medium"
                >
                  <option value="monthly_30">1.5% / mo (30-day)</option>
                  <option value="annual_365">24% p.a. (NEWTECH 365-day)</option>
                </select>
                <select
                  value={interestFilter}
                  onChange={(e) => setInterestFilter(e.target.value as typeof interestFilter)}
                  className="h-8 rounded border bg-background px-2 text-xs font-medium"
                >
                  <option value="all">All Interest</option>
                  <option value="pending">Pending Interest Only</option>
                  <option value="paid">Interest Paid / Received</option>
                  <option value="receivable">Receivable (Sales)</option>
                  <option value="payable">Payable (Purchase)</option>
                </select>
              </>
            )}
            <Input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="h-8 w-36 text-xs font-mono"
            />
            <Input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="h-8 w-36 text-xs font-mono"
            />
            <Input
              list="report-party-list"
              value={partyFilter}
              onChange={(e) => setPartyFilter(e.target.value)}
              placeholder="Party filter (auto-picks WA no)..."
              className="h-8 w-52 text-xs"
            />
            <datalist id="report-party-list">
              {reportParties.map((p) => (
                <option key={p.id} value={p.name} />
              ))}
            </datalist>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-1 rounded border bg-muted/30 px-2 h-8">
              <span className="text-[10px] text-muted-foreground whitespace-nowrap">WA No:</span>
              <input
                type="tel"
                value={reportWaPhone}
                onChange={(e) => setReportWaPhone(e.target.value)}
                placeholder="Party mobile..."
                className="w-24 bg-transparent text-xs font-mono outline-none"
              />
            </div>
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1 border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
              onClick={() => {
                const pdf = createReportPdf();
                const digits = formatWhatsAppPhone(reportWaPhone);
                void sendPdfViaWhatsApp({ pdfFile: pdf, waDigits: digits })
                  .then((res) => {
                    toast.success(
                      res.method === "native_share"
                        ? `Sharing ${pdf.name}`
                        : `PDF downloaded! Opening WhatsApp ${digits ? `+${digits}` : ""} — attach ${pdf.name}`,
                    );
                  })
                  .catch(() => {});
              }}
            >
              <MessageSquare className="h-3.5 w-3.5 text-emerald-600" /> WhatsApp PDF
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1"
              onClick={() =>
                downloadExcel(`report_${reportType}`, reportType, rowsData.headers, rowsData.rows)
              }
            >
              <Download className="h-3.5 w-3.5" /> Excel
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() => downloadCSV(`report_${reportType}`, rowsData.headers, rowsData.rows)}
            >
              CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1"
              onClick={() => {
                const pdf = createReportPdf();
                downloadPdfFile(pdf);
                toast.success(`Downloaded ${pdf.name}`);
              }}
            >
              <FileDown className="h-3.5 w-3.5" /> Download PDF
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1"
              onClick={() => triggerPrint()}
            >
              <Printer className="h-3.5 w-3.5" /> Print
            </Button>
          </div>
        </div>

        {rowsData.summaryText && (
          <div className="rounded-lg border bg-card px-3.5 py-2.5 text-xs font-semibold text-primary">
            {rowsData.summaryText}
          </div>
        )}

        <div className="rounded-lg border bg-card overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted/40 border-b text-muted-foreground">
              <tr>
                {rowsData.headers.map((h) => (
                  <th key={h} className="p-2.5 text-left font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {rowsData.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={rowsData.headers.length}
                    className="p-8 text-center text-muted-foreground"
                  >
                    No records match selected report filters.
                  </td>
                </tr>
              ) : (
                rowsData.rows.map((r, i) => (
                  <tr key={i}>
                    {r.map((cell, j) => (
                      <td
                        key={j}
                        className={`p-2.5 ${typeof cell === "number" ? "font-mono tabular-nums" : ""}`}
                      >
                        {typeof cell === "number" ? formatNumber(cell) : String(cell)}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // =========================================================================
  // BARCODE & QR LABEL PRINTING
  // =========================================================================
  if (mode === "barcode") {
    const bars = buildBarcodeBars(activeLabelPayload.code);
    const totalWidth = (bars[bars.length - 1]?.x ?? 80) + 8;

    return (
      <div className="space-y-4">
        <div className="rounded-lg border bg-card p-4 space-y-3 text-xs no-print">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-sm">
              <QrCode className="h-4 w-4 text-primary" /> Barcode & QR Label Generator
            </div>
            <div className="flex gap-1.5">
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs gap-1"
                onClick={() => {
                  const pdf = buildBarcodeLabelsPdfFile({
                    companyName: workspace?.companyName || "LoomLedger",
                    title: activeLabelPayload.title,
                    code: activeLabelPayload.code,
                    sub: activeLabelPayload.sub,
                    copies: labelCopies,
                    qrImg,
                  });
                  downloadPdfFile(pdf);
                  toast.success(`Downloaded ${pdf.name}`);
                }}
              >
                <FileDown className="h-3.5 w-3.5" /> Download PDF
              </Button>
              <Button size="sm" className="h-8 text-xs gap-1" onClick={() => triggerPrint()}>
                <Printer className="h-3.5 w-3.5" /> Print Labels ({labelCopies})
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <Label className="text-xs">Source Type</Label>
              <select
                value={labelTargetType}
                onChange={(e) => {
                  setLabelTargetType(e.target.value as typeof labelTargetType);
                  setSelectedLabelId("");
                }}
                className="h-8 w-full rounded border bg-background px-2 text-xs"
              >
                <option value="taka">Taka Roll</option>
                <option value="beam">Weaver Beam</option>
                <option value="item">Item / Fabric</option>
                <option value="custom">Custom Label</option>
              </select>
            </div>
            {labelTargetType !== "custom" ? (
              <div className="sm:col-span-2">
                <Label className="text-xs">Select Record</Label>
                <select
                  value={selectedLabelId}
                  onChange={(e) => setSelectedLabelId(e.target.value)}
                  className="h-8 w-full rounded border bg-background px-2 text-xs"
                >
                  <option value="">-- First Available --</option>
                  {labelTargetType === "taka" &&
                    takas.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.takaNumber} · {t.quality} ({t.meter} mtr)
                      </option>
                    ))}
                  {labelTargetType === "beam" &&
                    beams.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.beamNumber} · {String(b.details["beamQuality"] || "")}
                      </option>
                    ))}
                  {labelTargetType === "item" &&
                    masters
                      .filter((m) => m.masterType === "item")
                      .map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.code} · {it.name}
                        </option>
                      ))}
                </select>
              </div>
            ) : (
              <>
                <div>
                  <Label className="text-xs">Code</Label>
                  <Input
                    value={customLabelCode}
                    onChange={(e) => setCustomLabelCode(e.target.value)}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs">Title</Label>
                  <Input
                    value={customLabelTitle}
                    onChange={(e) => setCustomLabelTitle(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
              </>
            )}
            <div>
              <Label className="text-xs">Copies on Sheet</Label>
              <Input
                type="number"
                min={1}
                max={24}
                value={labelCopies}
                onChange={(e) => setLabelCopies(Math.min(24, Math.max(1, Number(e.target.value))))}
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>
          {labelTargetType === "custom" && (
            <div>
              <Label className="text-xs">Subtitle / Specs</Label>
              <Input
                value={customLabelSub}
                onChange={(e) => setCustomLabelSub(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: labelCopies }).map((_, i) => (
            <div
              key={i}
              className="rounded border bg-white text-slate-900 p-3 flex items-center justify-between gap-3"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-[10px] uppercase tracking-wider text-slate-500">
                  {workspace?.companyName || "LoomLedger"}
                </div>
                <div className="text-xs font-bold truncate">{activeLabelPayload.title}</div>
                <div className="text-[11px] text-slate-600 truncate">{activeLabelPayload.sub}</div>
                <svg
                  viewBox={`0 0 ${totalWidth} 34`}
                  className="h-9 w-full max-w-[180px]"
                  aria-label={`Barcode ${activeLabelPayload.code}`}
                >
                  {bars.map((b, idx) => (
                    <rect key={idx} x={b.x} y={2} width={b.w} height={28} fill="#0F172A" />
                  ))}
                </svg>
                <div className="font-mono text-xs font-semibold">{activeLabelPayload.code}</div>
              </div>
              {qrImg && <img src={qrImg} alt="QR" className="h-16 w-16 shrink-0 border p-0.5" />}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // =========================================================================
  // NOTIFICATIONS
  // =========================================================================
  if (mode === "notifications") {
    const today = todayISO();
    const alerts: Array<{ kind: string; title: string; detail: string; target: MenuModuleId }> = [];

    for (const m of masters.filter((x) => x.masterType === "item")) {
      const qty = itemStockMap.get(m.id) ?? 0;
      const min = Number(m.details["minStock"] ?? 0);
      if (qty <= 0) {
        alerts.push({
          kind: "Out of Stock",
          title: m.name,
          detail: `Current Stock: ${qty} · Code ${m.code}`,
          target: "stock",
        });
      } else if (min > 0 && qty <= min) {
        alerts.push({
          kind: "Low Stock",
          title: m.name,
          detail: `Available: ${qty} <= Min Level ${min}`,
          target: "stock",
        });
      }
    }

    for (const inv of vouchers.filter(
      (v) => v.voucherType === "sales" && v.status !== "cancelled" && v.balanceAmount > 0.01,
    )) {
      const due = String(inv.details["dueDate"] || "");
      if (due && due < today) {
        alerts.push({
          kind: "Overdue Receivable",
          title: `${inv.voucherNumber} · ${inv.partyName || ""}`,
          detail: `Balance ${formatINR(inv.balanceAmount)} · Due ${due}`,
          target: "receipt",
        });
      }
    }

    return (
      <div className="space-y-4">
        <div className="rounded-lg border bg-card p-4 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Bell className="h-4 w-4 text-primary" /> Business Alerts & Operational Notifications (
            {alerts.length})
          </div>
        </div>
        {alerts.length === 0 ? (
          <div className="rounded-lg border bg-card p-8 text-center text-xs text-muted-foreground">
            All stock levels, challans, and invoices are within limits.
          </div>
        ) : (
          <div className="divide-y rounded-lg border bg-card">
            {alerts.map((a, idx) => (
              <div key={idx} className="flex items-center justify-between p-3 text-xs gap-4">
                <div className="flex items-center gap-3">
                  <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />
                  <div>
                    <div className="font-semibold">
                      {a.kind} · {a.title}
                    </div>
                    <div className="text-muted-foreground">{a.detail}</div>
                  </div>
                </div>
                {onNavigate && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => onNavigate(a.target)}
                  >
                    Open Module
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // SETTINGS & STAFF RBAC
  // =========================================================================
  if (mode === "settings") {
    const saveSettings = async (e: React.FormEvent) => {
      e.preventDefault();
      await updateWorkspaceSettings({
        companyName,
        gstin,
        state,
        stateCode,
        address,
        phone,
        email,
        financialYear,
        takaAvgWeightBasis,
        stockValuationMethod,
        allowNegativeStock,
        bankName,
        bankAccountNo,
        bankIfsc,
        invoiceTerms,
      });
    };

    const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 220;
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) return;
          ctx.clearRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          let dataUrl = canvas.toDataURL("image/png");
          if (dataUrl.length > 90000) {
            dataUrl = canvas.toDataURL("image/jpeg", 0.8);
          }
          setPrefsForm((prev) => ({ ...prev, logoDataUrl: dataUrl }));
          toast.success("Logo loaded. Click Save App Customization to apply everywhere.");
        };
        img.onerror = () => toast.error("Invalid image file for logo");
        img.src = typeof reader.result === "string" ? reader.result : "";
      };
      reader.readAsDataURL(file);
    };

    const handleSavePrefs = async (e: React.FormEvent) => {
      e.preventDefault();
      setSavingPrefs(true);
      try {
        await updateAppPrefs(prefsForm);
      } finally {
        setSavingPrefs(false);
      }
    };

    const toggleDarkTheme = (nextDark: boolean) => {
      setPrefsForm((p) => ({ ...p, darkMode: nextDark }));
      document.documentElement.classList.toggle("dark", nextDark);
      try {
        localStorage.setItem("ll_theme", nextDark ? "dark" : "light");
      } catch {
        // Ignore storage restrictions
      }
    };

    const addStaff = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!staffUid.trim() || !staffEmail.trim() || !staffName.trim()) {
        toast.error("Staff UID, Email, and Display Name are required");
        return;
      }
      try {
        await saveStaffMember({
          uid: staffUid.trim(),
          email: staffEmail.trim(),
          displayName: staffName.trim(),
          role: staffRole,
          active: true,
          department: staffDept,
        });
        toast.success("Staff access updated");
        setStaffUid("");
        setStaffEmail("");
        setStaffName("");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to save staff access");
      }
    };

    return (
      <div className="space-y-6">
        <div
          className={`rounded-lg border px-4 py-3 text-xs space-y-1 ${
            cloudSync.error
              ? "border-red-300 bg-red-50/70 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
              : cloudSync.connected
                ? "border-emerald-300 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
                : "border-amber-300 bg-amber-50/70 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
          }`}
        >
          <div className="font-semibold flex items-center gap-2">
            <span
              className={`inline-flex h-2.5 w-2.5 rounded-full shrink-0 ${
                cloudSync.connected ? "bg-red-600" : "bg-slate-400/70"
              }`}
            />
            <span>
              {cloudSync.error
                ? `Supabase Sync Error: ${cloudSync.error}`
                : cloudSync.connected
                  ? cloudSync.pendingCount > 0
                    ? `Syncing ${cloudSync.pendingCount} pending change(s) to Supabase (${cloudSync.projectHost})`
                    : cloudSync.realtimeLive
                      ? `Connected to Supabase — Red dot ON · Live across all devices (${cloudSync.projectHost})`
                      : `Connected to Supabase — reconnecting real-time channel (${cloudSync.projectHost})`
                  : "Not connected to Supabase — Open Sync to connect directly"}
            </span>
          </div>
          <p className="text-[11px] opacity-90">
            Company &amp; ERP Policies → <code className="font-mono">workspaces</code> +{" "}
            <code className="font-mono">companies</code> · Logo, Colors, Dark Mode, Print, Gemini
            Model &amp; Modules → <code className="font-mono">workspaces.app_preferences</code> +{" "}
            <code className="font-mono">masters (app_config_master)</code> · Staff Access →{" "}
            <code className="font-mono">staff_members</code>.
          </p>
        </div>

        <form onSubmit={saveSettings} className="rounded-lg border bg-card p-4 space-y-4 text-xs">
          <h2 className="text-sm font-semibold border-b pb-2">
            Company Profile, GST & ERP Policies
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label className="text-xs">Company / Mill Name</Label>
              <Input
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                required
                className="h-8 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">GSTIN</Label>
              <Input
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div>
              <Label className="text-xs">Financial Year</Label>
              <Input
                value={financialYear}
                onChange={(e) => setFinancialYear(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div>
              <Label className="text-xs">State</Label>
              <Input
                value={state}
                onChange={(e) => setState(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">State Code</Label>
              <Input
                value={stateCode}
                onChange={(e) => setStateCode(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div>
              <Label className="text-xs">Phone</Label>
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <Label className="text-xs">Address</Label>
              <Input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">Email</Label>
              <Input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">Bank Name</Label>
              <Input
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">Bank Account No</Label>
              <Input
                value={bankAccountNo}
                onChange={(e) => setBankAccountNo(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div>
              <Label className="text-xs">Bank IFSC</Label>
              <Input
                value={bankIfsc}
                onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div>
              <Label className="text-xs">Taka Average Wet Basis</Label>
              <select
                value={takaAvgWeightBasis}
                onChange={(e) => setTakaAvgWeightBasis(e.target.value as "net" | "gross")}
                className="h-8 w-full rounded border bg-background px-2 text-xs"
              >
                <option value="net">Net Weight (kg) / mtr × 1000</option>
                <option value="gross">Gross Weight (kg) / mtr × 1000</option>
              </select>
            </div>
            <div>
              <Label className="text-xs">Stock Valuation Method</Label>
              <select
                value={stockValuationMethod}
                onChange={(e) =>
                  setStockValuationMethod(
                    e.target.value as "FIFO" | "WEIGHTED_AVERAGE" | "SPECIFIC",
                  )
                }
                className="h-8 w-full rounded border bg-background px-2 text-xs"
              >
                <option value="WEIGHTED_AVERAGE">Weighted Average</option>
                <option value="FIFO">FIFO</option>
                <option value="SPECIFIC">Specific Taka / Lot Identification</option>
              </select>
            </div>
            <div className="flex items-end pb-1">
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={allowNegativeStock}
                  onChange={(e) => setAllowNegativeStock(e.target.checked)}
                />
                Allow Negative Stock Dispatch
              </label>
            </div>
            <div className="sm:col-span-3">
              <Label className="text-xs">Invoice Terms & Declaration</Label>
              <Input
                value={invoiceTerms}
                onChange={(e) => setInvoiceTerms(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <Button type="submit" size="sm">
              Save Workspace Settings
            </Button>
          </div>
        </form>

        {/* Logo, Colour, Print, Gemini AI Scanner & Function Controls */}
        <form onSubmit={handleSavePrefs} className="space-y-4 text-xs">
          {/* 1. Logo Set & Colour Set */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-lg border bg-card p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold border-b pb-2">
                <ImagePlus className="h-4 w-4 text-primary" /> Logo Set & Branding
              </div>
              <div className="flex items-center gap-4">
                <div className="h-16 w-16 rounded-lg border bg-white flex items-center justify-center overflow-hidden shrink-0">
                  {prefsForm.logoDataUrl ? (
                    <img
                      src={prefsForm.logoDataUrl}
                      alt="Mill Logo Preview"
                      className="h-full w-full object-contain p-1"
                    />
                  ) : (
                    <span className="text-xs font-bold text-slate-400">No Logo</span>
                  )}
                </div>
                <div className="space-y-2 flex-1">
                  <div className="flex flex-wrap gap-2">
                    <label className="inline-flex items-center gap-1.5 rounded-md border border-primary/40 bg-primary/5 text-primary px-3 h-8 text-xs font-medium cursor-pointer hover:bg-primary/10">
                      <ImagePlus className="h-3.5 w-3.5" />
                      Upload Logo (PNG / JPG)
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleLogoUpload}
                      />
                    </label>
                    {prefsForm.logoDataUrl && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs text-destructive"
                        onClick={() => setPrefsForm((p) => ({ ...p, logoDataUrl: "" }))}
                      >
                        Remove Logo
                      </Button>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Automatically resized for fast cloud sync. Printed on Challans, Tax Invoices &
                    Sidebar.
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-lg border bg-card p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold border-b pb-2">
                <Palette className="h-4 w-4 text-primary" /> Colour Set & Appearance
              </div>
              <div className="space-y-2.5">
                <div>
                  <Label className="text-xs">App Theme Primary Colour</Label>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    {COLOR_PRESETS.map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => setPrefsForm((p) => ({ ...p, primaryColor: c.hex }))}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium ${
                          prefsForm.primaryColor.toLowerCase() === c.hex.toLowerCase()
                            ? "ring-2 ring-primary font-semibold"
                            : "hover:bg-muted"
                        }`}
                      >
                        <span
                          className="h-3 w-3 rounded-full border"
                          style={{ backgroundColor: c.hex }}
                        />
                        {c.label}
                      </button>
                    ))}
                    <input
                      type="color"
                      value={prefsForm.primaryColor}
                      onChange={(e) =>
                        setPrefsForm((p) => ({ ...p, primaryColor: e.target.value }))
                      }
                      title="Custom App Colour"
                      className="h-7 w-9 cursor-pointer rounded border bg-background p-0.5"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <div>
                    <Label className="text-xs">Challan Print Accent Colour</Label>
                    <div className="mt-1 flex items-center gap-2">
                      <input
                        type="color"
                        value={prefsForm.challanAccentColor}
                        onChange={(e) =>
                          setPrefsForm((p) => ({ ...p, challanAccentColor: e.target.value }))
                        }
                        className="h-8 w-10 cursor-pointer rounded border bg-background p-0.5"
                      />
                      <span className="font-mono text-[11px]">{prefsForm.challanAccentColor}</span>
                    </div>
                  </div>
                  <div className="flex items-end pb-1">
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={prefsForm.darkMode}
                        onChange={(e) => toggleDarkTheme(e.target.checked)}
                      />
                      Dark Mode UI
                    </label>
                  </div>
                  <div className="flex items-end pb-1">
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={prefsForm.compactMode}
                        onChange={(e) =>
                          setPrefsForm((p) => ({ ...p, compactMode: e.target.checked }))
                        }
                      />
                      Compact Table Density
                    </label>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 2. Print Set & AI Scanner (Gemini Model) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-lg border bg-card p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold border-b pb-2">
                <Printer className="h-4 w-4 text-primary" /> Print Set (Challan & Invoice)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs">Challan Copies per A4 Portrait</Label>
                  <select
                    value={String(prefsForm.challanCopiesPerA4)}
                    onChange={(e) =>
                      setPrefsForm((p) => ({
                        ...p,
                        challanCopiesPerA4: Number(e.target.value) === 1 ? 1 : 2,
                      }))
                    }
                    className="h-8 w-full rounded border bg-background px-2 text-xs"
                  >
                    <option value="2">2 Copies (Top & Bottom Half A4)</option>
                    <option value="1">1 Copy (Single Sheet)</option>
                  </select>
                </div>
                <div>
                  <Label className="text-xs">Default Invoice Print Format</Label>
                  <select
                    value={prefsForm.defaultInvoiceLayout}
                    onChange={(e) =>
                      setPrefsForm((p) => ({
                        ...p,
                        defaultInvoiceLayout: e.target
                          .value as AppPreferences["defaultInvoiceLayout"],
                      }))
                    }
                    className="h-8 w-full rounded border bg-background px-2 text-xs"
                  >
                    <option value="A4">A4 Full Page</option>
                    <option value="HalfA4">A4 Half Page</option>
                    <option value="Thermal">Thermal / 80mm Roll</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={prefsForm.printShowLogo}
                    onChange={(e) =>
                      setPrefsForm((p) => ({ ...p, printShowLogo: e.target.checked }))
                    }
                  />
                  Show Logo on Print
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={prefsForm.printShowAgentLot}
                    onChange={(e) =>
                      setPrefsForm((p) => ({ ...p, printShowAgentLot: e.target.checked }))
                    }
                  />
                  Show Agent & Lot No
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={prefsForm.printShowBank}
                    onChange={(e) =>
                      setPrefsForm((p) => ({ ...p, printShowBank: e.target.checked }))
                    }
                  />
                  Show Bank Details on Bill
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={prefsForm.printShowQr}
                    onChange={(e) => setPrefsForm((p) => ({ ...p, printShowQr: e.target.checked }))}
                  />
                  Show Payment QR on Bill
                </label>
              </div>
              <div>
                <Label className="text-xs">Default Challan Footer Note</Label>
                <Input
                  value={prefsForm.defaultChallanNote}
                  onChange={(e) =>
                    setPrefsForm((p) => ({ ...p, defaultChallanNote: e.target.value }))
                  }
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="rounded-lg border bg-card p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold border-b pb-2">
                <ScanLine className="h-4 w-4 text-primary" /> AI Document Scan & Gemini Model
              </div>
              <label className="inline-flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={prefsForm.enableAiScan}
                  onChange={(e) => setPrefsForm((p) => ({ ...p, enableAiScan: e.target.checked }))}
                />
                Enable AI Photo / PDF Scanning (Purchase, Taka Slip & Visiting Card)
              </label>
              <div>
                <Label className="text-xs">Gemini Vision Model for Document Scan</Label>
                <select
                  value={prefsForm.geminiModel}
                  onChange={(e) =>
                    setPrefsForm((p) => ({
                      ...p,
                      geminiModel: e.target.value as ScanGeminiModel,
                    }))
                  }
                  className="mt-1 h-8 w-full rounded border bg-background px-2 text-xs font-mono"
                >
                  <option value="gemini-3.5-flash-lite">
                    gemini-3.5-flash-lite (Fast Vision &amp; PDF — Recommended)
                  </option>
                  <option value="gemini-2.5-flash">
                    gemini-2.5-flash (High-Accuracy Reasoning)
                  </option>
                  <option value="gemini-1.5-flash">gemini-1.5-flash (Standard Legacy Flash)</option>
                </select>
                <p className="text-[10px] text-muted-foreground mt-1">
                  Saved in database (<code className="font-mono">workspaces.app_preferences</code>)
                  and synced across all devices.
                </p>
              </div>
              <div className="rounded-md border bg-muted/30 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[11px]">Gemini API Key Status</span>
                  <div className="flex items-center gap-1.5">
                    {scanStatus ? (
                      !scanStatus.configured ? (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                          <AlertTriangle className="h-3 w-3" /> Key Needed
                        </span>
                      ) : scanStatus.valid === false ? (
                        <span className="inline-flex items-center gap-1 rounded bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800 dark:bg-red-950/60 dark:text-red-300">
                          <AlertTriangle className="h-3 w-3" /> Invalid Key
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" /> Active (Verified)
                        </span>
                      )
                    ) : (
                      <span className="text-[11px] text-muted-foreground">
                        {scanStatusError || "Checking..."}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setScanStatus(null);
                        setScanStatusError("");
                        void fetchScanServiceStatus(true)
                          .then((s) => setScanStatus(s))
                          .catch((err) =>
                            setScanStatusError(
                              err instanceof Error ? err.message : "Unable to check API status",
                            ),
                          );
                      }}
                      className="rounded border bg-background px-1.5 py-0.5 text-[10px] hover:bg-muted"
                    >
                      Verify Key
                    </button>
                  </div>
                </div>
                {scanStatus?.valid === false && scanStatus.statusMessage && (
                  <p className="text-[11px] font-medium text-red-700 dark:text-red-300">
                    {scanStatus.statusMessage} — set{" "}
                    <code className="font-mono">GEMINI_API_KEY</code> in{" "}
                    <strong>Settings → Secrets / Environment Variables</strong>, then click Verify
                    Key.
                  </p>
                )}
                <p className="text-[11px] text-muted-foreground">
                  For security, <code className="font-mono">GEMINI_API_KEY</code> is kept only in
                  server environment secrets (
                  <strong className="text-foreground">
                    Settings → Secrets / Environment Variables
                  </strong>
                  ) and is never saved in the browser or database tables.
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Company profile, logo, theme colors, print layout, selected Gemini model, and
                  module toggles are saved directly in{" "}
                  <code className="font-mono">workspaces.app_preferences</code> in Supabase for
                  real-time cross-device sync.
                </p>
              </div>
            </div>
          </div>

          {/* 3. Modules & ERP Functions On/Off */}
          <div className="rounded-lg border bg-card p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Sliders className="h-4 w-4 text-primary" /> App Modules & Workflow Functions On /
                Off
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs gap-1"
                onClick={() => setPrefsForm(DEFAULT_APP_PREFERENCES)}
              >
                <RotateCcw className="h-3 w-3" /> Reset Defaults
              </Button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="font-semibold text-xs text-muted-foreground">
                  Sidebar Modules On / Off
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {TOGGLEABLE_MODULES.map((m) => (
                    <label
                      key={m.key}
                      className="flex items-center gap-2 rounded border px-2.5 py-1.5 cursor-pointer hover:bg-muted/40"
                    >
                      <input
                        type="checkbox"
                        checked={prefsForm.enabledModules[m.key]}
                        onChange={(e) =>
                          setPrefsForm((p) => ({
                            ...p,
                            enabledModules: {
                              ...p.enabledModules,
                              [m.key]: e.target.checked,
                            },
                          }))
                        }
                      />
                      <span>{m.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="font-semibold text-xs text-muted-foreground">
                  ERP Business Rules & Automation On / Off
                </div>
                <div className="grid grid-cols-1 gap-2">
                  <label className="flex items-center gap-2 rounded border px-2.5 py-1.5 cursor-pointer hover:bg-muted/40">
                    <input
                      type="checkbox"
                      checked={prefsForm.strictHsn5407ForSalesChallan}
                      onChange={(e) =>
                        setPrefsForm((p) => ({
                          ...p,
                          strictHsn5407ForSalesChallan: e.target.checked,
                        }))
                      }
                    />
                    <span>
                      HSN 5407 Filter (Only 5407 in Challan & Bills; all others in Purchase)
                    </span>
                  </label>
                  <label className="flex items-center gap-2 rounded border px-2.5 py-1.5 cursor-pointer hover:bg-muted/40">
                    <input
                      type="checkbox"
                      checked={prefsForm.requireChallanForSales}
                      onChange={(e) =>
                        setPrefsForm((p) => ({ ...p, requireChallanForSales: e.target.checked }))
                      }
                    />
                    <span>Require Challan before Sales Bill (Challan-to-Bill lock)</span>
                  </label>
                  <label className="flex items-center gap-2 rounded border px-2.5 py-1.5 cursor-pointer hover:bg-muted/40">
                    <input
                      type="checkbox"
                      checked={prefsForm.autoMarkTakaDeliveredOnChallan}
                      onChange={(e) =>
                        setPrefsForm((p) => ({
                          ...p,
                          autoMarkTakaDeliveredOnChallan: e.target.checked,
                        }))
                      }
                    />
                    <span>Auto-mark selected Takas as Delivered on Challan save</span>
                  </label>
                  <label className="flex items-center gap-2 rounded border px-2.5 py-1.5 cursor-pointer hover:bg-muted/40">
                    <input
                      type="checkbox"
                      checked={prefsForm.autoBeamFromPurchase}
                      onChange={(e) =>
                        setPrefsForm((p) => ({ ...p, autoBeamFromPurchase: e.target.checked }))
                      }
                    />
                    <span>Auto-create Beam records from Purchase entries</span>
                  </label>
                  <label className="flex items-center gap-2 rounded border px-2.5 py-1.5 cursor-pointer hover:bg-muted/40">
                    <input
                      type="checkbox"
                      checked={prefsForm.autoDeductBeamOnTaka}
                      onChange={(e) =>
                        setPrefsForm((p) => ({ ...p, autoDeductBeamOnTaka: e.target.checked }))
                      }
                    />
                    <span>Auto-deduct Beam mtr when Takas are added</span>
                  </label>
                  <label className="flex items-center gap-2 rounded border px-2.5 py-1.5 cursor-pointer hover:bg-muted/40">
                    <input
                      type="checkbox"
                      checked={prefsForm.autoDeductWeftYarnOnTaka}
                      onChange={(e) =>
                        setPrefsForm((p) => ({ ...p, autoDeductWeftYarnOnTaka: e.target.checked }))
                      }
                    />
                    <span>Auto-deduct Weft Yarn stock (Store/Inventory) on Taka production</span>
                  </label>
                  <label className="flex items-center gap-2 rounded border px-2.5 py-1.5 cursor-pointer hover:bg-muted/40">
                    <input
                      type="checkbox"
                      checked={prefsForm.autoRoundOff}
                      onChange={(e) =>
                        setPrefsForm((p) => ({ ...p, autoRoundOff: e.target.checked }))
                      }
                    />
                    <span>Auto Round-Off Invoice & Challan Grand Totals</span>
                  </label>
                </div>
              </div>
            </div>

            <div className="flex justify-end border-t pt-3">
              <Button type="submit" size="sm" disabled={savingPrefs}>
                {savingPrefs ? "Saving Customization..." : "Save App Customization & Features"}
              </Button>
            </div>
          </div>
        </form>

        {/* Staff & Role Access Control */}
        <div className="rounded-lg border bg-card p-4 space-y-4 text-xs">
          <div className="flex items-center gap-2 font-semibold text-sm border-b pb-2">
            <Shield className="h-4 w-4 text-primary" /> Staff Roles & Workspace Access Control
          </div>
          <form onSubmit={addStaff} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            <Input
              value={staffUid}
              onChange={(e) => setStaffUid(e.target.value)}
              placeholder="Staff Firebase UID"
              className="h-8 text-xs font-mono"
            />
            <Input
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              placeholder="Full Name"
              className="h-8 text-xs"
            />
            <Input
              type="email"
              value={staffEmail}
              onChange={(e) => setStaffEmail(e.target.value)}
              placeholder="Email"
              className="h-8 text-xs"
            />
            <select
              value={staffRole}
              onChange={(e) => setStaffRole(e.target.value as StaffRole)}
              className="h-8 rounded border bg-background px-2 text-xs"
            >
              <option value="admin">Admin</option>
              <option value="manager">Manager</option>
              <option value="accountant">Accountant</option>
              <option value="operator">Operator</option>
              <option value="viewer">Viewer (Read-Only)</option>
            </select>
            <div className="flex gap-1">
              <Input
                value={staffDept}
                onChange={(e) => setStaffDept(e.target.value)}
                placeholder="Dept"
                className="h-8 text-xs"
              />
              <Button type="submit" size="sm" className="h-8 text-xs shrink-0">
                Add
              </Button>
            </div>
          </form>

          <table className="w-full text-xs border">
            <thead className="bg-muted/40 border-b">
              <tr>
                <th className="p-2 text-left">UID</th>
                <th className="p-2 text-left">Name</th>
                <th className="p-2 text-left">Email</th>
                <th className="p-2 text-left">Role</th>
                <th className="p-2 text-left">Department</th>
                <th className="p-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {staff.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-4 text-center text-muted-foreground">
                    Owner has full admin access. Add staff members above by their Firebase UID.
                  </td>
                </tr>
              ) : (
                staff.map((s) => (
                  <tr key={s.uid}>
                    <td className="p-2 font-mono">{s.uid}</td>
                    <td className="p-2 font-medium">{s.displayName}</td>
                    <td className="p-2">{s.email}</td>
                    <td className="p-2 capitalize">{s.role}</td>
                    <td className="p-2">{s.department || "—"}</td>
                    <td className="p-2 text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-destructive"
                        onClick={() =>
                          void deleteStaffMember(s.uid).catch((err) =>
                            toast.error(err instanceof Error ? err.message : "Delete failed"),
                          )
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // =========================================================================
  // BACKUP, RESTORE & AUDIT TRAIL
  // =========================================================================
  const auditLogs = operations
    .filter((o) => o.opType === "audit_log")
    .sort((a, b) => b.opDate.localeCompare(a.opDate));

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as {
        masters?: typeof masters;
        beams?: typeof beams;
        takas?: typeof takas;
      };
      await restoreSnapshot(parsed);
    } catch {
      toast.error("Invalid JSON backup file");
    }
    e.target.value = "";
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border bg-card p-4 space-y-3 text-xs">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <DatabaseBackup className="h-4 w-4 text-primary" /> Full Database Backup & Restore
        </div>
        <p className="text-muted-foreground">
          Download a complete snapshot of Masters, Vouchers, Beams, Takas, Stock Ledger,
          Double-Entry Ledger, and Operations in JSON or Excel formats.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            className="h-8 text-xs gap-1"
            onClick={() =>
              downloadJSON(`loomledger_backup_${todayISO()}`, {
                exportedAt: new Date().toISOString(),
                workspace,
                companies,
                activeCompanyId: activeCompany.id,
                masters,
                vouchers: allVouchers,
                beams,
                takas,
                stockLedger,
                ledgerEntries: allLedgerEntries,
                operations,
              })
            }
          >
            <Download className="h-3.5 w-3.5" /> Download Full JSON Backup
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            onClick={() =>
              downloadExcel(
                `loomledger_vouchers_${todayISO()}`,
                "Vouchers",
                ["Date", "Type", "Voucher No", "Party", "Grand Total", "Paid", "Balance", "Status"],
                vouchers.map((v) => [
                  v.voucherDate,
                  v.voucherType,
                  v.voucherNumber,
                  v.partyName || "",
                  v.grandTotal,
                  v.paidAmount,
                  v.balanceAmount,
                  v.status,
                ]),
              )
            }
          >
            Export All Vouchers (Excel)
          </Button>
          <label className="inline-flex items-center gap-1.5 rounded-md border px-3 h-8 text-xs font-medium cursor-pointer hover:bg-muted">
            <FileUp className="h-3.5 w-3.5" />
            Restore JSON Snapshot
            <input type="file" accept=".json" className="hidden" onChange={handleRestoreFile} />
          </label>
          <a
            href="/loomledger_supabase_schema.sql"
            download="loomledger_supabase_schema.sql"
            className="inline-flex items-center gap-1.5 rounded-md border border-primary/40 bg-primary/5 text-primary px-3 h-8 text-xs font-medium hover:bg-primary/10"
          >
            <FileDown className="h-3.5 w-3.5" />
            Download SQL Schema (Supabase)
          </a>
        </div>
      </div>

      {/* Audit Trail */}
      <div className="rounded-lg border bg-card overflow-x-auto">
        <div className="border-b p-3 text-xs font-semibold">
          Audit Trail & Transaction History ({auditLogs.length})
        </div>
        <table className="w-full text-xs">
          <thead className="bg-muted/40 border-b text-muted-foreground">
            <tr>
              <th className="p-2.5 text-left">Date</th>
              <th className="p-2.5 text-left">Action</th>
              <th className="p-2.5 text-left">User</th>
              <th className="p-2.5 text-left">Summary</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {auditLogs.slice(0, 100).map((a) => (
              <tr key={a.id}>
                <td className="p-2.5 font-mono">{a.opDate}</td>
                <td className="p-2.5 font-mono font-medium">{a.refNumber}</td>
                <td className="p-2.5 text-muted-foreground">
                  {String(a.details["userEmail"] || "")}
                </td>
                <td className="p-2.5">{String(a.details["summary"] || "")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
