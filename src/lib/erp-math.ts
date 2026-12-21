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
  taxableValue: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  freight: number;
  loading: number;
  otherExpenses: number;
  roundOff: number;
  grandTotal: number;
}

export function computeVoucherTotals(
  items: VoucherLineItem[],
  extras: { freight?: number; loading?: number; otherExpenses?: number; autoRoundOff?: boolean },
): VoucherTotals {
  const taxableValue = round2(items.reduce((s, x) => s + x.taxableAmount, 0));
  const totalDiscount = round2(items.reduce((s, x) => s + x.discountAmt, 0));
  const grossAmount = round2(taxableValue + totalDiscount);
  const cgstTotal = round2(items.reduce((s, x) => s + x.cgst, 0));
  const sgstTotal = round2(items.reduce((s, x) => s + x.sgst, 0));
  const igstTotal = round2(items.reduce((s, x) => s + x.igst, 0));
  const lineOther = round2(items.reduce((s, x) => s + x.otherCharges, 0));
  const freight = round2(Number(extras.freight ?? 0));
  const loading = round2(Number(extras.loading ?? 0));
  const otherExpenses = round2(Number(extras.otherExpenses ?? 0) + lineOther);

  const rawTotal = round2(
    taxableValue + cgstTotal + sgstTotal + igstTotal + freight + loading + otherExpenses,
  );
  const rounded = extras.autoRoundOff !== false ? Math.round(rawTotal) : rawTotal;
  const roundOff = round2(rounded - rawTotal);
  const grandTotal = round2(rawTotal + roundOff);

  return {
    grossAmount,
    totalDiscount,
    taxableValue,
    cgstTotal,
    sgstTotal,
    igstTotal,
    freight,
    loading,
    otherExpenses,
    roundOff,
    grandTotal,
  };
}

export function buildDoubleEntryPostings(params: {
  workspaceId: string;
  ownerId: string;
  voucher: VoucherRecord;
}): Omit<LedgerEntry, "createdAt">[] {
  const { workspaceId, ownerId, voucher } = params;
  if (voucher.status === "cancelled" || voucher.status === "draft") return [];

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
}): {
  overdueDays: number;
  monthlyRatePct: number;
  interestAmount: number;
} {
  const principal = Math.max(0, Number(params.principal) || 0);
  const monthlyRatePct =
    params.monthlyRatePct !== undefined && Number.isFinite(params.monthlyRatePct)
      ? Math.max(0, params.monthlyRatePct)
      : DEFAULT_INTEREST_RATE_MONTHLY_PCT;
  if (!params.dueDate || !params.asOfDate) {
    return { overdueDays: 0, monthlyRatePct, interestAmount: 0 };
  }
  const dueMs = new Date(`${params.dueDate}T00:00:00Z`).getTime();
  const asOfMs = new Date(`${params.asOfDate}T00:00:00Z`).getTime();
  if (Number.isNaN(dueMs) || Number.isNaN(asOfMs)) {
    return { overdueDays: 0, monthlyRatePct, interestAmount: 0 };
  }
  const overdueDays = Math.max(0, Math.floor((asOfMs - dueMs) / 86400000));
  if (overdueDays <= 0 || principal <= 0 || monthlyRatePct <= 0) {
    return { overdueDays, monthlyRatePct, interestAmount: 0 };
  }
  const interestAmount = round2((principal * (monthlyRatePct / 100) * overdueDays) / 30);
  return { overdueDays, monthlyRatePct, interestAmount };
}
