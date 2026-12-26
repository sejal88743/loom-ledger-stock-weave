import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Download,
  FileDown,
  FileUp,
  MessageSquare,
  Plus,
  Printer,
  Search,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { todayISO, useERP } from "@/contexts/ERPContext";
import {
  CHARGES_MST_DEFINITIONS,
  computeChargesMst,
  computeOverdueInterest,
  computeVat201NetPayable,
  DEFAULT_INTEREST_RATE_MONTHLY_PCT,
  formatDrCrBalance,
  formatINR,
  formatNumber,
  getNewtechLedTypeCode,
  getNewtechLegacySalesMapping,
  mapAccountGroupToNewtechCode,
  NEWTECH_GROUP_MST,
  resolvePartyWhatsAppNumber,
  resolveVoucherDueDate,
  round2,
} from "@/lib/erp-math";
import {
  downloadCSV,
  downloadExcel,
  downloadJSON,
  parseCSV,
  triggerPrint,
} from "@/lib/export-utils";
import {
  buildTableReportPdfFile,
  buildVoucherPdfFile,
  downloadPdfFile,
  sendPdfViaWhatsApp,
} from "@/lib/pdf-utils";
import type { VoucherLineItem, VoucherType } from "@/types/erp";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type FinanceMode = "receipt" | "payment" | "accounts" | "gst";

