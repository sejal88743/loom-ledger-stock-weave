import type {
  AppPreferences,
  BeamRecord,
  BeamStatus,
  LedgerEntry,
  MasterRecord,
  ScanGeminiModel,
  StockLedgerEntry,
  TakaRecord,
  VoucherLineItem,
  VoucherRecord,
} from "@/types/erp";

export function round2(val: number): number {
  return Math.round((Number.isFinite(val) ? val : 0) * 100) / 100;
}

export function round3(val: number): number {
  return Math.round((Number.isFinite(val) ? val : 0) * 1000) / 1000;
}

export function formatINR(val: number): string {
  const num = Number.isFinite(val) ? val : 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatNumber(val: number, decimals = 2): string {
  const num = Number.isFinite(val) ? val : 0;
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(num);
}

export function validateGSTIN(gstin: string): boolean {
  if (!gstin) return true;
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(
    gstin.trim().toUpperCase(),
  );
}

export function calculateTakaAverageWet(weight: number, meter: number): number {
  if (!meter || meter <= 0 || !Number.isFinite(weight)) return 0;
  return round2((weight / meter) * 1000);
}

export function isMeterUnit(unit?: unknown): boolean {
  const lower = String(unit ?? "")
    .trim()
    .toLowerCase();
  return (
    lower === "meter" ||
    lower === "meters" ||
    lower === "metre" ||
    lower === "metres" ||
    lower === "mtr" ||
    lower === "mtrs" ||
    lower === "m"
  );
}

export function isKgUnit(unit?: unknown): boolean {
  const lower = String(unit ?? "")
    .trim()
    .toLowerCase();
  return lower === "kilogram" || lower === "kilograms" || lower === "kg" || lower === "kgs";
}

export function formatUnitLabel(unit?: unknown): string {
  const raw = String(unit ?? "").trim();
  if (!raw) return "mtr";
  if (isKgUnit(raw)) return "kg";
  if (isMeterUnit(raw)) return "mtr";
  return raw;
}

export function computeLineItemAmounts(
  item: Partial<VoucherLineItem>,
  isInterstate: boolean,
  isNonGst = false,
): VoucherLineItem {
  const qty = Number(item.qty ?? 0);
  const meter = Number(item.meter ?? 0);
  const weight = Number(item.weight ?? 0);
  const rate = Number(item.rate ?? 0);
  const basisQty =
    meter > 0 && isMeterUnit(item.unit)
      ? meter
      : weight > 0 && isKgUnit(item.unit)
        ? weight
        : qty > 0
          ? qty
          : meter > 0
            ? meter
            : weight;
  const gross = round2(basisQty * rate);
  const discountPct = Number(item.discountPct ?? 0);
  const discountAmt =
    discountPct > 0 ? round2((gross * discountPct) / 100) : round2(Number(item.discountAmt ?? 0));
  const taxableAmount = Math.max(0, round2(gross - discountAmt));
  const gstRate = isNonGst ? 0 : Number(item.gstRate ?? 0);
  const totalTax = round2((taxableAmount * gstRate) / 100);
  const cgst = isInterstate ? 0 : round2(totalTax / 2);
  const sgst = isInterstate ? 0 : round2(totalTax - cgst);
  const igst = isInterstate ? totalTax : 0;
  const otherCharges = round2(Number(item.otherCharges ?? 0));
  const netAmount = round2(taxableAmount + cgst + sgst + igst + otherCharges);

  return {
    srNo: Number(item.srNo ?? 1),
    itemId: String(item.itemId ?? ""),
    itemCode: String(item.itemCode ?? ""),
    itemName: String(item.itemName ?? ""),
    category: item.category ? String(item.category) : "Grey Fabric Stock",
    quality: String(item.quality ?? ""),
    design: String(item.design ?? ""),
    colour: String(item.colour ?? ""),
    hsn: String(item.hsn ?? ""),
    takaNumber: item.takaNumber ? String(item.takaNumber) : "",
    takaId: item.takaId ? String(item.takaId) : "",
    beamNumber: item.beamNumber ? String(item.beamNumber) : "",
    beamId: item.beamId ? String(item.beamId) : "",
    unit: formatUnitLabel(item.unit ?? "mtr"),
    qty,
    meter,
    weight,
    rate,
    discountPct,
    discountAmt,
    taxableAmount,
    gstRate,
    cgst,
    sgst,
    igst,
    otherCharges,
    netAmount,
    remarks: item.remarks ? String(item.remarks) : "",
  };
}

export interface VoucherTotals {
  grossAmount: number;
  totalDiscount: number;
  headerDiscountPct: number;
  headerDiscountAmt: number;
  brokeragePct: number;
  brokerageAmt: number;
  taxableValue: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  freight: number;
  loading: number;
  insurance: number;
  otherExpenses: number;
  roundOff: number;
  grandTotal: number;
}

export function computeVoucherTotals(
  items: VoucherLineItem[],
  extras: {
    freight?: number;
    loading?: number;
    insurance?: number;
    otherExpenses?: number;
    headerDiscountPct?: number;
    brokeragePct?: number;
    autoRoundOff?: boolean;
    isNonGstMemo?: boolean;
  },
): VoucherTotals {
  const lineTaxableValue = round2(items.reduce((s, x) => s + x.taxableAmount, 0));
  const lineDiscount = round2(items.reduce((s, x) => s + x.discountAmt, 0));
  const grossAmount = round2(lineTaxableValue + lineDiscount);
  const headerDiscountPct = Math.max(0, Number(extras.headerDiscountPct ?? 0));
  // NEWTECH cenbill.rpt / prithsalpurgen.rpt: Sal_DisAmt = ROUND(Sal_Amt * Sal_DisRt / 100, 0)
  const headerDiscountAmt =
    headerDiscountPct > 0 ? Math.round((lineTaxableValue * headerDiscountPct) / 100) : 0;
  const taxableValue = Math.max(0, round2(lineTaxableValue - headerDiscountAmt));
  const totalDiscount = round2(lineDiscount + headerDiscountAmt);

  // Scale GST proportionally if a header discount reduces taxable value
  const taxScale = lineTaxableValue > 0 ? taxableValue / lineTaxableValue : 1;
  const cgstTotal = extras.isNonGstMemo
    ? 0
    : round2(items.reduce((s, x) => s + x.cgst, 0) * taxScale);
  const sgstTotal = extras.isNonGstMemo
    ? 0
    : round2(items.reduce((s, x) => s + x.sgst, 0) * taxScale);
  const igstTotal = extras.isNonGstMemo
    ? 0
    : round2(items.reduce((s, x) => s + x.igst, 0) * taxScale);

  // NEWTECH cenbill.rpt: BrAmt = Sal_Amt * 0.01 * Sal_End (tracked separately; not deducted from GST net)
  const brokeragePct = Math.max(0, Number(extras.brokeragePct ?? 0));
  const brokerageAmt = brokeragePct > 0 ? round2((lineTaxableValue * brokeragePct) / 100) : 0;

  const lineOther = round2(items.reduce((s, x) => s + x.otherCharges, 0));
  const freight = round2(Number(extras.freight ?? 0));
  const loading = round2(Number(extras.loading ?? 0));
  const insurance = round2(Number(extras.insurance ?? 0));
  const otherExpenses = round2(Number(extras.otherExpenses ?? 0) + lineOther);

  const rawTotal = round2(
    taxableValue +
      cgstTotal +
      sgstTotal +
      igstTotal +
      freight +
      loading +
      insurance +
      otherExpenses,
  );
  const rounded = extras.autoRoundOff !== false ? Math.round(rawTotal) : rawTotal;
  const roundOff = round2(rounded - rawTotal);
  const grandTotal = round2(rawTotal + roundOff);

  return {
    grossAmount,
    totalDiscount,
    headerDiscountPct,
    headerDiscountAmt,
    brokeragePct,
    brokerageAmt,
    taxableValue,
    cgstTotal,
    sgstTotal,
    igstTotal,
    freight,
    loading,
    insurance,
    otherExpenses,
    roundOff,
    grandTotal,
  };
}

/**
 * NEWTECH Section 6.1: Memo / Proforma / Discount-only bills (e.g. SAL1P, SAL1PP)
 * are excluded from final AccLedger double-entry postings and ItemMst.I_RQty stock updates.
 */
export function isMemoVoucher(voucher: VoucherRecord): boolean {
  const details = voucher.details ?? {};
  if (details["isMemo"] === true) return true;
  const bookCode = String(details["bookCode"] || details["salType"] || "")
    .trim()
    .toUpperCase();
  return /^SAL.*P+$/.test(bookCode);
}

export function buildDoubleEntryPostings(params: {
  workspaceId: string;
  ownerId: string;
  voucher: VoucherRecord;
}): Omit<LedgerEntry, "createdAt">[] {
  const { workspaceId, ownerId, voucher } = params;
  if (voucher.status === "cancelled" || voucher.status === "draft") return [];
  if (isMemoVoucher(voucher)) return [];

  const details = voucher.details ?? {};
  const entryDate = voucher.voucherDate;
  const voucherType = voucher.voucherType;
  const voucherNumber = voucher.voucherNumber;
  const voucherId = voucher.id;
  const partyId = voucher.partyId ?? "";
  const partyName = voucher.partyName ?? "General Party";

  const makeEntry = (
    seq: number,
    accountCode: string,
    accountName: string,
    accountGroup: string,
    debit: number,
    credit: number,
    narration: string,
    pId = "",
  ): Omit<LedgerEntry, "createdAt"> => ({
    id: `${voucherId}_le_${seq}`,
    workspaceId,
    ownerId,
    ...(voucher.companyId ? { companyId: voucher.companyId } : {}),
    entryDate,
    voucherType,
    voucherNumber,
    voucherId,
    accountCode,
    accountName,
    accountGroup,
    ...(pId ? { partyId: pId } : {}),
    debit: round2(debit),
    credit: round2(credit),
    reconciled: false,
    narration: narration.slice(0, 290),
  });

  const taxable = round2(Number(details["taxableValue"] ?? voucher.grandTotal));
  const cgst = round2(Number(details["cgstTotal"] ?? 0));
  const sgst = round2(Number(details["sgstTotal"] ?? 0));
  const igst = round2(Number(details["igstTotal"] ?? 0));
  const freight = round2(Number(details["freight"] ?? 0));
  const loading = round2(Number(details["loading"] ?? 0));
  const otherExp = round2(Number(details["otherExpenses"] ?? 0));
  const roundOff = round2(Number(details["roundOff"] ?? 0));
  const grandTotal = round2(voucher.grandTotal);
  const paymentMode = String(details["paymentMode"] ?? "Credit");
  const cashOrBankCode = paymentMode === "Cash" ? "CASH-1001" : "BANK-1002";
  const cashOrBankName = String(
    details["accountName"] || (paymentMode === "Cash" ? "Cash in Hand" : "Bank Account"),
  );
  const cashOrBankGroup = paymentMode === "Cash" ? "Cash" : "Bank";

  const rows: Omit<LedgerEntry, "createdAt">[] = [];
  let seq = 1;

  if (voucherType === "purchase") {
    const purchaseAmt = round2(taxable + freight + loading + otherExp + roundOff);
    if (purchaseAmt > 0) {
      rows.push(
        makeEntry(
          seq++,
          "PUR-5001",
          "Purchase & Raw Material A/c",
          "Direct Expenses",
          purchaseAmt,
          0,
          `Purchase ${voucherNumber} from ${partyName}`,
        ),
      );
    }
    if (cgst > 0)
      rows.push(
        makeEntry(
          seq++,
          "GST-IN-CGST",
          "Input CGST Receivable",
          "Duties & Taxes",
          cgst,
          0,
          `Input CGST ${voucherNumber}`,
        ),
      );
    if (sgst > 0)
      rows.push(
        makeEntry(
          seq++,
          "GST-IN-SGST",
          "Input SGST Receivable",
          "Duties & Taxes",
          sgst,
          0,
          `Input SGST ${voucherNumber}`,
        ),
      );
    if (igst > 0)
      rows.push(
        makeEntry(
          seq++,
          "GST-IN-IGST",
          "Input IGST Receivable",
          "Duties & Taxes",
          igst,
          0,
          `Input IGST ${voucherNumber}`,
        ),
      );

    const creditCode =
      paymentMode === "Cash" || paymentMode === "Bank"
        ? cashOrBankCode
        : `PARTY-${partyId || "SUP"}`;
    const creditName =
      paymentMode === "Cash" || paymentMode === "Bank" ? cashOrBankName : partyName;
    const creditGroup =
      paymentMode === "Cash" || paymentMode === "Bank" ? cashOrBankGroup : "Sundry Creditors";
    rows.push(
      makeEntry(
        seq++,
        creditCode,
        creditName,
        creditGroup,
        0,
        grandTotal,
        `Purchase payable ${voucherNumber}`,
        paymentMode === "Credit" ? partyId : "",
      ),
    );
  } else if (voucherType === "purchase_return" || voucherType === "debit_note") {
    rows.push(
      makeEntry(
        seq++,
        `PARTY-${partyId || "SUP"}`,
        partyName,
        "Sundry Creditors",
        grandTotal,
        0,
        `${voucherType === "debit_note" ? "Debit Note" : "Purchase Return"} ${voucherNumber}`,
        partyId,
      ),
    );
    const retAmt = round2(grandTotal - cgst - sgst - igst);
    if (retAmt > 0)
      rows.push(
        makeEntry(
          seq++,
          "PUR-RET-5002",
          "Purchase Return A/c",
          "Direct Expenses",
          0,
          retAmt,
          `${voucherType === "debit_note" ? "Debit Note" : "Purchase Return"} ${voucherNumber}`,
        ),
      );
    if (cgst > 0)
      rows.push(
        makeEntry(
          seq++,
          "GST-IN-CGST",
          "Input CGST Receivable",
          "Duties & Taxes",
          0,
          cgst,
          `Input CGST Reversal ${voucherNumber}`,
        ),
      );
    if (sgst > 0)
      rows.push(
        makeEntry(
          seq++,
          "GST-IN-SGST",
          "Input SGST Receivable",
          "Duties & Taxes",
          0,
          sgst,
          `Input SGST Reversal ${voucherNumber}`,
        ),
      );
    if (igst > 0)
      rows.push(
        makeEntry(
          seq++,
          "GST-IN-IGST",
          "Input IGST Receivable",
          "Duties & Taxes",
          0,
          igst,
          `Input IGST Reversal ${voucherNumber}`,
        ),
      );
  } else if (voucherType === "sales") {
    const isCashSale = String(details["salesType"] ?? "Credit") === "Cash";
    const debitCode = isCashSale ? cashOrBankCode : `PARTY-${partyId || "CUS"}`;
    const debitName = isCashSale ? cashOrBankName : partyName;
    const debitGroup = isCashSale ? cashOrBankGroup : "Sundry Debtors";
    rows.push(
      makeEntry(
        seq++,
        debitCode,
        debitName,
        debitGroup,
        grandTotal,
        0,
        `Sales Invoice ${voucherNumber} to ${partyName}`,
        isCashSale ? "" : partyId,
      ),
    );
    const salesAmt = round2(grandTotal - cgst - sgst - igst);
    if (salesAmt > 0)
      rows.push(
        makeEntry(
          seq++,
          "SAL-4001",
          "Sales Revenue A/c",
          "Sales Accounts",
          0,
          salesAmt,
          `Sales ${voucherNumber}`,
        ),
      );
    if (cgst > 0)
      rows.push(
        makeEntry(
          seq++,
          "GST-OUT-CGST",
          "Output CGST Payable",
          "Duties & Taxes",
          0,
          cgst,
          `Output CGST ${voucherNumber}`,
        ),
      );
    if (sgst > 0)
      rows.push(
        makeEntry(
          seq++,
          "GST-OUT-SGST",
          "Output SGST Payable",
          "Duties & Taxes",
          0,
          sgst,
          `Output SGST ${voucherNumber}`,
        ),
      );
    if (igst > 0)
      rows.push(
        makeEntry(
          seq++,
          "GST-OUT-IGST",
          "Output IGST Payable",
          "Duties & Taxes",
          0,
          igst,
          `Output IGST ${voucherNumber}`,
        ),
      );
  } else if (voucherType === "sales_return" || voucherType === "credit_note") {
    const retAmt = round2(grandTotal - cgst - sgst - igst);
    if (retAmt > 0)
      rows.push(
        makeEntry(
          seq++,
          "SAL-RET-4002",
          "Sales Return A/c",
          "Sales Accounts",
          retAmt,
          0,
          `${voucherType === "credit_note" ? "Credit Note" : "Sales Return"} ${voucherNumber}`,
        ),
      );
    if (cgst > 0)
      rows.push(
        makeEntry(
          seq++,
          "GST-OUT-CGST",
          "Output CGST Payable",
          "Duties & Taxes",
          cgst,
          0,
          `Output CGST Reversal ${voucherNumber}`,
        ),
      );
    if (sgst > 0)
      rows.push(
        makeEntry(
          seq++,
          "GST-OUT-SGST",
          "Output SGST Payable",
          "Duties & Taxes",
          sgst,
          0,
          `Output SGST Reversal ${voucherNumber}`,
        ),
      );
    if (igst > 0)
      rows.push(
        makeEntry(
          seq++,
          "GST-OUT-IGST",
          "Output IGST Payable",
          "Duties & Taxes",
          igst,
          0,
          `Output IGST Reversal ${voucherNumber}`,
        ),
      );
    rows.push(
      makeEntry(
        seq++,
        `PARTY-${partyId || "CUS"}`,
        partyName,
        "Sundry Debtors",
        0,
        grandTotal,
        `${voucherType === "credit_note" ? "Credit Note" : "Sales Return"} ${voucherNumber}`,
        partyId,
      ),
    );
  } else if (voucherType === "receipt") {
    const discountAllowed = round2(Number(details["discountAllowed"] ?? 0));
    const tds = round2(Number(details["tdsAmount"] ?? 0));
    const interestPaid =
      details["interestStatus"] === "paid"
        ? Math.max(0, round2(Number(details["interestPaidAmount"] ?? 0)))
        : 0;
    const netCash = Math.max(0, round2(grandTotal - discountAllowed - tds + interestPaid));
    if (netCash > 0)
      rows.push(
        makeEntry(
          seq++,
          cashOrBankCode,
          cashOrBankName,
          cashOrBankGroup,
          netCash,
          0,
          `Receipt ${voucherNumber} from ${partyName}${interestPaid > 0 ? " (incl. Interest)" : ""}`,
        ),
      );
    if (discountAllowed > 0)
      rows.push(
        makeEntry(
          seq++,
          "EXP-DISC-5101",
          "Discount Allowed A/c",
          "Indirect Expenses",
          discountAllowed,
          0,
          `Discount allowed ${voucherNumber}`,
        ),
      );
    if (tds > 0)
      rows.push(
        makeEntry(
          seq++,
          "TDS-REC-1201",
          "TDS Receivable A/c",
          "Current Assets",
          tds,
          0,
          `TDS deducted ${voucherNumber}`,
        ),
      );
    rows.push(
      makeEntry(
        seq++,
        `PARTY-${partyId || "CUS"}`,
        partyName,
        "Sundry Debtors",
        0,
        grandTotal,
        `Receipt ${voucherNumber} adjusted`,
        partyId,
      ),
    );
    if (interestPaid > 0)
      rows.push(
        makeEntry(
          seq++,
          "INC-INT-4102",
          "Interest Received A/c",
          "Indirect Income",
          0,
          interestPaid,
          `Overdue interest received ${voucherNumber}`,
          partyId,
        ),
      );
  } else if (voucherType === "payment") {
    const discountReceived = round2(Number(details["discountReceived"] ?? 0));
    const tds = round2(Number(details["tdsAmount"] ?? 0));
    const interestPaid =
      details["interestStatus"] === "paid"
        ? Math.max(0, round2(Number(details["interestPaidAmount"] ?? 0)))
        : 0;
    const netCash = Math.max(0, round2(grandTotal - discountReceived - tds + interestPaid));
    rows.push(
      makeEntry(
        seq++,
        `PARTY-${partyId || "SUP"}`,
        partyName,
        "Sundry Creditors",
        grandTotal,
        0,
        `Payment ${voucherNumber} to ${partyName}`,
        partyId,
      ),
    );
    if (interestPaid > 0)
      rows.push(
        makeEntry(
          seq++,
          "EXP-INT-5102",
          "Interest Paid A/c",
          "Indirect Expenses",
          interestPaid,
          0,
          `Overdue interest paid ${voucherNumber}`,
          partyId,
        ),
      );
    if (netCash > 0)
      rows.push(
        makeEntry(
          seq++,
          cashOrBankCode,
          cashOrBankName,
          cashOrBankGroup,
          0,
          netCash,
          `Payment ${voucherNumber} paid${interestPaid > 0 ? " (incl. Interest)" : ""}`,
        ),
      );
    if (discountReceived > 0)
      rows.push(
        makeEntry(
          seq++,
          "INC-DISC-4101",
          "Discount Received A/c",
          "Indirect Income",
          0,
          discountReceived,
          `Discount received ${voucherNumber}`,
        ),
      );
    if (tds > 0)
      rows.push(
        makeEntry(
          seq++,
          "TDS-PAY-2201",
          "TDS Payable A/c",
          "Duties & Taxes",
          0,
          tds,
          `TDS payable ${voucherNumber}`,
        ),
      );
  } else if (voucherType === "expense") {
    const headName = String(details["accountHead"] || "General Mill Expense");
    rows.push(
      makeEntry(
        seq++,
        `EXP-${headName.slice(0, 8).toUpperCase()}`,
        headName,
        "Indirect Expenses",
        grandTotal,
        0,
        `Expense ${voucherNumber}`,
      ),
    );
    rows.push(
      makeEntry(
        seq++,
        cashOrBankCode,
        cashOrBankName,
        cashOrBankGroup,
        0,
        grandTotal,
        `Paid ${voucherNumber}`,
        partyId,
      ),
    );
  } else if (voucherType === "income") {
    const headName = String(details["accountHead"] || "Other Operating Income");
    rows.push(
      makeEntry(
        seq++,
        cashOrBankCode,
        cashOrBankName,
        cashOrBankGroup,
        grandTotal,
        0,
        `Received ${voucherNumber}`,
        partyId,
      ),
    );
    rows.push(
      makeEntry(
        seq++,
        `INC-${headName.slice(0, 8).toUpperCase()}`,
        headName,
        "Indirect Income",
        0,
        grandTotal,
        `Income ${voucherNumber}`,
      ),
    );
  } else if (
    voucherType === "journal" ||
    voucherType === "contra" ||
    voucherType === "opening_balance"
  ) {
    const debitAccount = String(details["debitAccount"] || "General Ledger Debit");
    const creditAccount = String(details["creditAccount"] || "General Ledger Credit");
    const debitGroup = String(
      details["debitGroup"] || (voucherType === "contra" ? "Cash & Bank" : "General"),
    );
    const creditGroup = String(
      details["creditGroup"] || (voucherType === "contra" ? "Cash & Bank" : "General"),
    );
    rows.push(
      makeEntry(
        seq++,
        `GL-${debitAccount.slice(0, 8).toUpperCase()}`,
        debitAccount,
        debitGroup,
        grandTotal,
        0,
        `${voucherType} ${voucherNumber}`,
        partyId,
      ),
    );
    rows.push(
      makeEntry(
        seq++,
        `GL-${creditAccount.slice(0, 8).toUpperCase()}`,
        creditAccount,
        creditGroup,
        0,
        grandTotal,
        `${voucherType} ${voucherNumber}`,
        partyId,
      ),
    );
  }

  return rows;
}

export function buildStockLedgerMovements(params: {
  workspaceId: string;
  ownerId: string;
  voucher: VoucherRecord;
  items: VoucherLineItem[];
}): Omit<StockLedgerEntry, "createdAt">[] {
  const { workspaceId, ownerId, voucher, items } = params;
  if (voucher.status === "cancelled" || voucher.status === "draft") return [];
  if (voucher.voucherType === "purchase_order") return [];
  if (isMemoVoucher(voucher)) return [];

  if (voucher.voucherType === "sales" && voucher.details?.["fromChallanId"]) {
    return [];
  }

  const godown = String(voucher.details?.["godown"] || "Main Godown");
  const rows: Omit<StockLedgerEntry, "createdAt">[] = [];
  let seq = 1;

  for (const item of items) {
    if (!item.itemId && !item.itemName) continue;
    const qty = Number(
      item.meter > 0 && isMeterUnit(item.unit)
        ? item.meter
        : item.weight > 0 && isKgUnit(item.unit)
          ? item.weight
          : item.qty || item.meter || item.weight || 0,
    );
    if (qty <= 0) continue;

    if (voucher.voucherType === "purchase" || voucher.voucherType === "sales_return") {
      rows.push({
        id: `${voucher.id}_sl_${seq++}`,
        workspaceId,
        ownerId,
        entryDate: voucher.voucherDate,
        voucherType: voucher.voucherType,
        voucherNumber: voucher.voucherNumber,
        voucherId: voucher.id,
        itemId: item.itemId || `item_${seq}`,
        itemName: item.itemName,
        category: item.category || "Grey Fabric Stock",
        godown,
        stockIn: round2(qty),
        stockOut: 0,
        rate: round2(item.rate),
        value: round2(qty * item.rate),
        details: {
          partyName: voucher.partyName ?? "",
          takaNumber: item.takaNumber ?? "",
          beamNumber: item.beamNumber ?? "",
          unit: item.unit,
          quality: item.quality,
        },
      });
    } else if (voucher.voucherType === "sales" || voucher.voucherType === "purchase_return") {
      rows.push({
        id: `${voucher.id}_sl_${seq++}`,
        workspaceId,
        ownerId,
        entryDate: voucher.voucherDate,
        voucherType: voucher.voucherType,
        voucherNumber: voucher.voucherNumber,
        voucherId: voucher.id,
        itemId: item.itemId || `item_${seq}`,
        itemName: item.itemName,
        category: item.category || "Grey Fabric Stock",
        godown,
        stockIn: 0,
        stockOut: round2(qty),
        rate: round2(item.rate),
        value: round2(qty * item.rate),
        details: {
          partyName: voucher.partyName ?? "",
          takaNumber: item.takaNumber ?? "",
          beamNumber: item.beamNumber ?? "",
          unit: item.unit,
          quality: item.quality,
        },
      });
    } else if (voucher.voucherType === "challan") {
      rows.push({
        id: `${voucher.id}_sl_${seq++}`,
        workspaceId,
        ownerId,
        entryDate: voucher.voucherDate,
        voucherType: "challan_delivery",
        voucherNumber: voucher.voucherNumber,
        voucherId: voucher.id,
        itemId: item.itemId || `item_${seq}`,
        itemName: item.itemName,
        category: item.category || "Grey Fabric Stock",
        godown,
        stockIn: 0,
        stockOut: round2(qty),
        rate: round2(item.rate),
        value: round2(qty * item.rate),
        details: {
          partyName: voucher.partyName ?? "",
          takaNumber: item.takaNumber ?? "",
          beamNumber: item.beamNumber ?? "",
          unit: item.unit,
          quality: item.quality,
        },
      });
    }
  }
  return rows;
}

export function normalizeGSTIN(gstin: string): string {
  return gstin
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

export function findPartyByGSTIN(masters: MasterRecord[], gstin: string): MasterRecord | undefined {
  const norm = normalizeGSTIN(gstin);
  if (!norm) return undefined;
  return masters.find(
    (m) => m.masterType === "party" && normalizeGSTIN(String(m.details?.["gstin"] ?? "")) === norm,
  );
}

export function computeBeamMeterAfterTakaChange(
  currentMeter: number,
  deltaTakaMeter: number,
  currentStatus: BeamStatus = "Running",
): { nextMeter: number; nextStatus: BeamStatus } {
  const nextMeter = Math.max(0, round2(currentMeter - deltaTakaMeter));
  let nextStatus: BeamStatus = currentStatus;
  if (nextMeter <= 0) {
    nextStatus = "Completed";
  } else if (
    deltaTakaMeter > 0 ||
    currentStatus === "New" ||
    currentStatus === "Ready" ||
    currentStatus === "Issued" ||
    currentStatus === "Completed"
  ) {
    nextStatus = "Running";
  }
  return { nextMeter, nextStatus };
}

const INACTIVE_BEAM_STATUSES: ReadonlySet<BeamStatus> = new Set([
  "Completed",
  "Returned",
  "Damaged",
  "Closed",
]);

const BEAM_STATUS_PRIORITY: Record<BeamStatus, number> = {
  Running: 4,
  Issued: 3,
  Ready: 2,
  New: 1,
  Completed: 0,
  Returned: 0,
  Damaged: 0,
  Closed: 0,
};

export function normalizeMachineKey(raw?: unknown): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  const digits = s.replace(/\D+/g, "");
  if (digits) return digits.replace(/^0+/, "") || "0";
  return s.toLowerCase();
}

export function findActiveBeamForMachine(
  beams: BeamRecord[],
  machineNumber?: unknown,
): BeamRecord | undefined {
  const targetKey = normalizeMachineKey(machineNumber);
  if (!targetKey) return undefined;

  const candidates = beams.filter(
    (b) =>
      normalizeMachineKey(b.machineNumber) === targetKey && !INACTIVE_BEAM_STATUSES.has(b.status),
  );
  if (candidates.length === 0) return undefined;

  candidates.sort((a, b) => {
    const aHasMtr = a.currentMeter > 0 ? 1 : 0;
    const bHasMtr = b.currentMeter > 0 ? 1 : 0;
    if (aHasMtr !== bHasMtr) return bHasMtr - aHasMtr;

    const aPrio = BEAM_STATUS_PRIORITY[a.status] ?? 0;
    const bPrio = BEAM_STATUS_PRIORITY[b.status] ?? 0;
    if (aPrio !== bPrio) return bPrio - aPrio;

    const aStamp = String(a.updatedAt || a.beamDate || a.createdAt || "");
    const bStamp = String(b.updatedAt || b.beamDate || b.createdAt || "");
    return bStamp.localeCompare(aStamp);
  });

  return candidates[0];
}

export interface BeamProductionStat {
  takaCount: number;
  producedMeter: number;
  producedWeight: number;
}

export function computeBeamProductionStats(
  beams: BeamRecord[],
  takas: TakaRecord[],
): Map<string, BeamProductionStat> {
  const statsByBeamId = new Map<string, BeamProductionStat>();
  const beamIdByNumber = new Map<string, string>();
  for (const bm of beams) {
    const key = bm.beamNumber.trim().toLowerCase();
    if (key) beamIdByNumber.set(key, bm.id);
    statsByBeamId.set(bm.id, { takaCount: 0, producedMeter: 0, producedWeight: 0 });
  }
  for (const tk of takas) {
    if (tk.status === "Cancelled") continue;
    const bKey = (tk.beamNumber || "").trim().toLowerCase();
    if (!bKey) continue;
    const beamId = beamIdByNumber.get(bKey);
    if (!beamId) continue;
    const prev = statsByBeamId.get(beamId)!;
    prev.takaCount += 1;
    prev.producedMeter = round2(prev.producedMeter + Number(tk.meter || 0));
    prev.producedWeight = round2(prev.producedWeight + Number(tk.netWeight || 0));
  }
  return statsByBeamId;
}

export interface ItemWiseStockUsageRow {
  key: string;
  itemCode: string;
  itemName: string;
  category: string;
  unit: string;
  opening: number;
  received: number;
  used: number;
  available: number;
  usedRefs: string[];
}

export function buildItemWiseYarnAndGreySummary(
  masters: MasterRecord[],
  stockLedger: StockLedgerEntry[],
  itemStockMap: Map<string, number>,
): { yarnItems: ItemWiseStockUsageRow[]; greyItems: ItemWiseStockUsageRow[] } {
  const yarnMap = new Map<string, ItemWiseStockUsageRow>();
  const greyMap = new Map<string, ItemWiseStockUsageRow>();

  const classifyGroup = (rawCat: string, rawUnit: string): "yarn" | "grey" | null => {
    const c = rawCat.toLowerCase();
    const u = rawUnit.toLowerCase();
    if (c.includes("finished")) return null;
    if (c.includes("yarn") || c.includes("cone") || c.includes("beam")) return "yarn";
    if (c.includes("grey") || c.includes("taka")) return "grey";
    if (isKgUnit(u) || u === "cone" || u === "box" || u === "bag") return "yarn";
    if (isMeterUnit(u) || u === "taka") return "grey";
    return null;
  };

  for (const m of masters) {
    if (m.masterType !== "item") continue;
    const cat = String(m.details?.["category"] || m.subType || "");
    const unit = formatUnitLabel(
      m.details?.["unit"] || (cat.toLowerCase().includes("yarn") ? "kg" : "mtr"),
    );
    const grp = classifyGroup(cat, unit);
    if (!grp) continue;

    const opening = round2(Number(m.details?.["openingStock"] ?? 0));
    const available = itemStockMap.get(m.id) ?? opening;
    const targetMap = grp === "yarn" ? yarnMap : greyMap;
    targetMap.set(m.id, {
      key: m.id,
      itemCode: m.code,
      itemName: m.name,
      category: cat || (grp === "yarn" ? "Yarn Stock" : "Grey Fabric Stock"),
      unit,
      opening,
      received: 0,
      used: 0,
      available: round2(available),
      usedRefs: [],
    });
  }

  for (const sl of stockLedger) {
    const unit = String(sl.details?.["unit"] || "");
    const grp = classifyGroup(sl.category || "", unit);
    if (!grp) continue;

    const targetMap = grp === "yarn" ? yarnMap : greyMap;
    const existingById = targetMap.get(sl.itemId);
    const fallbackKey = existingById ? sl.itemId : `name_${sl.itemName.trim().toLowerCase()}`;
    const row = existingById ??
      targetMap.get(fallbackKey) ?? {
        key: fallbackKey,
        itemCode: "",
        itemName: sl.itemName || (grp === "yarn" ? "Yarn Item" : "Grey Fabric"),
        category: sl.category || (grp === "yarn" ? "Yarn Stock" : "Grey Fabric Stock"),
        unit: formatUnitLabel(unit || (grp === "yarn" ? "kg" : "mtr")),
        opening: 0,
        received: 0,
        used: 0,
        available: 0,
        usedRefs: [],
      };

    row.received = round2(row.received + Number(sl.stockIn || 0));
    row.used = round2(row.used + Number(sl.stockOut || 0));
    if (!existingById) {
      row.available = round2(row.opening + row.received - row.used);
    }
    if (sl.stockOut > 0 && sl.voucherNumber && !row.usedRefs.includes(sl.voucherNumber)) {
      row.usedRefs.push(sl.voucherNumber);
    }
    targetMap.set(row.key, row);
  }

  return {
    yarnItems: [...yarnMap.values()].sort((a, b) => a.itemName.localeCompare(b.itemName)),
    greyItems: [...greyMap.values()].sort((a, b) => a.itemName.localeCompare(b.itemName)),
  };
}

export function isHsn5407(hsn?: unknown): boolean {
  const norm = String(hsn ?? "")
    .trim()
    .replace(/\s+/g, "");
  return norm.startsWith("5407");
}

export function filterItemsForVoucherType(
  items: MasterRecord[],
  voucherType: string,
  strictHsn5407 = true,
): MasterRecord[] {
  const activeItems = items.filter((m) => m.masterType === "item" && m.active !== false);
  if (!strictHsn5407) return activeItems;

  if (
    voucherType === "challan" ||
    voucherType === "sales" ||
    voucherType === "sales_return" ||
    voucherType === "credit_note"
  ) {
    return activeItems.filter((m) => isHsn5407(m.details?.["hsn"]));
  }
  if (
    voucherType === "purchase" ||
    voucherType === "purchase_order" ||
    voucherType === "purchase_return" ||
    voucherType === "debit_note"
  ) {
    return activeItems.filter((m) => !isHsn5407(m.details?.["hsn"]));
  }
  return activeItems;
}

export const DEFAULT_APP_PREFERENCES: AppPreferences = {
  logoDataUrl: "",
  primaryColor: "#1d4ed8",
  challanAccentColor: "#1d4ed8",
  darkMode: false,
  compactMode: false,
  challanCopiesPerA4: 2,
  defaultInvoiceLayout: "A4",
  printShowLogo: true,
  printShowQr: true,
  printShowBank: true,
  printShowAgentLot: true,
  defaultChallanNote:
    "NO ANY WEAVING DEFECT GUARANTEE ON GREY SO CHECK AND SEND MILL... ONLY PRINT QUALITY",
  enableAiScan: true,
  geminiModel: "gemini-3.5-flash-lite",
  strictHsn5407ForSalesChallan: true,
  requireChallanForSales: true,
  autoBeamFromPurchase: true,
  autoDeductBeamOnTaka: true,
  autoDeductWeftYarnOnTaka: true,
  autoMarkTakaDeliveredOnChallan: true,
  autoRoundOff: true,
  enabledModules: {
    beam: true,
    taka: true,
    stock: true,
    production: true,
    quality_control: true,
    gst: true,
    accounts: true,
    barcode: true,
    notifications: true,
  },
};

export function mergeAppPreferences(raw?: Record<string, unknown> | null): AppPreferences {
  const src = raw ?? {};
  const rawModel = String(src["geminiModel"] ?? "");
  const geminiModel: ScanGeminiModel =
    rawModel === "gemini-3.5-flash-lite" ||
    rawModel === "gemini-2.5-flash" ||
    rawModel === "gemini-1.5-flash"
      ? (rawModel as ScanGeminiModel)
      : DEFAULT_APP_PREFERENCES.geminiModel;

  const rawLayout = String(src["defaultInvoiceLayout"] ?? "");
  const defaultInvoiceLayout: AppPreferences["defaultInvoiceLayout"] =
    rawLayout === "HalfA4" || rawLayout === "Thermal" ? rawLayout : "A4";

  const rawMod =
    typeof src["enabledModules"] === "object" && src["enabledModules"] !== null
      ? (src["enabledModules"] as Record<string, unknown>)
      : {};

  const boolOr = (val: unknown, fallback: boolean): boolean =>
    typeof val === "boolean" ? val : fallback;

  return {
    logoDataUrl:
      typeof src["logoDataUrl"] === "string"
        ? src["logoDataUrl"]
        : DEFAULT_APP_PREFERENCES.logoDataUrl,
    primaryColor:
      typeof src["primaryColor"] === "string" && /^#[0-9a-fA-F]{6}$/.test(src["primaryColor"])
        ? src["primaryColor"]
        : DEFAULT_APP_PREFERENCES.primaryColor,
    challanAccentColor:
      typeof src["challanAccentColor"] === "string" &&
      /^#[0-9a-fA-F]{6}$/.test(src["challanAccentColor"])
        ? src["challanAccentColor"]
        : DEFAULT_APP_PREFERENCES.challanAccentColor,
    darkMode: boolOr(src["darkMode"], DEFAULT_APP_PREFERENCES.darkMode),
    compactMode: boolOr(src["compactMode"], DEFAULT_APP_PREFERENCES.compactMode),
    challanCopiesPerA4: src["challanCopiesPerA4"] === 1 ? 1 : 2,
    defaultInvoiceLayout,
    printShowLogo: boolOr(src["printShowLogo"], DEFAULT_APP_PREFERENCES.printShowLogo),
    printShowQr: boolOr(src["printShowQr"], DEFAULT_APP_PREFERENCES.printShowQr),
    printShowBank: boolOr(src["printShowBank"], DEFAULT_APP_PREFERENCES.printShowBank),
    printShowAgentLot: boolOr(src["printShowAgentLot"], DEFAULT_APP_PREFERENCES.printShowAgentLot),
    defaultChallanNote:
      typeof src["defaultChallanNote"] === "string"
        ? src["defaultChallanNote"]
        : DEFAULT_APP_PREFERENCES.defaultChallanNote,
    enableAiScan: boolOr(src["enableAiScan"], DEFAULT_APP_PREFERENCES.enableAiScan),
    geminiModel,
    strictHsn5407ForSalesChallan: boolOr(
      src["strictHsn5407ForSalesChallan"],
      DEFAULT_APP_PREFERENCES.strictHsn5407ForSalesChallan,
    ),
    requireChallanForSales: boolOr(
      src["requireChallanForSales"],
      DEFAULT_APP_PREFERENCES.requireChallanForSales,
    ),
    autoBeamFromPurchase: boolOr(
      src["autoBeamFromPurchase"],
      DEFAULT_APP_PREFERENCES.autoBeamFromPurchase,
    ),
    autoDeductBeamOnTaka: boolOr(
      src["autoDeductBeamOnTaka"],
      DEFAULT_APP_PREFERENCES.autoDeductBeamOnTaka,
    ),
    autoDeductWeftYarnOnTaka: boolOr(
      src["autoDeductWeftYarnOnTaka"],
      DEFAULT_APP_PREFERENCES.autoDeductWeftYarnOnTaka,
    ),
    autoMarkTakaDeliveredOnChallan: boolOr(
      src["autoMarkTakaDeliveredOnChallan"],
      DEFAULT_APP_PREFERENCES.autoMarkTakaDeliveredOnChallan,
    ),
    autoRoundOff: boolOr(src["autoRoundOff"], DEFAULT_APP_PREFERENCES.autoRoundOff),
    enabledModules: {
      beam: boolOr(rawMod["beam"], true),
      taka: boolOr(rawMod["taka"], true),
      stock: boolOr(rawMod["stock"], true),
      production: boolOr(rawMod["production"], true),
      quality_control: boolOr(rawMod["quality_control"], true),
      gst: boolOr(rawMod["gst"], true),
      accounts: boolOr(rawMod["accounts"], true),
      barcode: boolOr(rawMod["barcode"], true),
      notifications: boolOr(rawMod["notifications"], true),
    },
  };
}

export function formatWhatsAppPhone(rawPhone?: unknown): string {
  const digits = String(rawPhone ?? "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  return digits;
}

export function resolvePartyWhatsAppNumber(
  masters: MasterRecord[],
  partyId?: string,
  partyName?: string,
): { raw: string; waDigits: string; display: string } {
  const party =
    (partyId ? masters.find((m) => m.masterType === "party" && m.id === partyId) : undefined) ||
    (partyName
      ? masters.find(
          (m) =>
            m.masterType === "party" &&
            m.name.trim().toLowerCase() === partyName.trim().toLowerCase(),
        )
      : undefined);

  const raw = String(
    party?.details["whatsapp"] || party?.details["mobile"] || party?.details["phone"] || "",
  ).trim();
  const waDigits = formatWhatsAppPhone(raw);
  const display = waDigits
    ? waDigits.startsWith("91") && waDigits.length === 12
      ? `+91 ${waDigits.slice(2)}`
      : `+${waDigits}`
    : "";
  return { raw, waDigits, display };
}

export const DEFAULT_INTEREST_RATE_MONTHLY_PCT = 1.5;

export function resolveVoucherDueDate(voucher: VoucherRecord, party?: MasterRecord): string {
  const explicitDue = String(voucher.details?.["dueDate"] ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(explicitDue)) return explicitDue;
  const creditDaysRaw = Number(
    party?.details?.["creditDays"] ?? voucher.details?.["creditDays"] ?? 30,
  );
  const creditDays = Number.isFinite(creditDaysRaw) && creditDaysRaw >= 0 ? creditDaysRaw : 30;
  const d = new Date(`${voucher.voucherDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return voucher.voucherDate;
  d.setUTCDate(d.getUTCDate() + creditDays);
  return d.toISOString().slice(0, 10);
}

export function computeOverdueInterest(params: {
  principal: number;
  dueDate: string;
  asOfDate: string;
  monthlyRatePct?: number;
  annualRatePct?: number;
  basis?: "monthly_30" | "annual_365";
}): {
  overdueDays: number;
  monthlyRatePct: number;
  annualRatePct: number;
  interestAmount: number;
  perDayInterest: number;
} {
  const principal = Math.max(0, Number(params.principal) || 0);
  const basis = params.basis ?? "monthly_30";
  const monthlyRatePct =
    params.monthlyRatePct !== undefined && Number.isFinite(params.monthlyRatePct)
      ? Math.max(0, params.monthlyRatePct)
      : params.annualRatePct !== undefined && Number.isFinite(params.annualRatePct)
        ? round2(Math.max(0, params.annualRatePct) / 12)
        : DEFAULT_INTEREST_RATE_MONTHLY_PCT;
  const annualRatePct =
    params.annualRatePct !== undefined && Number.isFinite(params.annualRatePct)
      ? Math.max(0, params.annualRatePct)
      : round2(monthlyRatePct * 12);

  const perDayInterest =
    principal > 0 && annualRatePct > 0
      ? basis === "annual_365"
        ? round2((principal * (annualRatePct / 100)) / 365)
        : round2((principal * (monthlyRatePct / 100)) / 30)
      : 0;

  if (!params.dueDate || !params.asOfDate) {
    return { overdueDays: 0, monthlyRatePct, annualRatePct, interestAmount: 0, perDayInterest };
  }
  const dueMs = new Date(`${params.dueDate}T00:00:00Z`).getTime();
  const asOfMs = new Date(`${params.asOfDate}T00:00:00Z`).getTime();
  if (Number.isNaN(dueMs) || Number.isNaN(asOfMs)) {
    return { overdueDays: 0, monthlyRatePct, annualRatePct, interestAmount: 0, perDayInterest };
  }
  const overdueDays = Math.max(0, Math.floor((asOfMs - dueMs) / 86400000));
  if (overdueDays <= 0 || principal <= 0) {
    return { overdueDays, monthlyRatePct, annualRatePct, interestAmount: 0, perDayInterest };
  }
  const interestAmount =
    basis === "annual_365"
      ? round2((principal * (annualRatePct / 100) * overdueDays) / 365)
      : round2((principal * (monthlyRatePct / 100) * overdueDays) / 30);
  return { overdueDays, monthlyRatePct, annualRatePct, interestAmount, perDayInterest };
}

// =============================================================================
// NEWTECH (INFO19) Architecture, Reference Codes & Formula Engine
// Source: architecture_f3376001.md
// =============================================================================

export const NEWTECH_DEFAULT_ANNUAL_INTEREST_PCT = 24;

export interface NewtechBookCode {
  code: string;
  label: string;
  voucherType: VoucherRecord["voucherType"];
  isMemo: boolean;
  sign: 1 | -1;
  gstNote: string;
}

export const NEWTECH_BOOK_CODES: readonly NewtechBookCode[] = [
  {
    code: "SAL1",
    label: "SAL1 — GST Sales (5%)",
    voucherType: "sales",
    isMemo: false,
    sign: 1,
    gstNote: "CGST 2.5% + SGST 2.5%",
  },
  {
    code: "SAL1P",
    label: "SAL1P — Memo Sales (5% Proforma)",
    voucherType: "sales",
    isMemo: true,
    sign: 1,
    gstNote: "Excluded from AccLedger & Stock",
  },
  {
    code: "SAL1PP",
    label: "SAL1PP — Non-GST Discount Memo",
    voucherType: "sales",
    isMemo: true,
    sign: 1,
    gstNote: "0% GST, Discount Only, Excluded",
  },
  {
    code: "SALGEN",
    label: "SALGEN — General / Service Sales",
    voucherType: "sales",
    isMemo: false,
    sign: 1,
    gstNote: "General Sales",
  },
  {
    code: "RETSAL",
    label: "RETSAL (RET*) — Sales Return",
    voucherType: "sales_return",
    isMemo: false,
    sign: -1,
    gstNote: "Stock +",
  },
  {
    code: "PUR4",
    label: "PUR4 — GST Purchase (12% / Yarn)",
    voucherType: "purchase",
    isMemo: false,
    sign: -1,
    gstNote: "Stored negative in legacy SalesMst",
  },
  {
    code: "PURGEN",
    label: "PURGEN — General Expense Purchase",
    voucherType: "purchase",
    isMemo: false,
    sign: -1,
    gstNote: "Stock +",
  },
  {
    code: "PURMIL",
    label: "PURMIL — Millgin / Store Purchase",
    voucherType: "purchase",
    isMemo: false,
    sign: -1,
    gstNote: "Stock +",
  },
  {
    code: "RETPUR",
    label: "RETPUR (RPT*) — Purchase Return",
    voucherType: "purchase_return",
    isMemo: false,
    sign: 1,
    gstNote: "Stock -",
  },
] as const;

export function getNewtechLedTypeCode(voucherType: string, paymentMode?: string): string {
  const mode = String(paymentMode || "").toLowerCase();
  switch (voucherType) {
    case "sales":
      return "SAL1";
    case "sales_return":
      return "RETSAL";
    case "purchase":
      return "PUR4";
    case "purchase_return":
      return "RETPUR";
    case "receipt":
      return mode === "cash" ? "CASRCT" : "BNKRCT";
    case "payment":
      return mode === "cash" ? "CASPMT" : "BNKPMT";
    case "journal":
      return "JOURNL";
    case "contra":
      return "BNKTRF";
    case "debit_note":
      return "DBNOTE";
    case "credit_note":
      return "CRNOTE";
    case "opening_balance":
      return "OPNBAL";
    case "expense":
      return mode === "cash" ? "CASPMT" : "BNKPMT";
    case "income":
      return mode === "cash" ? "CASRCT" : "BNKRCT";
    default:
      return voucherType.toUpperCase().slice(0, 6);
  }
}

/**
 * NEWTECH Section 5.4: Running Ledger Balance formatting.
 * Signed convention: Debit (DB) > 0, Credit (CR) < 0.
 */
export function formatDrCrBalance(signedAmount: number): {
  absAmount: number;
  side: "DB" | "CR";
  formatted: string;
} {
  const val = round2(signedAmount);
  const side: "DB" | "CR" = val < 0 ? "CR" : "DB";
  const absAmount = Math.abs(val);
  return {
    absAmount,
    side,
    formatted: `${formatINR(absAmount)} ${side}`,
  };
}

/**
 * NEWTECH Section 2.2 & 5.2: Maps clean LoomLedger GST voucher fields to legacy SalesMst columns.
 * Always keeps clean cgst/sgst/igst/discount separated in LoomLedger while exposing exact legacy parity.
 */
export interface NewtechLegacySalesMapping {
  SAL_TYPE: string;
  Sal_Amt: number;
  Sal_DisRt: number;
  Sal_DisAmt: number;
  SAL_NCCD: number;
  SAL_NCCDAMT: number;
  SAL_TXVAT: number;
  SAL_TXAMT: number;
  Sal_NetAmt: number;
  postsToAccLedger: boolean;
  updatesStockQty: boolean;
}

export function getNewtechLegacySalesMapping(voucher: VoucherRecord): NewtechLegacySalesMapping {
  const details = voucher.details ?? {};
  const defaultCode =
    voucher.voucherType === "purchase"
      ? "PUR4"
      : voucher.voucherType === "purchase_return"
        ? "RETPUR"
        : voucher.voucherType === "sales_return"
          ? "RETSAL"
          : String(details["taxMode"] || "") === "Non-GST"
            ? "SAL1PP"
            : "SAL1";
  const salType = String(details["bookCode"] || details["salType"] || defaultCode)
    .trim()
    .toUpperCase();
  const taxable = round2(Number(details["taxableValue"] ?? voucher.grandTotal));
  const cgst = Math.round(Number(details["cgstTotal"] ?? 0));
  const sgst = Math.round(Number(details["sgstTotal"] ?? 0));
  const disRt = Number(details["headerDiscountPct"] ?? 0);
  const isMemo = isMemoVoucher(voucher);
  const halfRate = taxable > 0 ? round2(((cgst + sgst) / 2 / taxable) * 100) : 0;

  if (salType === "SAL1PP") {
    const netMemo = Math.round(taxable * (1 - disRt / 100));
    return {
      SAL_TYPE: salType,
      Sal_Amt: taxable,
      Sal_DisRt: disRt,
      Sal_DisAmt: Math.round((taxable * disRt) / 100),
      SAL_NCCD: 0,
      SAL_NCCDAMT: 0,
      SAL_TXVAT: 0,
      SAL_TXAMT: 0,
      Sal_NetAmt: netMemo,
      postsToAccLedger: false,
      updatesStockQty: false,
    };
  }

  if (salType === "SAL1P") {
    return {
      SAL_TYPE: salType,
      Sal_Amt: taxable,
      Sal_DisRt: disRt,
      Sal_DisAmt: cgst, // legacy SAL1P stores CGST in Sal_DisAmt
      SAL_NCCD: halfRate,
      SAL_NCCDAMT: sgst,
      SAL_TXVAT: halfRate,
      SAL_TXAMT: 0,
      Sal_NetAmt: round2(taxable + sgst + cgst),
      postsToAccLedger: false,
      updatesStockQty: false,
    };
  }

  if (salType.startsWith("PUR")) {
    return {
      SAL_TYPE: salType,
      Sal_Amt: taxable,
      Sal_DisRt: disRt,
      Sal_DisAmt: sgst, // legacy PUR4 stores SGST in Sal_DisAmt
      SAL_NCCD: 0,
      SAL_NCCDAMT: 0,
      SAL_TXVAT: halfRate,
      SAL_TXAMT: cgst,
      Sal_NetAmt: -Math.abs(round2(taxable + cgst + sgst)), // negative for PUR*
      postsToAccLedger: !isMemo,
      updatesStockQty: !isMemo,
    };
  }

  return {
    SAL_TYPE: salType,
    Sal_Amt: taxable,
    Sal_DisRt: disRt,
    Sal_DisAmt: sgst, // legacy SAL1 mirrors SGST in Sal_DisAmt (not subtracted)
    SAL_NCCD: halfRate,
    SAL_NCCDAMT: sgst,
    SAL_TXVAT: halfRate,
    SAL_TXAMT: cgst,
    Sal_NetAmt: Math.abs(round2(voucher.grandTotal)),
    postsToAccLedger: !isMemo,
    updatesStockQty: !isMemo,
  };
}

/**
 * NEWTECH Section 5.1 & 5.3: Reverse Tax Extraction from tax-inclusive amount.
 * Supports modern GST slabs (5%, 12%, 18%, 28%) and legacy VAT slabs (4%+1% = 1.05, 12.5%+2.5% = 1.15).
 */
export function extractReverseTax(
  inclusiveAmount: number,
  primaryRatePct: number,
  addTaxRatePct = 0,
): {
  baseAmount: number;
  primaryTax: number;
  addTax: number;
  cgst: number;
  sgst: number;
  totalTax: number;
} {
  const gross = Math.max(0, Number(inclusiveAmount) || 0);
  const pRate = Math.max(0, Number(primaryRatePct) || 0);
  const aRate = Math.max(0, Number(addTaxRatePct) || 0);
  const divisor = 1 + (pRate + aRate) / 100;
  const baseAmount = round2(gross / divisor);
  const primaryTax = round2(baseAmount * (pRate / 100));
  const addTax = round2(baseAmount * (aRate / 100));
  const totalTax = round2(primaryTax + addTax);
  const cgst = round2(primaryTax / 2);
  const sgst = round2(primaryTax - cgst);
  return { baseAmount, primaryTax, addTax, cgst, sgst, totalTax };
}

/**
 * NEWTECH Section 5.3: ChargesMst (21-row Local Excise/VAT & Import Duty Engine).
 */
export interface ChargeMstDefinition {
  id: number;
  name: string;
  scope: "Local" | "Import" | "Both";
  sign: "+" | "-" | "";
  formula: string;
  note?: string;
}

export const CHARGES_MST_DEFINITIONS: readonly ChargeMstDefinition[] = [
  { id: 1, name: "BED", scope: "Local", sign: "+", formula: "G * P1 / 100" },
  { id: 2, name: "AED", scope: "Local", sign: "+", formula: "Manual / rate-based" },
  { id: 3, name: "NCCD", scope: "Local", sign: "+", formula: "G * P3 / 100" },
  { id: 4, name: "ED CESS", scope: "Local", sign: "+", formula: "(A1 + A2 + A3) * P4 / 100" },
  { id: 5, name: "S & H CESS", scope: "Local", sign: "+", formula: "(A1 + A2 + A3) * P5 / 100" },
  {
    id: 6,
    name: "CST",
    scope: "Local",
    sign: "+",
    formula: "(G + A1 + A2 + A3 + A4 + A5 + A8 + A10) * P6 / 100",
  },
  { id: 7, name: "FREIGHT", scope: "Local", sign: "+", formula: "Flat amount" },
  { id: 8, name: "OTHERS", scope: "Local", sign: "+", formula: "Flat amount" },
  { id: 9, name: "INSURANCE", scope: "Local", sign: "+", formula: "Flat amount" },
  { id: 10, name: "DISCOUNT", scope: "Local", sign: "-", formula: "Flat amount (subtracted)" },
  {
    id: 11,
    name: "VAT",
    scope: "Local",
    sign: "+",
    formula: "(G + A1 + A2 + A3 + A4 + A5 + A7 + A8 + A10) * P11 / 100",
  },
  { id: 12, name: "CUSTOM DUTY", scope: "Import", sign: "+", formula: "(G * P12) / 100" },
  { id: 13, name: "N.C.C.D", scope: "Import", sign: "+", formula: "((G + A12) * P13) / 100" },
  {
    id: 14,
    name: "EXCISE DUTY ON TOTAL VALUE",
    scope: "Import",
    sign: "+",
    formula: "((G + A12 + A13) * P14) / 100",
  },
  { id: 15, name: "CESS", scope: "Import", sign: "+", formula: "((G + A12) * P15) / 100" },
  {
    id: 16,
    name: "EDUCATIONAL CESS ON CVD1",
    scope: "Import",
    sign: "+",
    formula: "((A14 + A15) * P17) / 100",
    note: "Legacy swaps P17/P16 with row 17",
  },
  {
    id: 17,
    name: "EDUCATIONAL CESS ON CVD2",
    scope: "Import",
    sign: "+",
    formula: "((A14 + A15) * P16) / 100",
    note: "Legacy swaps P16/P17 with row 16",
  },
  {
    id: 18,
    name: "CUSTOME CESS1",
    scope: "Import",
    sign: "+",
    formula: "(A12 + A13 + A14 + A15 + A16 + A17) * P18 / 100",
  },
  {
    id: 19,
    name: "CUSTOME CESS2",
    scope: "Import",
    sign: "+",
    formula: "(A12 + A13 + A14 + A15 + A16 + A17) * P19 / 100",
  },
  { id: 20, name: "ADDL. DUTY", scope: "Import", sign: "+", formula: "(G + A12..A19) * P20 / 100" },
  { id: 21, name: "P & F CHARGES", scope: "Both", sign: "+", formula: "Flat amount" },
] as const;

export function computeChargesMst(
  gross: number,
  rates: Partial<Record<number, number>>,
  flatAmounts: Partial<Record<number, number>> = {},
  options: { emulateLegacyCvdSwap?: boolean } = {},
): {
  gross: number;
  amounts: Record<number, number>;
  localTotal: number;
  importTotal: number;
  netTotal: number;
} {
  const G = round2(Math.max(0, Number(gross) || 0));
  const P = (id: number) => Number(rates[id] ?? 0);
  const F = (id: number) => Number(flatAmounts[id] ?? 0);
  const A: Record<number, number> = {};

  // Local engine (1..11)
  A[1] = round2((G * P(1)) / 100);
  A[2] = round2(F(2));
  A[3] = round2((G * P(3)) / 100);
  A[4] = round2(((A[1] + A[2] + A[3]) * P(4)) / 100);
  A[5] = round2(((A[1] + A[2] + A[3]) * P(5)) / 100);
  A[7] = round2(F(7));
  A[8] = round2(F(8));
  A[9] = round2(F(9));
  // Discount is signed negative when flat amount is given positive
  A[10] = -Math.abs(round2(F(10)));
  A[6] = round2(((G + A[1] + A[2] + A[3] + A[4] + A[5] + A[8] + A[10]) * P(6)) / 100);
  A[11] = round2(((G + A[1] + A[2] + A[3] + A[4] + A[5] + A[7] + A[8] + A[10]) * P(11)) / 100);

  // Import engine (12..20)
  A[12] = round2((G * P(12)) / 100);
  A[13] = round2(((G + A[12]) * P(13)) / 100);
  A[14] = round2(((G + A[12] + A[13]) * P(14)) / 100);
  A[15] = round2(((G + A[12]) * P(15)) / 100);
  if (options.emulateLegacyCvdSwap) {
    A[16] = round2(((A[14] + A[15]) * P(17)) / 100);
    A[17] = round2(((A[14] + A[15]) * P(16)) / 100);
  } else {
    A[16] = round2(((A[14] + A[15]) * P(16)) / 100);
    A[17] = round2(((A[14] + A[15]) * P(17)) / 100);
  }
  const impSub = A[12] + A[13] + A[14] + A[15] + A[16] + A[17];
  A[18] = round2((impSub * P(18)) / 100);
  A[19] = round2((impSub * P(19)) / 100);
  A[20] = round2(((G + impSub + A[18] + A[19]) * P(20)) / 100);
  A[21] = round2(F(21));

  const localTotal = round2(
    A[1] + A[2] + A[3] + A[4] + A[5] + A[6] + A[7] + A[8] + A[9] + A[10] + A[11],
  );
  const importTotal = round2(A[12] + A[13] + A[14] + A[15] + A[16] + A[17] + A[18] + A[19] + A[20]);
  const netTotal = round2(G + localTotal + importTotal + A[21]);
  return { gross: G, amounts: A, localTotal, importTotal, netTotal };
}

/**
 * NEWTECH Section 6.2: Complete 30-Group Chart of Accounts (patiya2026.mdb -> GroupMst).
 */
export interface NewtechAccountGroup {
  grCode: number;
  name: string;
  defType: "D" | "C";
  primary: "Y" | "N";
  parentCode: number;
  gpnp: "GROSS EXPENSE" | "NET EXPENSE" | "GROSS INCOME" | "NET INCOME" | "";
}

export const NEWTECH_GROUP_MST: readonly NewtechAccountGroup[] = [
  { grCode: 1, name: "Bank Accounts", defType: "D", primary: "N", parentCode: 5, gpnp: "" },
  { grCode: 2, name: "Bank o/d Accounts", defType: "C", primary: "N", parentCode: 15, gpnp: "" },
  { grCode: 3, name: "Capital Account", defType: "C", primary: "Y", parentCode: 0, gpnp: "" },
  { grCode: 4, name: "Cash-In-Hand", defType: "D", primary: "N", parentCode: 5, gpnp: "" },
  { grCode: 5, name: "Current Assets", defType: "D", primary: "Y", parentCode: 0, gpnp: "" },
  { grCode: 6, name: "Current Liabilities", defType: "C", primary: "Y", parentCode: 0, gpnp: "" },
  { grCode: 7, name: "Duties & Taxes", defType: "D", primary: "N", parentCode: 6, gpnp: "" },
  {
    grCode: 8,
    name: "Expenses (Direct/Mfr.)",
    defType: "D",
    primary: "N",
    parentCode: 21,
    gpnp: "GROSS EXPENSE",
  },
  {
    grCode: 9,
    name: "Expenses (Indirect/Non Opr.)",
    defType: "D",
    primary: "N",
    parentCode: 21,
    gpnp: "NET EXPENSE",
  },
  { grCode: 10, name: "Fixed Assets", defType: "D", primary: "Y", parentCode: 0, gpnp: "" },
  {
    grCode: 11,
    name: "Income (Direct/Opr.)",
    defType: "C",
    primary: "N",
    parentCode: 21,
    gpnp: "GROSS INCOME",
  },
  {
    grCode: 12,
    name: "Income (Indirect/Non Opr.)",
    defType: "C",
    primary: "N",
    parentCode: 21,
    gpnp: "NET INCOME",
  },
  { grCode: 13, name: "Investments", defType: "D", primary: "Y", parentCode: 0, gpnp: "" },
  {
    grCode: 14,
    name: "Loans & Advances (Asset)",
    defType: "D",
    primary: "N",
    parentCode: 5,
    gpnp: "",
  },
  { grCode: 15, name: "Loans (Liability)", defType: "C", primary: "Y", parentCode: 0, gpnp: "" },
  {
    grCode: 16,
    name: "Pre-Operative Expenses",
    defType: "D",
    primary: "Y",
    parentCode: 0,
    gpnp: "",
  },
  { grCode: 17, name: "Profit & Loss", defType: "D", primary: "Y", parentCode: 0, gpnp: "" },
  {
    grCode: 18,
    name: "Provisions / Expenses Payable",
    defType: "C",
    primary: "N",
    parentCode: 6,
    gpnp: "",
  },
  {
    grCode: 19,
    name: "Purchase",
    defType: "D",
    primary: "N",
    parentCode: 21,
    gpnp: "GROSS INCOME",
  },
  { grCode: 20, name: "Reserves & Surplus", defType: "C", primary: "N", parentCode: 3, gpnp: "" },
  {
    grCode: 21,
    name: "Revenue Accounts",
    defType: "C",
    primary: "Y",
    parentCode: 0,
    gpnp: "GROSS INCOME",
  },
  { grCode: 22, name: "Sale", defType: "C", primary: "N", parentCode: 21, gpnp: "GROSS INCOME" },
  { grCode: 23, name: "Secured Loans", defType: "C", primary: "N", parentCode: 15, gpnp: "" },
  {
    grCode: 24,
    name: "Securities & Deposits",
    defType: "D",
    primary: "N",
    parentCode: 5,
    gpnp: "",
  },
  {
    grCode: 25,
    name: "Stock-in-Hand",
    defType: "D",
    primary: "N",
    parentCode: 5,
    gpnp: "GROSS INCOME",
  },
  { grCode: 26, name: "Sundry Creditors", defType: "C", primary: "N", parentCode: 6, gpnp: "" },
  { grCode: 27, name: "Sundry Debtors", defType: "D", primary: "N", parentCode: 5, gpnp: "" },
  { grCode: 28, name: "Suspense Account", defType: "C", primary: "Y", parentCode: 0, gpnp: "" },
  { grCode: 29, name: "Unsecured Loans", defType: "C", primary: "N", parentCode: 15, gpnp: "" },
  {
    grCode: 35,
    name: "CLOSING STOCK",
    defType: "D",
    primary: "N",
    parentCode: 6,
    gpnp: "GROSS INCOME",
  },
] as const;

export function mapAccountGroupToNewtechCode(accountGroup: string): number {
  const g = accountGroup.trim().toLowerCase();
  if (g === "bank" || g.includes("bank account")) return 1;
  if (g.includes("cash")) return 4;
  if (g.includes("sundry debtor")) return 27;
  if (g.includes("sundry creditor")) return 26;
  if (g.includes("duties") || g.includes("tax")) return 7;
  if (g.includes("sales")) return 22;
  if (g.includes("purchase")) return 19;
  if (g.includes("direct expense")) return 8;
  if (g.includes("indirect expense")) return 9;
  if (g.includes("direct income")) return 11;
  if (g.includes("indirect income")) return 12;
  if (g.includes("capital")) return 3;
  if (g.includes("fixed asset")) return 10;
  if (g.includes("current asset")) return 5;
  if (g.includes("stock")) return 25;
  return 28; // Suspense / General fallback
}

/**
 * NEWTECH Section 5.5: Textile Production Formulas
 */
export function computeBeamShortagePct(
  totalMeter: number,
  receivedMeter: number,
  openingMeter = 0,
): number {
  const tot = Number(totalMeter) || 0;
  const op = Number(openingMeter) || 0;
  const rec = Number(receivedMeter) || 0;
  const denom = tot === 0 ? 1 : tot;
  return round2(((tot - op - rec) / denom) * 100);
}

export function computeMeterPerKgAverage(totalMeter: number, totalWeightKg: number): number {
  const mtr = Number(totalMeter) || 0;
  const wt = Number(totalWeightKg) || 0;
  return round2(mtr / (wt === 0 ? 1 : wt));
}

export function computeKarigarWeavingSalary(totalTakaMeters: number, beamItemRate: number): number {
  return round2(Math.max(0, Number(totalTakaMeters) || 0) * Math.max(0, Number(beamItemRate) || 0));
}

export function computeRawToFinishedRates(
  netPurchaseCost: number,
  labourSalePct: number,
  labourPurchasePct: number,
): { saleRate: number; purchaseRate: number } {
  const pNet = Math.max(0, Number(netPurchaseCost) || 0);
  return {
    saleRate: round2(pNet - pNet * 0.01 * (Number(labourSalePct) || 0)),
    purchaseRate: round2(pNet - pNet * 0.01 * (Number(labourPurchasePct) || 0)),
  };
}

export function computeVat201NetPayable(params: {
  grossTurnover: number;
  exemptions: number;
  outputTax: number;
  broughtForwardItc: number;
  currentAdmissibleItc: number;
  cstAdjustment?: number;
  interest?: number;
  penalty?: number;
}): {
  netTaxableTurnover: number;
  totalItc: number;
  netPayable: number;
} {
  const netTaxableTurnover = Math.max(
    0,
    round2((Number(params.grossTurnover) || 0) - (Number(params.exemptions) || 0)),
  );
  const totalItc = round2(
    (Number(params.broughtForwardItc) || 0) + (Number(params.currentAdmissibleItc) || 0),
  );
  const netPayable = round2(
    (Number(params.outputTax) || 0) -
      totalItc -
      (Number(params.cstAdjustment) || 0) +
      (Number(params.interest) || 0) +
      (Number(params.penalty) || 0),
  );
  return { netTaxableTurnover, totalItc, netPayable };
}

// ---------------------------------------------------------------------------
// Item-Wise Weft Yarn Recipe & Store Room Carton Auto-Deduction Engine
// ---------------------------------------------------------------------------

export interface WeftYarnRecipe {
  yarnItemId: string;
  yarnItemCode: string;
  yarnItemName: string;
  yarnCategory: string;
  source: "store" | "stock";
  perMeterValue: number;
  perMeterUnit: "g" | "kg";
  kgPerMeter: number;
  wastagePct: number;
  kgPerCarton: number;
  yarnUnit: string;
  yarnRate: number;
}

export interface WeftYarnUsageResult {
  meter: number;
  baseKg: number;
  totalKg: number;
  deductQty: number;
  cartonsUsed: number;
  deductUnit: string;
  isCartonConverted: boolean;
  needsKgPerCarton: boolean;
  source: "store" | "stock";
  yarnItemId: string;
  yarnItemCode: string;
  yarnItemName: string;
  yarnCategory: string;
  yarnRate: number;
  kgPerCarton: number;
  kgPerMeter: number;
  wastagePct: number;
  estimatedValue: number;
}

export function isWeftCartonUnit(unit: string): boolean {
  const u = (unit || "").trim().toLowerCase();
  return (
    u === "carton" ||
    u === "ctn" ||
    u === "box" ||
    u === "bag" ||
    u === "packet" ||
    u === "bundle" ||
    u === "cone"
  );
}

export function resolveItemForTaka(
  masters: MasterRecord[],
  taka: {
    quality?: string;
    details?: Record<string, unknown>;
  },
): MasterRecord | undefined {
  const nonStoreItems = masters.filter((m) => m.masterType === "item" && m.subType !== "store");
  const detItemId = String(taka.details?.["itemId"] || "").trim();
  if (detItemId) {
    const byId = nonStoreItems.find((m) => m.id === detItemId);
    if (byId) return byId;
  }
  const detItemName = String(taka.details?.["itemName"] || "")
    .trim()
    .toLowerCase();
  if (detItemName) {
    const byName = nonStoreItems.find((m) => m.name.trim().toLowerCase() === detItemName);
    if (byName) return byName;
  }
  const qKey = (taka.quality || "").trim().toLowerCase();
  if (qKey) {
    const byExactName = nonStoreItems.find((m) => m.name.trim().toLowerCase() === qKey);
    if (byExactName) return byExactName;
    const byQuality = nonStoreItems.find(
      (m) =>
        String(m.details?.["quality"] || "")
          .trim()
          .toLowerCase() === qKey,
    );
    if (byQuality) return byQuality;
  }
  return undefined;
}

export function getSelectableWeftYarnItems(masters: MasterRecord[]): {
  storeYarns: MasterRecord[];
  stockYarns: MasterRecord[];
} {
  const storeYarns = masters
    .filter((m) => m.masterType === "item" && m.subType === "store" && m.active !== false)
    .sort((a, b) => {
      const aIsYarn = String(a.details?.["category"] || "")
        .toLowerCase()
        .includes("yarn")
        ? 0
        : 1;
      const bIsYarn = String(b.details?.["category"] || "")
        .toLowerCase()
        .includes("yarn")
        ? 0
        : 1;
      if (aIsYarn !== bIsYarn) return aIsYarn - bIsYarn;
      return a.name.localeCompare(b.name);
    });

  const stockYarns = masters
    .filter((m) => m.masterType === "item" && m.subType !== "store" && m.active !== false)
    .filter((m) => {
      const cat = String(m.details?.["category"] || "").toLowerCase();
      const u = String(m.details?.["unit"] || "").toLowerCase();
      return (
        cat.includes("yarn") ||
        cat.includes("cone") ||
        cat.includes("raw") ||
        isKgUnit(u) ||
        isWeftCartonUnit(u)
      );
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return { storeYarns, stockYarns };
}

export function getWeftYarnRecipeForItem(
  item: MasterRecord | undefined,
  masters: MasterRecord[],
): WeftYarnRecipe | null {
  if (!item) return null;
  const d = item.details ?? {};
  const yarnItemId = String(d["weftYarnItemId"] || "").trim();
  const rawPerMeter = Number(d["weftYarnPerMeter"] ?? 0);
  if (!yarnItemId || !Number.isFinite(rawPerMeter) || rawPerMeter <= 0) return null;

  const perMeterUnit: "g" | "kg" = d["weftYarnPerMeterUnit"] === "kg" ? "kg" : "g";
  const kgPerMeter = perMeterUnit === "kg" ? rawPerMeter : rawPerMeter / 1000;
  const wastagePct = Math.max(0, Number(d["weftWastagePct"] ?? 0) || 0);

  const yarnRec = masters.find((m) => m.id === yarnItemId && m.masterType === "item");
  const isStore = yarnRec?.subType === "store" || String(d["weftYarnSource"] || "") === "store";
  const yarnUnit = String(
    yarnRec?.details?.["unit"] || d["weftYarnUnit"] || (isStore ? "Carton" : "kg"),
  );
  const kgPerCarton = Math.max(
    0,
    Number(yarnRec?.details?.["kgPerCarton"] ?? d["weftKgPerCarton"] ?? 0) || 0,
  );
  const yarnRate = Math.max(
    0,
    Number(yarnRec?.details?.["rate"] ?? yarnRec?.details?.["purchaseRate"] ?? 0) || 0,
  );

  return {
    yarnItemId,
    yarnItemCode: yarnRec?.code || "",
    yarnItemName: yarnRec?.name || String(d["weftYarnItemName"] || "Weft Yarn"),
    yarnCategory: String(yarnRec?.details?.["category"] || "Yarn Stock"),
    source: isStore ? "store" : "stock",
    perMeterValue: rawPerMeter,
    perMeterUnit,
    kgPerMeter,
    wastagePct,
    kgPerCarton,
    yarnUnit,
    yarnRate,
  };
}

export function calculateWeftYarnUsage(
  meter: number,
  recipe: WeftYarnRecipe | null,
): WeftYarnUsageResult | null {
  const m = Number(meter) || 0;
  if (!recipe || m <= 0 || recipe.kgPerMeter <= 0) return null;

  const baseKg = round3(m * recipe.kgPerMeter);
  const totalKg = round3(baseKg * (1 + recipe.wastagePct / 100));
  const cartonUnit = isWeftCartonUnit(recipe.yarnUnit);

  let deductQty = totalKg;
  let cartonsUsed = 0;
  let deductUnit = recipe.yarnUnit;
  let isCartonConverted = false;
  let needsKgPerCarton = false;

  if (cartonUnit) {
    if (recipe.kgPerCarton > 0) {
      cartonsUsed = round3(totalKg / recipe.kgPerCarton);
      deductQty = cartonsUsed;
      isCartonConverted = true;
    } else {
      // No carton weight configured: fall back to kg deduction and flag so user can set kg/carton
      deductQty = totalKg;
      deductUnit = "kg";
      needsKgPerCarton = true;
    }
  } else if (isKgUnit(recipe.yarnUnit)) {
    deductQty = totalKg;
    cartonsUsed = recipe.kgPerCarton > 0 ? round3(totalKg / recipe.kgPerCarton) : 0;
    deductUnit = "kg";
  }

  return {
    meter: round2(m),
    baseKg,
    totalKg,
    deductQty,
    cartonsUsed,
    deductUnit,
    isCartonConverted,
    needsKgPerCarton,
    source: recipe.source,
    yarnItemId: recipe.yarnItemId,
    yarnItemCode: recipe.yarnItemCode,
    yarnItemName: recipe.yarnItemName,
    yarnCategory: recipe.yarnCategory,
    yarnRate: recipe.yarnRate,
    kgPerCarton: recipe.kgPerCarton,
    kgPerMeter: recipe.kgPerMeter,
    wastagePct: recipe.wastagePct,
    estimatedValue: round2(deductQty * recipe.yarnRate),
  };
}
