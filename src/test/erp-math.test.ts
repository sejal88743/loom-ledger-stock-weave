import { describe, expect, it } from "vitest";

import {
  buildDoubleEntryPostings,
  buildItemWiseYarnAndGreySummary,
  buildStockLedgerMovements,
  calculateTakaAverageWet,
  computeBeamMeterAfterTakaChange,
  computeLineItemAmounts,
  computeOverdueInterest,
  computeVoucherTotals,
  DEFAULT_APP_PREFERENCES,
  DEFAULT_INTEREST_RATE_MONTHLY_PCT,
  filterItemsForVoucherType,
  computeBeamProductionStats,
  findActiveBeamForMachine,
  findPartyByGSTIN,
  formatWhatsAppPhone,
  isHsn5407,
  mergeAppPreferences,
  normalizeGSTIN,
  normalizeMachineKey,
  resolvePartyWhatsAppNumber,
  resolveVoucherDueDate,
  validateGSTIN,
} from "@/lib/erp-math";
import { buildChallanPdfFile } from "@/lib/pdf-utils";
import type {
  BeamRecord,
  MasterRecord,
  StockLedgerEntry,
  TakaRecord,
  VoucherRecord,
} from "@/types/erp";

describe("Textile ERP Math & Double-Entry Accounting Invariants", () => {
  it("computes Taka Average Wet correctly via (weight / meter) * 1000", () => {
    expect(calculateTakaAverageWet(11.76, 120)).toBe(98);
    expect(calculateTakaAverageWet(15, 100)).toBe(150);
    expect(calculateTakaAverageWet(10, 0)).toBe(0);
  });

  it("validates standard 15-character Indian GSTINs", () => {
    expect(validateGSTIN("24AABCM1234F1Z5")).toBe(true);
    expect(validateGSTIN("INVALID123")).toBe(false);
  });

  it("splits intrastate GST into CGST + SGST and interstate into IGST", () => {
    const intra = computeLineItemAmounts(
      {
        srNo: 1,
        itemId: "i1",
        itemName: "Cotton",
        unit: "Meter",
        meter: 100,
        rate: 50,
        gstRate: 5,
      },
      false,
    );
    expect(intra.taxableAmount).toBe(5000);
    expect(intra.cgst).toBe(125);
    expect(intra.sgst).toBe(125);
    expect(intra.igst).toBe(0);
    expect(intra.netAmount).toBe(5250);

    const inter = computeLineItemAmounts(
      {
        srNo: 1,
        itemId: "i1",
        itemName: "Cotton",
        unit: "Meter",
        meter: 100,
        rate: 50,
        gstRate: 5,
      },
      true,
    );
    expect(inter.cgst).toBe(0);
    expect(inter.sgst).toBe(0);
    expect(inter.igst).toBe(250);
    expect(inter.netAmount).toBe(5250);
  });

  it("guarantees Debit == Credit on double-entry postings for Sales, Purchase, Receipt, Payment, Journal", () => {
    const types: VoucherRecord["voucherType"][] = [
      "sales",
      "purchase",
      "sales_return",
      "purchase_return",
      "receipt",
      "payment",
      "journal",
      "contra",
      "expense",
      "income",
    ];

    for (const vt of types) {
      const voucher: VoucherRecord = {
        id: `v_${vt}`,
        workspaceId: "ws_1",
        ownerId: "u_1",
        voucherType: vt,
        voucherNumber: `${vt}-001`,
        voucherDate: "2026-12-14",
        partyId: "p1",
        partyName: "Mahavir Mills",
        status: "posted",
        grandTotal: 10500,
        paidAmount: 0,
        balanceAmount: 10500,
        details: {
          taxableValue: 10000,
          cgstTotal: 250,
          sgstTotal: 250,
          igstTotal: 0,
          discountAllowed: 100,
          discountReceived: 100,
          tdsAmount: 200,
        },
      };

      const rows = buildDoubleEntryPostings({
        workspaceId: "ws_1",
        ownerId: "u_1",
        voucher,
      });
      expect(rows.length).toBeGreaterThanOrEqual(2);
      const sumDr = rows.reduce((s, r) => s + r.debit, 0);
      const sumCr = rows.reduce((s, r) => s + r.credit, 0);
      expect(Math.abs(sumDr - sumCr)).toBeLessThan(0.01);
    }
  });

  it("prevents double stock deduction when converting Challan to Sales Invoice", () => {
    const line = computeLineItemAmounts(
      {
        srNo: 1,
        itemId: "item_1",
        itemName: "Cambric",
        unit: "Meter",
        meter: 200,
        rate: 60,
        gstRate: 5,
      },
      false,
    );
    const totals = computeVoucherTotals([line], { autoRoundOff: true });

    const challan: VoucherRecord = {
      id: "ch_1",
      workspaceId: "ws_1",
      ownerId: "u_1",
      voucherType: "challan",
      voucherNumber: "CHL-0001",
      voucherDate: "2026-12-14",
      status: "posted",
      grandTotal: totals.grandTotal,
      paidAmount: 0,
      balanceAmount: 0,
      details: { godown: "Main Godown", challanType: "Delivery Challan" },
    };
    const challanStock = buildStockLedgerMovements({
      workspaceId: "ws_1",
      ownerId: "u_1",
      voucher: challan,
      items: [line],
    });
    expect(challanStock.length).toBe(1);
    expect(challanStock[0]?.stockOut).toBe(200);

    const convertedInvoice: VoucherRecord = {
      ...challan,
      id: "inv_1",
      voucherType: "sales",
      voucherNumber: "INV-0001",
      details: { ...challan.details, fromChallanId: "ch_1" },
    };
    const invStock = buildStockLedgerMovements({
      workspaceId: "ws_1",
      ownerId: "u_1",
      voucher: convertedInvoice,
      items: [line],
    });
    expect(invStock.length).toBe(0);
  });

  it("normalizes GSTIN and matches existing party strictly by GSTIN regardless of party name", () => {
    expect(normalizeGSTIN(" 24aabcm-1234f1z5 ")).toBe("24AABCM1234F1Z5");

    const masters: MasterRecord[] = [
      {
        id: "p_1",
        workspaceId: "ws_1",
        ownerId: "u_1",
        masterType: "party",
        code: "PTY-001",
        name: "Vinayak Yarn Agency",
        subType: "Supplier",
        active: true,
        details: { gstin: "24ASJPP2506P1ZE" },
      },
      {
        id: "i_1",
        workspaceId: "ws_1",
        ownerId: "u_1",
        masterType: "item",
        code: "ITM-001",
        name: "40s Combed Yarn",
        active: true,
        details: { gstin: "24ASJPP2506P1ZE" },
      },
    ];

    const matched = findPartyByGSTIN(masters, "24asjpp 2506p1ze");
    expect(matched?.id).toBe("p_1");
    expect(findPartyByGSTIN(masters, "24ZZZZZ0000Z1Z1")).toBeUndefined();
    expect(findPartyByGSTIN(masters, "")).toBeUndefined();
  });

  it("uses Kilogram net weight for Yarn Carton billing and Stock Ledger before qty fallback", () => {
    const yarnLine = computeLineItemAmounts(
      {
        srNo: 1,
        itemId: "item_yarn",
        itemName: "80/24 Micro Filament Yarn",
        category: "Yarn Stock",
        unit: "Kilogram",
        qty: 10,
        weight: 425.5,
        rate: 160,
        gstRate: 5,
      },
      false,
    );
    expect(yarnLine.taxableAmount).toBe(68080);

    const purVoucher: VoucherRecord = {
      id: "pur_1",
      workspaceId: "ws_1",
      ownerId: "u_1",
      voucherType: "purchase",
      voucherNumber: "PUR-0001",
      voucherDate: "2026-12-19",
      partyId: "p_1",
      partyName: "Vinayak Yarn",
      status: "posted",
      grandTotal: 71484,
      paidAmount: 0,
      balanceAmount: 71484,
      details: { godown: "Main Godown" },
    };

    const stockRows = buildStockLedgerMovements({
      workspaceId: "ws_1",
      ownerId: "u_1",
      voucher: purVoucher,
      items: [yarnLine],
    });
    expect(stockRows).toHaveLength(1);
    expect(stockRows[0]?.stockIn).toBe(425.5);
  });

  it("deducts Beam meters on Taka creation and transitions Beam to Completed when exhausted", () => {
    const step1 = computeBeamMeterAfterTakaChange(2500, 112.5, "Ready");
    expect(step1.nextMeter).toBe(2387.5);
    expect(step1.nextStatus).toBe("Running");

    const step2 = computeBeamMeterAfterTakaChange(step1.nextMeter, 2400, step1.nextStatus);
    expect(step2.nextMeter).toBe(0);
    expect(step2.nextStatus).toBe("Completed");

    // Reversal / delete taka restores beam meters and returns status to Running
    const step3 = computeBeamMeterAfterTakaChange(0, -112.5, "Completed");
    expect(step3.nextMeter).toBe(112.5);
    expect(step3.nextStatus).toBe("Running");
  });

  it("summarizes item-wise Yarn and Grey stock with usage and excludes Finished Fabric", () => {
    const masters: MasterRecord[] = [
      {
        id: "m_yarn",
        workspaceId: "ws_1",
        ownerId: "u_1",
        masterType: "item",
        code: "YRN-01",
        name: "50/36 Bright Yarn",
        active: true,
        details: { category: "Yarn Stock", unit: "Kilogram", openingStock: 100 },
      },
      {
        id: "m_grey",
        workspaceId: "ws_1",
        ownerId: "u_1",
        masterType: "item",
        code: "GRY-01",
        name: "Wetlesh Grey",
        active: true,
        details: { category: "Grey Fabric Stock", unit: "Meter", openingStock: 0 },
      },
      {
        id: "m_fin",
        workspaceId: "ws_1",
        ownerId: "u_1",
        masterType: "item",
        code: "FIN-01",
        name: "Dyed Suiting",
        active: true,
        details: { category: "Finished Fabric Stock", unit: "Meter", openingStock: 500 },
      },
    ];

    const ledger: StockLedgerEntry[] = [
      {
        id: "sl_1",
        workspaceId: "ws_1",
        ownerId: "u_1",
        entryDate: "2026-12-19",
        voucherType: "purchase",
        voucherNumber: "PUR-001",
        voucherId: "v1",
        itemId: "m_yarn",
        itemName: "50/36 Bright Yarn",
        category: "Yarn Stock",
        godown: "Main",
        stockIn: 400,
        stockOut: 0,
        rate: 150,
        value: 60000,
        details: { unit: "Kilogram" },
      },
      {
        id: "sl_2",
        workspaceId: "ws_1",
        ownerId: "u_1",
        entryDate: "2026-12-19",
        voucherType: "purchase_return",
        voucherNumber: "PRET-001",
        voucherId: "v2",
        itemId: "m_yarn",
        itemName: "50/36 Bright Yarn",
        category: "Yarn Stock",
        godown: "Main",
        stockIn: 0,
        stockOut: 50,
        rate: 150,
        value: 7500,
        details: { unit: "Kilogram" },
      },
      {
        id: "sl_3",
        workspaceId: "ws_1",
        ownerId: "u_1",
        entryDate: "2026-12-19",
        voucherType: "challan_delivery",
        voucherNumber: "CHL-044",
        voucherId: "v3",
        itemId: "m_grey",
        itemName: "Wetlesh Grey",
        category: "Grey Fabric Stock",
        godown: "Main",
        stockIn: 0,
        stockOut: 1600.75,
        rate: 0,
        value: 0,
        details: { unit: "Meter" },
      },
    ];

    const stockMap = new Map<string, number>([
      ["m_yarn", 450],
      ["m_grey", 1200],
      ["m_fin", 500],
    ]);

    const summary = buildItemWiseYarnAndGreySummary(masters, ledger, stockMap);
    expect(summary.yarnItems).toHaveLength(1);
    expect(summary.yarnItems[0]?.opening).toBe(100);
    expect(summary.yarnItems[0]?.received).toBe(400);
    expect(summary.yarnItems[0]?.used).toBe(50);
    expect(summary.yarnItems[0]?.available).toBe(450);
    expect(summary.yarnItems[0]?.usedRefs).toEqual(["PRET-001"]);

    expect(summary.greyItems).toHaveLength(1);
    expect(summary.greyItems[0]?.used).toBe(1600.75);
    expect(summary.greyItems[0]?.usedRefs).toEqual(["CHL-044"]);
  });

  it("filters HSN 5407 fabric items for Challan/Bills and excludes them from Purchase", () => {
    expect(isHsn5407("5407")).toBe(true);
    expect(isHsn5407("5407 10 19")).toBe(true);
    expect(isHsn5407("5402")).toBe(false);

    const masters: MasterRecord[] = [
      {
        id: "it_5407",
        workspaceId: "ws_1",
        ownerId: "u_1",
        masterType: "item",
        code: "GRY-5407",
        name: "Wetlesh Woven Grey",
        active: true,
        details: { hsn: "5407", category: "Grey Fabric Stock" },
      },
      {
        id: "it_yarn",
        workspaceId: "ws_1",
        ownerId: "u_1",
        masterType: "item",
        code: "YRN-5402",
        name: "80/24 Polyester Yarn",
        active: true,
        details: { hsn: "5402", category: "Yarn Stock" },
      },
    ];

    expect(filterItemsForVoucherType(masters, "challan", true).map((m) => m.id)).toEqual([
      "it_5407",
    ]);
    expect(filterItemsForVoucherType(masters, "sales", true).map((m) => m.id)).toEqual(["it_5407"]);
    expect(filterItemsForVoucherType(masters, "purchase", true).map((m) => m.id)).toEqual([
      "it_yarn",
    ]);
    expect(filterItemsForVoucherType(masters, "purchase", false)).toHaveLength(2);
  });

  it("merges AppPreferences safely with valid defaults and sanitizes invalid model/colors", () => {
    const prefs = mergeAppPreferences({
      geminiModel: "gemini-2.5-flash",
      primaryColor: "#047857",
      challanAccentColor: "not-a-hex",
      challanCopiesPerA4: 1,
      enabledModules: { beam: false },
    });
    expect(prefs.geminiModel).toBe("gemini-2.5-flash");
    const fallback = mergeAppPreferences({ geminiModel: "unknown-model" });
    expect(fallback.geminiModel).toBe("gemini-3.5-flash-lite");
    expect(prefs.primaryColor).toBe("#047857");
    expect(prefs.challanAccentColor).toBe("#1d4ed8");
    expect(prefs.challanCopiesPerA4).toBe(1);
    expect(prefs.enabledModules.beam).toBe(false);
    expect(prefs.enabledModules.taka).toBe(true);
  });

  it("auto-selects and formats Party WhatsApp number and builds valid Challan PDF files", async () => {
    expect(formatWhatsAppPhone("98250-11223")).toBe("919825011223");
    expect(formatWhatsAppPhone("09825011223")).toBe("919825011223");
    expect(formatWhatsAppPhone("+91 98250 11223")).toBe("919825011223");

    const parties: MasterRecord[] = [
      {
        id: "p_om",
        workspaceId: "ws_1",
        ownerId: "u_1",
        masterType: "party",
        code: "PTY-001",
        name: "OM SHREE CREATION",
        active: true,
        details: { mobile: "9825011223", whatsapp: "9879144556", gstin: "24AHNPK5559L1ZR" },
      },
    ];
    const resolved = resolvePartyWhatsAppNumber(parties, "p_om");
    expect(resolved.waDigits).toBe("919879144556");
    expect(resolved.display).toBe("+91 9879144556");

    const challan: VoucherRecord = {
      id: "ch_test",
      workspaceId: "ws_1",
      ownerId: "u_1",
      voucherType: "challan",
      voucherNumber: "CHL-0044",
      voucherDate: "2026-12-19",
      partyId: "p_om",
      partyName: "OM SHREE CREATION",
      status: "posted",
      grandTotal: 0,
      paidAmount: 0,
      balanceAmount: 0,
      details: {
        quality: "WETLESH",
        agent: "DAYANAND SHARMA",
        lotNo: "1",
        totalTaka: 2,
        totalMeters: 210.5,
        challanEntries: [
          { srl: 1, meter: 100.25 },
          { srl: 2, meter: 110.25 },
        ],
      },
    };
    const pdfFile = buildChallanPdfFile(challan, null, DEFAULT_APP_PREFERENCES, parties[0]);
    expect(pdfFile.type).toBe("application/pdf");
    expect(pdfFile.name).toContain("CHL-0044");
    expect(pdfFile.size).toBeGreaterThan(500);
  });

  it("computes overdue interest at 1.5% per month after due days and balances interest postings", () => {
    expect(DEFAULT_INTEREST_RATE_MONTHLY_PCT).toBe(1.5);
    const inv: VoucherRecord = {
      id: "inv_int",
      workspaceId: "ws_1",
      ownerId: "u_1",
      voucherType: "sales",
      voucherNumber: "INV-101",
      voucherDate: "2026-01-01",
      partyId: "p1",
      partyName: "Shree Tex",
      status: "posted",
      grandTotal: 100000,
      paidAmount: 0,
      balanceAmount: 100000,
      details: {},
    };
    const party: MasterRecord = {
      id: "p1",
      workspaceId: "ws_1",
      ownerId: "u_1",
      masterType: "party",
      code: "P1",
      name: "Shree Tex",
      active: true,
      details: { creditDays: 30 },
    };

    const dueDate = resolveVoucherDueDate(inv, party);
    expect(dueDate).toBe("2026-01-31");

    // On due date: 0 interest
    const onTime = computeOverdueInterest({
      principal: 100000,
      dueDate,
      asOfDate: "2026-01-31",
    });
    expect(onTime.overdueDays).toBe(0);
    expect(onTime.interestAmount).toBe(0);

    // 30 days overdue on 100,000 @ 1.5%/mo = 1,500.00
    const overdue = computeOverdueInterest({
      principal: 100000,
      dueDate,
      asOfDate: "2026-03-02",
    });
    expect(overdue.overdueDays).toBe(30);
    expect(overdue.interestAmount).toBe(1500);

    // Receipt with paid interest balances Dr == Cr
    const receipt: VoucherRecord = {
      id: "rec_int",
      workspaceId: "ws_1",
      ownerId: "u_1",
      voucherType: "receipt",
      voucherNumber: "REC-101",
      voucherDate: "2026-03-02",
      partyId: "p1",
      partyName: "Shree Tex",
      status: "posted",
      grandTotal: 100000,
      paidAmount: 100000,
      balanceAmount: 0,
      details: {
        interestStatus: "paid",
        interestPaidAmount: 1500,
      },
    };
    const recRows = buildDoubleEntryPostings({
      workspaceId: "ws_1",
      ownerId: "u_1",
      voucher: receipt,
    });
    expect(
      Math.abs(
        recRows.reduce((s, r) => s + r.debit, 0) - recRows.reduce((s, r) => s + r.credit, 0),
      ),
    ).toBeLessThan(0.01);
    expect(recRows.some((r) => r.accountCode === "INC-INT-4102" && r.credit === 1500)).toBe(true);

    // Payment with paid interest balances Dr == Cr
    const payment: VoucherRecord = {
      ...receipt,
      id: "pay_int",
      voucherType: "payment",
      voucherNumber: "PAY-101",
    };
    const payRows = buildDoubleEntryPostings({
      workspaceId: "ws_1",
      ownerId: "u_1",
      voucher: payment,
    });
    expect(
      Math.abs(
        payRows.reduce((s, r) => s + r.debit, 0) - payRows.reduce((s, r) => s + r.credit, 0),
      ),
    ).toBeLessThan(0.01);
    expect(payRows.some((r) => r.accountCode === "EXP-INT-5102" && r.debit === 1500)).toBe(true);
  });

  it("balances double-entry postings for credit_note and debit_note and filters items appropriately", () => {
    const masters: MasterRecord[] = [
      {
        id: "it_5407",
        workspaceId: "ws_1",
        ownerId: "u_1",
        masterType: "item",
        code: "GRY-1",
        name: "Grey Cloth",
        active: true,
        details: { hsn: "5407" },
      },
      {
        id: "it_5402",
        workspaceId: "ws_1",
        ownerId: "u_1",
        masterType: "item",
        code: "YRN-1",
        name: "Yarn",
        active: true,
        details: { hsn: "5402" },
      },
    ];
    expect(filterItemsForVoucherType(masters, "credit_note", true).map((m) => m.id)).toEqual([
      "it_5407",
    ]);
    expect(filterItemsForVoucherType(masters, "debit_note", true).map((m) => m.id)).toEqual([
      "it_5402",
    ]);

    for (const vt of ["credit_note", "debit_note"] as const) {
      const note: VoucherRecord = {
        id: `n_${vt}`,
        workspaceId: "ws_1",
        ownerId: "u_1",
        voucherType: vt,
        voucherNumber: `${vt}-001`,
        voucherDate: "2026-03-01",
        partyId: "p1",
        partyName: "Shree Tex",
        status: "posted",
        grandTotal: 1050,
        paidAmount: 0,
        balanceAmount: 1050,
        details: { taxableValue: 1000, cgstTotal: 25, sgstTotal: 25, igstTotal: 0 },
      };
      const rows = buildDoubleEntryPostings({ workspaceId: "ws_1", ownerId: "u_1", voucher: note });
      expect(rows.length).toBeGreaterThanOrEqual(2);
      expect(
        Math.abs(rows.reduce((s, r) => s + r.debit, 0) - rows.reduce((s, r) => s + r.credit, 0)),
      ).toBeLessThan(0.01);
    }
  });

  it("matches beams strictly machine-wise and aggregates produced takas per beam", () => {
    expect(normalizeMachineKey("LM-01")).toBe("1");
    expect(normalizeMachineKey("01")).toBe("1");
    expect(normalizeMachineKey("Loom 12")).toBe("12");
    expect(normalizeMachineKey("A")).toBe("a");
    expect(normalizeMachineKey("")).toBe("");

    const beams: BeamRecord[] = [
      {
        id: "bm_old_1",
        workspaceId: "ws_1",
        ownerId: "u_1",
        beamNumber: "BM-OLD",
        beamDate: "2026-01-01",
        status: "Completed",
        initialMeter: 2000,
        currentMeter: 0,
        netWeight: 200,
        machineNumber: "LM-01",
        details: {},
      },
      {
        id: "bm_1",
        workspaceId: "ws_1",
        ownerId: "u_1",
        beamNumber: "BM-101",
        beamDate: "2026-02-01",
        status: "Running",
        initialMeter: 3000,
        currentMeter: 2760,
        netWeight: 320,
        machineNumber: "LM-01",
        details: {},
        updatedAt: "2026-02-10T10:00:00Z",
      },
      {
        id: "bm_2_ready",
        workspaceId: "ws_1",
        ownerId: "u_1",
        beamNumber: "BM-202-READY",
        beamDate: "2026-02-01",
        status: "Ready",
        initialMeter: 3000,
        currentMeter: 3000,
        netWeight: 320,
        machineNumber: "2",
        details: {},
      },
      {
        id: "bm_2_run",
        workspaceId: "ws_1",
        ownerId: "u_1",
        beamNumber: "BM-202-RUN",
        beamDate: "2026-02-02",
        status: "Running",
        initialMeter: 2500,
        currentMeter: 2200,
        netWeight: 280,
        machineNumber: "02",
        details: {},
      },
    ];

    expect(findActiveBeamForMachine(beams, "1")?.beamNumber).toBe("BM-101");
    expect(findActiveBeamForMachine(beams, "LM-01")?.beamNumber).toBe("BM-101");
    expect(findActiveBeamForMachine(beams, "2")?.beamNumber).toBe("BM-202-RUN");
    // Unloaded machine must NOT fall back to another machine's beam
    expect(findActiveBeamForMachine(beams, "3")).toBeUndefined();

    const takas: TakaRecord[] = [
      {
        id: "t1",
        workspaceId: "ws_1",
        ownerId: "u_1",
        takaNumber: "TK-1",
        takaDate: "2026-02-05",
        status: "In Stock",
        meter: 120,
        netWeight: 12.5,
        averageWet: 104.17,
        machineNumber: "1",
        beamNumber: "BM-101",
        details: {},
      },
      {
        id: "t2",
        workspaceId: "ws_1",
        ownerId: "u_1",
        takaNumber: "TK-2",
        takaDate: "2026-02-05",
        status: "Delivered",
        meter: 120,
        netWeight: 12.0,
        averageWet: 100,
        machineNumber: "1",
        beamNumber: "bm-101",
        details: {},
      },
      {
        id: "t3",
        workspaceId: "ws_1",
        ownerId: "u_1",
        takaNumber: "TK-3",
        takaDate: "2026-02-05",
        status: "In Stock",
        meter: 150,
        netWeight: 15.0,
        averageWet: 100,
        machineNumber: "2",
        beamNumber: "BM-202-RUN",
        details: {},
      },
      {
        id: "t4",
        workspaceId: "ws_1",
        ownerId: "u_1",
        takaNumber: "TK-4",
        takaDate: "2026-02-05",
        status: "Cancelled",
        meter: 100,
        netWeight: 10,
        averageWet: 100,
        machineNumber: "2",
        beamNumber: "BM-202-RUN",
        details: {},
      },
    ];

    const stats = computeBeamProductionStats(beams, takas);
    expect(stats.get("bm_1")).toEqual({ takaCount: 2, producedMeter: 240, producedWeight: 24.5 });
    expect(stats.get("bm_2_run")).toEqual({
      takaCount: 1,
      producedMeter: 150,
      producedWeight: 15,
    });
    expect(stats.get("bm_2_ready")).toEqual({
      takaCount: 0,
      producedMeter: 0,
      producedWeight: 0,
    });
  });
});