export const FinanceGSTModule: React.FC<{ mode: FinanceMode }> = ({ mode }) => {
  const {
    workspace,
    masters,
    vouchers,
    ledgerEntries,
    operations,
    appPrefs,
    nextVoucherNumber,
    saveVoucher,
    cancelVoucher,
    updateVoucherInterestStatus,
    saveOperation,
    toggleLedgerReconciled,
  } = useERP();

  // Receipt / Payment state
  const [rpTab, setRpTab] = useState<"register" | "entry">("register");
  const [partyId, setPartyId] = useState("");
  const [partyName, setPartyName] = useState("");
  const [voucherDate, setVoucherDate] = useState(todayISO());
  const [voucherNumber, setVoucherNumber] = useState("");
  const [amount, setAmount] = useState(0);
  const [payMode, setPayMode] = useState<"Cash" | "Bank" | "Cheque" | "NEFT" | "RTGS" | "UPI">(
    "Bank",
  );
  const [accountName, setAccountName] = useState("Main Bank Account");
  const [utrChequeNo, setUtrChequeNo] = useState("");
  const [discountAmt, setDiscountAmt] = useState(0);
  const [tdsAmount, setTdsAmount] = useState(0);
  const [reference, setReference] = useState("");
  const [remarks, setRemarks] = useState("");
  const [allocations, setAllocations] = useState<Record<string, number>>({});
  const [interestRatePct, setInterestRatePct] = useState(DEFAULT_INTEREST_RATE_MONTHLY_PCT);
  const [interestStatus, setInterestStatus] = useState<"pending" | "paid" | "none">("pending");
  const [interestAmountOverride, setInterestAmountOverride] = useState<number | "">("");
  const [interestPaidAmount, setInterestPaidAmount] = useState(0);
  const [saving, setSaving] = useState(false);

  // Accounts sub-tab state
  const [acctTab, setAcctTab] = useState<
    | "entry"
    | "coa"
    | "cash_bank"
    | "bank_reco"
    | "daybook"
    | "trial_balance"
    | "pnl"
    | "balance_sheet"
    | "cash_flow"
    | "outstanding"
  >("trial_balance");
  const [acctVType, setAcctVType] = useState<
    "journal" | "contra" | "debit_note" | "credit_note" | "expense" | "income" | "opening_balance"
  >("expense");
  const [debitAccount, setDebitAccount] = useState("Mill Power & Electricity");
  const [creditAccount, setCreditAccount] = useState("Main Bank Account");
  const [acctHead, setAcctHead] = useState("Mill Maintenance");
  const [acctAmount, setAcctAmount] = useState(0);
  const [acctPartyId, setAcctPartyId] = useState("");
  const [acctNarration, setAcctNarration] = useState("");
  const [acctSearch, setAcctSearch] = useState("");

  // GST sub-tab state
  const [gstTab, setGstTab] = useState<
    "overview" | "gstr1" | "gstr2_reco" | "gstr3b" | "hsn" | "registers" | "charges_engine"
  >("overview");
  const [gstMonth, setGstMonth] = useState(todayISO().slice(0, 7));
  const [dutyGross, setDutyGross] = useState(100000);
  const [dutyRates, setDutyRates] = useState<Record<number, number>>({
    1: 12,
    3: 1,
    4: 2,
    5: 1,
    6: 2,
    11: 5,
    12: 10,
    13: 0,
    14: 12,
    15: 2,
    16: 2,
    17: 1,
    18: 2,
    19: 1,
    20: 4,
  });
  const [dutyFlats, setDutyFlats] = useState<Record<number, number>>({
    7: 0,
    8: 0,
    9: 0,
    10: 0,
    21: 0,
  });
  const [emulateCvdSwap, setEmulateCvdSwap] = useState(false);

  useEffect(() => {
    if (mode === "receipt" || mode === "payment") {
      setRpTab("register");
      setVoucherNumber(nextVoucherNumber(mode === "receipt" ? "REC" : "PAY", mode));
      setPartyId("");
      setPartyName("");
      setAmount(0);
      setDiscountAmt(0);
      setTdsAmount(0);
      setAllocations({});
      setInterestRatePct(DEFAULT_INTEREST_RATE_MONTHLY_PCT);
      setInterestStatus("pending");
      setInterestAmountOverride("");
      setInterestPaidAmount(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const parties = useMemo(
    () => masters.filter((m) => m.masterType === "party" && m.active),
    [masters],
  );
  const bankCashAccounts = useMemo(
    () =>
      masters.filter(
        (m) => (m.masterType === "bank" || m.masterType === "cash_account") && m.active,
      ),
    [masters],
  );

  // Open invoices for Receipt / Payment bill-wise adjustment
  const openInvoicesForParty = useMemo(() => {
    if (!partyId || (mode !== "receipt" && mode !== "payment")) return [];
    const targetType: VoucherType = mode === "receipt" ? "sales" : "purchase";
    return vouchers.filter(
      (v) =>
        v.partyId === partyId &&
        v.voucherType === targetType &&
        v.status !== "cancelled" &&
        v.status !== "draft" &&
        v.balanceAmount > 0.01,
    );
  }, [mode, partyId, vouchers]);

  const selectedParty = useMemo(() => parties.find((p) => p.id === partyId), [parties, partyId]);

  const invoiceInterestInfo = useMemo(() => {
    const map = new Map<
      string,
      { dueDate: string; overdueDays: number; interestAmount: number; principalBasis: number }
    >();
    let totalAutoInterest = 0;
    let maxOverdueDays = 0;

    for (const inv of openInvoicesForParty) {
      const dueDate = resolveVoucherDueDate(inv, selectedParty);
      const alloc = Number(allocations[inv.id] ?? 0);
      const principalBasis = alloc > 0 ? alloc : inv.balanceAmount;
      const calc = computeOverdueInterest({
        principal: principalBasis,
        dueDate,
        asOfDate: voucherDate,
        monthlyRatePct: interestRatePct,
      });
      map.set(inv.id, {
        dueDate,
        overdueDays: calc.overdueDays,
        interestAmount: calc.interestAmount,
        principalBasis,
      });
      totalAutoInterest = round2(totalAutoInterest + calc.interestAmount);
      if (calc.overdueDays > maxOverdueDays) maxOverdueDays = calc.overdueDays;
    }

    return { map, totalAutoInterest, maxOverdueDays };
  }, [allocations, interestRatePct, openInvoicesForParty, selectedParty, voucherDate]);

  const effectiveInterestAmt =
    interestAmountOverride !== ""
      ? Math.max(0, round2(Number(interestAmountOverride)))
      : invoiceInterestInfo.totalAutoInterest;

  const autoAllocateBills = (totalAmt: number) => {
    let rem = round2(totalAmt + discountAmt + tdsAmount);
    const next: Record<string, number> = {};
    for (const inv of openInvoicesForParty) {
      if (rem <= 0) break;
      const take = Math.min(rem, inv.balanceAmount);
      next[inv.id] = round2(take);
      rem = round2(rem - take);
    }
    setAllocations(next);
  };

  const handleSaveReceiptPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode !== "receipt" && mode !== "payment") return;
    if (!partyId) {
      toast.error("Select a party");
      return;
    }
    if (amount <= 0) {
      toast.error("Enter a valid amount > 0");
      return;
    }

    const totalSettlement = round2(amount + discountAmt + tdsAmount);
    const hasInterest = effectiveInterestAmt > 0 || invoiceInterestInfo.maxOverdueDays > 0;
    const finalInterestStatus: "pending" | "paid" | "none" =
      interestStatus === "none" ? "none" : hasInterest ? interestStatus : "none";
    const finalInterestPaid =
      finalInterestStatus === "paid"
        ? round2(interestPaidAmount > 0 ? interestPaidAmount : effectiveInterestAmt)
        : 0;

    const allocEntries = Object.entries(allocations).filter(([, amt]) => amt > 0);
    const adjustedInvoices = allocEntries.map(([voucherId, amt], idx) => {
      const info = invoiceInterestInfo.map.get(voucherId);
      const invIntAmt =
        invoiceInterestInfo.totalAutoInterest > 0 && info
          ? round2(
              (info.interestAmount / invoiceInterestInfo.totalAutoInterest) * effectiveInterestAmt,
            )
          : idx === 0
            ? effectiveInterestAmt
            : 0;
      const invIntPaid =
        finalInterestStatus === "paid" && effectiveInterestAmt > 0
          ? round2((invIntAmt / effectiveInterestAmt) * finalInterestPaid)
          : 0;
      return {
        voucherId,
        amount: round2(amt),
        ...(finalInterestStatus !== "none" || info?.overdueDays
          ? {
              interestStatus: finalInterestStatus,
              interestAmount: invIntAmt,
              interestPaidAmount: invIntPaid,
              overdueDays: info?.overdueDays ?? 0,
            }
          : {}),
      };
    });

    setSaving(true);
    try {
      await saveVoucher({
        voucherType: mode,
        voucherNumber: voucherNumber || nextVoucherNumber(mode === "receipt" ? "REC" : "PAY", mode),
        voucherDate,
        partyId,
        partyName,
        status: "posted",
        grandTotal: totalSettlement,
        paidAmount: totalSettlement,
        balanceAmount: 0,
        adjustedInvoices,
        details: {
          paymentMode: payMode === "Cash" ? "Cash" : "Bank",
          instrumentMode: payMode,
          accountName,
          utrChequeNo,
          reference,
          remarks,
          ...(mode === "receipt"
            ? { discountAllowed: discountAmt }
            : { discountReceived: discountAmt }),
          tdsAmount,
          adjustedCount: adjustedInvoices.length,
          adjustedInvoiceIds: adjustedInvoices.map((a) => a.voucherId),
          interestStatus: finalInterestStatus,
          interestPaid: finalInterestStatus === "paid",
          interestRatePctPerMonth: interestRatePct,
          interestAmount: effectiveInterestAmt,
          interestPaidAmount: finalInterestPaid,
          overdueDays: invoiceInterestInfo.maxOverdueDays,
        },
      });
      toast.success(`${mode === "receipt" ? "Receipt" : "Payment"} posted & ledger updated`);
      setRpTab("register");
      setVoucherNumber(nextVoucherNumber(mode === "receipt" ? "REC" : "PAY", mode));
      setAmount(0);
      setDiscountAmt(0);
      setTdsAmount(0);
      setAllocations({});
      setInterestRatePct(DEFAULT_INTEREST_RATE_MONTHLY_PCT);
      setInterestStatus("pending");
      setInterestAmountOverride("");
      setInterestPaidAmount(0);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to post");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAccountVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (acctAmount <= 0) {
      toast.error("Enter amount > 0");
      return;
    }
    const party = parties.find((p) => p.id === acctPartyId);
    setSaving(true);
    try {
      const vNum = nextVoucherNumber(acctVType.slice(0, 3).toUpperCase(), acctVType);
      await saveVoucher({
        voucherType: acctVType,
        voucherNumber: vNum,
        voucherDate,
        ...(party ? { partyId: party.id, partyName: party.name } : {}),
        status: "posted",
        grandTotal: round2(acctAmount),
        paidAmount: round2(acctAmount),
        balanceAmount: 0,
        details: {
          paymentMode: creditAccount.toLowerCase().includes("cash") ? "Cash" : "Bank",
          accountName: creditAccount,
          accountHead: acctHead,
          debitAccount,
          creditAccount,
          remarks: acctNarration,
        },
      });
      toast.success(`Posted ${vNum}`);
      setAcctAmount(0);
      setAcctNarration("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save accounting entry");
    } finally {
      setSaving(false);
    }
  };

  // Accounting aggregations
  const accountingSummary = useMemo(() => {
    const map = new Map<
      string,
      { code: string; name: string; group: string; debit: number; credit: number }
    >();
    let totalDebit = 0;
    let totalCredit = 0;

    for (const le of ledgerEntries) {
      totalDebit = round2(totalDebit + le.debit);
      totalCredit = round2(totalCredit + le.credit);
      const prev = map.get(le.accountCode) ?? {
        code: le.accountCode,
        name: le.accountName,
        group: le.accountGroup,
        debit: 0,
        credit: 0,
      };
      prev.debit = round2(prev.debit + le.debit);
      prev.credit = round2(prev.credit + le.credit);
      map.set(le.accountCode, prev);
    }

    const accounts = Array.from(map.values()).sort((a, b) => a.code.localeCompare(b.code));
    const salesTotal = accounts
      .filter((a) => a.group === "Sales Accounts" || a.group === "Indirect Income")
      .reduce((s, a) => s + (a.credit - a.debit), 0);
    const expenseTotal = accounts
      .filter((a) => a.group === "Direct Expenses" || a.group === "Indirect Expenses")
      .reduce((s, a) => s + (a.debit - a.credit), 0);
    const netProfit = round2(salesTotal - expenseTotal);

    const cashEntries = ledgerEntries
      .filter((l) => l.accountGroup === "Cash" || l.accountGroup === "Bank")
      .sort((a, b) => a.entryDate.localeCompare(b.entryDate));

    const openReceivables = vouchers.filter(
      (v) => v.voucherType === "sales" && v.status !== "cancelled" && v.balanceAmount > 0.01,
    );
    const openPayables = vouchers.filter(
      (v) => v.voucherType === "purchase" && v.status !== "cancelled" && v.balanceAmount > 0.01,
    );

    return {
      accounts,
      totalDebit,
      totalCredit,
      salesTotal: round2(salesTotal),
      expenseTotal: round2(expenseTotal),
      netProfit,
      cashEntries,
      openReceivables,
      openPayables,
    };
  }, [ledgerEntries, vouchers]);

  // GST aggregations & GSTR-2A/2B Reconciliation
  const gstData = useMemo(() => {
    const active = vouchers.filter(
      (v) =>
        v.status !== "cancelled" &&
        v.status !== "draft" &&
        (!gstMonth || v.voucherDate.startsWith(gstMonth)),
    );
    const sales = active.filter((v) => v.voucherType === "sales");
    const purchases = active.filter((v) => v.voucherType === "purchase");
    const notes = active.filter(
      (v) =>
        v.voucherType === "sales_return" ||
        v.voucherType === "purchase_return" ||
        v.voucherType === "credit_note" ||
        v.voucherType === "debit_note",
    );

    const sumTax = (list: typeof active) => ({
      taxable: round2(
        list.reduce((s, v) => s + Number(v.details["taxableValue"] ?? v.grandTotal), 0),
      ),
      cgst: round2(list.reduce((s, v) => s + Number(v.details["cgstTotal"] ?? 0), 0)),
      sgst: round2(list.reduce((s, v) => s + Number(v.details["sgstTotal"] ?? 0), 0)),
      igst: round2(list.reduce((s, v) => s + Number(v.details["igstTotal"] ?? 0), 0)),
      total: round2(list.reduce((s, v) => s + v.grandTotal, 0)),
    });

    const outTax = sumTax(sales);
    const inItc = sumTax(purchases);
    const netPayable = round2(
      outTax.cgst + outTax.sgst + outTax.igst - (inItc.cgst + inItc.sgst + inItc.igst),
    );

    // HSN Summary
    const hsnMap = new Map<
      string,
      {
        hsn: string;
        qty: number;
        taxable: number;
        cgst: number;
        sgst: number;
        igst: number;
        total: number;
      }
    >();
    for (const v of [...sales, ...purchases]) {
      const items = (v.details["items"] as VoucherLineItem[] | undefined) ?? [];
      for (const it of items) {
        const hsn = it.hsn || "UNSPECIFIED";
        const prev = hsnMap.get(hsn) ?? {
          hsn,
          qty: 0,
          taxable: 0,
          cgst: 0,
          sgst: 0,
          igst: 0,
          total: 0,
        };
        prev.qty = round2(prev.qty + (it.meter || it.qty));
        prev.taxable = round2(prev.taxable + it.taxableAmount);
        prev.cgst = round2(prev.cgst + it.cgst);
        prev.sgst = round2(prev.sgst + it.sgst);
        prev.igst = round2(prev.igst + it.igst);
        prev.total = round2(prev.total + it.netAmount);
        hsnMap.set(hsn, prev);
      }
    }

    // GSTR-2A / 2B Portal Reconciliation
    const portalRecords = operations.filter((op) => op.opType === "gst_portal_record");
    const recoRows = portalRecords.map((pr) => {
      const pInv = String(pr.details["invNo"] || pr.refNumber || "").trim();
      const pGstin = String(pr.details["gstin"] || "")
        .trim()
        .toUpperCase();
      const pVal = round2(Number(pr.details["totalValue"] ?? pr.details["taxable"] ?? 0));

      const matchedBook = purchases.find((b) => {
        const bInv = String(b.details["supplierInvNo"] || b.voucherNumber || "").trim();
        const bGstin = String(b.details["partyGstin"] || "")
          .trim()
          .toUpperCase();
        return bInv.toLowerCase() === pInv.toLowerCase() && (!pGstin || bGstin === pGstin);
      });

      const booksValue = matchedBook ? matchedBook.grandTotal : 0;
      const diff = round2(booksValue - pVal);
      const matchStatus = !matchedBook
        ? "Missing in Books"
        : Math.abs(diff) <= 1
          ? "Matched"
          : "Mismatch";

      return {
        id: pr.id,
        gstin: pGstin || "—",
        partyName: String(pr.details["partyName"] || matchedBook?.partyName || "—"),
        invNo: pInv,
        invDate: pr.opDate,
        taxable: round2(Number(pr.details["taxable"] ?? 0)),
        cgst: round2(Number(pr.details["cgst"] ?? 0)),
        sgst: round2(Number(pr.details["sgst"] ?? 0)),
        igst: round2(Number(pr.details["igst"] ?? 0)),
        booksValue,
        portalValue: pVal,
        diff,
        matchStatus,
      };
    });

    // Purchases missing in Portal
    for (const b of purchases) {
      const bInv = String(b.details["supplierInvNo"] || b.voucherNumber)
        .trim()
        .toLowerCase();
      const foundInPortal = portalRecords.some(
        (pr) =>
          String(pr.details["invNo"] || pr.refNumber || "")
            .trim()
            .toLowerCase() === bInv,
      );
      if (!foundInPortal) {
        recoRows.push({
          id: `book_${b.id}`,
          gstin: String(b.details["partyGstin"] || "—"),
          partyName: b.partyName || "—",
          invNo: String(b.details["supplierInvNo"] || b.voucherNumber),
          invDate: b.voucherDate,
          taxable: Number(b.details["taxableValue"] ?? 0),
          cgst: Number(b.details["cgstTotal"] ?? 0),
          sgst: Number(b.details["sgstTotal"] ?? 0),
          igst: Number(b.details["igstTotal"] ?? 0),
          booksValue: b.grandTotal,
          portalValue: 0,
          diff: b.grandTotal,
          matchStatus: "Missing in Portal",
        });
      }
    }

    return {
      sales,
      purchases,
      notes,
      outTax,
      inItc,
      netPayable,
      hsnList: Array.from(hsnMap.values()),
      recoRows,
    };
  }, [gstMonth, operations, vouchers]);

  const handleImportGst2b = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    let count = 0;
    try {
      if (file.name.toLowerCase().endsWith(".json")) {
        const json = JSON.parse(text) as Array<Record<string, unknown>>;
        const list = Array.isArray(json) ? json : [];
        for (const r of list.slice(0, 50)) {
          await saveOperation({
            opType: "gst_portal_record",
            refNumber: String(r["invNo"] || r["inum"] || `2B-${Date.now()}`).slice(0, 64),
            opDate: String(r["invDate"] || r["idt"] || todayISO()).slice(0, 10),
            status: "Imported",
            details: {
              gstin: String(r["gstin"] || r["ctin"] || ""),
              partyName: String(r["partyName"] || ""),
              invNo: String(r["invNo"] || r["inum"] || ""),
              taxable: Number(r["taxable"] ?? r["txval"] ?? 0),
              cgst: Number(r["cgst"] ?? r["camt"] ?? 0),
              sgst: Number(r["sgst"] ?? r["samt"] ?? 0),
              igst: Number(r["igst"] ?? r["iamt"] ?? 0),
              totalValue: Number(r["totalValue"] ?? r["val"] ?? 0),
            },
          });
          count++;
        }
      } else {
        const { rows } = parseCSV(text);
        for (const r of rows.slice(0, 50)) {
          await saveOperation({
            opType: "gst_portal_record",
            refNumber: (r["Inv No"] || r["invNo"] || `2B-${Date.now()}`).slice(0, 64),
            opDate: (r["Inv Date"] || r["invDate"] || todayISO()).slice(0, 10),
            status: "Imported",
            details: {
              gstin: r["GSTIN"] || r["gstin"] || "",
              partyName: r["Party Name"] || r["partyName"] || "",
              invNo: r["Inv No"] || r["invNo"] || "",
              taxable: Number(r["Taxable"] ?? 0),
              cgst: Number(r["CGST"] ?? 0),
              sgst: Number(r["SGST"] ?? 0),
              igst: Number(r["IGST"] ?? 0),
              totalValue: Number(r["Total"] ?? r["Portal Value"] ?? 0),
            },
          });
          count++;
        }
      }
      toast.success(`Imported ${count} GSTR-2A/2B portal records for reconciliation`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to parse GSTR-2B file");
    }
    e.target.value = "";
  };

  // =========================================================================
  // RENDER: RECEIPT / PAYMENT
  // =========================================================================
  if (mode === "receipt" || mode === "payment") {
    const rpVouchers = vouchers
      .filter((v) => v.voucherType === mode)
      .sort((a, b) => b.voucherDate.localeCompare(a.voucherDate));

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3 no-print">
          <div className="flex gap-1.5">
            <Button
              variant={rpTab === "register" ? "default" : "outline"}
              size="sm"
              className="h-8 text-xs"
              onClick={() => setRpTab("register")}
            >
              {mode === "receipt" ? "Receipt" : "Payment"} Register ({rpVouchers.length})
            </Button>
            <Button
              variant={rpTab === "entry" ? "default" : "outline"}
              size="sm"
              className="h-8 text-xs gap-1"
              onClick={() => setRpTab("entry")}
            >
              <Plus className="h-3.5 w-3.5" /> New {mode === "receipt" ? "Receipt" : "Payment"}
            </Button>
          </div>
          <div className="flex gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1"
              onClick={() =>
                downloadExcel(
                  `${mode}_register`,
                  mode,
                  [
                    "Date",
                    "Voucher",
                    "Party",
                    "Mode",
                    "Ref/UTR",
                    "Amount",
                    "Interest",
                    "Interest Status",
                    "Status",
                  ],
                  rpVouchers.map((v) => [
                    v.voucherDate,
                    v.voucherNumber,
                    v.partyName || "",
                    String(v.details["instrumentMode"] || ""),
                    String(v.details["utrChequeNo"] || ""),
                    v.grandTotal,
                    Number(v.details["interestAmount"] ?? 0),
                    String(v.details["interestStatus"] || "none").toUpperCase(),
                    v.status,
                  ]),
                )
              }
            >
              <Download className="h-3.5 w-3.5" /> Excel
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1"
              onClick={() => {
                const file = buildTableReportPdfFile({
                  title: `${mode.toUpperCase()} REGISTER`,
                  companyName: workspace?.companyName,
                  accentHex: appPrefs.primaryColor,
                  headers: [
                    "Date",
                    "Voucher",
                    "Party",
                    "Mode",
                    "Ref/UTR",
                    "Amount",
                    "Interest",
                    "Int. Status",
                    "Status",
                  ],
                  rows: rpVouchers.map((v) => [
                    v.voucherDate,
                    v.voucherNumber,
                    v.partyName || "",
                    String(v.details["instrumentMode"] || ""),
                    String(v.details["utrChequeNo"] || ""),
                    v.grandTotal,
                    Number(v.details["interestAmount"] ?? 0),
                    String(v.details["interestStatus"] || "none").toUpperCase(),
                    v.status,
                  ]),
                  filename: `${mode}_register_${todayISO()}`,
                });
                downloadPdfFile(file);
                toast.success(`Downloaded ${file.name}`);
              }}
            >
              <FileDown className="h-3.5 w-3.5" /> PDF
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

        {rpTab === "entry" ? (
          <form
            onSubmit={handleSaveReceiptPayment}
            className="rounded-lg border bg-card p-4 space-y-4 text-xs"
          >
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <Label className="text-xs">Voucher No</Label>
                <Input
                  value={voucherNumber}
                  onChange={(e) => setVoucherNumber(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">Date</Label>
                <Input
                  type="date"
                  value={voucherDate}
                  onChange={(e) => setVoucherDate(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div className="col-span-2">
                <Label className="text-xs">Party *</Label>
                <select
                  value={partyId}
                  onChange={(e) => {
                    const p = parties.find((x) => x.id === e.target.value);
                    setPartyId(e.target.value);
                    setPartyName(p?.name || "");
                    setAllocations({});
                  }}
                  className="h-8 w-full rounded border bg-background px-2 text-xs"
                >
                  <option value="">-- Select Party --</option>
                  {parties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label className="text-xs">Amount *</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(Number(e.target.value))}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">Payment Mode</Label>
                <select
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value as typeof payMode)}
                  className="h-8 w-full rounded border bg-background px-2 text-xs"
                >
                  <option value="Bank">Bank Transfer</option>
                  <option value="Cash">Cash</option>
                  <option value="Cheque">Cheque</option>
                  <option value="NEFT">NEFT</option>
                  <option value="RTGS">RTGS</option>
                  <option value="UPI">UPI</option>
                </select>
              </div>
              <div>
                <Label className="text-xs">Cash / Bank Account</Label>
                <Input
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  list="ll_accts"
                  className="h-8 text-xs"
                />
                <datalist id="ll_accts">
                  {bankCashAccounts.map((a) => (
                    <option key={a.id} value={a.name} />
                  ))}
                </datalist>
              </div>
              <div>
                <Label className="text-xs">UTR / Cheque No</Label>
                <Input
                  value={utrChequeNo}
                  onChange={(e) => setUtrChequeNo(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">
                  {mode === "receipt" ? "Discount Allowed" : "Discount Received"}
                </Label>
                <Input
                  type="number"
                  step="0.01"
                  value={discountAmt}
                  onChange={(e) => setDiscountAmt(Number(e.target.value))}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">TDS Amount</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={tdsAmount}
                  onChange={(e) => setTdsAmount(Number(e.target.value))}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">Reference / Attachment Ref</Label>
                <Input
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Remarks</Label>
                <Input
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
            </div>

            {/* Bill-wise Adjustment Table */}
            <div className="space-y-2 border-t pt-3">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold">
                  Bill-wise Invoice Adjustment ({openInvoicesForParty.length} Pending Bills)
                </h3>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => autoAllocateBills(amount)}
                >
                  Auto-Adjust FIFO
                </Button>
              </div>
              <div className="rounded border overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted/40 border-b">
                    <tr>
                      <th className="p-2 text-left">Bill Date</th>
                      <th className="p-2 text-left">Due Date</th>
                      <th className="p-2 text-left">Bill No</th>
                      <th className="p-2 text-right">Bill Total</th>
                      <th className="p-2 text-right">Balance Due</th>
                      <th className="p-2 text-right">Overdue Days</th>
                      <th className="p-2 text-right">Interest ({interestRatePct}%/mo)</th>
                      <th className="p-2 text-right w-40">Adjust Now</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {openInvoicesForParty.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="p-4 text-center text-muted-foreground">
                          No pending bills for selected party (will post as Advance / On-Account).
                        </td>
                      </tr>
                    ) : (
                      openInvoicesForParty.map((inv) => {
                        const info = invoiceInterestInfo.map.get(inv.id);
                        return (
                          <tr key={inv.id}>
                            <td className="p-2 font-mono">{inv.voucherDate}</td>
                            <td className="p-2 font-mono text-muted-foreground">
                              {info?.dueDate || "—"}
                            </td>
                            <td className="p-2 font-mono">{inv.voucherNumber}</td>
                            <td className="p-2 text-right font-mono">
                              {formatINR(inv.grandTotal)}
                            </td>
                            <td className="p-2 text-right font-mono">
                              {formatINR(inv.balanceAmount)}
                            </td>
                            <td
                              className={`p-2 text-right font-mono ${
                                (info?.overdueDays ?? 0) > 0
                                  ? "font-semibold text-amber-600 dark:text-amber-400"
                                  : "text-muted-foreground"
                              }`}
                            >
                              {info?.overdueDays ?? 0}d
                            </td>
                            <td className="p-2 text-right font-mono">
                              {(info?.interestAmount ?? 0) > 0
                                ? formatINR(info?.interestAmount ?? 0)
                                : "—"}
                            </td>
                            <td className="p-2">
                              <Input
                                type="number"
                                step="0.01"
                                max={inv.balanceAmount}
                                value={allocations[inv.id] ?? 0}
                                onChange={(e) =>
                                  setAllocations((p) => ({
                                    ...p,
                                    [inv.id]: Math.min(inv.balanceAmount, Number(e.target.value)),
                                  }))
                                }
                                className="h-7 text-right font-mono text-xs"
                              />
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Overdue Interest Tracking */}
            <div className="rounded-lg border bg-muted/20 p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">
                  Interest Tracking ({interestRatePct}% / Month after Due Days)
                </h3>
                <span className="text-[11px] font-mono text-muted-foreground">
                  Auto-calculated overdue interest:{" "}
                  {formatINR(invoiceInterestInfo.totalAutoInterest)}
                  {invoiceInterestInfo.maxOverdueDays > 0
                    ? ` (max ${invoiceInterestInfo.maxOverdueDays} overdue days)`
                    : " (no overdue days)"}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <Label className="text-xs">Monthly Rate (%)</Label>
                  <Input
                    type="number"
                    step="0.1"
                    min="0"
                    value={interestRatePct}
                    onChange={(e) => setInterestRatePct(Math.max(0, Number(e.target.value)))}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs">Interest Amount (Auto / Custom)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={
                      interestAmountOverride === ""
                        ? invoiceInterestInfo.totalAutoInterest
                        : interestAmountOverride
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      setInterestAmountOverride(val === "" ? "" : Math.max(0, Number(val)));
                    }}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs">Interest Status</Label>
                  <select
                    value={interestStatus}
                    onChange={(e) => {
                      const next = e.target.value as "pending" | "paid" | "none";
                      setInterestStatus(next);
                      if (next === "paid" && interestPaidAmount <= 0) {
                        setInterestPaidAmount(effectiveInterestAmt);
                      } else if (next !== "paid") {
                        setInterestPaidAmount(0);
                      }
                    }}
                    className="h-8 w-full rounded border bg-background px-2 text-xs"
                  >
                    <option value="pending">Pending (Not Paid)</option>
                    <option value="paid">{mode === "receipt" ? "Received / Paid" : "Paid"}</option>
                    <option value="none">Not Applicable (No Interest)</option>
                  </select>
                </div>
                {interestStatus === "paid" && (
                  <div>
                    <Label className="text-xs">
                      Interest {mode === "receipt" ? "Received" : "Paid"} Amount
                    </Label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={interestPaidAmount}
                      onChange={(e) => setInterestPaidAmount(Math.max(0, Number(e.target.value)))}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRpTab("register")}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? "Posting..." : "Save & Adjust Bills"}
              </Button>
            </div>
          </form>
        ) : (
          <div className="rounded-lg border bg-card overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/40 border-b text-muted-foreground">
                <tr>
                  <th className="p-2.5 text-left">Date</th>
                  <th className="p-2.5 text-left">Voucher No</th>
                  <th className="p-2.5 text-left">Party</th>
                  <th className="p-2.5 text-left">Mode & Account</th>
                  <th className="p-2.5 text-left">UTR / Cheque</th>
                  <th className="p-2.5 text-right">TDS / Disc</th>
                  <th className="p-2.5 text-right">Total Settled</th>
                  <th className="p-2.5 text-left">Interest</th>
                  <th className="p-2.5 text-left">Status</th>
                  <th className="p-2.5 text-right no-print">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rpVouchers.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="p-8 text-center text-muted-foreground">
                      No {mode} entries recorded yet.
                    </td>
                  </tr>
                ) : (
                  rpVouchers.map((v) => {
                    const intAmt = round2(Number(v.details["interestAmount"] ?? 0));
                    const intStatus = String(v.details["interestStatus"] || "none") as
                      "paid" | "pending" | "none";
                    return (
                      <tr key={v.id}>
                        <td className="p-2.5 font-mono">{v.voucherDate}</td>
                        <td className="p-2.5 font-mono font-medium">{v.voucherNumber}</td>
                        <td className="p-2.5 font-medium">{v.partyName}</td>
                        <td className="p-2.5">
                          {String(v.details["instrumentMode"] || "")} ·{" "}
                          {String(v.details["accountName"] || "")}
                        </td>
                        <td className="p-2.5 font-mono">
                          {String(v.details["utrChequeNo"] || "—")}
                        </td>
                        <td className="p-2.5 text-right font-mono">
                          {formatINR(
                            Number(v.details["tdsAmount"] ?? 0) +
                              Number(
                                v.details["discountAllowed"] ?? v.details["discountReceived"] ?? 0,
                              ),
                          )}
                        </td>
                        <td className="p-2.5 text-right font-mono font-semibold">
                          {formatINR(v.grandTotal)}
                        </td>
                        <td className="p-2.5 whitespace-nowrap">
                          {intStatus === "paid" ? (
                            <span className="font-medium text-emerald-600 dark:text-emerald-400">
                              {formatINR(Number(v.details["interestPaidAmount"] ?? intAmt))} · Paid
                            </span>
                          ) : intStatus === "pending" || intAmt > 0 ? (
                            <span className="font-medium text-amber-600 dark:text-amber-400">
                              {formatINR(intAmt)} · Pending
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="p-2.5 capitalize">{v.status}</td>
                        <td className="p-2.5 text-right no-print whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {v.status !== "cancelled" &&
                              (intStatus === "paid" || intStatus === "pending" || intAmt > 0) && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 px-2 text-[11px]"
                                  onClick={async () => {
                                    const nextStatus = intStatus === "paid" ? "pending" : "paid";
                                    try {
                                      await updateVoucherInterestStatus(
                                        v.id,
                                        nextStatus,
                                        nextStatus === "paid" ? intAmt : 0,
                                      );
                                      toast.success(
                                        `${v.voucherNumber} interest marked ${nextStatus.toUpperCase()}`,
                                      );
                                    } catch (err) {
                                      toast.error(
                                        err instanceof Error ? err.message : "Update failed",
                                      );
                                    }
                                  }}
                                >
                                  {intStatus === "paid" ? "Mark Pending" : "Mark Paid"}
                                </Button>
                              )}
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              title="Download Receipt/Payment PDF"
                              onClick={() => {
                                const partyRec = masters.find(
                                  (m) => m.masterType === "party" && m.id === v.partyId,
                                );
                                const pdf = buildVoucherPdfFile(v, workspace, appPrefs, partyRec);
                                downloadPdfFile(pdf);
                                toast.success(`Downloaded ${pdf.name}`);
                              }}
                            >
                              <FileDown className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-emerald-600"
                              title={`Send PDF on WhatsApp (${
                                resolvePartyWhatsAppNumber(masters, v.partyId, v.partyName)
                                  .display || "No Phone"
                              })`}
                              onClick={() => {
                                const partyRec = masters.find(
                                  (m) => m.masterType === "party" && m.id === v.partyId,
                                );
                                const pdf = buildVoucherPdfFile(v, workspace, appPrefs, partyRec);
                                const wa = resolvePartyWhatsAppNumber(
                                  masters,
                                  v.partyId,
                                  v.partyName,
                                );
                                void sendPdfViaWhatsApp({ pdfFile: pdf, waDigits: wa.waDigits })
                                  .then((res) => {
                                    toast.success(
                                      res.method === "native_share"
                                        ? `Sharing ${pdf.name}`
                                        : `PDF downloaded! Opening WhatsApp ${wa.display || ""} — attach ${pdf.name}`,
                                    );
                                  })
                                  .catch(() => {});
                              }}
                            >
                              <MessageSquare className="h-3.5 w-3.5" />
                            </Button>
                            {v.status !== "cancelled" && (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-destructive"
                                onClick={() =>
                                  void cancelVoucher(v).catch((err) =>
                                    toast.error(
                                      err instanceof Error ? err.message : "Cancel failed",
                                    ),
                                  )
                                }
                              >
                                <XCircle className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // RENDER: ACCOUNTS & FINANCE
  // =========================================================================
  if (mode === "accounts") {
    const filteredEntries = ledgerEntries
      .filter((l) => {
        if (!acctSearch.trim()) return true;
        const q = acctSearch.toLowerCase();
        return (
          l.accountName.toLowerCase().includes(q) ||
          l.voucherNumber.toLowerCase().includes(q) ||
          (l.narration || "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.entryDate.localeCompare(a.entryDate));

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3 no-print">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["trial_balance", "Trial Balance"],
                ["pnl", "Profit & Loss"],
                ["balance_sheet", "Balance Sheet"],
                ["coa", "Chart of Accounts"],
                ["cash_bank", "Cash & Bank Book"],
                ["bank_reco", "Bank Reconciliation"],
                ["daybook", "Day Book"],
                ["cash_flow", "Cash Flow"],
                ["outstanding", "Receivable / Payable"],
                ["entry", "+ Journal / Expense / Contra"],
              ] as const
            ).map(([id, label]) => (
              <Button
                key={id}
                variant={acctTab === id ? "default" : "outline"}
                size="sm"
                className="h-8 text-xs"
                onClick={() => setAcctTab(id)}
              >
                {label}
              </Button>
            ))}
          </div>
          <div className="flex gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1"
              onClick={() => {
                const file = buildTableReportPdfFile({
                  title: `ACCOUNTS — ${acctTab.replace("_", " ").toUpperCase()}`,
                  companyName: workspace?.companyName,
                  accentHex: appPrefs.primaryColor,
                  headers: ["Date", "Voucher", "Account", "Group", "Debit", "Credit"],
                  rows: filteredEntries
                    .slice(0, 200)
                    .map((l) => [
                      l.entryDate,
                      l.voucherNumber,
                      l.accountName,
                      l.accountGroup,
                      l.debit,
                      l.credit,
                    ]),
                  filename: `accounts_${acctTab}_${todayISO()}`,
                });
                downloadPdfFile(file);
                toast.success(`Downloaded ${file.name}`);
              }}
            >
              <FileDown className="h-3.5 w-3.5" /> PDF
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1"
              onClick={() => triggerPrint()}
            >
              <Printer className="h-3.5 w-3.5" /> Print Report
            </Button>
          </div>
        </div>

        {acctTab === "entry" && (
          <form
            onSubmit={handleSaveAccountVoucher}
            className="rounded-lg border bg-card p-4 space-y-4 text-xs"
          >
            <h3 className="text-sm font-semibold">
              Post Accounting Voucher (Journal / Contra / Expense / Income / Debit-Credit Note)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs">Voucher Type</Label>
                <select
                  value={acctVType}
                  onChange={(e) => setAcctVType(e.target.value as typeof acctVType)}
                  className="h-8 w-full rounded border bg-background px-2 text-xs"
                >
                  <option value="expense">Expense Voucher</option>
                  <option value="income">Income Voucher</option>
                  <option value="journal">Journal Voucher (JV)</option>
                  <option value="contra">Contra Voucher (Cash &lt;-&gt; Bank)</option>
                  <option value="debit_note">Debit Note</option>
                  <option value="credit_note">Credit Note</option>
                  <option value="opening_balance">Opening Balance Entry</option>
                </select>
              </div>
              <div>
                <Label className="text-xs">Date</Label>
                <Input
                  type="date"
                  value={voucherDate}
                  onChange={(e) => setVoucherDate(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">Amount *</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={acctAmount}
                  onChange={(e) => setAcctAmount(Number(e.target.value))}
                  className="h-8 text-xs font-mono"
                />
              </div>
              {(acctVType === "expense" || acctVType === "income") && (
                <div>
                  <Label className="text-xs">Account Head</Label>
                  <Input
                    value={acctHead}
                    onChange={(e) => setAcctHead(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
              )}
              <div>
                <Label className="text-xs">Debit Account</Label>
                <Input
                  value={debitAccount}
                  onChange={(e) => setDebitAccount(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Credit / Paid From Account</Label>
                <Input
                  value={creditAccount}
                  onChange={(e) => setCreditAccount(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Party (Optional)</Label>
                <select
                  value={acctPartyId}
                  onChange={(e) => setAcctPartyId(e.target.value)}
                  className="h-8 w-full rounded border bg-background px-2 text-xs"
                >
                  <option value="">-- None --</option>
                  {parties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <Label className="text-xs">Narration</Label>
                <Input
                  value={acctNarration}
                  onChange={(e) => setAcctNarration(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? "Posting..." : "Post Balanced Entry"}
              </Button>
            </div>
          </form>
        )}

        {(acctTab === "trial_balance" || acctTab === "coa") && (
          <div className="space-y-4">
            <div className="rounded-lg border bg-card overflow-x-auto">
              <div className="flex items-center justify-between border-b p-3 text-xs">
                <span className="font-semibold">
                  {acctTab === "trial_balance"
                    ? "Trial Balance"
                    : "Active Accounts (Chart of Accounts)"}
                </span>
                <span className="font-mono">
                  Debit: {formatINR(accountingSummary.totalDebit)} · Credit:{" "}
                  {formatINR(accountingSummary.totalCredit)}{" "}
                  {Math.abs(accountingSummary.totalDebit - accountingSummary.totalCredit) < 0.05
                    ? "(Balanced · SUM=0)"
                    : "(Mismatch)"}
                </span>
              </div>
              <table className="w-full text-xs">
                <thead className="bg-muted/40 border-b text-muted-foreground">
                  <tr>
                    <th className="p-2.5 text-left">Code</th>
                    <th className="p-2.5 text-left">Account Name</th>
                    <th className="p-2.5 text-left">Group (Gr_Code)</th>
                    <th className="p-2.5 text-right">Debit</th>
                    <th className="p-2.5 text-right">Credit</th>
                    <th className="p-2.5 text-right">Net Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {accountingSummary.accounts.map((a) => {
                    const bal = formatDrCrBalance(round2(a.debit - a.credit));
                    const grCode = mapAccountGroupToNewtechCode(a.group);
                    return (
                      <tr key={a.code}>
                        <td className="p-2.5 font-mono">{a.code}</td>
                        <td className="p-2.5 font-medium">{a.name}</td>
                        <td className="p-2.5 text-muted-foreground">
                          {a.group} <span className="font-mono text-[10px]">(#{grCode})</span>
                        </td>
                        <td className="p-2.5 text-right font-mono">{formatINR(a.debit)}</td>
                        <td className="p-2.5 text-right font-mono">{formatINR(a.credit)}</td>
                        <td className="p-2.5 text-right font-mono font-semibold">
                          {bal.formatted}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {acctTab === "coa" && (
              <div className="rounded-lg border bg-card overflow-x-auto">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3 text-xs">
                  <span className="font-semibold">
                    NEWTECH Standard 30-Group Hierarchy (GroupMst)
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    Signed balance convention: Debit (DB) &gt; 0 · Credit (CR) &lt; 0
                  </span>
                </div>
                <table className="w-full text-xs">
                  <thead className="bg-muted/40 border-b text-muted-foreground">
                    <tr>
                      <th className="p-2 text-left">Gr_Code</th>
                      <th className="p-2 text-left">Account Group</th>
                      <th className="p-2 text-center">Default</th>
                      <th className="p-2 text-center">Primary</th>
                      <th className="p-2 text-right">Parent</th>
                      <th className="p-2 text-left">GR_GPNP</th>
                      <th className="p-2 text-right">Live Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {NEWTECH_GROUP_MST.map((g) => {
                      const matched = accountingSummary.accounts.filter(
                        (a) => mapAccountGroupToNewtechCode(a.group) === g.grCode,
                      );
                      const net = round2(matched.reduce((s, a) => s + (a.debit - a.credit), 0));
                      const bal = formatDrCrBalance(net);
                      return (
                        <tr key={g.grCode} className={net !== 0 ? "bg-primary/5" : ""}>
                          <td className="p-2 font-mono">{g.grCode}</td>
                          <td className="p-2 font-medium">{g.name}</td>
                          <td className="p-2 text-center font-mono">{g.defType}</td>
                          <td className="p-2 text-center font-mono">{g.primary}</td>
                          <td className="p-2 text-right font-mono">{g.parentCode || "—"}</td>
                          <td className="p-2 text-muted-foreground text-[11px]">{g.gpnp || "—"}</td>
                          <td className="p-2 text-right font-mono font-semibold">
                            {net !== 0 ? bal.formatted : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {acctTab === "pnl" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="rounded-lg border bg-card p-4 space-y-2">
              <h3 className="text-sm font-semibold border-b pb-2">Trading & Expenses (Debit)</h3>
              {accountingSummary.accounts
                .filter((a) => a.group === "Direct Expenses" || a.group === "Indirect Expenses")
                .map((a) => (
                  <div key={a.code} className="flex justify-between py-1 border-b border-dashed">
                    <span>{a.name}</span>
                    <span className="font-mono">{formatINR(round2(a.debit - a.credit))}</span>
                  </div>
                ))}
              <div className="flex justify-between pt-2 font-semibold text-sm">
                <span>Net Profit</span>
                <span className="font-mono text-emerald-600">
                  {formatINR(accountingSummary.netProfit)}
                </span>
              </div>
            </div>
            <div className="rounded-lg border bg-card p-4 space-y-2">
              <h3 className="text-sm font-semibold border-b pb-2">Revenue & Income (Credit)</h3>
              {accountingSummary.accounts
                .filter((a) => a.group === "Sales Accounts" || a.group === "Indirect Income")
                .map((a) => (
                  <div key={a.code} className="flex justify-between py-1 border-b border-dashed">
                    <span>{a.name}</span>
                    <span className="font-mono">{formatINR(round2(a.credit - a.debit))}</span>
                  </div>
                ))}
              <div className="flex justify-between pt-2 font-semibold text-sm">
                <span>Total Revenue</span>
                <span className="font-mono">{formatINR(accountingSummary.salesTotal)}</span>
              </div>
            </div>
          </div>
        )}

        {acctTab === "balance_sheet" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="rounded-lg border bg-card p-4 space-y-2">
              <h3 className="text-sm font-semibold border-b pb-2">Liabilities & Capital</h3>
              {accountingSummary.accounts
                .filter((a) => a.group === "Sundry Creditors" || a.group === "Duties & Taxes")
                .map((a) => (
                  <div key={a.code} className="flex justify-between py-1 border-b border-dashed">
                    <span>{a.name}</span>
                    <span className="font-mono">{formatINR(round2(a.credit - a.debit))}</span>
                  </div>
                ))}
              <div className="flex justify-between py-1 font-medium">
                <span>Retained Net Profit</span>
                <span className="font-mono">{formatINR(accountingSummary.netProfit)}</span>
              </div>
            </div>
            <div className="rounded-lg border bg-card p-4 space-y-2">
              <h3 className="text-sm font-semibold border-b pb-2">
                Assets (Cash, Bank & Receivables)
              </h3>
              {accountingSummary.accounts
                .filter((a) =>
                  ["Cash", "Bank", "Sundry Debtors", "Current Assets"].includes(a.group),
                )
                .map((a) => (
                  <div key={a.code} className="flex justify-between py-1 border-b border-dashed">
                    <span>{a.name}</span>
                    <span className="font-mono">{formatINR(round2(a.debit - a.credit))}</span>
                  </div>
                ))}
            </div>
          </div>
        )}

        {(acctTab === "daybook" || acctTab === "cash_bank" || acctTab === "bank_reco") && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 no-print">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  value={acctSearch}
                  onChange={(e) => setAcctSearch(e.target.value)}
                  placeholder="Filter voucher, account, narration..."
                  className="h-8 w-64 pl-8 text-xs"
                />
              </div>
            </div>
            <div className="rounded-lg border bg-card overflow-x-auto">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b p-2.5 text-[11px]">
                <span className="font-semibold">
                  {acctTab === "daybook"
                    ? "Day Book (AccLedger Double-Entry)"
                    : acctTab === "bank_reco"
                      ? "Bank Reconciliation"
                      : "Cash & Bank Book"}
                </span>
                {(() => {
                  const list =
                    acctTab === "daybook" ? filteredEntries : accountingSummary.cashEntries;
                  const sumDr = round2(list.reduce((s, e) => s + e.debit, 0));
                  const sumCr = round2(list.reduce((s, e) => s + e.credit, 0));
                  const diff = round2(sumDr - sumCr);
                  return (
                    <span className="font-mono">
                      Dr: {formatINR(sumDr)} · Cr: {formatINR(sumCr)} · Fera:{" "}
                      {formatDrCrBalance(diff).formatted}
                    </span>
                  );
                })()}
              </div>
              <table className="w-full text-xs">
                <thead className="bg-muted/40 border-b text-muted-foreground">
                  <tr>
                    <th className="p-2.5 text-left">Date</th>
                    <th className="p-2.5 text-left">Type</th>
                    <th className="p-2.5 text-left">Voucher</th>
                    <th className="p-2.5 text-left">Account</th>
                    <th className="p-2.5 text-left">Narration</th>
                    <th className="p-2.5 text-right">Debit</th>
                    <th className="p-2.5 text-right">Credit</th>
                    <th className="p-2.5 text-right">Run Bal (DB/CR)</th>
                    {acctTab === "bank_reco" && <th className="p-2.5 text-center">Reconciled</th>}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(() => {
                    const list =
                      acctTab === "daybook" ? filteredEntries : accountingSummary.cashEntries;
                    let running = 0;
                    return list.map((le) => {
                      running = round2(running + le.debit - le.credit);
                      const bal = formatDrCrBalance(running);
                      const ledType = getNewtechLedTypeCode(le.voucherType);
                      return (
                        <tr key={le.id}>
                          <td className="p-2.5 font-mono">{le.entryDate}</td>
                          <td className="p-2.5 font-mono text-[10px] font-semibold text-primary">
                            {ledType}
                          </td>
                          <td className="p-2.5 font-mono">{le.voucherNumber}</td>
                          <td className="p-2.5 font-medium">{le.accountName}</td>
                          <td className="p-2.5 text-muted-foreground">{le.narration}</td>
                          <td className="p-2.5 text-right font-mono">
                            {le.debit > 0 ? formatINR(le.debit) : "—"}
                          </td>
                          <td className="p-2.5 text-right font-mono">
                            {le.credit > 0 ? formatINR(le.credit) : "—"}
                          </td>
                          <td className="p-2.5 text-right font-mono font-semibold">
                            {bal.formatted}
                          </td>
                          {acctTab === "bank_reco" && (
                            <td className="p-2.5 text-center">
                              <input
                                type="checkbox"
                                checked={le.reconciled}
                                onChange={() =>
                                  void toggleLedgerReconciled(le).catch((err) =>
                                    toast.error(
                                      err instanceof Error ? err.message : "Update failed",
                                    ),
                                  )
                                }
                              />
                            </td>
                          )}
                        </tr>
                      );
                    });
                  })()}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {acctTab === "cash_flow" && (
          <div className="rounded-lg border bg-card p-4 space-y-2 text-xs max-w-2xl">
            <h3 className="text-sm font-semibold border-b pb-2">Cash Flow Statement</h3>
            <div className="flex justify-between py-1">
              <span>Operating Cash Inflow (Receipts & Cash Sales)</span>
              <span className="font-mono">
                {formatINR(accountingSummary.cashEntries.reduce((s, e) => s + e.debit, 0))}
              </span>
            </div>
            <div className="flex justify-between py-1">
              <span>Operating Cash Outflow (Payments & Expenses)</span>
              <span className="font-mono">
                {formatINR(accountingSummary.cashEntries.reduce((s, e) => s + e.credit, 0))}
              </span>
            </div>
            <div className="flex justify-between border-t pt-2 font-semibold text-sm">
              <span>Net Cash & Bank Position</span>
              <span className="font-mono">
                {formatINR(
                  accountingSummary.cashEntries.reduce((s, e) => s + (e.debit - e.credit), 0),
                )}
              </span>
            </div>
          </div>
        )}

        {acctTab === "outstanding" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="rounded-lg border bg-card overflow-x-auto">
              <div className="border-b p-3 font-semibold">
                Outstanding Receivables ({accountingSummary.openReceivables.length})
              </div>
              <table className="w-full text-xs">
                <thead className="bg-muted/40 border-b">
                  <tr>
                    <th className="p-2 text-left">Date</th>
                    <th className="p-2 text-left">Invoice</th>
                    <th className="p-2 text-left">Customer</th>
                    <th className="p-2 text-right">Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {accountingSummary.openReceivables.map((v) => (
                    <tr key={v.id}>
                      <td className="p-2 font-mono">{v.voucherDate}</td>
                      <td className="p-2 font-mono">{v.voucherNumber}</td>
                      <td className="p-2">{v.partyName}</td>
                      <td className="p-2 text-right font-mono font-semibold">
                        {formatINR(v.balanceAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="rounded-lg border bg-card overflow-x-auto">
              <div className="border-b p-3 font-semibold">
                Outstanding Payables ({accountingSummary.openPayables.length})
              </div>
              <table className="w-full text-xs">
                <thead className="bg-muted/40 border-b">
                  <tr>
                    <th className="p-2 text-left">Date</th>
                    <th className="p-2 text-left">Bill</th>
                    <th className="p-2 text-left">Supplier</th>
                    <th className="p-2 text-right">Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {accountingSummary.openPayables.map((v) => (
                    <tr key={v.id}>
                      <td className="p-2 font-mono">{v.voucherDate}</td>
                      <td className="p-2 font-mono">{v.voucherNumber}</td>
                      <td className="p-2">{v.partyName}</td>
                      <td className="p-2 text-right font-mono font-semibold">
                        {formatINR(v.balanceAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // RENDER: GST MANAGEMENT
  // =========================================================================
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3 no-print">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["overview", "GST Dashboard"],
              ["gstr1", "GSTR-1 (Sales)"],
              ["gstr2_reco", "GSTR-2A / 2B Reconciliation"],
              ["gstr3b", "GSTR-3B Summary"],
              ["hsn", "HSN Summary"],
              ["registers", "ITC / Notes / Export"],
              ["charges_engine", "NEWTECH Duty & Legacy Map"],
            ] as const
          ).map(([id, label]) => (
            <Button
              key={id}
              variant={gstTab === id ? "default" : "outline"}
              size="sm"
              className="h-8 text-xs"
              onClick={() => setGstTab(id)}
            >
              {label}
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <Input
            type="month"
            value={gstMonth}
            onChange={(e) => setGstMonth(e.target.value)}
            className="h-8 w-40 text-xs font-mono"
          />
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1"
            onClick={() =>
              downloadJSON(`gst_return_prep_${gstMonth || "all"}`, {
                gstin: workspace?.gstin || "",
                period: gstMonth,
                gstr1: gstData.sales,
                gstr3b: {
                  outward: gstData.outTax,
                  itc: gstData.inItc,
                  netPayable: gstData.netPayable,
                },
                hsn: gstData.hsnList,
              })
            }
          >
            <Download className="h-3.5 w-3.5" /> Export GST JSON
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1"
            onClick={() => {
              const file = buildTableReportPdfFile({
                title: `GST HSN SUMMARY (${gstMonth || "ALL PERIODS"})`,
                companyName: workspace?.companyName,
                accentHex: appPrefs.primaryColor,
                headers: ["HSN Code", "Taxable Value", "CGST", "SGST", "IGST", "Total Tax"],
                rows: gstData.hsnList.map((h) => [
                  h.hsn,
                  h.taxable,
                  h.cgst,
                  h.sgst,
                  h.igst,
                  round2(h.cgst + h.sgst + h.igst),
                ]),
                filename: `gst_summary_${gstMonth || "all"}`,
              });
              downloadPdfFile(file);
              toast.success(`Downloaded ${file.name}`);
            }}
          >
            <FileDown className="h-3.5 w-3.5" /> PDF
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

      <div className="rounded-md border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
        GST Return Preparation & Reconciliation Workspace — prepares GSTR-1, GSTR-2A/2B matching,
        GSTR-3B, and HSN summaries for export and filing on the official GST portal.
      </div>

      {gstTab === "overview" && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
          <div className="rounded-lg border bg-card p-3.5">
            <div className="text-muted-foreground">Output Tax Liability</div>
            <div className="text-lg font-semibold font-mono mt-1">
              {formatINR(gstData.outTax.cgst + gstData.outTax.sgst + gstData.outTax.igst)}
            </div>
            <div className="text-[11px] text-muted-foreground mt-1">
              Taxable: {formatINR(gstData.outTax.taxable)}
            </div>
          </div>
          <div className="rounded-lg border bg-card p-3.5">
            <div className="text-muted-foreground">Eligible Input ITC</div>
            <div className="text-lg font-semibold font-mono mt-1">
              {formatINR(gstData.inItc.cgst + gstData.inItc.sgst + gstData.inItc.igst)}
            </div>
            <div className="text-[11px] text-muted-foreground mt-1">
              Purchases: {gstData.purchases.length} bills
            </div>
          </div>
          <div className="rounded-lg border bg-card p-3.5">
            <div className="text-muted-foreground">Net GST Payable / Credit</div>
            <div className="text-lg font-semibold font-mono mt-1">
              {formatINR(gstData.netPayable)}
            </div>
            <div className="text-[11px] text-muted-foreground mt-1">
              {gstData.netPayable >= 0 ? "Cash Payable" : "ITC Carryforward"}
            </div>
          </div>
          <div className="rounded-lg border bg-card p-3.5">
            <div className="text-muted-foreground">2A/2B Mismatches</div>
            <div className="text-lg font-semibold font-mono mt-1">
              {gstData.recoRows.filter((r) => r.matchStatus !== "Matched").length}
            </div>
            <div className="text-[11px] text-muted-foreground mt-1">
              {gstData.recoRows.length} total compared
            </div>
          </div>
        </div>
      )}

      {gstTab === "gstr1" && (
        <div className="rounded-lg border bg-card overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted/40 border-b text-muted-foreground">
              <tr>
                <th className="p-2.5 text-left">Date</th>
                <th className="p-2.5 text-left">Invoice No</th>
                <th className="p-2.5 text-left">Customer</th>
                <th className="p-2.5 text-left">GSTIN</th>
                <th className="p-2.5 text-left">Supply Type</th>
                <th className="p-2.5 text-right">Taxable</th>
                <th className="p-2.5 text-right">CGST</th>
                <th className="p-2.5 text-right">SGST</th>
                <th className="p-2.5 text-right">IGST</th>
                <th className="p-2.5 text-right">Invoice Val</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {gstData.sales.map((v) => (
                <tr key={v.id}>
                  <td className="p-2.5 font-mono">{v.voucherDate}</td>
                  <td className="p-2.5 font-mono">{v.voucherNumber}</td>
                  <td className="p-2.5">{v.partyName}</td>
                  <td className="p-2.5 font-mono">{String(v.details["partyGstin"] || "B2C")}</td>
                  <td className="p-2.5">{v.details["partyGstin"] ? "B2B" : "B2C"}</td>
                  <td className="p-2.5 text-right font-mono">
                    {formatINR(Number(v.details["taxableValue"] ?? 0))}
                  </td>
                  <td className="p-2.5 text-right font-mono">
                    {formatINR(Number(v.details["cgstTotal"] ?? 0))}
                  </td>
                  <td className="p-2.5 text-right font-mono">
                    {formatINR(Number(v.details["sgstTotal"] ?? 0))}
                  </td>
                  <td className="p-2.5 text-right font-mono">
                    {formatINR(Number(v.details["igstTotal"] ?? 0))}
                  </td>
                  <td className="p-2.5 text-right font-mono font-semibold">
                    {formatINR(v.grandTotal)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {gstTab === "gstr2_reco" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3 no-print">
            <div className="text-xs font-medium">
              Import GSTR-2A / 2B Portal CSV or JSON to reconcile with Purchase Books
            </div>
            <div className="flex gap-2">
              <label className="inline-flex items-center gap-1.5 rounded-md border px-3 h-8 text-xs font-medium cursor-pointer hover:bg-muted">
                <FileUp className="h-3.5 w-3.5" />
                Import 2A/2B CSV or JSON
                <input
                  type="file"
                  accept=".csv,.json"
                  className="hidden"
                  onChange={handleImportGst2b}
                />
              </label>
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() =>
                  downloadCSV(
                    "gstr2b_reconciliation",
                    [
                      "GSTIN",
                      "Party Name",
                      "Inv No",
                      "Inv Date",
                      "Taxable",
                      "CGST",
                      "SGST",
                      "IGST",
                      "Books Value",
                      "Portal Value",
                      "Difference",
                      "Match Status",
                    ],
                    gstData.recoRows.map((r) => [
                      r.gstin,
                      r.partyName,
                      r.invNo,
                      r.invDate,
                      r.taxable,
                      r.cgst,
                      r.sgst,
                      r.igst,
                      r.booksValue,
                      r.portalValue,
                      r.diff,
                      r.matchStatus,
                    ]),
                  )
                }
              >
                Export Reco CSV
              </Button>
            </div>
          </div>

          <div className="rounded-lg border bg-card overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/40 border-b text-muted-foreground">
                <tr>
                  <th className="p-2 text-left">GSTIN</th>
                  <th className="p-2 text-left">Party Name</th>
                  <th className="p-2 text-left">Inv No</th>
                  <th className="p-2 text-left">Inv Date</th>
                  <th className="p-2 text-right">Taxable</th>
                  <th className="p-2 text-right">CGST</th>
                  <th className="p-2 text-right">SGST</th>
                  <th className="p-2 text-right">IGST</th>
                  <th className="p-2 text-right">Books Value</th>
                  <th className="p-2 text-right">Portal Value</th>
                  <th className="p-2 text-right">Difference</th>
                  <th className="p-2 text-left">Match Status</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {gstData.recoRows.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="p-8 text-center text-muted-foreground">
                      No GSTR-2A/2B records or purchase bills in selected month.
                    </td>
                  </tr>
                ) : (
                  gstData.recoRows.map((r) => (
                    <tr key={r.id}>
                      <td className="p-2 font-mono">{r.gstin}</td>
                      <td className="p-2">{r.partyName}</td>
                      <td className="p-2 font-mono">{r.invNo}</td>
                      <td className="p-2 font-mono">{r.invDate}</td>
                      <td className="p-2 text-right font-mono">{formatNumber(r.taxable)}</td>
                      <td className="p-2 text-right font-mono">{formatNumber(r.cgst)}</td>
                      <td className="p-2 text-right font-mono">{formatNumber(r.sgst)}</td>
                      <td className="p-2 text-right font-mono">{formatNumber(r.igst)}</td>
                      <td className="p-2 text-right font-mono">{formatINR(r.booksValue)}</td>
                      <td className="p-2 text-right font-mono">{formatINR(r.portalValue)}</td>
                      <td className="p-2 text-right font-mono">{formatINR(r.diff)}</td>
                      <td className="p-2 font-medium">
                        <span
                          className={
                            r.matchStatus === "Matched"
                              ? "text-emerald-600 inline-flex items-center gap-1"
                              : "text-destructive"
                          }
                        >
                          {r.matchStatus === "Matched" && <CheckCircle2 className="h-3.5 w-3.5" />}
                          {r.matchStatus}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {gstTab === "gstr3b" && (
        <div className="rounded-lg border bg-card p-4 space-y-3 text-xs">
          <h3 className="text-sm font-semibold">GSTR-3B Summary ({gstMonth || "All"})</h3>
          <table className="w-full text-xs border">
            <thead className="bg-muted/40 border-b">
              <tr>
                <th className="p-2.5 text-left">Table</th>
                <th className="p-2.5 text-right">Taxable Value</th>
                <th className="p-2.5 text-right">IGST</th>
                <th className="p-2.5 text-right">CGST</th>
                <th className="p-2.5 text-right">SGST</th>
              </tr>
            </thead>
            <tbody className="divide-y font-mono">
              <tr>
                <td className="p-2.5 font-sans font-medium">3.1(a) Outward Taxable Supplies</td>
                <td className="p-2.5 text-right">{formatINR(gstData.outTax.taxable)}</td>
                <td className="p-2.5 text-right">{formatINR(gstData.outTax.igst)}</td>
                <td className="p-2.5 text-right">{formatINR(gstData.outTax.cgst)}</td>
                <td className="p-2.5 text-right">{formatINR(gstData.outTax.sgst)}</td>
              </tr>
              <tr>
                <td className="p-2.5 font-sans font-medium">
                  4(A) Eligible Input Tax Credit (ITC)
                </td>
                <td className="p-2.5 text-right">{formatINR(gstData.inItc.taxable)}</td>
                <td className="p-2.5 text-right">{formatINR(gstData.inItc.igst)}</td>
                <td className="p-2.5 text-right">{formatINR(gstData.inItc.cgst)}</td>
                <td className="p-2.5 text-right">{formatINR(gstData.inItc.sgst)}</td>
              </tr>
              <tr className="bg-muted/20 font-semibold">
                <td className="p-2.5 font-sans">Net Tax Payable / (Excess ITC)</td>
                <td className="p-2.5 text-right">—</td>
                <td className="p-2.5 text-right">
                  {formatINR(round2(gstData.outTax.igst - gstData.inItc.igst))}
                </td>
                <td className="p-2.5 text-right">
                  {formatINR(round2(gstData.outTax.cgst - gstData.inItc.cgst))}
                </td>
                <td className="p-2.5 text-right">
                  {formatINR(round2(gstData.outTax.sgst - gstData.inItc.sgst))}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {gstTab === "hsn" && (
        <div className="rounded-lg border bg-card overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted/40 border-b text-muted-foreground">
              <tr>
                <th className="p-2.5 text-left">HSN Code</th>
                <th className="p-2.5 text-right">Total Qty / mtr</th>
                <th className="p-2.5 text-right">Taxable Value</th>
                <th className="p-2.5 text-right">CGST</th>
                <th className="p-2.5 text-right">SGST</th>
                <th className="p-2.5 text-right">IGST</th>
                <th className="p-2.5 text-right">Total Value</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {gstData.hsnList.map((h) => (
                <tr key={h.hsn}>
                  <td className="p-2.5 font-mono font-medium">{h.hsn}</td>
                  <td className="p-2.5 text-right font-mono">{formatNumber(h.qty)}</td>
                  <td className="p-2.5 text-right font-mono">{formatINR(h.taxable)}</td>
                  <td className="p-2.5 text-right font-mono">{formatINR(h.cgst)}</td>
                  <td className="p-2.5 text-right font-mono">{formatINR(h.sgst)}</td>
                  <td className="p-2.5 text-right font-mono">{formatINR(h.igst)}</td>
                  <td className="p-2.5 text-right font-mono font-semibold">{formatINR(h.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {gstTab === "registers" && (
        <div className="rounded-lg border bg-card overflow-x-auto">
          <div className="border-b p-3 text-xs font-semibold">
            Credit / Debit Notes & Input ITC Bills (
            {gstData.notes.length + gstData.purchases.length})
          </div>
          <table className="w-full text-xs">
            <thead className="bg-muted/40 border-b text-muted-foreground">
              <tr>
                <th className="p-2.5 text-left">Date</th>
                <th className="p-2.5 text-left">Type</th>
                <th className="p-2.5 text-left">Voucher No</th>
                <th className="p-2.5 text-left">Party</th>
                <th className="p-2.5 text-left">GSTIN</th>
                <th className="p-2.5 text-right">Taxable</th>
                <th className="p-2.5 text-right">Total Tax</th>
                <th className="p-2.5 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {[...gstData.purchases, ...gstData.notes].map((v) => (
                <tr key={v.id}>
                  <td className="p-2.5 font-mono">{v.voucherDate}</td>
                  <td className="p-2.5 uppercase">{v.voucherType}</td>
                  <td className="p-2.5 font-mono">{v.voucherNumber}</td>
                  <td className="p-2.5">{v.partyName}</td>
                  <td className="p-2.5 font-mono">{String(v.details["partyGstin"] || "—")}</td>
                  <td className="p-2.5 text-right font-mono">
                    {formatINR(Number(v.details["taxableValue"] ?? 0))}
                  </td>
                  <td className="p-2.5 text-right font-mono">
                    {formatINR(
                      Number(v.details["cgstTotal"] ?? 0) +
                        Number(v.details["sgstTotal"] ?? 0) +
                        Number(v.details["igstTotal"] ?? 0),
                    )}
                  </td>
                  <td className="p-2.5 text-right font-mono font-semibold">
                    {formatINR(v.grandTotal)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {gstTab === "charges_engine" && (
        <div className="space-y-4 text-xs">
          {/* VAT Return 201 Computation */}
          {(() => {
            const vat201 = computeVat201NetPayable({
              grossTurnover: gstData.outTax.taxable,
              exemptions: 0,
              outputTax: gstData.outTax.cgst + gstData.outTax.sgst + gstData.outTax.igst,
              broughtForwardItc: 0,
              currentAdmissibleItc: gstData.inItc.cgst + gstData.inItc.sgst + gstData.inItc.igst,
            });
            return (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="rounded-lg border bg-card p-3">
                  <div className="text-muted-foreground">Form-201 Net Taxable Turnover (05)</div>
                  <div className="text-base font-semibold font-mono mt-1">
                    {formatINR(vat201.netTaxableTurnover)}
                  </div>
                </div>
                <div className="rounded-lg border bg-card p-3">
                  <div className="text-muted-foreground">Total Input Tax Credit (13)</div>
                  <div className="text-base font-semibold font-mono mt-1">
                    {formatINR(vat201.totalItc)}
                  </div>
                </div>
                <div className="rounded-lg border bg-card p-3">
                  <div className="text-muted-foreground">Net Tax Payable (Output − ITC)</div>
                  <div className="text-base font-semibold font-mono mt-1">
                    {formatINR(vat201.netPayable)}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Legacy SalesMst Mapping Preview */}
          <div className="rounded-lg border bg-card overflow-x-auto">
            <div className="border-b p-3 font-semibold">
              NEWTECH Legacy SalesMst Column Mapping (SAL1 / SAL1P / SAL1PP / PUR4)
            </div>
            <table className="w-full text-xs">
              <thead className="bg-muted/40 border-b text-muted-foreground">
                <tr>
                  <th className="p-2 text-left">Voucher</th>
                  <th className="p-2 text-left">SAL_TYPE</th>
                  <th className="p-2 text-right">Sal_Amt</th>
                  <th className="p-2 text-right">SAL_NCCDAMT</th>
                  <th className="p-2 text-right">SAL_TXAMT</th>
                  <th className="p-2 text-right">Sal_DisAmt</th>
                  <th className="p-2 text-right">Sal_NetAmt (Signed)</th>
                  <th className="p-2 text-center">AccLedger / Stock</th>
                </tr>
              </thead>
              <tbody className="divide-y font-mono">
                {[...gstData.sales, ...gstData.purchases].slice(0, 25).map((v) => {
                  const m = getNewtechLegacySalesMapping(v);
                  return (
                    <tr key={v.id}>
                      <td className="p-2">{v.voucherNumber}</td>
                      <td className="p-2 font-semibold">{m.SAL_TYPE}</td>
                      <td className="p-2 text-right">{formatINR(m.Sal_Amt)}</td>
                      <td className="p-2 text-right">{formatINR(m.SAL_NCCDAMT)}</td>
                      <td className="p-2 text-right">{formatINR(m.SAL_TXAMT)}</td>
                      <td className="p-2 text-right">{formatINR(m.Sal_DisAmt)}</td>
                      <td className="p-2 text-right font-semibold">{formatINR(m.Sal_NetAmt)}</td>
                      <td className="p-2 text-center font-sans text-[10px]">
                        {m.postsToAccLedger ? "Posted" : "Memo (Excluded)"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* 21-Row ChargesMst Engine */}
          {(() => {
            const calc = computeChargesMst(dutyGross, dutyRates, dutyFlats, {
              emulateLegacyCvdSwap: emulateCvdSwap,
            });
            return (
              <div className="rounded-lg border bg-card overflow-x-auto">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
                  <div>
                    <div className="font-semibold">
                      ChargesMst 21-Row Local Excise/VAT &amp; Import Duty Engine
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Exact formulas from NEWTECH ChargesMst table (rows 1–21). Net Total:{" "}
                      <span className="font-mono font-semibold text-foreground">
                        {formatINR(calc.netTotal)}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-1.5">
                      <Label className="text-[11px]">Gross (G)</Label>
                      <Input
                        type="number"
                        value={dutyGross}
                        onChange={(e) => setDutyGross(Number(e.target.value))}
                        className="h-7 w-28 text-xs font-mono text-right"
                      />
                    </div>
                    <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={emulateCvdSwap}
                        onChange={(e) => setEmulateCvdSwap(e.target.checked)}
                      />
                      Legacy CVD1/CVD2 P17↔P16 swap
                    </label>
                  </div>
                </div>
                <table className="w-full text-xs">
                  <thead className="bg-muted/40 border-b text-muted-foreground">
                    <tr>
                      <th className="p-2 text-right">ID</th>
                      <th className="p-2 text-left">Charge Name</th>
                      <th className="p-2 text-left">Scope</th>
                      <th className="p-2 text-center">Sign</th>
                      <th className="p-2 text-left">Formula</th>
                      <th className="p-2 text-right">Rate % / Flat</th>
                      <th className="p-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {CHARGES_MST_DEFINITIONS.map((def) => {
                      const isFlat = [2, 7, 8, 9, 10, 21].includes(def.id);
                      return (
                        <tr key={def.id}>
                          <td className="p-1.5 text-right font-mono">{def.id}</td>
                          <td className="p-1.5 font-medium">
                            {def.name}
                            {def.note && (
                              <span className="ml-1.5 text-[10px] text-amber-600 dark:text-amber-400">
                                ({def.note})
                              </span>
                            )}
                          </td>
                          <td className="p-1.5 text-muted-foreground">{def.scope}</td>
                          <td className="p-1.5 text-center font-mono">{def.sign}</td>
                          <td className="p-1.5 font-mono text-[10px] text-muted-foreground">
                            {def.formula}
                          </td>
                          <td className="p-1.5 text-right">
                            <Input
                              type="number"
                              step="0.1"
                              value={isFlat ? (dutyFlats[def.id] ?? 0) : (dutyRates[def.id] ?? 0)}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                if (isFlat) setDutyFlats((p) => ({ ...p, [def.id]: val }));
                                else setDutyRates((p) => ({ ...p, [def.id]: val }));
                              }}
                              className="h-6 w-20 ml-auto text-[11px] font-mono text-right"
                            />
                          </td>
                          <td className="p-1.5 text-right font-mono font-semibold">
                            {formatINR(calc.amounts[def.id] ?? 0)}
                          </td>
                        </tr>
                      );
                    })}
                    <tr className="bg-muted/30 font-semibold">
                      <td colSpan={6} className="p-2 text-right">
                        Net Total (G + Local {formatINR(calc.localTotal)} + Import{" "}
                        {formatINR(calc.importTotal)} + P&amp;F {formatINR(calc.amounts[21] ?? 0)})
                      </td>
                      <td className="p-2 text-right font-mono">{formatINR(calc.netTotal)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
};
