import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRightLeft,
  Camera,
  CheckCircle2,
  Download,
  Edit3,
  FileDown,
  FileText,
  Loader2,
  Lock,
  MessageSquare,
  Plus,
  Printer,
  ScanLine,
  Trash2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { todayISO, useERP } from "@/contexts/ERPContext";
import {
  computeLineItemAmounts,
  computeVoucherTotals,
  extractReverseTax,
  filterItemsForVoucherType,
  findPartyByGSTIN,
  formatINR,
  formatNumber,
  formatUnitLabel,
  formatWhatsAppPhone,
  isHsn5407,
  NEWTECH_BOOK_CODES,
  normalizeGSTIN,
  resolvePartyWhatsAppNumber,
  round2,
} from "@/lib/erp-math";
import { downloadCSV, downloadExcel, generateQrDataUrl, triggerPrint } from "@/lib/export-utils";
import {
  buildChallanPdfFile,
  buildTableReportPdfFile,
  buildVoucherPdfFile,
  downloadPdfFile,
  sendPdfViaWhatsApp,
} from "@/lib/pdf-utils";
import { scanDocumentFile } from "@/lib/scan-client";
import {
  TEXTILE_UNITS,
  type ChallanMeterEntry,
  type MenuModuleId,
  type ScannedPurchaseChallanResult,
  type VoucherLineItem,
  type VoucherRecord,
  type VoucherType,
} from "@/types/erp";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type TradeMode = "purchase" | "purchase_return" | "sales" | "sales_return" | "challan";

const DEFAULT_CHALLAN_NOTE =
  "NO ANY WEAVING DEFECT GUARANTEE ON GREY SO CHECK AND SEND MILL......ONLY PRINT QUALITY";

function formatDisplayDate(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function blankLine(srNo: number): VoucherLineItem {
  return computeLineItemAmounts(
    {
      srNo,
      itemId: "",
      itemCode: "",
      itemName: "75/72 SEMI DULL CREP",
      category: "Grey Fabric Stock",
      quality: "",
      design: "",
      colour: "",
      hsn: "5407",
      takaNumber: "",
      takaId: "",
      beamNumber: "",
      beamId: "",
      unit: "Kg",
      qty: 1,
      meter: 0,
      weight: 0,
      rate: 0,
      discountPct: 0,
      discountAmt: 0,
      gstRate: 5,
      otherCharges: 0,
      remarks: "",
    },
    false,
    false,
  );
}

function extractChallanEntries(v: VoucherRecord): ChallanMeterEntry[] {
  const raw = v.details["challanEntries"];
  if (Array.isArray(raw) && raw.length > 0) {
    return raw.map((e, idx) => {
      const rec = e as Record<string, unknown>;
      return {
        srl: Number(rec["srl"] ?? idx + 1),
        meter: Number(rec["meter"] ?? 0),
        ...(rec["takaId"] ? { takaId: String(rec["takaId"]) } : {}),
        ...(rec["takaNumber"] ? { takaNumber: String(rec["takaNumber"]) } : {}),
      };
    });
  }
  const items = (v.details["items"] as VoucherLineItem[] | undefined) ?? [];
  return items
    .filter((it) => Number(it.meter || it.qty) > 0)
    .map((it, idx) => ({
      srl: idx + 1,
      meter: Number(it.meter || it.qty || 0),
      ...(it.takaId ? { takaId: it.takaId } : {}),
      ...(it.takaNumber ? { takaNumber: it.takaNumber } : {}),
    }));
}

export const TradeModule: React.FC<{
  mode: TradeMode;
  onNavigate?: (id: MenuModuleId) => void;
}> = ({ mode, onNavigate }) => {
  const {
    workspace,
    masters,
    vouchers,
    takas,
    beams,
    appPrefs,
    nextVoucherNumber,
    saveMaster,
    saveVoucher,
    cancelVoucher,
    saveOperation,
  } = useERP();

  const [subView, setSubView] = useState<
    "entry" | "register" | "po" | "credit_note" | "debit_note" | "summary"
  >("register");
  const [activeVType, setActiveVType] = useState<VoucherType>(mode);
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  // Common Form State
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [voucherNumber, setVoucherNumber] = useState("");
  const [voucherDate, setVoucherDate] = useState(todayISO());
  const [partyId, setPartyId] = useState("");
  const [partyName, setPartyName] = useState("");
  const [partyAddress, setPartyAddress] = useState("");
  const [partyGstin, setPartyGstin] = useState("");
  const [partyStateCode, setPartyStateCode] = useState(workspace?.stateCode || "24");

  // Trade (Purchase / Sales / Returns) Header State
  const [supplierInvNo, setSupplierInvNo] = useState("");
  const [supplierChallanNo, setSupplierChallanNo] = useState("");
  const [supplierInvDate, setSupplierInvDate] = useState(todayISO());
  const [commonRate, setCommonRate] = useState<number | "">("");
  const [salesType, setSalesType] = useState<"Credit" | "Cash">("Credit");
  const [taxMode, setTaxMode] = useState<"GST" | "Non-GST">("GST");
  const [paymentMode, setPaymentMode] = useState<"Credit" | "Cash" | "Bank">("Credit");
  const [godown, setGodown] = useState("Main Godown");
  const [dueDate, setDueDate] = useState("");
  const [terms, setTerms] = useState("Net 30 Days");
  const [salesperson, setSalesperson] = useState("");
  const [remarks, setRemarks] = useState("");
  const [freight, setFreight] = useState(0);
  const [insurance, setInsurance] = useState(0);
  const [headerDiscountPct, setHeaderDiscountPct] = useState(0);
  const [brokeragePct, setBrokeragePct] = useState(0);
  const [bookCode, setBookCode] = useState("SAL1");
  const [revTaxOpen, setRevTaxOpen] = useState(false);
  const [revTaxInclusive, setRevTaxInclusive] = useState(0);
  const [revTaxRate, setRevTaxRate] = useState(5);
  const [revTaxAddRate, setRevTaxAddRate] = useState(0);
  const [paidAmount, setPaidAmount] = useState(0);
  const [fromChallanId, setFromChallanId] = useState<string | undefined>(undefined);
  const [fromPoId, setFromPoId] = useState<string | undefined>(undefined);
  const [refBillId, setRefBillId] = useState("");
  const [refBillNo, setRefBillNo] = useState("");
  const [refBillIds, setRefBillIds] = useState<string[]>([]);
  const [noteReason, setNoteReason] = useState("Rate Difference");
  const [lines, setLines] = useState<VoucherLineItem[]>([blankLine(1)]);

  // Fast Challan State (1 Quality/Item selected once + rapid Taka No / Srl / Meters entry)
  const [challanItemId, setChallanItemId] = useState("");
  const [challanQuality, setChallanQuality] = useState("");
  const [challanAgent, setChallanAgent] = useState("");
  const [challanLotNo, setChallanLotNo] = useState("1");
  const [challanNote, setChallanNote] = useState(
    appPrefs.defaultChallanNote || DEFAULT_CHALLAN_NOTE,
  );
  const [challanEntries, setChallanEntries] = useState<ChallanMeterEntry[]>([]);
  const [quickTakaNo, setQuickTakaNo] = useState("");
  const [quickSrl, setQuickSrl] = useState("1");
  const [quickMeter, setQuickMeter] = useState("");
  const [takaPickerOpen, setTakaPickerOpen] = useState(true);
  const quickTakaNoRef = useRef<HTMLInputElement | null>(null);
  const quickMeterRef = useRef<HTMLInputElement | null>(null);

  const [saving, setSaving] = useState(false);

  // Document scanner states (Purchase Beam/Yarn Challan only)
  const [scanPurchaseModal, setScanPurchaseModal] = useState(false);
  const [scanningPurchase, setScanningPurchase] = useState(false);
  const [purchaseScanDraft, setPurchaseScanDraft] = useState<ScannedPurchaseChallanResult | null>(
    null,
  );
  const [attachedChallan, setAttachedChallan] = useState<ScannedPurchaseChallanResult | null>(null);
  const [viewChallanModal, setViewChallanModal] = useState(false);
  const [previewChallanData, setPreviewChallanData] = useState<ScannedPurchaseChallanResult | null>(
    null,
  );

  // Print preview state
  const [printVoucher, setPrintVoucher] = useState<VoucherRecord | null>(null);
  const [printLayout, setPrintLayout] = useState<"A4" | "HalfA4" | "Thermal">(
    appPrefs.defaultInvoiceLayout || "A4",
  );
  const [printCopy, setPrintCopy] = useState<"ORIGINAL" | "DUPLICATE" | "TRIPLICATE">("ORIGINAL");
  const [qrUrl, setQrUrl] = useState("");
  const [waTargetPhone, setWaTargetPhone] = useState("");
  const [sendingWaPdf, setSendingWaPdf] = useState(false);

  useEffect(() => {
    setActiveVType(mode);
    setSubView("register");
    resetForm(mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    setPrintLayout(appPrefs.defaultInvoiceLayout || "A4");
  }, [appPrefs.defaultInvoiceLayout]);

  useEffect(() => {
    if (!printVoucher) {
      setQrUrl("");
      setWaTargetPhone("");
      return;
    }
    const resolvedWa = resolvePartyWhatsAppNumber(
      masters,
      printVoucher.partyId,
      printVoucher.partyName,
    );
    setWaTargetPhone(resolvedWa.raw);
    if (printVoucher.voucherType === "challan") {
      setQrUrl("");
      return;
    }
    const payload = `LOOMLEDGER|${printVoucher.voucherNumber}|${printVoucher.voucherDate}|${printVoucher.partyName || ""}|INR ${printVoucher.grandTotal}|GSTIN:${workspace?.gstin || ""}`;
    void generateQrDataUrl(payload).then(setQrUrl);
  }, [masters, printVoucher, workspace?.gstin]);

  const parties = useMemo(
    () => masters.filter((m) => m.masterType === "party" && m.active),
    [masters],
  );
  const itemsMaster = useMemo(
    () => masters.filter((m) => m.masterType === "item" && m.active),
    [masters],
  );
  const challanSelectableItems = useMemo(
    () => filterItemsForVoucherType(itemsMaster, "challan", appPrefs.strictHsn5407ForSalesChallan),
    [appPrefs.strictHsn5407ForSalesChallan, itemsMaster],
  );
  const tradeSelectableItems = useMemo(
    () =>
      filterItemsForVoucherType(itemsMaster, activeVType, appPrefs.strictHsn5407ForSalesChallan),
    [activeVType, appPrefs.strictHsn5407ForSalesChallan, itemsMaster],
  );
  const availableTakasForChallan = useMemo(() => {
    const addedIds = new Set(challanEntries.map((e) => e.takaId).filter(Boolean));
    return takas.filter(
      (t) =>
        (t.status === "In Stock" || t.status === "Approved" || t.status === "Produced") &&
        !addedIds.has(t.id),
    );
  }, [challanEntries, takas]);
  const addedChallanTakaIds = useMemo(
    () => new Set(challanEntries.map((e) => e.takaId).filter(Boolean) as string[]),
    [challanEntries],
  );
  const addedChallanTakaNos = useMemo(
    () =>
      new Set(challanEntries.map((e) => (e.takaNumber || "").trim().toLowerCase()).filter(Boolean)),
    [challanEntries],
  );
  const selectableTakasForChallan = useMemo(() => {
    return takas
      .filter(
        (t) =>
          t.status === "In Stock" ||
          t.status === "Approved" ||
          t.status === "Produced" ||
          addedChallanTakaIds.has(t.id),
      )
      .sort((a, b) => a.takaNumber.localeCompare(b.takaNumber, undefined, { numeric: true }));
  }, [addedChallanTakaIds, takas]);
  const filteredMultiSelectTakas = useMemo(() => {
    const q = quickTakaNo.trim().toLowerCase();
    if (!q) return selectableTakasForChallan;
    return selectableTakasForChallan.filter(
      (t) =>
        t.takaNumber.toLowerCase().includes(q) ||
        (t.quality || "").toLowerCase().includes(q) ||
        (t.machineNumber || "").toLowerCase().includes(q) ||
        (t.beamNumber || "").toLowerCase().includes(q),
    );
  }, [quickTakaNo, selectableTakasForChallan]);
  const godowns = useMemo(
    () => masters.filter((m) => m.masterType === "godown" && m.active),
    [masters],
  );
  const brokers = useMemo(
    () => masters.filter((m) => m.masterType === "broker" && m.active),
    [masters],
  );

  const isInterstate = useMemo(() => {
    const wsCode = (workspace?.stateCode || "24").trim();
    const pCode = (partyStateCode || wsCode).trim();
    return wsCode !== "" && pCode !== "" && wsCode !== pCode;
  }, [partyStateCode, workspace?.stateCode]);

  const isNonGst = taxMode === "Non-GST" || bookCode === "SAL1PP";
  const isMemoBill = /^SAL.*P+$/.test(bookCode.toUpperCase());

  const computedLines = useMemo(
    () =>
      lines.map((ln, idx) =>
        computeLineItemAmounts({ ...ln, srNo: idx + 1 }, isInterstate, isNonGst),
      ),
    [isInterstate, isNonGst, lines],
  );

  const totals = useMemo(
    () =>
      computeVoucherTotals(computedLines, {
        freight,
        insurance,
        headerDiscountPct,
        brokeragePct,
        autoRoundOff: appPrefs.autoRoundOff,
        isNonGstMemo: bookCode === "SAL1PP",
      }),
    [
      appPrefs.autoRoundOff,
      bookCode,
      brokeragePct,
      computedLines,
      freight,
      headerDiscountPct,
      insurance,
    ],
  );

  const challanTotalTaka = challanEntries.length;
  const challanTotalMeters = useMemo(
    () => round2(challanEntries.reduce((s, e) => s + (Number.isFinite(e.meter) ? e.meter : 0), 0)),
    [challanEntries],
  );

  const pendingChallans = useMemo(
    () =>
      vouchers
        .filter(
          (v) =>
            v.voucherType === "challan" && v.status !== "cancelled" && v.status !== "converted",
        )
        .sort((a, b) => b.voucherDate.localeCompare(a.voucherDate)),
    [vouchers],
  );

  const linkedChallan = useMemo(
    () => (fromChallanId ? vouchers.find((v) => v.id === fromChallanId) : undefined),
    [fromChallanId, vouchers],
  );

  const isChallanLockedSales = activeVType === "sales" && !!fromChallanId;

  const prefixForType = (vt: VoucherType) => {
    switch (vt) {
      case "purchase_order":
        return "PO";
      case "purchase":
        return "PUR";
      case "purchase_return":
        return "PR";
      case "sales":
        return "INV";
      case "sales_return":
        return "SR";
      case "credit_note":
        return "CN";
      case "debit_note":
        return "DN";
      case "challan":
        return "CHL";
      default:
        return "VCH";
    }
  };

  const resetForm = (vt: VoucherType = activeVType) => {
    setEditingId(undefined);
    setActiveVType(vt);
    setVoucherNumber(nextVoucherNumber(prefixForType(vt), vt));
    setVoucherDate(todayISO());
    setPartyId("");
    setPartyName("");
    setPartyAddress("");
    setPartyGstin("");
    setPartyStateCode(workspace?.stateCode || "24");
    setSupplierInvNo("");
    setSupplierChallanNo("");
    setSupplierInvDate(todayISO());
    setCommonRate("");
    setSalesType("Credit");
    setTaxMode("GST");
    setPaymentMode("Credit");
    setGodown(godowns[0]?.name || "Main Godown");
    setDueDate("");
    setTerms("Net 30 Days");
    setSalesperson("");
    setRemarks("");
    setFreight(0);
    setInsurance(0);
    setHeaderDiscountPct(0);
    setBrokeragePct(0);
    setBookCode(
      mode === "purchase"
        ? "PUR4"
        : mode === "purchase_return"
          ? "RETPUR"
          : mode === "sales_return"
            ? "RETSAL"
            : "SAL1",
    );
    setPaidAmount(0);
    setFromChallanId(undefined);
    setFromPoId(undefined);
    setRefBillId("");
    setRefBillNo("");
    setRefBillIds([]);
    setNoteReason("Rate Difference");
    setLines([blankLine(1)]);

    // Reset fast challan fields
    setChallanItemId("");
    setChallanQuality("");
    setChallanAgent("");
    setChallanLotNo("1");
    setChallanNote(appPrefs.defaultChallanNote || DEFAULT_CHALLAN_NOTE);
    setChallanEntries([]);
    setQuickTakaNo("");
    setQuickSrl("1");
    setQuickMeter("");
    setAttachedChallan(null);
    setViewChallanModal(false);
  };

  const handleSelectParty = (id: string) => {
    setPartyId(id);
    const p = parties.find((x) => x.id === id);
    if (p) {
      setPartyName(p.name);
      const addrParts = [
        String(p.details["address"] || "").trim(),
        String(p.details["city"] || "").trim(),
      ].filter(Boolean);
      setPartyAddress(addrParts.join(", "));
      setPartyGstin(String(p.details["gstin"] || ""));
      setPartyStateCode(String(p.details["stateCode"] || workspace?.stateCode || "24"));
      const partyBroker = String(p.details["broker"] || "").trim();
      if (partyBroker) {
        setChallanAgent(partyBroker);
        if (!isChallanLockedSales) setSalesperson(partyBroker);
      }
      // If switching to a different party while creating a Credit/Debit Note, clear mismatched invoice refs
      if (
        (activeVType === "credit_note" || activeVType === "debit_note") &&
        refBillIds.length > 0
      ) {
        const matchingIds = refBillIds.filter((bid) => {
          const bv = vouchers.find((v) => v.id === bid);
          return bv && (bv.partyId ? bv.partyId === id : bv.partyName === p.name);
        });
        if (matchingIds.length !== refBillIds.length) {
          setRefBillIds(matchingIds);
          const matchingNos = matchingIds
            .map((bid) => vouchers.find((v) => v.id === bid)?.voucherNumber || "")
            .filter(Boolean);
          setRefBillId(matchingIds[0] || "");
          setRefBillNo(matchingNos.join(", "));
          toast.info("Cleared invoice references from a different party.");
        }
      }
      const days = Number(p.details["creditDays"] ?? 30);
      const due = new Date(voucherDate);
      due.setDate(due.getDate() + days);
      setDueDate(due.toISOString().slice(0, 10));
    }
  };

  const handleSelectChallanItem = (itemId: string) => {
    setChallanItemId(itemId);
    const it = itemsMaster.find((m) => m.id === itemId);
    if (it) {
      const q = String(it.details["quality"] || it.name || "");
      setChallanQuality(q);
    }
  };

  const handleQuickTakaNoChange = (val: string) => {
    setQuickTakaNo(val);
    const norm = val.trim().toLowerCase();
    if (!norm) return;
    const matched = takas.find((t) => t.takaNumber.trim().toLowerCase() === norm);
    if (matched) {
      if (
        matched.status === "Delivered" ||
        matched.status === "Sold" ||
        matched.status === "Cancelled"
      ) {
        toast.warning(`Taka ${matched.takaNumber} is already ${matched.status}`);
        return;
      }
      setQuickMeter(String(matched.meter));
      if (!challanQuality && matched.quality) {
        setChallanQuality(matched.quality);
      }
      if (!challanItemId) {
        const matchedItem = challanSelectableItems.find(
          (m) =>
            String(m.details["quality"] || "")
              .trim()
              .toLowerCase() === (matched.quality || "").trim().toLowerCase() ||
            m.name.trim().toLowerCase() === (matched.quality || "").trim().toLowerCase(),
        );
        if (matchedItem) setChallanItemId(matchedItem.id);
      }
    }
  };

  const autoFillChallanQualityFromTaka = (tk: (typeof takas)[number]) => {
    if (!challanQuality && tk.quality) {
      setChallanQuality(tk.quality);
    }
    if (!challanItemId && tk.quality) {
      const tQual = tk.quality.trim().toLowerCase();
      const matchedItem = challanSelectableItems.find(
        (m) =>
          String(m.details["quality"] || "")
            .trim()
            .toLowerCase() === tQual || m.name.trim().toLowerCase() === tQual,
      );
      if (matchedItem) setChallanItemId(matchedItem.id);
    }
  };

  const handleAddQuickMeter = (fromTakaEnter = false) => {
    const raw = quickMeter.trim();
    const takaNoClean = quickTakaNo.trim();

    let matchedTaka = takaNoClean
      ? takas.find((t) => t.takaNumber.trim().toLowerCase() === takaNoClean.toLowerCase())
      : undefined;

    // On Enter in Taka No search box, also match unique partial/numeric suffix among available stock
    if (fromTakaEnter && !matchedTaka && takaNoClean) {
      const qLower = takaNoClean.toLowerCase();
      const qDigits = takaNoClean.replace(/\D+/g, "").replace(/^0+/, "");
      const partialMatches = availableTakasForChallan.filter((t) => {
        const tn = t.takaNumber.trim().toLowerCase();
        if (tn.includes(qLower)) return true;
        if (qDigits) {
          const tDigits = t.takaNumber.replace(/\D+/g, "").replace(/^0+/, "");
          if (tDigits && tDigits === qDigits) return true;
        }
        return false;
      });
      if (partialMatches.length === 1) {
        matchedTaka = partialMatches[0];
      } else if (partialMatches.length > 1) {
        setTakaPickerOpen(true);
        toast.info(`${partialMatches.length} takas match "${takaNoClean}" — click to select below`);
        return;
      }
    }

    if (matchedTaka) {
      if (
        matchedTaka.status === "Delivered" ||
        matchedTaka.status === "Sold" ||
        matchedTaka.status === "Cancelled"
      ) {
        toast.error(`Taka ${matchedTaka.takaNumber} is already ${matchedTaka.status}.`);
        setQuickTakaNo("");
        setQuickMeter("");
        quickTakaNoRef.current?.focus();
        return;
      }
      const matchedLower = matchedTaka.takaNumber.trim().toLowerCase();
      const alreadyAdded = challanEntries.some(
        (e) =>
          e.takaId === matchedTaka.id ||
          (e.takaNumber && e.takaNumber.trim().toLowerCase() === matchedLower),
      );
      if (alreadyAdded) {
        toast.error(`Taka ${matchedTaka.takaNumber} is already in this Challan.`);
        setQuickTakaNo("");
        setQuickMeter("");
        quickTakaNoRef.current?.focus();
        return;
      }
      autoFillChallanQualityFromTaka(matchedTaka);
    }

    const effectiveRaw = raw || (matchedTaka ? String(matchedTaka.meter) : "");
    if (!effectiveRaw) {
      toast.error(
        fromTakaEnter
          ? `No available Taka found for "${takaNoClean}" — enter mtr or click from selection box`
          : "Enter mtr or select a valid Taka No",
      );
      if (fromTakaEnter) quickTakaNoRef.current?.focus();
      return;
    }

    // Support rapid single entry OR pasted comma/space/newline-separated mtr values
    const tokens = effectiveRaw
      .split(/[\s,;]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    const parsedMeters = tokens.map((t) => Number(t)).filter((n) => Number.isFinite(n) && n > 0);
    if (parsedMeters.length === 0) {
      toast.error("Enter a valid mtr value (e.g. 94.25)");
      return;
    }

    if (takaNoClean && parsedMeters.length > 1) {
      toast.error("Enter one mtr value when linking a specific Taka No");
      return;
    }

    const startSrl =
      Number(quickSrl) > 0
        ? Math.floor(Number(quickSrl))
        : challanEntries.reduce((mx, e) => Math.max(mx, e.srl), 0) + 1;

    const newRows: ChallanMeterEntry[] = parsedMeters.map((m, idx) => ({
      srl: startSrl + idx,
      meter: round2(m),
      ...(takaNoClean && idx === 0
        ? {
            takaNumber: matchedTaka?.takaNumber || takaNoClean,
            ...(matchedTaka ? { takaId: matchedTaka.id } : {}),
          }
        : {}),
    }));

    setChallanEntries((prev) => [...prev, ...newRows]);
    setQuickSrl(String(startSrl + newRows.length));
    setQuickMeter("");
    setQuickTakaNo("");
    if (fromTakaEnter || takaNoClean) {
      quickTakaNoRef.current?.focus();
    } else {
      quickMeterRef.current?.focus();
    }
  };

  const handleToggleTakaInChallan = (takaId: string) => {
    const tk = takas.find((t) => t.id === takaId);
    if (!tk) return;
    const normNo = tk.takaNumber.trim().toLowerCase();
    const existingIdx = challanEntries.findIndex(
      (e) => e.takaId === tk.id || (e.takaNumber && e.takaNumber.trim().toLowerCase() === normNo),
    );
    if (existingIdx !== -1) {
      setChallanEntries((prev) => {
        const next = prev.filter((_, i) => i !== existingIdx);
        const maxSrl = next.reduce((mx, e) => Math.max(mx, e.srl), 0);
        setQuickSrl(String(maxSrl + 1));
        return next;
      });
      return;
    }
    if (tk.status === "Delivered" || tk.status === "Sold" || tk.status === "Cancelled") {
      toast.error(`Taka ${tk.takaNumber} is already ${tk.status}.`);
      return;
    }
    const nextSrl =
      Number(quickSrl) > 0
        ? Math.floor(Number(quickSrl))
        : challanEntries.reduce((mx, e) => Math.max(mx, e.srl), 0) + 1;
    setChallanEntries((prev) => [
      ...prev,
      {
        srl: nextSrl,
        meter: round2(tk.meter),
        takaId: tk.id,
        takaNumber: tk.takaNumber,
      },
    ]);
    setQuickSrl(String(nextSrl + 1));
    autoFillChallanQualityFromTaka(tk);
    quickTakaNoRef.current?.focus();
  };

  const handleSelectAllFilteredTakas = () => {
    const toAdd = filteredMultiSelectTakas.filter(
      (t) =>
        !addedChallanTakaIds.has(t.id) &&
        !addedChallanTakaNos.has(t.takaNumber.trim().toLowerCase()) &&
        t.status !== "Delivered" &&
        t.status !== "Sold" &&
        t.status !== "Cancelled",
    );
    if (toAdd.length === 0) return;
    let nextSrl =
      Number(quickSrl) > 0
        ? Math.floor(Number(quickSrl))
        : challanEntries.reduce((mx, e) => Math.max(mx, e.srl), 0) + 1;
    const newRows: ChallanMeterEntry[] = toAdd.map((tk) => ({
      srl: nextSrl++,
      meter: round2(tk.meter),
      takaId: tk.id,
      takaNumber: tk.takaNumber,
    }));
    setChallanEntries((prev) => [...prev, ...newRows]);
    setQuickSrl(String(nextSrl));
    if (toAdd[0]) autoFillChallanQualityFromTaka(toAdd[0]);
    setQuickTakaNo("");
    quickTakaNoRef.current?.focus();
  };

  const updateChallanEntry = (idx: number, patch: Partial<ChallanMeterEntry>) => {
    setChallanEntries((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  };

  const removeChallanEntry = (idx: number) => {
    setChallanEntries((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleScanPurchaseFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setScanningPurchase(true);
    try {
      const res = await scanDocumentFile(file, "purchase_challan", appPrefs.geminiModel);
      setPurchaseScanDraft(res);
      toast.success(
        `Scanned ${res.docCategory === "beam" ? "Beam Challan" : "Yarn Carton Challan"} (${res.items.length} item${res.items.length === 1 ? "" : "s"})`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to scan purchase challan");
    } finally {
      setScanningPurchase(false);
    }
  };

  const handleApplyPurchaseScan = async () => {
    if (!purchaseScanDraft) return;
    const normGstin = normalizeGSTIN(purchaseScanDraft.gstNo);
    const resolvedParty = normGstin ? findPartyByGSTIN(masters, normGstin) : undefined;

    try {
      let targetPartyId = resolvedParty?.id || "";
      const targetPartyName = resolvedParty?.name || purchaseScanDraft.partyName.trim();
      const targetPartyAddr = resolvedParty
        ? [
            String(resolvedParty.details["address"] || "").trim(),
            String(resolvedParty.details["city"] || "").trim(),
          ]
            .filter(Boolean)
            .join(", ")
        : purchaseScanDraft.partyAddress.trim();
      const targetStateCode = resolvedParty
        ? String(resolvedParty.details["stateCode"] || workspace?.stateCode || "24")
        : normGstin.length >= 2
          ? normGstin.slice(0, 2)
          : workspace?.stateCode || "24";

      // If GSTIN not found in Party Master, auto-add Party using GSTIN verification
      if (!resolvedParty && targetPartyName) {
        const count = masters.filter((m) => m.masterType === "party").length + 1;
        const newPartyCode = `PTY-${String(count).padStart(3, "0")}`;
        targetPartyId = await saveMaster({
          masterType: "party",
          code: newPartyCode,
          name: targetPartyName,
          active: true,
          subType: "Supplier",
          details: {
            partyType: "Supplier",
            gstin: normGstin,
            pan: normGstin.length >= 12 ? normGstin.slice(2, 12) : "",
            stateCode: targetStateCode,
            state: workspace?.state || "Gujarat",
            address: purchaseScanDraft.partyAddress.trim(),
            mobile: purchaseScanDraft.contactNo.trim(),
            whatsapp: purchaseScanDraft.contactNo.trim(),
            creditDays: 30,
          },
        });
        toast.success(
          `New Supplier "${targetPartyName}" auto-added via GSTIN ${normGstin || "scan"}`,
        );
      } else if (resolvedParty) {
        toast.info(`Matched existing party "${resolvedParty.name}" by GSTIN ${normGstin}`);
      }

      const scanInterstate =
        Boolean(workspace?.stateCode) &&
        Boolean(targetStateCode) &&
        workspace?.stateCode !== targetStateCode;

      setActiveVType("purchase");
      setSubView("entry");
      setPartyId(targetPartyId);
      setPartyName(targetPartyName);
      setPartyAddress(targetPartyAddr);
      setPartyGstin(normGstin || String(resolvedParty?.details["gstin"] || ""));
      setPartyStateCode(targetStateCode);
      if (purchaseScanDraft.challanNo) {
        setSupplierInvNo(purchaseScanDraft.challanNo);
        setSupplierChallanNo(purchaseScanDraft.challanNo);
      }
      if (purchaseScanDraft.challanDate) setSupplierInvDate(purchaseScanDraft.challanDate);

      setAttachedChallan(purchaseScanDraft);

      // Consolidate all scanned rows into ONE summary row on the Purchase invoice;
      // full individual row details are viewed via the Challan button next to Agent.
      const scannedItems = purchaseScanDraft.items;
      if (scannedItems.length > 0) {
        const isBeamChallan = purchaseScanDraft.docCategory === "beam";
        const firstItem = scannedItems[0]!;
        const uniqueNames = Array.from(
          new Set(
            scannedItems.map((it) => (it.itemName || it.quality || "").trim()).filter(Boolean),
          ),
        );
        const primaryLabel =
          uniqueNames.length > 0
            ? uniqueNames.join(" / ")
            : isBeamChallan
              ? "Weaver Beam"
              : "Yarn Carton";
        const qLower = (firstItem.quality || firstItem.itemName).trim().toLowerCase();
        const matchedItem = itemsMaster.find(
          (m) =>
            m.name.trim().toLowerCase() === qLower ||
            String(m.details["quality"] || "")
              .trim()
              .toLowerCase() === qLower,
        );

        const beamCount = scannedItems.length;
        const totalCartons = scannedItems.reduce(
          (s, it) => s + (it.cartons > 0 ? it.cartons : 1),
          0,
        );
        const totalPcs = round2(
          scannedItems.reduce((s, it) => s + ((it.cheese || 0) + (it.cones || 0)), 0),
        );
        const totalMeter = round2(scannedItems.reduce((s, it) => s + (it.beamMeter || 0), 0));
        const totalWeight = round2(scannedItems.reduce((s, it) => s + (it.netWeight || 0), 0));
        const totalBaseAmount = round2(
          scannedItems.reduce(
            (s, it) =>
              s +
              (it.netWeight > 0 ? it.netWeight : it.beamMeter > 0 ? it.beamMeter : 1) *
                (it.rate || 0),
            0,
          ),
        );
        const basisTotal = totalWeight > 0 ? totalWeight : totalMeter > 0 ? totalMeter : beamCount;
        const avgRate =
          totalBaseAmount > 0 && basisTotal > 0
            ? round2(totalBaseAmount / basisTotal)
            : round2(firstItem.rate || Number(matchedItem?.details["purchaseRate"] ?? 0));

        const summaryUnit =
          totalWeight > 0 ? "kg" : totalMeter > 0 ? "mtr" : isBeamChallan ? "Beam" : "Piece";
        const category = String(
          matchedItem?.details["category"] || (isBeamChallan ? "Beam Stock" : "Yarn Stock"),
        );

        const summaryLine = computeLineItemAmounts(
          {
            srNo: 1,
            itemId: matchedItem?.id || "",
            itemCode: matchedItem?.code || "",
            itemName: matchedItem?.name || primaryLabel,
            category,
            quality: firstItem.quality || primaryLabel,
            design: firstItem.yarnCount || String(matchedItem?.details["count"] || ""),
            colour: "",
            hsn: firstItem.hsn || String(matchedItem?.details["hsn"] || ""),
            beamNumber: "",
            unit: summaryUnit,
            qty: isBeamChallan ? beamCount : totalCartons,
            meter: totalMeter,
            weight: totalWeight,
            rate: avgRate,
            discountPct: 0,
            discountAmt: 0,
            gstRate: firstItem.gstRate || Number(matchedItem?.details["gstRate"] ?? 5),
            otherCharges: 0,
            remarks: [
              isBeamChallan ? `${beamCount} Beams` : `${totalCartons} Cartons`,
              totalPcs > 0 ? `${totalPcs} Pcs` : "",
              totalMeter > 0 ? `${totalMeter} mtr` : "",
              purchaseScanDraft.challanNo ? `Ch: ${purchaseScanDraft.challanNo}` : "",
            ]
              .filter(Boolean)
              .join(" · "),
          },
          scanInterstate,
          false,
        );
        setLines([summaryLine]);
        if (avgRate > 0) setCommonRate(avgRate);
      }
      setScanPurchaseModal(false);
      setPurchaseScanDraft(null);
      toast.info(
        "Challan applied as 1 summary row. Click 'Challan' next to Agent for full details.",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to apply scanned purchase challan");
    }
  };

  const updateLine = (idx: number, patch: Partial<VoucherLineItem>) => {
    setLines((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  };

  const handleSelectItemInLine = (idx: number, itemId: string) => {
    const it = itemsMaster.find((m) => m.id === itemId);
    if (!it) return;
    const isPur =
      activeVType === "purchase" ||
      activeVType === "purchase_order" ||
      activeVType === "purchase_return" ||
      activeVType === "debit_note";
    updateLine(idx, {
      itemId: it.id,
      itemCode: it.code,
      itemName: it.name,
      category: String(it.details["category"] || "Grey Fabric Stock"),
      quality: String(it.details["quality"] || ""),
      design: String(it.details["design"] || ""),
      colour: String(it.details["colour"] || ""),
      hsn: String(it.details["hsn"] || ""),
      unit: formatUnitLabel(it.details["unit"] || "mtr"),
      gstRate: Number(it.details["gstRate"] ?? 5),
      rate: Number(isPur ? (it.details["purchaseRate"] ?? 0) : (it.details["salesRate"] ?? 0)),
    });
  };

  const handleSelectTakaInLine = (idx: number, takaId: string) => {
    const tk = takas.find((t) => t.id === takaId);
    if (!tk) return;
    updateLine(idx, {
      takaId: tk.id,
      takaNumber: tk.takaNumber,
      beamNumber: tk.beamNumber || "",
      quality: tk.quality || "",
      design: String(tk.details["design"] || ""),
      colour: String(tk.details["colour"] || ""),
      meter: tk.meter,
      weight: tk.netWeight,
      qty: 1,
      unit: "mtr",
    });
  };

  const loadVoucherIntoForm = (v: VoucherRecord) => {
    setEditingId(v.id);
    setActiveVType(v.voucherType);
    setVoucherNumber(v.voucherNumber);
    setVoucherDate(v.voucherDate);
    setPartyId(v.partyId || "");
    setPartyName(v.partyName || "");
    setPartyAddress(String(v.details["partyAddress"] || ""));
    setPartyGstin(String(v.details["partyGstin"] || ""));
    setPartyStateCode(String(v.details["partyStateCode"] || workspace?.stateCode || "24"));
    setSupplierInvNo(String(v.details["supplierInvNo"] || ""));
    setSupplierChallanNo(String(v.details["supplierChallanNo"] || ""));
    setSupplierInvDate(String(v.details["supplierInvDate"] || todayISO()));
    setSalesType((v.details["salesType"] as "Credit" | "Cash") || "Credit");
    setTaxMode((v.details["taxMode"] as "GST" | "Non-GST") || "GST");
    setPaymentMode((v.details["paymentMode"] as "Credit" | "Cash" | "Bank") || "Credit");
    setGodown(String(v.details["godown"] || "Main Godown"));
    setDueDate(String(v.details["dueDate"] || ""));
    setTerms(String(v.details["terms"] || "Net 30 Days"));
    setSalesperson(String(v.details["salesperson"] || ""));
    setRemarks(String(v.details["remarks"] || ""));
    setFreight(Number(v.details["freight"] ?? 0));
    setInsurance(Number(v.details["insurance"] ?? 0));
    setHeaderDiscountPct(Number(v.details["headerDiscountPct"] ?? 0));
    setBrokeragePct(Number(v.details["brokeragePct"] ?? 0));
    setBookCode(
      String(
        v.details["bookCode"] ||
          (v.voucherType === "purchase"
            ? "PUR4"
            : v.voucherType === "purchase_return"
              ? "RETPUR"
              : v.voucherType === "sales_return"
                ? "RETSAL"
                : "SAL1"),
      ),
    );
    setPaidAmount(v.paidAmount);
    setFromChallanId(v.details["fromChallanId"] ? String(v.details["fromChallanId"]) : undefined);
    setFromPoId(v.details["fromPoId"] ? String(v.details["fromPoId"]) : undefined);
    const loadedRefIds = Array.isArray(v.details["refBillIds"])
      ? (v.details["refBillIds"] as unknown[]).map((x) => String(x)).filter(Boolean)
      : v.details["refBillId"]
        ? [String(v.details["refBillId"])]
        : [];
    setRefBillIds(loadedRefIds);
    setRefBillId(String(v.details["refBillId"] || loadedRefIds[0] || ""));
    setRefBillNo(String(v.details["refBillNo"] || ""));
    setNoteReason(String(v.details["noteReason"] || "Rate Difference"));

    if (v.voucherType === "challan") {
      const entries = extractChallanEntries(v);
      const vItems = (v.details["items"] as VoucherLineItem[] | undefined) ?? [];
      setChallanEntries(entries);
      setChallanItemId(String(v.details["itemId"] || vItems[0]?.itemId || ""));
      setChallanQuality(
        String(v.details["quality"] || vItems[0]?.quality || vItems[0]?.itemName || ""),
      );
      setChallanAgent(String(v.details["agent"] || v.details["salesperson"] || ""));
      setChallanLotNo(String(v.details["lotNo"] || "1"));
      setChallanNote(String(v.details["challanNote"] ?? DEFAULT_CHALLAN_NOTE));
      const maxSrl = entries.reduce((mx, e) => Math.max(mx, e.srl), 0);
      setQuickSrl(String(maxSrl + 1));
      setQuickMeter("");
    } else {
      const vItems = (v.details["items"] as VoucherLineItem[] | undefined) ?? [blankLine(1)];
      setLines(vItems.length > 0 ? vItems : [blankLine(1)]);
      const savedChallan = v.details["scannedChallan"] as ScannedPurchaseChallanResult | undefined;
      setAttachedChallan(savedChallan && Array.isArray(savedChallan.items) ? savedChallan : null);
    }
    setSubView("entry");
  };

  const convertChallanToSalesInvoice = (ch: VoucherRecord) => {
    resetForm("sales");
    setActiveVType("sales");
    setVoucherNumber(nextVoucherNumber("INV", "sales"));
    setPartyId(ch.partyId || "");
    if (ch.partyId) handleSelectParty(ch.partyId);
    setPartyName(ch.partyName || "");
    setGodown(String(ch.details["godown"] || "Main Godown"));
    setSalesperson(String(ch.details["agent"] || ch.details["salesperson"] || ""));
    setFromChallanId(ch.id);

    const cItems = (ch.details["items"] as VoucherLineItem[] | undefined) ?? [];
    if (cItems.length > 0) {
      setLines(cItems);
    } else {
      const entries = extractChallanEntries(ch);
      const totalMtr = round2(entries.reduce((s, e) => s + e.meter, 0));
      const itemRec = itemsMaster.find((m) => m.id === ch.details["itemId"]);
      setLines([
        computeLineItemAmounts(
          {
            srNo: 1,
            itemId: String(ch.details["itemId"] || itemRec?.id || ""),
            itemCode: String(itemRec?.code || ch.details["itemCode"] || ""),
            itemName: String(
              ch.details["itemName"] || ch.details["quality"] || itemRec?.name || "Fabric",
            ),
            category: String(itemRec?.details["category"] || "Grey Fabric Stock"),
            quality: String(ch.details["quality"] || ""),
            hsn: String(itemRec?.details["hsn"] || ""),
            unit: "mtr",
            qty: entries.length || 1,
            meter: totalMtr,
            rate: Number(itemRec?.details["salesRate"] ?? 0),
            gstRate: Number(itemRec?.details["gstRate"] ?? 5),
          },
          isInterstate,
          false,
        ),
      ]);
    }
    setRemarks(`Converted from Challan ${ch.voucherNumber} (Stock already deducted at Challan)`);
    setSubView("entry");
    toast.info("Loaded Challan into Sales Invoice. Stock will not be deducted twice.");
  };

  const convertPoToPurchase = (po: VoucherRecord) => {
    resetForm("purchase");
    setActiveVType("purchase");
    setVoucherNumber(nextVoucherNumber("PUR", "purchase"));
    setPartyId(po.partyId || "");
    if (po.partyId) handleSelectParty(po.partyId);
    setPartyName(po.partyName || "");
    setGodown(String(po.details["godown"] || "Main Godown"));
    setFromPoId(po.id);
    const poItems = (po.details["items"] as VoucherLineItem[] | undefined) ?? [];
    setLines(poItems.length > 0 ? poItems : [blankLine(1)]);
    setRemarks(`Against PO ${po.voucherNumber}`);
    setSubView("entry");
  };

  const convertChallanToJobWork = async (ch: VoucherRecord) => {
    try {
      const entries = extractChallanEntries(ch);
      const cItems = (ch.details["items"] as VoucherLineItem[] | undefined) ?? [];
      const totalMtr =
        entries.length > 0
          ? round2(entries.reduce((s, e) => s + e.meter, 0))
          : round2(cItems.reduce((s, x) => s + (x.meter || x.qty), 0));
      await saveOperation({
        opType: "job_work",
        refNumber: `JW-${ch.voucherNumber}`,
        opDate: todayISO(),
        status: "Issued",
        details: {
          jobWorker: ch.partyName || "",
          challanNumber: ch.voucherNumber,
          challanId: ch.id,
          process: "Dyeing / Processing",
          issuedMeter: totalMtr,
          receivedMeter: 0,
          ratePerMeter: 0,
        },
      });
      toast.success(`Job Work order created from Challan ${ch.voucherNumber}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create Job Work");
    }
  };

  const markChallanReturned = async (ch: VoucherRecord, partial: boolean) => {
    try {
      const cItems = (ch.details["items"] as VoucherLineItem[] | undefined) ?? [];
      await saveVoucher({
        id: ch.id,
        voucherType: "challan",
        voucherNumber: ch.voucherNumber,
        voucherDate: ch.voucherDate,
        ...(ch.partyId ? { partyId: ch.partyId } : {}),
        ...(ch.partyName ? { partyName: ch.partyName } : {}),
        status: partial ? "partial" : "returned",
        grandTotal: ch.grandTotal,
        paidAmount: ch.paidAmount,
        balanceAmount: ch.balanceAmount,
        details: {
          ...ch.details,
          returnedDate: todayISO(),
        },
        items: cItems,
      });
      toast.success(
        `Challan ${ch.voucherNumber} marked as ${partial ? "Partial Return" : "Returned"}`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update challan");
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    if (activeVType === "challan") {
      if (!partyName.trim()) {
        toast.error("Please select a Party");
        return;
      }
      const selectedItem = itemsMaster.find((m) => m.id === challanItemId);
      const effectiveQuality = challanQuality.trim() || selectedItem?.name || "";
      if (!effectiveQuality) {
        toast.error("Please select an Item / Quality");
        return;
      }
      const validEntries = challanEntries.filter((x) => Number(x.meter) > 0);
      if (validEntries.length === 0) {
        toast.error("Add at least one mtr entry");
        return;
      }

      const totalTaka = validEntries.length;
      const totalMeters = round2(validEntries.reduce((s, x) => s + Number(x.meter), 0));
      const rate = Number(selectedItem?.details["salesRate"] ?? 0);
      const gstRate = Number(selectedItem?.details["gstRate"] ?? 5);

      const summaryLine = computeLineItemAmounts(
        {
          srNo: 1,
          itemId: selectedItem?.id || challanItemId || "",
          itemCode: selectedItem?.code || "",
          itemName: selectedItem?.name || effectiveQuality,
          category: String(selectedItem?.details["category"] || "Grey Fabric Stock"),
          quality: effectiveQuality,
          design: String(selectedItem?.details["design"] || ""),
          colour: String(selectedItem?.details["colour"] || ""),
          hsn: String(selectedItem?.details["hsn"] || ""),
          unit: "mtr",
          qty: totalTaka,
          meter: totalMeters,
          rate,
          gstRate,
        },
        isInterstate,
        false,
      );
      const chTotals = computeVoucherTotals([summaryLine], { autoRoundOff: true });

      setSaving(true);
      try {
        await saveVoucher({
          ...(editingId ? { id: editingId } : {}),
          voucherType: "challan",
          voucherNumber: voucherNumber.trim(),
          voucherDate,
          ...(partyId ? { partyId } : {}),
          partyName: partyName.trim(),
          status: "posted",
          grandTotal: chTotals.grandTotal,
          paidAmount: 0,
          balanceAmount: 0,
          items: [summaryLine],
          details: {
            partyAddress: partyAddress.trim(),
            partyGstin,
            partyStateCode,
            godown: godowns[0]?.name || "Main Godown",
            itemId: selectedItem?.id || challanItemId || "",
            itemCode: selectedItem?.code || "",
            itemName: selectedItem?.name || effectiveQuality,
            quality: effectiveQuality,
            agent: challanAgent.trim(),
            salesperson: challanAgent.trim(),
            lotNo: challanLotNo.trim(),
            challanNote: challanNote.trim(),
            challanEntries: validEntries,
            totalTaka,
            totalMeters,
            taxableValue: chTotals.taxableValue,
            cgstTotal: chTotals.cgstTotal,
            sgstTotal: chTotals.sgstTotal,
            igstTotal: chTotals.igstTotal,
            roundOff: chTotals.roundOff,
          },
        });
        toast.success(`Challan ${voucherNumber} saved (${totalTaka} Taka · ${totalMeters} mtr)`);
        resetForm("challan");
        setSubView("register");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to save challan");
      } finally {
        setSaving(false);
      }
      return;
    }

    if (
      activeVType === "sales" &&
      appPrefs.requireChallanForSales &&
      !fromChallanId &&
      !editingId
    ) {
      toast.error(
        "Sales Invoice cannot be created directly without a Delivery Challan. Select a pending Challan first.",
      );
      return;
    }

    const validLines = computedLines.filter((l) => l.itemName || l.itemId || l.netAmount > 0);
    if (validLines.length === 0) {
      toast.error("Add at least one valid line item");
      return;
    }
    if (!partyName.trim() && salesType !== "Cash") {
      toast.error("Please select a Party");
      return;
    }
    if (activeVType === "purchase" && supplierInvNo.trim()) {
      const dupSupInv = vouchers.find(
        (v) =>
          v.voucherType === "purchase" &&
          v.status !== "cancelled" &&
          v.id !== editingId &&
          v.partyId === partyId &&
          String(v.details["supplierInvNo"] || "")
            .trim()
            .toLowerCase() === supplierInvNo.trim().toLowerCase(),
      );
      if (dupSupInv) {
        toast.error(
          `Duplicate Supplier Invoice "${supplierInvNo}" already recorded for this supplier!`,
        );
        return;
      }
    }

    const effectivePaid =
      activeVType === "sales" && salesType === "Cash"
        ? totals.grandTotal
        : activeVType === "purchase" && paymentMode !== "Credit"
          ? totals.grandTotal
          : round2(paidAmount);
    const balance = Math.max(0, round2(totals.grandTotal - effectivePaid));
    const status =
      activeVType === "purchase_order"
        ? "posted"
        : balance <= 0.01 && totals.grandTotal > 0
          ? "settled"
          : effectivePaid > 0
            ? "partial"
            : "posted";

    setSaving(true);
    try {
      await saveVoucher({
        ...(editingId ? { id: editingId } : {}),
        voucherType: activeVType,
        voucherNumber: voucherNumber.trim(),
        voucherDate,
        ...(partyId ? { partyId } : {}),
        partyName: partyName.trim() || "Cash Customer",
        status,
        grandTotal: totals.grandTotal,
        paidAmount: effectivePaid,
        balanceAmount: balance,
        ...(fromChallanId ? { fromChallanId } : {}),
        ...(fromPoId ? { fromPoId } : {}),
        items: validLines,
        details: {
          partyAddress: partyAddress.trim(),
          partyGstin,
          partyStateCode,
          supplierInvNo,
          supplierChallanNo,
          supplierInvDate,
          salesType,
          taxMode,
          paymentMode,
          godown,
          dueDate,
          terms,
          salesperson,
          remarks,
          isInterstate,
          grossAmount: totals.grossAmount,
          totalDiscount: totals.totalDiscount,
          taxableValue: totals.taxableValue,
          cgstTotal: totals.cgstTotal,
          sgstTotal: totals.sgstTotal,
          igstTotal: totals.igstTotal,
          freight: totals.freight,
          insurance: totals.insurance,
          headerDiscountPct: totals.headerDiscountPct,
          headerDiscountAmt: totals.headerDiscountAmt,
          brokeragePct: totals.brokeragePct,
          brokerageAmt: totals.brokerageAmt,
          bookCode,
          salType: bookCode,
          isMemo: isMemoBill,
          roundOff: totals.roundOff,
          ...(attachedChallan ? { scannedChallan: attachedChallan } : {}),
          ...(activeVType === "credit_note" || activeVType === "debit_note"
            ? {
                noteOrigin: mode,
                refBillId: refBillIds[0] || refBillId,
                refBillNo:
                  refBillIds.length > 0
                    ? refBillIds
                        .map((id) => vouchers.find((v) => v.id === id)?.voucherNumber || "")
                        .filter(Boolean)
                        .join(", ")
                    : refBillNo,
                refBillIds,
                refBillNos: refBillIds
                  .map((id) => vouchers.find((v) => v.id === id)?.voucherNumber || "")
                  .filter(Boolean),
                noteReason,
              }
            : {}),
        },
      });
      toast.success(`${voucherNumber} saved & posted to Stock and Ledger`);
      const nextView =
        activeVType === "credit_note" || activeVType === "debit_note" ? activeVType : "register";
      resetForm(mode);
      setSubView(nextView);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save voucher");
    } finally {
      setSaving(false);
    }
  };

  // Register filtering
  const registerList = useMemo(() => {
    const targetTypes: VoucherType[] =
      subView === "po"
        ? ["purchase_order"]
        : subView === "credit_note"
          ? ["credit_note"]
          : subView === "debit_note"
            ? ["debit_note"]
            : [mode];
    const q = search.trim().toLowerCase();
    return vouchers
      .filter((v) => targetTypes.includes(v.voucherType))
      .filter((v) => {
        if (subView === "credit_note" || subView === "debit_note") {
          const origin = String(v.details["noteOrigin"] || "");
          if (origin && origin !== mode) return false;
        }
        return true;
      })
      .filter((v) => {
        if (dateFrom && v.voucherDate < dateFrom) return false;
        if (dateTo && v.voucherDate > dateTo) return false;
        if (!q) return true;
        return (
          v.voucherNumber.toLowerCase().includes(q) ||
          (v.partyName || "").toLowerCase().includes(q) ||
          String(v.details["quality"] || "")
            .toLowerCase()
            .includes(q) ||
          String(v.details["agent"] || "")
            .toLowerCase()
            .includes(q) ||
          String(v.details["supplierInvNo"] || "")
            .toLowerCase()
            .includes(q)
        );
      })
      .sort((a, b) => b.voucherDate.localeCompare(a.voucherDate));
  }, [dateFrom, dateTo, mode, search, subView, vouchers]);

  const partySummary = useMemo(() => {
    const map = new Map<string, { party: string; count: number; total: number; balance: number }>();
    for (const v of registerList) {
      if (v.status === "cancelled") continue;
      const key = v.partyName || "Cash";
      const prev = map.get(key) ?? { party: key, count: 0, total: 0, balance: 0 };
      prev.count += 1;
      prev.total = round2(
        prev.total + (mode === "challan" ? Number(v.details["totalMeters"] ?? 0) : v.grandTotal),
      );
      prev.balance = round2(
        prev.balance + (mode === "challan" ? Number(v.details["totalTaka"] ?? 0) : v.balanceAmount),
      );
      map.set(key, prev);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [mode, registerList]);

  const exportRegister = (fmt: "csv" | "excel") => {
    if (mode === "challan") {
      const headers = [
        "Date",
        "Challan No",
        "Party",
        "Quality",
        "Agent",
        "Lot No",
        "Total Taka",
        "Total mtr",
        "Status",
      ];
      const rows = registerList.map((v) => {
        const entries = extractChallanEntries(v);
        const takaCount = Number(v.details["totalTaka"] ?? entries.length);
        const mtrTotal = Number(
          v.details["totalMeters"] ?? round2(entries.reduce((s, e) => s + e.meter, 0)),
        );
        return [
          v.voucherDate,
          v.voucherNumber,
          v.partyName || "",
          String(v.details["quality"] || ""),
          String(v.details["agent"] || v.details["salesperson"] || ""),
          String(v.details["lotNo"] || ""),
          takaCount,
          mtrTotal,
          v.status,
        ];
      });
      if (fmt === "csv") downloadCSV("challan_register", headers, rows);
      else downloadExcel("challan_register", "Challan", headers, rows);
      return;
    }

    const headers = [
      "Date",
      "Voucher No",
      "Type",
      "Party",
      "GSTIN",
      "Taxable",
      "CGST",
      "SGST",
      "IGST",
      "Grand Total",
      "Paid",
      "Balance",
      "Status",
    ];
    const rows = registerList.map((v) => [
      v.voucherDate,
      v.voucherNumber,
      v.voucherType,
      v.partyName || "",
      String(v.details["partyGstin"] || ""),
      Number(v.details["taxableValue"] ?? v.grandTotal),
      Number(v.details["cgstTotal"] ?? 0),
      Number(v.details["sgstTotal"] ?? 0),
      Number(v.details["igstTotal"] ?? 0),
      v.grandTotal,
      v.paidAmount,
      v.balanceAmount,
      v.status,
    ]);
    if (fmt === "csv") downloadCSV(`${mode}_register`, headers, rows);
    else downloadExcel(`${mode}_register`, mode, headers, rows);
  };

  // Multi-column Challan Grid Builder (6 pairs of Srl | Meters, 12 rows per column block like PDF)
  const buildChallanColumns = (entries: ChallanMeterEntry[]) => {
    const colCount = 6;
    const rowsPerCol = Math.max(12, Math.ceil(entries.length / colCount));
    const cols: Array<{
      rows: Array<{ idx: number; entry: ChallanMeterEntry | null }>;
      sum: number;
    }> = [];
    for (let c = 0; c < colCount; c++) {
      const colRows: Array<{ idx: number; entry: ChallanMeterEntry | null }> = [];
      let sum = 0;
      for (let r = 0; r < rowsPerCol; r++) {
        const entryIdx = c * rowsPerCol + r;
        const entry = entries[entryIdx] ?? null;
        if (entry) sum += Number(entry.meter) || 0;
        colRows.push({ idx: entryIdx, entry });
      }
      cols.push({ rows: colRows, sum: round2(sum) });
    }
    return { colCount, rowsPerCol, cols };
  };

  const formColumns = useMemo(() => buildChallanColumns(challanEntries), [challanEntries]);

  return (
    <div className="space-y-4">
      {/* Sub-navigation bar */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-1 rounded-lg border bg-card p-1 no-print">
        <div className="grid grid-cols-4 sm:flex sm:flex-wrap items-center gap-1 w-full sm:w-auto">
          <Button
            variant={subView === "register" ? "default" : "outline"}
            size="sm"
            className="h-7 text-[11px] px-1 truncate"
            onClick={() => setSubView("register")}
          >
            Reg ({vouchers.filter((v) => v.voucherType === mode).length})
          </Button>
          <Button
            variant={subView === "entry" ? "default" : "outline"}
            size="sm"
            className="h-7 text-[11px] gap-0.5 px-1 truncate"
            onClick={() => {
              resetForm(mode);
              setSubView("entry");
            }}
          >
            <Plus className="h-3 w-3 shrink-0" />{" "}
            {mode === "sales"
              ? "Bill"
              : mode === "purchase"
                ? "New"
                : mode === "purchase_return"
                  ? "P-Ret"
                  : mode === "sales_return"
                    ? "S-Ret"
                    : "Chln"}
          </Button>
          {mode === "purchase" && (
            <>
              {appPrefs.enableAiScan && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-[11px] gap-0.5 px-1 border-primary/40 text-primary truncate"
                  onClick={() => {
                    resetForm("purchase");
                    setSubView("entry");
                    setPurchaseScanDraft(null);
                    setScanPurchaseModal(true);
                  }}
                >
                  <Camera className="h-3 w-3 shrink-0" /> Scan
                </Button>
              )}
              <Button
                variant={subView === "po" ? "default" : "outline"}
                size="sm"
                className="h-7 text-[11px] px-1 truncate"
                onClick={() => setSubView("po")}
              >
                PO ({vouchers.filter((v) => v.voucherType === "purchase_order").length})
              </Button>
            </>
          )}
          {(mode === "purchase" || mode === "sales") && (
            <>
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-[11px] px-1 truncate"
                onClick={() => {
                  resetForm("credit_note");
                  setSubView("entry");
                }}
              >
                + CN
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-[11px] px-1 truncate"
                onClick={() => {
                  resetForm("debit_note");
                  setSubView("entry");
                }}
              >
                + DN
              </Button>
            </>
          )}
          <Button
            variant={subView === "summary" ? "default" : "outline"}
            size="sm"
            className="h-7 text-[11px] px-1 truncate"
            onClick={() => setSubView("summary")}
          >
            Sum
          </Button>
        </div>

        <div className="grid grid-cols-4 sm:flex sm:flex-wrap items-center gap-1 w-full sm:w-auto">
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-[11px] gap-0.5 px-1"
            onClick={() => exportRegister("excel")}
          >
            <Download className="h-3 w-3 shrink-0" /> XLS
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-[11px] px-1"
            onClick={() => exportRegister("csv")}
          >
            CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1"
            onClick={() => {
              const file = buildTableReportPdfFile({
                title: `${activeVType.replace("_", " ").toUpperCase()} REGISTER`,
                subtitle: `${dateFrom || "All"} to ${dateTo || "Today"}${search ? ` | Filter: ${search}` : ""}`,
                companyName: workspace?.companyName,
                accentHex: appPrefs.primaryColor,
                headers:
                  activeVType === "challan"
                    ? [
                        "Date",
                        "Challan No",
                        "Party",
                        "Quality",
                        "Total Taka",
                        "Total mtr",
                        "Status",
                      ]
                    : [
                        "Date",
                        "Voucher No",
                        "Party",
                        "Taxable",
                        "GST",
                        "Grand Total",
                        "Balance",
                        "Status",
                      ],
                rows:
                  activeVType === "challan"
                    ? registerList.map((v) => [
                        v.voucherDate,
                        v.voucherNumber,
                        v.partyName || "",
                        String(v.details["quality"] || ""),
                        Number(v.details["totalTaka"] ?? 0),
                        Number(v.details["totalMeters"] ?? 0),
                        v.status,
                      ])
                    : registerList.map((v) => [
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
                filename: `${activeVType}_register_${todayISO()}`,
              });
              downloadPdfFile(file);
              toast.success("Register PDF downloaded");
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

      {/* Fast Delivery Challan Entry Form (Matches PDF Layout & Fast Meter-Only Entry) */}
      {subView === "entry" && activeVType === "challan" && (
        <form onSubmit={handleSave} className="space-y-4 rounded-lg border bg-card p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <div>
              <h2 className="text-sm font-semibold">
                {editingId ? `Edit Challan ${voucherNumber}` : "New Delivery Challan"}
              </h2>
              <p className="text-[11px] text-muted-foreground">
                Select Party &amp; Quality once, then rapidly enter meters (press Enter after each
                meter).
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs font-mono">
              <span>
                Total Taka: <strong className="text-sm text-primary">{challanTotalTaka}</strong>
              </span>
              <span>
                Total mtr:{" "}
                <strong className="text-sm text-primary">{formatNumber(challanTotalMeters)}</strong>
              </span>
            </div>
          </div>

          {/* Essential Challan Header (No extra clutter) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            <div>
              <Label className="text-xs">Challan No *</Label>
              <Input
                value={voucherNumber}
                onChange={(e) => setVoucherNumber(e.target.value)}
                required
                className="h-8 text-xs font-mono"
              />
            </div>
            <div>
              <Label className="text-xs">Date *</Label>
              <Input
                type="date"
                value={voucherDate}
                onChange={(e) => setVoucherDate(e.target.value)}
                required
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="col-span-2">
              <Label className="text-xs">Party *</Label>
              <select
                value={partyId}
                onChange={(e) => handleSelectParty(e.target.value)}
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
              <Label className="text-xs">Party GSTIN</Label>
              <Input
                value={partyGstin}
                onChange={(e) => setPartyGstin(e.target.value.toUpperCase())}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div>
              <Label className="text-xs">Agent</Label>
              <Input
                value={challanAgent}
                onChange={(e) => setChallanAgent(e.target.value)}
                list="ll_brokers"
                placeholder="Agent name"
                className="h-8 text-xs"
              />
              <datalist id="ll_brokers">
                {brokers.map((b) => (
                  <option key={b.id} value={b.name} />
                ))}
              </datalist>
            </div>

            <div className="col-span-2">
              <Label className="text-xs">
                Select Item (Once) *{" "}
                {appPrefs.strictHsn5407ForSalesChallan && (
                  <span className="text-[10px] font-semibold text-primary">(HSN 5407 Only)</span>
                )}
              </Label>
              <select
                value={challanItemId}
                onChange={(e) => handleSelectChallanItem(e.target.value)}
                className="h-8 w-full rounded border bg-background px-2 text-xs"
              >
                <option value="">-- Select Fabric / Item (HSN 5407) --</option>
                {challanSelectableItems.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.code} · {it.name} [HSN {String(it.details["hsn"] || "—")}]
                    {it.details["quality"] ? ` (${String(it.details["quality"])})` : ""}
                  </option>
                ))}
                {challanItemId &&
                  !challanSelectableItems.some((m) => m.id === challanItemId) &&
                  itemsMaster.find((m) => m.id === challanItemId) && (
                    <option value={challanItemId}>
                      {itemsMaster.find((m) => m.id === challanItemId)!.name}
                    </option>
                  )}
              </select>
              {challanSelectableItems.length === 0 && appPrefs.strictHsn5407ForSalesChallan && (
                <div className="text-[10px] text-amber-600 mt-0.5">
                  No active Item with HSN 5407 found in Item Master. Add HSN 5407 to your Grey
                  Fabric item in Masters.
                </div>
              )}
            </div>
            <div className="col-span-2">
              <Label className="text-xs">Quality *</Label>
              <Input
                value={challanQuality}
                onChange={(e) => setChallanQuality(e.target.value)}
                placeholder="e.g. WETLESH"
                required
                className="h-8 text-xs font-medium uppercase"
              />
            </div>
            <div>
              <Label className="text-xs">Lot No</Label>
              <Input
                value={challanLotNo}
                onChange={(e) => setChallanLotNo(e.target.value)}
                placeholder="1"
                className="h-8 text-xs font-mono"
              />
            </div>
            <div>
              <Label className="text-xs">Party Address</Label>
              <Input
                value={partyAddress}
                onChange={(e) => setPartyAddress(e.target.value)}
                placeholder="Shop / Market, City"
                className="h-8 text-xs"
              />
            </div>
          </div>

          {/* Rapid Taka No Search (Enter = Auto-Add & Refocus Next Taka) + Multi-Select Taka Box */}
          <div className="rounded-md border bg-muted/30 p-3 space-y-2.5">
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-40">
                <Label className="text-[11px] font-semibold">
                  Taka No (Search + Enter = Auto Add)
                </Label>
                <Input
                  ref={quickTakaNoRef}
                  value={quickTakaNo}
                  onChange={(e) => handleQuickTakaNoChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddQuickMeter(true);
                    }
                  }}
                  list="ll_available_takas_challan"
                  placeholder="TK-0001 / search..."
                  className="h-8 text-xs font-mono"
                  autoFocus
                />
                <datalist id="ll_available_takas_challan">
                  {availableTakasForChallan.map((t) => (
                    <option key={t.id} value={t.takaNumber}>
                      {t.takaNumber} · {t.meter}m{t.quality ? ` (${t.quality})` : ""}
                    </option>
                  ))}
                </datalist>
              </div>
              <div className="w-20">
                <Label className="text-[11px]">Srl No</Label>
                <Input
                  type="number"
                  value={quickSrl}
                  onChange={(e) => setQuickSrl(e.target.value)}
                  className="h-8 text-xs font-mono text-center"
                />
              </div>
              <div className="flex-1 min-w-[160px] max-w-sm">
                <Label className="text-[11px]">mtr * (Manual entry or auto-filled from Taka)</Label>
                <Input
                  ref={quickMeterRef}
                  value={quickMeter}
                  onChange={(e) => setQuickMeter(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddQuickMeter(false);
                    }
                  }}
                  placeholder="Enter mtr (e.g. 94.25)"
                  className="h-8 text-xs font-mono"
                />
              </div>
              <Button
                type="button"
                size="sm"
                className="h-8 text-xs gap-1"
                onClick={() => handleAddQuickMeter(Boolean(quickTakaNo.trim()))}
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </Button>
              {selectableTakasForChallan.length > 0 && (
                <Button
                  type="button"
                  variant={takaPickerOpen ? "secondary" : "outline"}
                  size="sm"
                  className="h-8 text-xs gap-1"
                  onClick={() => setTakaPickerOpen((v) => !v)}
                >
                  Select Takas ({challanEntries.filter((e) => e.takaId).length}/
                  {selectableTakasForChallan.length})
                </Button>
              )}
              {challanEntries.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs text-destructive ml-auto"
                  onClick={() => {
                    setChallanEntries([]);
                    setQuickSrl("1");
                    setQuickTakaNo("");
                    setQuickMeter("");
                    quickTakaNoRef.current?.focus();
                  }}
                >
                  Clear All
                </Button>
              )}
            </div>

            {selectableTakasForChallan.length > 0 && takaPickerOpen && (
              <div className="rounded-md border bg-background p-2 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-foreground">
                    Multiple Taka Selection Box{" "}
                    <span className="font-normal text-muted-foreground">
                      (click karke select / unselect karein · {filteredMultiSelectTakas.length}{" "}
                      shown)
                    </span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-6 px-2 text-[11px]"
                      onClick={handleSelectAllFilteredTakas}
                      disabled={filteredMultiSelectTakas.every(
                        (t) =>
                          addedChallanTakaIds.has(t.id) ||
                          addedChallanTakaNos.has(t.takaNumber.trim().toLowerCase()),
                      )}
                    >
                      Select All Shown
                    </Button>
                    {quickTakaNo.trim() && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-[11px]"
                        onClick={() => {
                          setQuickTakaNo("");
                          quickTakaNoRef.current?.focus();
                        }}
                      >
                        Clear Search
                      </Button>
                    )}
                  </div>
                </div>
                {filteredMultiSelectTakas.length === 0 ? (
                  <div className="py-3 text-center text-[11px] text-muted-foreground">
                    No matching stock takas for &ldquo;{quickTakaNo}&rdquo;.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-1.5 max-h-44 overflow-y-auto pr-1">
                    {filteredMultiSelectTakas.map((t) => {
                      const isSelected =
                        addedChallanTakaIds.has(t.id) ||
                        addedChallanTakaNos.has(t.takaNumber.trim().toLowerCase());
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => handleToggleTakaInChallan(t.id)}
                          className={`flex items-start gap-1.5 rounded border px-2 py-1.5 text-left text-[11px] transition-colors ${
                            isSelected
                              ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary/30"
                              : "border-border bg-card hover:bg-muted/60"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            readOnly
                            tabIndex={-1}
                            className="mt-0.5 h-3.5 w-3.5 accent-primary pointer-events-none shrink-0"
                          />
                          <span className="min-w-0 flex-1 leading-tight">
                            <span className="block font-mono font-semibold truncate">
                              {t.takaNumber}
                            </span>
                            <span className="block font-mono text-[10px] text-muted-foreground">
                              {formatNumber(t.meter)} mtr
                              {t.machineNumber ? ` · M${t.machineNumber}` : ""}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 6-Column Srl | Meters Grid (Exact PDF-style layout with inline edit + optional Taka tag) */}
          <div className="overflow-x-auto rounded border">
            <table className="w-full text-[11px] border-collapse">
              <thead className="bg-muted/50 border-b text-muted-foreground">
                <tr>
                  {Array.from({ length: formColumns.colCount }).map((_, cIdx) => (
                    <React.Fragment key={cIdx}>
                      <th className="p-1.5 text-center border-r w-14 font-semibold">Srl / TK</th>
                      <th className="p-1.5 text-right border-r font-semibold">mtr</th>
                    </React.Fragment>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {Array.from({ length: formColumns.rowsPerCol }).map((_, rIdx) => (
                  <tr key={rIdx} className="hover:bg-muted/20">
                    {formColumns.cols.map((col, cIdx) => {
                      const cell = col.rows[rIdx];
                      const entry = cell?.entry ?? null;
                      return (
                        <React.Fragment key={cIdx}>
                          <td className="p-0.5 border-r text-center font-mono">
                            {cell && entry ? (
                              <div className="flex flex-col items-center">
                                <input
                                  type="number"
                                  value={entry.srl}
                                  onChange={(e) =>
                                    updateChallanEntry(cell.idx, { srl: Number(e.target.value) })
                                  }
                                  className="w-10 bg-transparent text-center font-mono text-[11px] focus:outline-none focus:bg-background rounded"
                                />
                                {entry.takaNumber && (
                                  <span className="text-[9px] text-primary font-semibold leading-none">
                                    {entry.takaNumber}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-transparent select-none">-</span>
                            )}
                          </td>
                          <td className="p-0.5 border-r text-right font-mono">
                            {cell && entry ? (
                              <div className="flex items-center justify-end gap-1">
                                <input
                                  type="number"
                                  step="0.01"
                                  value={entry.meter}
                                  onChange={(e) =>
                                    updateChallanEntry(cell.idx, {
                                      meter: Number(e.target.value),
                                    })
                                  }
                                  className="w-16 bg-transparent text-right font-mono text-[11px] focus:outline-none focus:bg-background rounded"
                                />
                                <button
                                  type="button"
                                  onClick={() => removeChallanEntry(cell.idx)}
                                  className="text-destructive/70 hover:text-destructive px-0.5"
                                  title="Remove"
                                >
                                  ×
                                </button>
                              </div>
                            ) : null}
                          </td>
                        </React.Fragment>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-muted/40 border-t-2 font-mono font-semibold">
                <tr>
                  {formColumns.cols.map((col, cIdx) => (
                    <React.Fragment key={cIdx}>
                      <td className="p-1.5 border-r" />
                      <td className="p-1.5 border-r text-right tabular-nums">
                        {formatNumber(col.sum)}
                      </td>
                    </React.Fragment>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end border-t pt-3">
            <div>
              <Label className="text-xs">Challan Footer Note</Label>
              <Input
                value={challanNote}
                onChange={(e) => setChallanNote(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between md:justify-end gap-4 rounded-md border bg-muted/20 px-4 py-2 font-mono">
              <span>
                Total Taka: <strong>{challanTotalTaka}</strong>
              </span>
              <span>
                Total mtr: <strong>{formatNumber(challanTotalMeters)}</strong>
              </span>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSubView("register")}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? "Saving..." : "Save Challan"}
            </Button>
          </div>
        </form>
      )}

      {/* Challan-First Sales Gate: Block direct Sales Invoice until a Delivery Challan is chosen */}
      {subView === "entry" &&
        activeVType === "sales" &&
        appPrefs.requireChallanForSales &&
        !fromChallanId &&
        !editingId && (
          <div className="space-y-4 rounded-lg border bg-card p-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <div>
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <FileText className="h-4 w-4 text-primary" />
                  Select Delivery Challan for Sales Invoice
                </h2>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Sales Invoices can only be created from an existing Challan. Party, Item, Taka
                  &amp; mtr stay identical — only Rate &amp; Discount are added on the bill.
                </p>
              </div>
              {onNavigate && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs gap-1"
                  onClick={() => onNavigate("challan")}
                >
                  <Plus className="h-3.5 w-3.5" /> Go to Challan
                </Button>
              )}
            </div>

            {pendingChallans.length === 0 ? (
              <div className="rounded-md border border-dashed p-8 text-center space-y-3">
                <div className="text-sm font-medium text-foreground">
                  No pending Delivery Challans found
                </div>
                <p className="text-xs text-muted-foreground max-w-md mx-auto">
                  Create a Delivery Challan first. Once a Challan is saved, select it here to
                  generate a GST Sales Bill by adding only Rate and Discount.
                </p>
                {onNavigate && (
                  <Button size="sm" onClick={() => onNavigate("challan")}>
                    <Plus className="h-3.5 w-3.5 mr-1" /> Create Delivery Challan First
                  </Button>
                )}
              </div>
            ) : (
              <div className="rounded border overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted/40 border-b text-muted-foreground">
                    <tr>
                      <th className="p-2.5 text-left">Date</th>
                      <th className="p-2.5 text-left">Challan No</th>
                      <th className="p-2.5 text-left">Party</th>
                      <th className="p-2.5 text-left">Quality</th>
                      <th className="p-2.5 text-right">Total Taka</th>
                      <th className="p-2.5 text-right">Total mtr</th>
                      <th className="p-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {pendingChallans.map((ch) => {
                      const entries = extractChallanEntries(ch);
                      const totalTaka = Number(ch.details["totalTaka"] ?? entries.length);
                      const totalMtrs = Number(
                        ch.details["totalMeters"] ??
                          round2(entries.reduce((s, row) => s + row.meter, 0)),
                      );
                      return (
                        <tr key={ch.id} className="hover:bg-muted/20">
                          <td className="p-2.5 font-mono">{ch.voucherDate}</td>
                          <td className="p-2.5 font-mono font-semibold">{ch.voucherNumber}</td>
                          <td className="p-2.5 font-medium">{ch.partyName || "—"}</td>
                          <td className="p-2.5 uppercase">
                            {String(ch.details["quality"] || ch.details["itemName"] || "—")}
                          </td>
                          <td className="p-2.5 text-right font-mono">{totalTaka}</td>
                          <td className="p-2.5 text-right font-mono font-semibold">
                            {formatNumber(totalMtrs)} mtr
                          </td>
                          <td className="p-2.5 text-right">
                            <Button
                              type="button"
                              size="sm"
                              className="h-7 text-xs gap-1"
                              onClick={() => convertChallanToSalesInvoice(ch)}
                            >
                              <ArrowRightLeft className="h-3 w-3" /> Make Sales Bill
                            </Button>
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

      {/* Purchase / Challan-Locked Sales / Returns Entry Form */}
      {subView === "entry" &&
        activeVType !== "challan" &&
        !(
          activeVType === "sales" &&
          appPrefs.requireChallanForSales &&
          !fromChallanId &&
          !editingId
        ) && (
          <form onSubmit={handleSave} className="space-y-4 rounded-lg border bg-card p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <div>
                <h2 className="text-sm font-semibold">
                  {editingId
                    ? `Edit ${voucherNumber}`
                    : `New ${activeVType.replace("_", " ").toUpperCase()}`}
                </h2>
                {isChallanLockedSales && (
                  <div className="flex items-center gap-1.5 text-emerald-600 text-[11px] font-medium mt-0.5">
                    <Lock className="h-3 w-3" />
                    Challan {linkedChallan?.voucherNumber || fromChallanId} data locked — add Rate
                    &amp; Discount only (no duplicate stock deduction)
                  </div>
                )}
                {fromPoId && (
                  <div className="text-primary text-[11px]">Converting from Purchase Order</div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {activeVType === "purchase" && appPrefs.enableAiScan && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs gap-1 border-primary/40 text-primary"
                    onClick={() => {
                      setPurchaseScanDraft(null);
                      setScanPurchaseModal(true);
                    }}
                  >
                    <ScanLine className="h-3.5 w-3.5" /> Scan Beam / Yarn Challan
                  </Button>
                )}
                {activeVType === "sales" && (
                  <>
                    <select
                      value={salesType}
                      onChange={(e) => setSalesType(e.target.value as "Credit" | "Cash")}
                      className="h-8 rounded border bg-background px-2 text-xs"
                    >
                      <option value="Credit">Credit Sale</option>
                      <option value="Cash">Cash Sale</option>
                    </select>
                    <select
                      value={taxMode}
                      onChange={(e) => setTaxMode(e.target.value as "GST" | "Non-GST")}
                      className="h-8 rounded border bg-background px-2 text-xs"
                    >
                      <option value="GST">GST Invoice</option>
                      <option value="Non-GST">Non-GST / Bill of Supply</option>
                    </select>
                  </>
                )}
                {activeVType === "purchase" && (
                  <select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value as "Credit" | "Cash" | "Bank")}
                    className="h-8 rounded border bg-background px-2 text-xs"
                  >
                    <option value="Credit">Credit Purchase</option>
                    <option value="Cash">Cash Purchase</option>
                    <option value="Bank">Bank Transfer Purchase</option>
                  </select>
                )}
              </div>
            </div>

            {/* Essential Header Fields Only */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
              <div>
                <Label className="text-xs">Voucher No *</Label>
                <Input
                  value={voucherNumber}
                  onChange={(e) => setVoucherNumber(e.target.value)}
                  required
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">Date *</Label>
                <Input
                  type="date"
                  value={voucherDate}
                  onChange={(e) => setVoucherDate(e.target.value)}
                  required
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div className="col-span-2">
                <Label className="text-xs">
                  Party *{isChallanLockedSales ? " (From Challan)" : ""}
                </Label>
                {isChallanLockedSales ? (
                  <Input
                    value={partyName}
                    readOnly
                    className="h-8 text-xs bg-muted/40 font-medium"
                  />
                ) : (
                  <select
                    value={partyId}
                    onChange={(e) => handleSelectParty(e.target.value)}
                    className="h-8 w-full rounded border bg-background px-2 text-xs"
                  >
                    <option value="">
                      -- Select Party ({salesType === "Cash" ? "Optional for Cash" : "Required"}) --
                    </option>
                    {parties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({String(p.details["partyType"] || "Party")})
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div>
                <Label className="text-xs">Party GSTIN</Label>
                <Input
                  value={partyGstin}
                  readOnly={isChallanLockedSales}
                  onChange={(e) => setPartyGstin(e.target.value.toUpperCase())}
                  className={`h-8 text-xs font-mono ${isChallanLockedSales ? "bg-muted/40" : ""}`}
                />
              </div>
              <div>
                <Label className="text-xs">Party State Code</Label>
                <Input
                  value={partyStateCode}
                  readOnly={isChallanLockedSales}
                  onChange={(e) => setPartyStateCode(e.target.value)}
                  className={`h-8 text-xs font-mono ${isChallanLockedSales ? "bg-muted/40" : ""}`}
                />
              </div>

              {(activeVType === "purchase" || activeVType === "purchase_return") && (
                <>
                  <div>
                    <Label className="text-xs">Supplier Invoice No *</Label>
                    <Input
                      value={supplierInvNo}
                      onChange={(e) => setSupplierInvNo(e.target.value)}
                      placeholder="Inv No..."
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Supplier Challan No *</Label>
                    <Input
                      value={supplierChallanNo}
                      onChange={(e) => setSupplierChallanNo(e.target.value)}
                      placeholder="Challan No..."
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Supplier Inv Date</Label>
                    <Input
                      type="date"
                      value={supplierInvDate}
                      onChange={(e) => setSupplierInvDate(e.target.value)}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                </>
              )}

              {(activeVType === "credit_note" || activeVType === "debit_note") && (
                <>
                  {(() => {
                    const eligibleAll = vouchers
                      .filter((v) => v.voucherType === mode && v.status !== "cancelled")
                      .sort((a, b) => b.voucherDate.localeCompare(a.voucherDate));
                    const selectedBills = refBillIds
                      .map((id) => eligibleAll.find((v) => v.id === id))
                      .filter((v): v is VoucherRecord => Boolean(v));
                    const lockPartyId = partyId || selectedBills[0]?.partyId || "";
                    const lockPartyName = partyName || selectedBills[0]?.partyName || "";
                    const hasPartyLock = Boolean(lockPartyId || lockPartyName);
                    const matchingBills = hasPartyLock
                      ? eligibleAll.filter((v) =>
                          lockPartyId
                            ? v.partyId === lockPartyId
                            : (v.partyName || "").trim().toLowerCase() ===
                              lockPartyName.trim().toLowerCase(),
                        )
                      : eligibleAll;
                    const addBillRef = (billId: string) => {
                      if (!billId) return;
                      const chosen = eligibleAll.find((v) => v.id === billId);
                      if (!chosen) return;
                      if (
                        selectedBills.length > 0 &&
                        ((selectedBills[0]!.partyId &&
                          chosen.partyId &&
                          selectedBills[0]!.partyId !== chosen.partyId) ||
                          (!chosen.partyId &&
                            (selectedBills[0]!.partyName || "").toLowerCase() !==
                              (chosen.partyName || "").toLowerCase()))
                      ) {
                        toast.error(
                          `All selected invoices must belong to the same party (${selectedBills[0]!.partyName || "selected party"}).`,
                        );
                        return;
                      }
                      if (refBillIds.includes(chosen.id)) return;
                      const nextIds = [...refBillIds, chosen.id];
                      const nextNos = nextIds
                        .map((id) => eligibleAll.find((v) => v.id === id)?.voucherNumber || "")
                        .filter(Boolean);
                      setRefBillIds(nextIds);
                      setRefBillId(nextIds[0] || "");
                      setRefBillNo(nextNos.join(", "));
                      if (chosen.partyId && !partyId) handleSelectParty(chosen.partyId);
                      else if (chosen.partyName && !partyName) setPartyName(chosen.partyName);
                    };
                    const removeBillRef = (billId: string) => {
                      const nextIds = refBillIds.filter((id) => id !== billId);
                      const nextNos = nextIds
                        .map((id) => eligibleAll.find((v) => v.id === id)?.voucherNumber || "")
                        .filter(Boolean);
                      setRefBillIds(nextIds);
                      setRefBillId(nextIds[0] || "");
                      setRefBillNo(nextNos.join(", "));
                    };
                    const selectedTotal = round2(
                      selectedBills.reduce((s, b) => s + Number(b.grandTotal || 0), 0),
                    );
                    return (
                      <div className="col-span-2 sm:col-span-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <Label className="text-xs">
                            Against {mode === "purchase" ? "Purchase" : "Sales"} Invoices (Multiple
                            — Same Party)
                          </Label>
                          {selectedBills.length > 0 && (
                            <span className="text-[10px] font-mono text-primary font-medium">
                              {selectedBills.length} selected · {formatINR(selectedTotal)}
                            </span>
                          )}
                        </div>
                        <select
                          value=""
                          onChange={(e) => addBillRef(e.target.value)}
                          className="h-8 w-full rounded border bg-background px-2 text-xs font-mono"
                        >
                          <option value="">
                            {hasPartyLock
                              ? `+ Select Invoice for ${lockPartyName || "selected party"}...`
                              : "+ Select first Invoice (locks party)..."}
                          </option>
                          {matchingBills
                            .filter((b) => !refBillIds.includes(b.id))
                            .map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.voucherNumber} · {b.voucherDate} · {b.partyName} (
                                {formatINR(b.grandTotal)})
                              </option>
                            ))}
                        </select>
                        {selectedBills.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {selectedBills.map((b) => (
                              <span
                                key={b.id}
                                className="inline-flex items-center gap-1 rounded border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] font-mono text-primary"
                              >
                                {b.voucherNumber} ({formatINR(b.grandTotal)})
                                <button
                                  type="button"
                                  onClick={() => removeBillRef(b.id)}
                                  className="ml-0.5 text-primary/70 hover:text-destructive font-bold"
                                  title="Remove invoice"
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        ) : (
                          hasPartyLock &&
                          matchingBills.length === 0 && (
                            <p className="text-[10px] text-muted-foreground">
                              No {mode === "purchase" ? "purchase" : "sales"} invoices found for{" "}
                              {lockPartyName}.
                            </p>
                          )
                        )}
                      </div>
                    );
                  })()}
                  <div>
                    <Label className="text-xs">Note Reason</Label>
                    <select
                      value={noteReason}
                      onChange={(e) => setNoteReason(e.target.value)}
                      className="h-8 w-full rounded border bg-background px-2 text-xs"
                    >
                      <option value="Rate Difference">Rate Difference</option>
                      <option value="Quality / Damage Claim">Quality / Damage Claim</option>
                      <option value="Quantity / Meter Shortage">Quantity / mtr Shortage</option>
                      <option value="Cash Discount / Rebate">Cash Discount / Rebate</option>
                      <option value="Interest Adjustment">Interest Adjustment</option>
                      <option value="Goods Return">Goods Return</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                </>
              )}

              <div>
                <Label className="text-xs">Due Date</Label>
                <Input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div className={activeVType === "purchase" && attachedChallan ? "col-span-2" : ""}>
                <Label className="text-xs">Agent / Broker</Label>
                <div className="flex items-center gap-1.5">
                  <Input
                    value={salesperson}
                    readOnly={isChallanLockedSales}
                    onChange={(e) => setSalesperson(e.target.value)}
                    list="ll_brokers_trade"
                    className={`h-8 text-xs flex-1 ${isChallanLockedSales ? "bg-muted/40" : ""}`}
                  />
                  {activeVType === "purchase" && attachedChallan && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs gap-1 shrink-0 border-primary/50 text-primary hover:bg-primary/10 font-medium"
                      onClick={() => {
                        setPreviewChallanData(null);
                        setViewChallanModal(true);
                      }}
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Challan ({attachedChallan.items.length})
                    </Button>
                  )}
                </div>
                <datalist id="ll_brokers_trade">
                  {brokers.map((b) => (
                    <option key={b.id} value={b.name} />
                  ))}
                </datalist>
              </div>
              <div>
                <Label className="text-xs">Book Series (Sal_Type)</Label>
                <select
                  value={bookCode}
                  onChange={(e) => {
                    const nextCode = e.target.value;
                    setBookCode(nextCode);
                    if (nextCode === "SAL1PP") setTaxMode("Non-GST");
                    else if (nextCode === "SAL1" || nextCode === "PUR4") setTaxMode("GST");
                  }}
                  className="h-8 w-full rounded border bg-background px-2 text-xs font-mono"
                >
                  {NEWTECH_BOOK_CODES.filter((b) => b.voucherType === activeVType).map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.label}
                    </option>
                  ))}
                  {NEWTECH_BOOK_CODES.filter((b) => b.voucherType === activeVType).length === 0 && (
                    <option value={bookCode}>{bookCode}</option>
                  )}
                </select>
                {isMemoBill && (
                  <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-0.5">
                    Memo bill: excluded from AccLedger &amp; Stock Ledger
                  </p>
                )}
              </div>
            </div>

            {activeVType === "purchase" && (
              <div className="flex flex-wrap items-center gap-2 rounded border bg-muted/30 px-3 py-2 text-xs font-medium">
                <span className="text-primary font-semibold">
                  ⚡ Same Rate for All Beams/Cartons in Challan:
                </span>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="Enter rate for all..."
                  value={commonRate}
                  onChange={(e) => {
                    const val = e.target.value === "" ? "" : Number(e.target.value);
                    setCommonRate(val);
                    if (typeof val === "number" && !isNaN(val)) {
                      setLines((p) =>
                        p.map((ln) =>
                          computeLineItemAmounts({ ...ln, rate: val }, isInterstate, isNonGst),
                        ),
                      );
                      setAttachedChallan((prev) =>
                        prev
                          ? { ...prev, items: prev.items.map((it) => ({ ...it, rate: val })) }
                          : prev,
                      );
                    }
                  }}
                  className="h-8 w-32 text-xs font-mono text-right border-primary/50"
                />
                <Button
                  type="button"
                  size="sm"
                  className="h-8 text-xs font-semibold"
                  onClick={() => {
                    if (typeof commonRate === "number" && !isNaN(commonRate)) {
                      setLines((p) =>
                        p.map((ln) =>
                          computeLineItemAmounts(
                            { ...ln, rate: commonRate },
                            isInterstate,
                            isNonGst,
                          ),
                        ),
                      );
                      setAttachedChallan((prev) =>
                        prev
                          ? {
                              ...prev,
                              items: prev.items.map((it) => ({ ...it, rate: commonRate })),
                            }
                          : prev,
                      );
                      toast.success(
                        `Applied rate ₹${commonRate} to all ${attachedChallan ? attachedChallan.items.length : lines.length} items in challan.`,
                      );
                    } else {
                      toast.error("Please enter a valid rate first.");
                    }
                  }}
                >
                  Apply Rate to All Rows
                </Button>
              </div>
            )}

            {/* Line Item Table */}
            <div className="overflow-x-auto rounded border">
              {isChallanLockedSales ? (
                <table className="w-full text-[11px]">
                  <thead className="bg-muted/50 border-b text-muted-foreground">
                    <tr>
                      <th className="p-2 text-center w-8">#</th>
                      <th className="p-2 text-left">Item / Quality (From Challan)</th>
                      <th className="p-2 text-left w-20">HSN</th>
                      <th className="p-2 text-right w-20">Taka / Qty</th>
                      <th className="p-2 text-right w-24">Challan mtr</th>
                      <th className="p-2 text-right w-24 text-primary">Rate *</th>
                      <th className="p-2 text-right w-16 text-primary">Disc% *</th>
                      <th className="p-2 text-right w-24">Taxable</th>
                      <th className="p-2 text-right w-16 text-primary">GST%</th>
                      <th className="p-2 text-right w-20">CGST</th>
                      <th className="p-2 text-right w-20">SGST</th>
                      <th className="p-2 text-right w-20">IGST</th>
                      <th className="p-2 text-right w-24">Net Amt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {computedLines.map((ln, idx) => (
                      <tr key={idx} className="hover:bg-muted/20">
                        <td className="p-2 text-center font-mono">{idx + 1}</td>
                        <td className="p-2">
                          <div className="font-medium">{ln.itemName || ln.quality || "Fabric"}</div>
                          <div className="text-[10px] text-muted-foreground">{ln.quality}</div>
                        </td>
                        <td className="p-2 font-mono">{ln.hsn || "—"}</td>
                        <td className="p-2 text-right font-mono">{ln.qty}</td>
                        <td className="p-2 text-right font-mono font-semibold">
                          {formatNumber(ln.meter)} {ln.unit}
                        </td>
                        <td className="p-1.5">
                          <Input
                            type="number"
                            step="0.01"
                            value={ln.rate}
                            onChange={(e) => updateLine(idx, { rate: Number(e.target.value) })}
                            className="h-7 text-[11px] text-right font-mono px-1.5 border-primary/50"
                          />
                        </td>
                        <td className="p-1.5">
                          <Input
                            type="number"
                            step="0.01"
                            value={ln.discountPct}
                            onChange={(e) =>
                              updateLine(idx, { discountPct: Number(e.target.value) })
                            }
                            className="h-7 text-[11px] text-right font-mono px-1.5 border-primary/50"
                          />
                        </td>
                        <td className="p-2 text-right font-mono tabular-nums">
                          {formatNumber(ln.taxableAmount)}
                        </td>
                        <td className="p-1.5">
                          <Input
                            type="number"
                            step="0.5"
                            value={ln.gstRate}
                            onChange={(e) => updateLine(idx, { gstRate: Number(e.target.value) })}
                            className="h-7 text-[11px] text-right font-mono px-1.5"
                          />
                        </td>
                        <td className="p-2 text-right font-mono tabular-nums">
                          {formatNumber(ln.cgst)}
                        </td>
                        <td className="p-2 text-right font-mono tabular-nums">
                          {formatNumber(ln.sgst)}
                        </td>
                        <td className="p-2 text-right font-mono tabular-nums">
                          {formatNumber(ln.igst)}
                        </td>
                        <td className="p-2 text-right font-mono tabular-nums font-semibold">
                          {formatNumber(ln.netAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : activeVType === "purchase" && attachedChallan ? (
                <table className="w-full text-[11px]">
                  <thead className="bg-muted/50 border-b text-muted-foreground">
                    <tr>
                      <th className="p-2 text-center w-8">#</th>
                      <th className="p-2 text-left">Item Name</th>
                      <th className="p-2 text-right w-28">
                        {attachedChallan.docCategory === "beam" ? "Beam Count" : "Carton Count"}
                      </th>
                      <th className="p-2 text-right w-28">Total Pcs</th>
                      <th className="p-2 text-right w-28">Total Wet (kg)</th>
                      <th className="p-2 text-right w-24 text-primary">Rate</th>
                      <th className="p-2 text-right w-16 text-primary">GST%</th>
                      <th className="p-2 text-right w-28">Net Amt</th>
                      <th className="p-2 text-center w-24">Challan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {computedLines.map((ln, idx) => {
                      const totalPcsVal = round2(
                        attachedChallan.items.reduce(
                          (s, it) => s + ((it.cheese || 0) + (it.cones || 0)),
                          0,
                        ),
                      );
                      return (
                        <tr key={idx} className="hover:bg-muted/20">
                          <td className="p-2 text-center font-mono">{idx + 1}</td>
                          <td className="p-1.5">
                            <select
                              value={ln.itemId}
                              onChange={(e) => handleSelectItemInLine(idx, e.target.value)}
                              className="h-7 w-full rounded border bg-background px-1.5 text-[11px] font-medium"
                            >
                              <option value="">
                                {ln.itemName || "-- Select Yarn / Beam / Raw Item --"}
                              </option>
                              {tradeSelectableItems.map((it) => (
                                <option key={it.id} value={it.id}>
                                  {it.code} · {it.name}
                                  {it.details["hsn"] ? ` [${String(it.details["hsn"])}]` : ""}
                                </option>
                              ))}
                              {ln.itemId &&
                                !tradeSelectableItems.some((m) => m.id === ln.itemId) && (
                                  <option value={ln.itemId}>{ln.itemName || ln.itemCode}</option>
                                )}
                            </select>
                          </td>
                          <td className="p-1.5">
                            <Input
                              type="number"
                              step="1"
                              value={ln.qty}
                              onChange={(e) => updateLine(idx, { qty: Number(e.target.value) })}
                              className="h-7 text-[11px] text-right font-mono font-semibold px-1.5"
                            />
                          </td>
                          <td className="p-2 text-right font-mono font-semibold tabular-nums">
                            {totalPcsVal > 0
                              ? formatNumber(totalPcsVal, 0)
                              : ln.meter > 0
                                ? `${formatNumber(ln.meter)} mtr`
                                : "0"}
                          </td>
                          <td className="p-1.5">
                            <Input
                              type="number"
                              step="0.001"
                              value={ln.weight}
                              onChange={(e) => updateLine(idx, { weight: Number(e.target.value) })}
                              className="h-7 text-[11px] text-right font-mono font-semibold px-1.5"
                            />
                          </td>
                          <td className="p-1.5">
                            <Input
                              type="number"
                              step="0.01"
                              value={ln.rate}
                              onChange={(e) => {
                                const r = Number(e.target.value);
                                updateLine(idx, { rate: r });
                                setAttachedChallan((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        items: prev.items.map((it) => ({ ...it, rate: r })),
                                      }
                                    : prev,
                                );
                              }}
                              className="h-7 text-[11px] text-right font-mono px-1.5 border-primary/50"
                            />
                          </td>
                          <td className="p-1.5">
                            <Input
                              type="number"
                              step="0.5"
                              value={ln.gstRate}
                              onChange={(e) => updateLine(idx, { gstRate: Number(e.target.value) })}
                              className="h-7 text-[11px] text-right font-mono px-1.5"
                            />
                          </td>
                          <td className="p-2 text-right font-mono tabular-nums font-semibold">
                            {formatNumber(ln.netAmount)}
                          </td>
                          <td className="p-1.5 text-center">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 text-[10px] px-2 gap-1 text-primary border-primary/40"
                              onClick={() => {
                                setPreviewChallanData(null);
                                setViewChallanModal(true);
                              }}
                            >
                              <FileText className="h-3 w-3" />
                              View
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-[11px]">
                  <thead className="bg-muted/50 border-b text-muted-foreground">
                    <tr>
                      <th className="p-1.5 text-center w-8">#</th>
                      <th className="p-1.5 text-left w-[140.051px]">Item / Yarn / Beam</th>
                      <th className="text-left w-[129.2px] m-0 p-0!">
                        {activeVType === "purchase" || activeVType === "purchase_order"
                          ? "Beam / Carton No"
                          : "Taka"}
                      </th>
                      {activeVType !== "purchase" && <th className="p-1.5 text-left">Quality</th>}
                      <th
                        className={`p-1.5 text-left ${activeVType === "purchase" ? "w-[50px]" : "w-20"}`}
                      >
                        HSN
                      </th>
                      <th
                        className={`p-1.5 text-left ${activeVType === "purchase" ? "w-[50px]" : "w-24"}`}
                      >
                        Unit
                      </th>
                      <th
                        className={`p-1.5 text-right ${activeVType === "purchase" ? "w-[51px]" : "w-16"}`}
                      >
                        Qty
                      </th>
                      <th
                        className={`p-1.5 text-right ${activeVType === "purchase" ? "w-[50px]" : "w-20"}`}
                      >
                        {activeVType === "purchase" || activeVType === "purchase_order"
                          ? "Beam mtr"
                          : "mtr"}
                      </th>
                      <th
                        className={`p-1.5 text-right ${activeVType === "purchase" ? "w-[65px]" : "w-20"}`}
                      >
                        Net Wt (kg)
                      </th>
                      {activeVType !== "purchase" && (
                        <th className="p-1.5 text-right w-20">Rate</th>
                      )}
                      {activeVType !== "purchase" && (
                        <th className="p-1.5 text-right w-14">Disc%</th>
                      )}
                      {activeVType !== "purchase" && (
                        <th className="p-1.5 text-right w-24">Taxable</th>
                      )}
                      {activeVType !== "purchase" && (
                        <th className="p-1.5 text-right w-14">GST%</th>
                      )}
                      {activeVType !== "purchase" && (
                        <th className="p-1.5 text-right w-20">CGST</th>
                      )}
                      {activeVType !== "purchase" && (
                        <th className="p-1.5 text-right w-20">SGST</th>
                      )}
                      {activeVType !== "purchase" && (
                        <th className="p-1.5 text-right w-20">IGST</th>
                      )}
                      <th className="p-1.5 text-right w-24">Net Amt</th>
                      <th className="p-1.5 w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {computedLines.map((ln, idx) => (
                      <tr key={idx}>
                        <td className="p-1 text-center font-mono">{idx + 1}</td>
                        <td className="p-1">
                          <select
                            value={ln.itemId}
                            onChange={(e) => handleSelectItemInLine(idx, e.target.value)}
                            className="h-7 w-full rounded border bg-background px-1 text-[11px]"
                          >
                            <option value="">
                              {ln.itemName ||
                                (activeVType === "sales" || activeVType === "sales_return"
                                  ? "-- Select Item (HSN 5407) --"
                                  : "-- Select Yarn / Beam / Raw Item --")}
                            </option>
                            {tradeSelectableItems.map((it) => (
                              <option key={it.id} value={it.id}>
                                {it.code} · {it.name}
                                {it.details["hsn"] ? ` [${String(it.details["hsn"])}]` : ""}
                              </option>
                            ))}
                            {ln.itemId && !tradeSelectableItems.some((m) => m.id === ln.itemId) && (
                              <option value={ln.itemId}>{ln.itemName || ln.itemCode}</option>
                            )}
                          </select>
                        </td>
                        <td className="w-[140.897px] pb-0! pr-0! pl-[2px]! pt-0! ml-0 mr-0 mb-0">
                          {activeVType === "purchase" ||
                          activeVType === "purchase_order" ||
                          activeVType === "purchase_return" ? (
                            <Input
                              value={ln.beamNumber || ""}
                              onChange={(e) => updateLine(idx, { beamNumber: e.target.value })}
                              placeholder="Beam/Carton No..."
                              className="h-7 w-[132.926px] text-[11px] font-mono ml-0 mr-0 mb-0 pr-[12px] pl-0 pb-[2px] pt-0"
                            />
                          ) : (
                            <select
                              value={ln.takaId || ""}
                              onChange={(e) => handleSelectTakaInLine(idx, e.target.value)}
                              className="h-7 w-full rounded border bg-background px-1 text-[11px]"
                            >
                              <option value="">{ln.takaNumber || "-- Taka --"}</option>
                              {takas
                                .filter(
                                  (t) =>
                                    t.status === "In Stock" ||
                                    t.status === "Approved" ||
                                    t.id === ln.takaId,
                                )
                                .map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.takaNumber} ({t.meter} mtr)
                                  </option>
                                ))}
                            </select>
                          )}
                        </td>
                        {activeVType !== "purchase" && (
                          <td className="p-1">
                            <Input
                              value={ln.quality}
                              onChange={(e) => updateLine(idx, { quality: e.target.value })}
                              className="h-7 text-[11px] px-1.5"
                            />
                          </td>
                        )}
                        <td className="p-1">
                          <Input
                            value={ln.hsn}
                            onChange={(e) => updateLine(idx, { hsn: e.target.value })}
                            className="h-7 text-[11px] font-mono px-1.5"
                          />
                        </td>
                        <td className="p-1">
                          <select
                            value={ln.unit}
                            onChange={(e) => updateLine(idx, { unit: e.target.value })}
                            className="h-7 w-full rounded border bg-background px-1 text-[11px]"
                          >
                            {TEXTILE_UNITS.map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-1">
                          <Input
                            type="number"
                            step="0.01"
                            value={ln.qty}
                            onChange={(e) => updateLine(idx, { qty: Number(e.target.value) })}
                            className="no-spin h-7 text-[11px] text-right font-mono px-1.5"
                          />
                        </td>
                        <td className="p-1">
                          <Input
                            type="number"
                            step="0.01"
                            value={ln.meter}
                            onChange={(e) => updateLine(idx, { meter: Number(e.target.value) })}
                            className="no-spin h-7 text-[11px] text-right font-mono px-1.5"
                          />
                        </td>
                        <td className="p-1">
                          <Input
                            type="number"
                            step="0.001"
                            value={ln.weight}
                            onChange={(e) => updateLine(idx, { weight: Number(e.target.value) })}
                            placeholder="XXX.XXX"
                            className="no-spin h-7 text-[11px] text-right font-mono px-1.5"
                          />
                        </td>
                        {activeVType !== "purchase" && (
                          <>
                            <td className="p-1">
                              <Input
                                type="number"
                                step="0.01"
                                value={ln.rate}
                                onChange={(e) => updateLine(idx, { rate: Number(e.target.value) })}
                                className="h-7 text-[11px] text-right font-mono px-1.5"
                              />
                            </td>
                            <td className="p-1">
                              <Input
                                type="number"
                                step="0.01"
                                value={ln.discountPct}
                                onChange={(e) =>
                                  updateLine(idx, { discountPct: Number(e.target.value) })
                                }
                                className="h-7 text-[11px] text-right font-mono px-1.5"
                              />
                            </td>
                            <td className="p-1 text-right font-mono tabular-nums">
                              {formatNumber(ln.taxableAmount)}
                            </td>
                            <td className="p-1">
                              <Input
                                type="number"
                                step="0.5"
                                value={ln.gstRate}
                                onChange={(e) =>
                                  updateLine(idx, { gstRate: Number(e.target.value) })
                                }
                                className="h-7 text-[11px] text-right font-mono px-1.5"
                              />
                            </td>
                            <td className="p-1 text-right font-mono tabular-nums">
                              {formatNumber(ln.cgst)}
                            </td>
                            <td className="p-1 text-right font-mono tabular-nums">
                              {formatNumber(ln.sgst)}
                            </td>
                            <td className="p-1 text-right font-mono tabular-nums">
                              {formatNumber(ln.igst)}
                            </td>
                          </>
                        )}
                        <td className="p-1 text-right font-mono tabular-nums font-semibold">
                          {formatNumber(ln.netAmount)}
                        </td>
                        <td className="p-1 text-center">
                          {lines.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setLines((p) => p.filter((_, i) => i !== idx))}
                              className="text-destructive hover:opacity-80"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {!isChallanLockedSales && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs gap-1"
                    onClick={() => setLines((p) => [...p, blankLine(p.length + 1)])}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Row
                  </Button>
                  {beams.length > 0 && (
                    <select
                      value=""
                      onChange={(e) => {
                        const bm = beams.find((b) => b.id === e.target.value);
                        if (!bm) return;
                        setLines((p) => [
                          ...p,
                          computeLineItemAmounts(
                            {
                              srNo: p.length + 1,
                              itemName: `Beam ${bm.beamNumber}`,
                              beamId: bm.id,
                              beamNumber: bm.beamNumber,
                              quality: String(bm.details["beamQuality"] || ""),
                              unit: "Beam",
                              qty: 1,
                              meter: bm.currentMeter,
                              weight: bm.netWeight,
                              rate: 0,
                              gstRate: 5,
                            },
                            isInterstate,
                            isNonGst,
                          ),
                        ]);
                      }}
                      className="h-8 rounded border bg-background px-2 text-xs"
                    >
                      <option value="">+ Attach Beam to Row</option>
                      {beams.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.beamNumber} ({b.currentMeter} mtr)
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="text-muted-foreground">
                  Tax Mode:{" "}
                  {isNonGst
                    ? "Non-GST"
                    : isInterstate
                      ? "Interstate (IGST)"
                      : "Intrastate (CGST + SGST)"}
                </div>
              </div>
            )}

            {/* Clean Totals & Payment Footer */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border-t pt-4">
              <div className="space-y-3">
                <div>
                  <Label className="text-xs">Terms &amp; Conditions</Label>
                  <Input
                    value={terms}
                    onChange={(e) => setTerms(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
                <div>
                  <Label className="text-xs">Remarks / Narration</Label>
                  <Input
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
                {activeVType !== "purchase_order" && (
                  <div>
                    <Label className="text-xs">
                      Part / Full Paid Amount (if received/paid immediately)
                    </Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={paidAmount}
                      onChange={(e) => setPaidAmount(Number(e.target.value))}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                )}
              </div>

              <div className="rounded-md border bg-muted/20 p-3 space-y-2">
                {!isChallanLockedSales && (
                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex items-center justify-between gap-1.5">
                      <Label className="text-[11px]">Discount %</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min={0}
                        max={100}
                        value={headerDiscountPct}
                        onChange={(e) => setHeaderDiscountPct(Number(e.target.value))}
                        className="h-7 w-20 text-xs font-mono text-right"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-1.5">
                      <Label className="text-[11px]">Brokerage %</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min={0}
                        max={100}
                        value={brokeragePct}
                        onChange={(e) => setBrokeragePct(Number(e.target.value))}
                        className="h-7 w-20 text-xs font-mono text-right"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-1.5">
                      <Label className="text-[11px]">Freight</Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={freight}
                        onChange={(e) => setFreight(Number(e.target.value))}
                        className="h-7 w-24 text-xs font-mono text-right"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-1.5">
                      <Label className="text-[11px]">Insurance</Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={insurance}
                        onChange={(e) => setInsurance(Number(e.target.value))}
                        className="h-7 w-24 text-xs font-mono text-right"
                      />
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setRevTaxOpen((o) => !o)}
                    className="text-[11px] font-medium text-primary hover:underline"
                  >
                    {revTaxOpen ? "Hide Reverse Tax Calc" : "Reverse Tax / Inclusive Calc"}
                  </button>
                  {isMemoBill && (
                    <span className="text-[10px] font-mono font-semibold text-amber-600 dark:text-amber-400">
                      {bookCode} (Memo)
                    </span>
                  )}
                </div>
                {revTaxOpen && (
                  <div className="rounded border bg-background p-2 space-y-1.5 text-[11px]">
                    <div className="grid grid-cols-3 gap-1.5">
                      <div>
                        <Label className="text-[10px]">Inclusive Amt</Label>
                        <Input
                          type="number"
                          step="0.01"
                          value={revTaxInclusive}
                          onChange={(e) => setRevTaxInclusive(Number(e.target.value))}
                          className="h-6 text-[11px] font-mono"
                        />
                      </div>
                      <div>
                        <Label className="text-[10px]">GST/VAT %</Label>
                        <Input
                          type="number"
                          step="0.1"
                          value={revTaxRate}
                          onChange={(e) => setRevTaxRate(Number(e.target.value))}
                          className="h-6 text-[11px] font-mono"
                        />
                      </div>
                      <div>
                        <Label className="text-[10px]">AddTax %</Label>
                        <Input
                          type="number"
                          step="0.1"
                          value={revTaxAddRate}
                          onChange={(e) => setRevTaxAddRate(Number(e.target.value))}
                          className="h-6 text-[11px] font-mono"
                        />
                      </div>
                    </div>
                    {(() => {
                      const rx = extractReverseTax(revTaxInclusive, revTaxRate, revTaxAddRate);
                      return (
                        <div className="flex flex-wrap justify-between gap-2 font-mono text-[10px] text-muted-foreground pt-1 border-t">
                          <span>Base: {formatINR(rx.baseAmount)}</span>
                          <span>CGST: {formatINR(rx.cgst)}</span>
                          <span>SGST: {formatINR(rx.sgst)}</span>
                          {rx.addTax > 0 && <span>Add: {formatINR(rx.addTax)}</span>}
                        </div>
                      );
                    })()}
                  </div>
                )}
                <div className="space-y-1 border-t pt-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Gross Amount</span>
                    <span className="font-mono tabular-nums">{formatINR(totals.grossAmount)}</span>
                  </div>
                  {totals.totalDiscount > 0 && (
                    <div className="flex justify-between text-emerald-600">
                      <span>
                        Discount
                        {totals.headerDiscountPct > 0 ? ` (${totals.headerDiscountPct}%)` : ""}
                      </span>
                      <span className="font-mono tabular-nums">
                        - {formatINR(totals.totalDiscount)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Taxable Value</span>
                    <span className="font-mono tabular-nums">{formatINR(totals.taxableValue)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">CGST</span>
                    <span className="font-mono tabular-nums">{formatINR(totals.cgstTotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">SGST</span>
                    <span className="font-mono tabular-nums">{formatINR(totals.sgstTotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">IGST</span>
                    <span className="font-mono tabular-nums">{formatINR(totals.igstTotal)}</span>
                  </div>
                  {totals.insurance > 0 && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Insurance</span>
                      <span className="font-mono tabular-nums">{formatINR(totals.insurance)}</span>
                    </div>
                  )}
                  {totals.brokerageAmt > 0 && (
                    <div className="flex justify-between text-muted-foreground text-[11px]">
                      <span>Brokerage ({totals.brokeragePct}%, info only)</span>
                      <span className="font-mono tabular-nums">
                        {formatINR(totals.brokerageAmt)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Round Off</span>
                    <span className="font-mono tabular-nums">{totals.roundOff.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-sm font-semibold border-t pt-1.5">
                    <span>Grand Total</span>
                    <span className="font-mono tabular-nums">{formatINR(totals.grandTotal)}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t pt-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSubView("register")}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? "Posting..." : "Save & Post Voucher"}
              </Button>
            </div>
          </form>
        )}

      {/* Register / Purchase Orders / Credit Note / Debit Note */}
      {(subView === "register" ||
        subView === "po" ||
        subView === "credit_note" ||
        subView === "debit_note") && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3 no-print">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  mode === "challan"
                    ? "Search challan no, party, quality, agent..."
                    : "Search voucher no, party, supplier inv..."
                }
                className="h-8 w-64 text-xs"
              />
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
            </div>
            {subView === "po" && (
              <Button
                size="sm"
                className="h-8 text-xs gap-1"
                onClick={() => {
                  resetForm("purchase_order");
                  setSubView("entry");
                }}
              >
                <Plus className="h-3.5 w-3.5" /> New Order
              </Button>
            )}
          </div>

          <div className="rounded-lg border bg-card overflow-x-auto">
            {mode === "challan" ? (
              <table className="w-full text-xs">
                <thead className="border-b bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="p-2.5 text-left font-medium">Date</th>
                    <th className="p-2.5 text-left font-medium">Challan No</th>
                    <th className="p-2.5 text-left font-medium">Party</th>
                    <th className="p-2.5 text-left font-medium">Quality</th>
                    <th className="p-2.5 text-left font-medium">Agent / Lot</th>
                    <th className="p-2.5 text-right font-medium">Total Taka</th>
                    <th className="p-2.5 text-right font-medium">Total mtr</th>
                    <th className="p-2.5 text-left font-medium">Status</th>
                    <th className="p-2.5 text-right font-medium no-print">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {registerList.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-8 text-center text-muted-foreground">
                        No challans found. Click &ldquo;New Challan&rdquo; to create one.
                      </td>
                    </tr>
                  ) : (
                    registerList.map((v) => {
                      const entries = extractChallanEntries(v);
                      const totalTaka = Number(v.details["totalTaka"] ?? entries.length);
                      const totalMeters = Number(
                        v.details["totalMeters"] ??
                          round2(entries.reduce((s, e) => s + e.meter, 0)),
                      );
                      const quality = String(v.details["quality"] || "");
                      const agent = String(v.details["agent"] || v.details["salesperson"] || "");
                      const lotNo = String(v.details["lotNo"] || "");

                      return (
                        <tr key={v.id} className="hover:bg-muted/20">
                          <td className="p-2.5 font-mono whitespace-nowrap">{v.voucherDate}</td>
                          <td className="p-2.5 font-mono font-medium whitespace-nowrap">
                            {v.voucherNumber}
                          </td>
                          <td className="p-2.5 font-medium">{v.partyName || "-"}</td>
                          <td className="p-2.5 font-medium uppercase">{quality || "-"}</td>
                          <td className="p-2.5 text-muted-foreground">
                            {[agent, lotNo ? `Lot ${lotNo}` : ""].filter(Boolean).join(" · ") ||
                              "-"}
                          </td>
                          <td className="p-2.5 text-right font-mono tabular-nums">{totalTaka}</td>
                          <td className="p-2.5 text-right font-mono tabular-nums font-semibold">
                            {formatNumber(totalMeters)}
                          </td>
                          <td className="p-2.5 capitalize whitespace-nowrap">
                            <span
                              className={
                                v.status === "cancelled"
                                  ? "text-destructive"
                                  : v.status === "converted" || v.status === "returned"
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-foreground"
                              }
                            >
                              {v.status}
                            </span>
                          </td>
                          <td className="p-2.5 text-right whitespace-nowrap no-print">
                            <div className="inline-flex items-center gap-1">
                              {v.status !== "converted" && v.status !== "cancelled" && (
                                <>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-7 px-2 text-[11px] gap-1"
                                    onClick={() => convertChallanToSalesInvoice(v)}
                                  >
                                    <ArrowRightLeft className="h-3 w-3" /> To Invoice
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-7 px-2 text-[11px]"
                                    onClick={() => void convertChallanToJobWork(v)}
                                  >
                                    To JobWork
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 px-1.5 text-[11px]"
                                    onClick={() => void markChallanReturned(v, false)}
                                    title="Mark Returned"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                  </Button>
                                </>
                              )}
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                onClick={() => setPrintVoucher(v)}
                                title="Print / PDF Preview"
                              >
                                <Printer className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                title="Download Challan PDF"
                                onClick={() => {
                                  const partyRec = parties.find((p) => p.id === v.partyId);
                                  const resolvedEntries = extractChallanEntries(v).map((e) => {
                                    if ((e.takaNumber || "").trim() || !e.takaId) return e;
                                    const linked = takas.find((t) => t.id === e.takaId);
                                    return linked ? { ...e, takaNumber: linked.takaNumber } : e;
                                  });
                                  const pdf = buildChallanPdfFile(
                                    {
                                      ...v,
                                      details: { ...v.details, challanEntries: resolvedEntries },
                                    },
                                    workspace,
                                    appPrefs,
                                    partyRec,
                                  );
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
                                  const partyRec = parties.find((p) => p.id === v.partyId);
                                  const resolvedEntries = extractChallanEntries(v).map((e) => {
                                    if ((e.takaNumber || "").trim() || !e.takaId) return e;
                                    const linked = takas.find((t) => t.id === e.takaId);
                                    return linked ? { ...e, takaNumber: linked.takaNumber } : e;
                                  });
                                  const pdf = buildChallanPdfFile(
                                    {
                                      ...v,
                                      details: { ...v.details, challanEntries: resolvedEntries },
                                    },
                                    workspace,
                                    appPrefs,
                                    partyRec,
                                  );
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
                                          : `PDF downloaded! Opening WhatsApp ${wa.display || ""} — attach the PDF file.`,
                                      );
                                    })
                                    .catch(() => {});
                                }}
                              >
                                <MessageSquare className="h-3.5 w-3.5" />
                              </Button>
                              {v.status !== "cancelled" && (
                                <>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() => loadVoucherIntoForm(v)}
                                  >
                                    <Edit3 className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7 text-destructive"
                                    onClick={() => {
                                      void cancelVoucher(v)
                                        .then(() => toast.success(`Cancelled ${v.voucherNumber}`))
                                        .catch((err) =>
                                          toast.error(
                                            err instanceof Error ? err.message : "Cancel failed",
                                          ),
                                        );
                                    }}
                                    title="Cancel Challan"
                                  >
                                    <XCircle className="h-3.5 w-3.5" />
                                  </Button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-xs">
                <thead className="border-b bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="p-2.5 text-left font-medium">Date</th>
                    <th className="p-2.5 text-left font-medium">Voucher No</th>
                    <th className="p-2.5 text-left font-medium">Party</th>
                    <th className="p-2.5 text-left font-medium">Details</th>
                    <th className="p-2.5 text-right font-medium">Taxable</th>
                    <th className="p-2.5 text-right font-medium">GST</th>
                    <th className="p-2.5 text-right font-medium">Grand Total</th>
                    <th className="p-2.5 text-right font-medium">Balance</th>
                    <th className="p-2.5 text-left font-medium">Status</th>
                    <th className="p-2.5 text-right font-medium no-print">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {registerList.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="p-8 text-center text-muted-foreground">
                        No vouchers found.
                      </td>
                    </tr>
                  ) : (
                    registerList.map((v) => {
                      const gstAmt =
                        Number(v.details["cgstTotal"] ?? 0) +
                        Number(v.details["sgstTotal"] ?? 0) +
                        Number(v.details["igstTotal"] ?? 0);
                      return (
                        <tr key={v.id} className="hover:bg-muted/20">
                          <td className="p-2.5 font-mono whitespace-nowrap">{v.voucherDate}</td>
                          <td className="p-2.5 font-mono font-medium whitespace-nowrap">
                            {v.voucherNumber}
                          </td>
                          <td className="p-2.5 font-medium">{v.partyName || "Cash"}</td>
                          <td className="p-2.5 text-muted-foreground">
                            {v.details["supplierInvNo"]
                              ? `Sup Inv: ${String(v.details["supplierInvNo"])}`
                              : v.details["refBillNo"]
                                ? `Ref: ${String(v.details["refBillNo"])}${v.details["noteReason"] ? ` (${String(v.details["noteReason"])})` : ""}`
                                : v.details["noteReason"]
                                  ? String(v.details["noteReason"])
                                  : "—"}
                          </td>
                          <td className="p-2.5 text-right font-mono tabular-nums">
                            {formatINR(Number(v.details["taxableValue"] ?? v.grandTotal))}
                          </td>
                          <td className="p-2.5 text-right font-mono tabular-nums">
                            {formatINR(gstAmt)}
                          </td>
                          <td className="p-2.5 text-right font-mono tabular-nums font-semibold">
                            {formatINR(v.grandTotal)}
                          </td>
                          <td className="p-2.5 text-right font-mono tabular-nums">
                            {formatINR(v.balanceAmount)}
                          </td>
                          <td className="p-2.5 capitalize whitespace-nowrap">
                            <span
                              className={
                                v.status === "cancelled"
                                  ? "text-destructive"
                                  : v.status === "settled" ||
                                      v.status === "converted" ||
                                      v.status === "returned"
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-foreground"
                              }
                            >
                              {v.status}
                            </span>
                          </td>
                          <td className="p-2.5 text-right whitespace-nowrap no-print">
                            <div className="inline-flex items-center gap-1">
                              {v.voucherType === "purchase_order" && v.status !== "converted" && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 px-2 text-[11px]"
                                  onClick={() => convertPoToPurchase(v)}
                                >
                                  Convert to Bill
                                </Button>
                              )}
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                onClick={() => setPrintVoucher(v)}
                                title="Print / PDF Preview"
                              >
                                <Printer className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                title="Download Voucher PDF"
                                onClick={() => {
                                  const partyRec = parties.find((p) => p.id === v.partyId);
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
                                  const partyRec = parties.find((p) => p.id === v.partyId);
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
                                          : `PDF downloaded! Opening WhatsApp ${wa.display || ""} — attach the PDF file.`,
                                      );
                                    })
                                    .catch(() => {});
                                }}
                              >
                                <MessageSquare className="h-3.5 w-3.5" />
                              </Button>
                              {v.status !== "cancelled" && (
                                <>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() => loadVoucherIntoForm(v)}
                                  >
                                    <Edit3 className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7 text-destructive"
                                    onClick={() => {
                                      void cancelVoucher(v)
                                        .then(() => toast.success(`Cancelled ${v.voucherNumber}`))
                                        .catch((err) =>
                                          toast.error(
                                            err instanceof Error ? err.message : "Cancel failed",
                                          ),
                                        );
                                    }}
                                    title="Cancel Voucher"
                                  >
                                    <XCircle className="h-3.5 w-3.5" />
                                  </Button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Party-wise Summary */}
      {subView === "summary" && (
        <div className="rounded-lg border bg-card overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="border-b bg-muted/40 text-muted-foreground">
              <tr>
                <th className="p-2.5 text-left font-medium">Party Name</th>
                <th className="p-2.5 text-right font-medium">Vouchers</th>
                <th className="p-2.5 text-right font-medium">
                  {mode === "challan" ? "Total mtr" : "Total Value"}
                </th>
                <th className="p-2.5 text-right font-medium">
                  {mode === "challan" ? "Total Taka" : "Pending Balance"}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {partySummary.map((row) => (
                <tr key={row.party}>
                  <td className="p-2.5 font-medium">{row.party}</td>
                  <td className="p-2.5 text-right font-mono">{row.count}</td>
                  <td className="p-2.5 text-right font-mono">
                    {mode === "challan" ? `${formatNumber(row.total)} mtr` : formatINR(row.total)}
                  </td>
                  <td className="p-2.5 text-right font-mono font-semibold">
                    {mode === "challan" ? row.balance : formatINR(row.balance)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Print / PDF Preview Modal */}
      <Dialog open={!!printVoucher} onOpenChange={(o) => !o && setPrintVoucher(null)}>
        <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto">
          <DialogHeader className="no-print">
            <DialogTitle>Print Preview — {printVoucher?.voucherNumber}</DialogTitle>
          </DialogHeader>
          {printVoucher &&
            printVoucher.voucherType === "challan" &&
            (() => {
              const entries = extractChallanEntries(printVoucher).map((e) => {
                if ((e.takaNumber || "").trim() || !e.takaId) return e;
                const linked = takas.find((t) => t.id === e.takaId);
                return linked ? { ...e, takaNumber: linked.takaNumber } : e;
              });
              const hasAnyTakaNo = entries.some((e) => Boolean((e.takaNumber || "").trim()));
              const allHaveTakaNo =
                entries.length > 0 && entries.every((e) => Boolean((e.takaNumber || "").trim()));
              const idColHeader = allHaveTakaNo ? "Taka No" : hasAnyTakaNo ? "Tk/Srl" : "Srl";
              const { colCount, rowsPerCol, cols } = buildChallanColumns(entries);
              const totalTaka = Number(printVoucher.details["totalTaka"] ?? entries.length);
              const totalMtrs = Number(
                printVoucher.details["totalMeters"] ??
                  round2(entries.reduce((s, e) => s + e.meter, 0)),
              );
              const quality = String(printVoucher.details["quality"] || "");
              const agent = String(
                printVoucher.details["agent"] || printVoucher.details["salesperson"] || "",
              );
              const lotNo = String(printVoucher.details["lotNo"] || "");
              const partyAddr = String(printVoucher.details["partyAddress"] || "");
              const note = String(
                printVoucher.details["challanNote"] ?? appPrefs.defaultChallanNote ?? "",
              );
              const accent = appPrefs.challanAccentColor || "#1d4ed8";
              const copiesCount = appPrefs.challanCopiesPerA4 === 1 ? 1 : 2;
              const compactRowsCount = Math.min(rowsPerCol, 12);
              const partyRec = masters.find(
                (m) =>
                  m.masterType === "party" &&
                  (m.id === printVoucher.partyId ||
                    m.name.toLowerCase() === (printVoucher.partyName || "").toLowerCase()),
              );

              const renderHalfCopy = (copyTitle: string, copyIdx: number) => (
                <div
                  key={copyIdx}
                  className="challan-half-copy bg-white text-slate-900 px-3 py-2 rounded-lg text-[10px]"
                  style={{
                    border: `2px solid ${accent}`,
                  }}
                >
                  {/* Top Copy Badge + Company Header */}
                  <div className="flex items-start justify-between gap-3 pb-1">
                    <div className="flex items-center gap-2">
                      {appPrefs.printShowLogo &&
                        (appPrefs.logoDataUrl ? (
                          <img
                            src={appPrefs.logoDataUrl}
                            alt="Company Logo"
                            className="h-11 w-11 shrink-0 rounded object-contain border border-slate-300 bg-white p-0.5"
                          />
                        ) : (
                          <div
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded border-2 font-serif text-lg font-extrabold"
                            style={{ borderColor: accent, color: accent }}
                          >
                            {(workspace?.companyName || "LL").slice(0, 2).toUpperCase()}
                          </div>
                        ))}
                      <div className="text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-400">
                        {copyTitle}
                      </div>
                    </div>

                    <div className="flex-1 text-right leading-tight">
                      <div
                        className="text-lg font-extrabold uppercase tracking-wide"
                        style={{ color: accent }}
                      >
                        {workspace?.companyName || "LoomLedger Textile Mills"}
                      </div>
                      <div className="text-[9.5px] font-bold uppercase text-indigo-950">
                        {workspace?.address || "TEXTILE INDUSTRIAL ESTATE"}
                      </div>
                      {workspace?.phone && (
                        <div className="text-[9.5px] font-bold text-slate-800">
                          Phone / Mobile : {workspace.phone}
                        </div>
                      )}
                      <div className="text-[9.5px] font-extrabold text-red-700 mt-0.5">
                        GST NO : {workspace?.gstin || "UNREGISTERED"}
                      </div>
                    </div>
                  </div>

                  {/* Delivery Challan Title Bar */}
                  <div
                    className="flex items-center justify-center py-0.5 my-1"
                    style={{
                      borderTop: `1.5px solid ${accent}`,
                      borderBottom: `1.5px solid ${accent}`,
                    }}
                  >
                    <span
                      className="px-5 py-0.5 text-[11px] font-extrabold tracking-widest uppercase rounded-sm"
                      style={{
                        border: `1.5px solid ${accent}`,
                        color: accent,
                        backgroundColor: "#eff6ff",
                      }}
                    >
                      DELIVERY CHALLAN
                    </span>
                  </div>

                  {/* Party & Challan Metadata Box (All Bold & Colourful) */}
                  <div
                    className="grid grid-cols-12 text-[10px]"
                    style={{ borderBottom: `1.5px solid ${accent}` }}
                  >
                    <div
                      className="col-span-7 px-2 py-1 space-y-0.5"
                      style={{ borderRight: `1.5px solid ${accent}` }}
                    >
                      <div className="font-extrabold">
                        <span className="text-slate-700">Party : </span>
                        <span className="uppercase text-[11px]" style={{ color: accent }}>
                          {printVoucher.partyName || ""}
                        </span>
                      </div>
                      {partyAddr && (
                        <div className="text-[9.5px] font-bold uppercase text-indigo-900 pl-8 leading-snug">
                          {partyAddr}
                        </div>
                      )}
                      <div className="text-[9.5px] font-extrabold text-red-700">
                        GST NO :{" "}
                        <span className="font-mono font-bold">
                          {String(printVoucher.details["partyGstin"] || "—")}
                        </span>
                      </div>
                    </div>

                    <div className="col-span-5 px-2 py-1 space-y-0.5">
                      <div className="flex justify-between">
                        <span className="font-bold text-slate-700">Challan No.:</span>
                        <span className="font-extrabold text-red-700 font-mono text-[11px]">
                          {printVoucher.voucherNumber}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-bold text-slate-700">Date :</span>
                        <span className="font-extrabold text-indigo-950 font-mono">
                          {formatDisplayDate(printVoucher.voucherDate)}
                        </span>
                      </div>
                      {appPrefs.printShowAgentLot && (
                        <div className="text-[9.5px] font-extrabold text-emerald-700">
                          Agent :- <span className="uppercase">{agent || "—"}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Quality Line (Bold & Colourful) */}
                  <div
                    className="px-2 py-1 font-extrabold text-[10.5px] flex items-center justify-between"
                    style={{ borderBottom: `1.5px solid ${accent}`, backgroundColor: "#f8fafc" }}
                  >
                    <div>
                      <span className="text-slate-700">Quality : </span>
                      <span className="uppercase ml-2" style={{ color: accent }}>
                        {quality}
                      </span>
                    </div>
                    {isHsn5407(
                      itemsMaster.find((m) => m.id === printVoucher.details["itemId"])?.details?.[
                        "hsn"
                      ],
                    ) && <span className="text-[9px] font-bold text-purple-700">HSN : 5407</span>}
                  </div>

                  {/* 6-Column Srl | Meters Table — HEADERS BOLD/COLOURFUL, METERS REGULAR NORMAL FONT */}
                  <table className="w-full border-collapse text-[9.5px]">
                    <thead>
                      <tr
                        style={{
                          borderBottom: `1.5px solid ${accent}`,
                          backgroundColor: "#eff6ff",
                        }}
                      >
                        {Array.from({ length: colCount }).map((_, cIdx) => (
                          <React.Fragment key={cIdx}>
                            <th
                              className={`py-0.5 px-1 text-center font-extrabold border-r border-slate-300 ${hasAnyTakaNo ? "whitespace-nowrap min-w-[36px]" : "w-7"}`}
                              style={{ color: accent }}
                            >
                              {idColHeader}
                            </th>
                            <th
                              className="py-0.5 px-1 text-right font-extrabold last:border-r-0"
                              style={{
                                color: accent,
                                borderRight: cIdx < colCount - 1 ? `1.5px solid ${accent}` : "none",
                              }}
                            >
                              mtr
                            </th>
                          </React.Fragment>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {Array.from({ length: Math.max(rowsPerCol, compactRowsCount) }).map(
                        (_, rIdx) => (
                          <tr key={rIdx} className="leading-[1.25] border-b border-slate-100">
                            {cols.map((col, cIdx) => {
                              const entry = col.rows[rIdx]?.entry ?? null;
                              const idLabel = entry
                                ? (entry.takaNumber || "").trim() || String(entry.srl)
                                : "";
                              return (
                                <React.Fragment key={cIdx}>
                                  <td className="py-[1.5px] px-1 text-center font-mono font-normal text-slate-900 border-r border-slate-200 whitespace-nowrap">
                                    {idLabel}
                                  </td>
                                  <td
                                    className="py-[1.5px] px-1 text-right font-mono font-normal text-slate-900 tabular-nums"
                                    style={{
                                      borderRight:
                                        cIdx < colCount - 1 ? `1.5px solid ${accent}` : "none",
                                    }}
                                  >
                                    {entry ? formatNumber(entry.meter) : ""}
                                  </td>
                                </React.Fragment>
                              );
                            })}
                          </tr>
                        ),
                      )}
                    </tbody>
                    <tfoot>
                      <tr
                        className="font-bold font-mono"
                        style={{
                          borderTop: `1.5px solid ${accent}`,
                          borderBottom: `1.5px solid ${accent}`,
                          backgroundColor: "#f8fafc",
                        }}
                      >
                        {cols.map((col, cIdx) => (
                          <React.Fragment key={cIdx}>
                            <td className="py-0.5 px-1 border-r border-slate-200" />
                            <td
                              className="py-0.5 px-1 text-right tabular-nums text-slate-900 font-bold"
                              style={{
                                borderRight: cIdx < colCount - 1 ? `1.5px solid ${accent}` : "none",
                              }}
                            >
                              {formatNumber(col.sum)}
                            </td>
                          </React.Fragment>
                        ))}
                      </tr>
                    </tfoot>
                  </table>

                  {/* Total Taka & Total Mtrs Bar (Bold & Colourful Labels, Clean Total) */}
                  <div
                    className="flex items-center justify-between px-2 py-1 font-extrabold text-[10.5px]"
                    style={{ borderBottom: `1.5px solid ${accent}` }}
                  >
                    <div className="flex items-center gap-8">
                      <div>
                        <span style={{ color: accent }}>Total Taka :</span>
                        <span className="font-mono font-extrabold text-red-700 ml-2">
                          {totalTaka}
                        </span>
                      </div>
                      <div>
                        <span style={{ color: accent }}>Total mtr :</span>
                        <span className="font-mono font-bold text-indigo-950 ml-2">
                          {formatNumber(totalMtrs)}
                        </span>
                      </div>
                    </div>
                    {appPrefs.printShowAgentLot && lotNo && (
                      <div className="text-[11px] font-extrabold text-red-600 tracking-wide">
                        LOT NO={lotNo}
                      </div>
                    )}
                  </div>

                  {/* Signature & Footer */}
                  <div className="flex items-end justify-between pt-2 pb-0.5 px-2">
                    <div>
                      <div className="font-extrabold text-red-700 text-[9.5px]">
                        For, {workspace?.companyName || "LoomLedger"}
                      </div>
                      <div className="h-5" />
                    </div>
                    <div className="text-[10px] font-extrabold text-indigo-950">
                      Receiver Sign ____________________
                    </div>
                  </div>

                  {note && (
                    <div
                      className="pt-0.5 text-center text-[8.5px] font-extrabold text-red-700 uppercase"
                      style={{ borderTop: `1px solid ${accent}` }}
                    >
                      {note}
                    </div>
                  )}
                </div>
              );

              return (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 no-print">
                    <div className="text-[11px] text-muted-foreground">
                      A4 Portrait ·{" "}
                      {copiesCount === 2 ? "2 Copies (Top & Bottom Half Page)" : "1 Copy"}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1 rounded-md border bg-muted/30 px-2 h-8">
                        <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                          Party WA:
                        </span>
                        <input
                          type="tel"
                          value={waTargetPhone}
                          onChange={(e) => setWaTargetPhone(e.target.value)}
                          placeholder="Auto party phone..."
                          className="w-28 bg-transparent text-xs font-mono outline-none"
                        />
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={sendingWaPdf}
                        className="h-8 text-xs gap-1.5 border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                        onClick={() => {
                          setSendingWaPdf(true);
                          const pdf = buildChallanPdfFile(
                            {
                              ...printVoucher,
                              details: { ...printVoucher.details, challanEntries: entries },
                            },
                            workspace,
                            appPrefs,
                            partyRec,
                          );
                          const digits = formatWhatsAppPhone(waTargetPhone);
                          void sendPdfViaWhatsApp({ pdfFile: pdf, waDigits: digits })
                            .then((res) => {
                              toast.success(
                                res.method === "native_share"
                                  ? `Sharing PDF ${pdf.name}`
                                  : `PDF downloaded! Opening WhatsApp ${digits ? `+${digits}` : ""} — attach ${pdf.name}`,
                              );
                            })
                            .catch(() => {})
                            .finally(() => setSendingWaPdf(false));
                        }}
                      >
                        <MessageSquare className="h-3.5 w-3.5 text-emerald-600" />
                        Send PDF on WhatsApp
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs gap-1"
                        onClick={() => {
                          const pdf = buildChallanPdfFile(
                            {
                              ...printVoucher,
                              details: { ...printVoucher.details, challanEntries: entries },
                            },
                            workspace,
                            appPrefs,
                            partyRec,
                          );
                          downloadPdfFile(pdf);
                          toast.success(`Downloaded ${pdf.name}`);
                        }}
                      >
                        <FileDown className="h-3.5 w-3.5" /> Download PDF
                      </Button>
                      <Button
                        size="sm"
                        className="h-8 text-xs gap-1"
                        onClick={() => triggerPrint()}
                      >
                        <Printer className="h-3.5 w-3.5" /> Print A4 ({copiesCount} Copy)
                      </Button>
                    </div>
                  </div>

                  {/* A4 Portrait Sheet: Top Half Copy 1 + Dashed Cut Line + Bottom Half Copy 2 */}
                  <div className="challan-a4-sheet space-y-2">
                    {renderHalfCopy("ORIGINAL / PARTY COPY", 1)}
                    {copiesCount === 2 && (
                      <>
                        <div className="flex items-center gap-2 py-0.5 text-[9px] text-slate-400">
                          <div className="flex-1 border-t border-dashed border-slate-400" />
                          <span className="uppercase tracking-widest font-semibold">
                            ✂ Cut Along Line
                          </span>
                          <div className="flex-1 border-t border-dashed border-slate-400" />
                        </div>
                        {renderHalfCopy("DUPLICATE / OFFICE COPY", 2)}
                      </>
                    )}
                  </div>
                </div>
              );
            })()}

          {printVoucher && printVoucher.voucherType !== "challan" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 no-print">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={printLayout}
                    onChange={(e) => setPrintLayout(e.target.value as typeof printLayout)}
                    className="h-8 rounded border bg-background px-2 text-xs"
                  >
                    <option value="A4">A4 Full Tax Invoice</option>
                    <option value="HalfA4">Half A4 Compact</option>
                    <option value="Thermal">Thermal 80mm Roll</option>
                  </select>
                  <select
                    value={printCopy}
                    onChange={(e) => setPrintCopy(e.target.value as typeof printCopy)}
                    className="h-8 rounded border bg-background px-2 text-xs"
                  >
                    <option value="ORIGINAL">ORIGINAL FOR RECIPIENT</option>
                    <option value="DUPLICATE">DUPLICATE COPY</option>
                    <option value="TRIPLICATE">TRIPLICATE FOR SUPPLIER</option>
                  </select>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 rounded-md border bg-muted/30 px-2 h-8">
                    <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                      Party WA:
                    </span>
                    <input
                      type="tel"
                      value={waTargetPhone}
                      onChange={(e) => setWaTargetPhone(e.target.value)}
                      placeholder="Auto party phone..."
                      className="w-28 bg-transparent text-xs font-mono outline-none"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={sendingWaPdf}
                    className="h-8 text-xs gap-1.5 border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                    onClick={() => {
                      setSendingWaPdf(true);
                      const partyRec = parties.find((p) => p.id === printVoucher.partyId);
                      const pdf = buildVoucherPdfFile(
                        printVoucher,
                        workspace,
                        appPrefs,
                        partyRec,
                        qrUrl,
                      );
                      const digits = formatWhatsAppPhone(waTargetPhone);
                      void sendPdfViaWhatsApp({ pdfFile: pdf, waDigits: digits })
                        .then((res) => {
                          toast.success(
                            res.method === "native_share"
                              ? `Sharing PDF ${pdf.name}`
                              : `PDF downloaded! Opening WhatsApp ${digits ? `+${digits}` : ""} — attach ${pdf.name}`,
                          );
                        })
                        .catch(() => {})
                        .finally(() => setSendingWaPdf(false));
                    }}
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-emerald-600" /> Send PDF on WhatsApp
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs gap-1"
                    onClick={() => {
                      const partyRec = parties.find((p) => p.id === printVoucher.partyId);
                      const pdf = buildVoucherPdfFile(
                        printVoucher,
                        workspace,
                        appPrefs,
                        partyRec,
                        qrUrl,
                      );
                      downloadPdfFile(pdf);
                      toast.success(`Downloaded ${pdf.name}`);
                    }}
                  >
                    <FileDown className="h-3.5 w-3.5" /> Download PDF
                  </Button>
                  <Button size="sm" className="h-8 text-xs gap-1" onClick={() => triggerPrint()}>
                    <Printer className="h-3.5 w-3.5" /> Print
                  </Button>
                </div>
              </div>

              {/* Printable Invoice Sheet */}
              <div
                className={`border bg-white text-slate-900 p-5 mx-auto ${
                  printLayout === "Thermal"
                    ? "max-w-[320px] text-[10px]"
                    : printLayout === "HalfA4"
                      ? "max-w-2xl text-[11px]"
                      : "w-full text-xs"
                }`}
              >
                <div className="flex items-start justify-between border-b pb-3 gap-4">
                  <div className="flex items-start gap-3">
                    {appPrefs.printShowLogo && appPrefs.logoDataUrl && (
                      <img
                        src={appPrefs.logoDataUrl}
                        alt="Company Logo"
                        className="h-12 w-12 rounded object-contain border border-slate-200 p-0.5"
                      />
                    )}
                    <div>
                      <div className="text-base font-bold uppercase tracking-tight">
                        {workspace?.companyName || "LoomLedger Textile Mills"}
                      </div>
                      <div className="text-slate-600">
                        {workspace?.address || "Textile Industrial Estate"}
                      </div>
                      <div className="font-mono text-[11px]">
                        GSTIN: {workspace?.gstin || "UNREGISTERED"} · State:{" "}
                        {workspace?.state || "Gujarat"} ({workspace?.stateCode || "24"})
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold uppercase text-sm">
                      {printVoucher.voucherType.replace("_", " ")}
                    </div>
                    <div className="text-[10px] text-slate-500">{printCopy}</div>
                    <div className="font-mono font-semibold mt-1">{printVoucher.voucherNumber}</div>
                    <div className="font-mono">Date: {printVoucher.voucherDate}</div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 py-3 border-b">
                  <div>
                    <div className="text-[10px] uppercase text-slate-500">Party / Billed To</div>
                    <div className="font-semibold">{printVoucher.partyName || "Cash Customer"}</div>
                    <div className="font-mono text-[11px]">
                      GSTIN: {String(printVoucher.details["partyGstin"] || "—")}
                    </div>
                  </div>
                  <div className="text-right space-y-1">
                    <div className="flex items-center justify-end gap-2">
                      {printVoucher.details["salesperson"] ? (
                        <div>Agent: {String(printVoucher.details["salesperson"])}</div>
                      ) : null}
                      {Boolean(printVoucher.details["scannedChallan"]) && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 text-[10px] px-2 gap-1 no-print"
                          onClick={() => {
                            setPreviewChallanData(
                              printVoucher.details[
                                "scannedChallan"
                              ] as ScannedPurchaseChallanResult,
                            );
                            setViewChallanModal(true);
                          }}
                        >
                          <FileText className="h-3 w-3" />
                          Challan
                        </Button>
                      )}
                    </div>
                    {printVoucher.details["dueDate"] ? (
                      <div>Due Date: {String(printVoucher.details["dueDate"])}</div>
                    ) : null}
                  </div>
                </div>

                <table className="w-full my-3 border-collapse">
                  <thead>
                    <tr className="border-y bg-slate-100 text-left">
                      <th className="p-1.5">#</th>
                      <th className="p-1.5">Description</th>
                      <th className="p-1.5">HSN</th>
                      <th className="p-1.5 text-right">Qty / mtr</th>
                      <th className="p-1.5 text-right">Rate</th>
                      <th className="p-1.5 text-right">Tax</th>
                      <th className="p-1.5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {((printVoucher.details["items"] as VoucherLineItem[] | undefined) ?? []).map(
                      (it) => (
                        <tr key={it.srNo}>
                          <td className="p-1.5 font-mono">{it.srNo}</td>
                          <td className="p-1.5">
                            <div className="font-medium">{it.itemName}</div>
                            <div className="text-[10px] text-slate-500">
                              {[
                                it.quality,
                                it.design,
                                it.colour,
                                it.takaNumber ? `Taka ${it.takaNumber}` : "",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </div>
                          </td>
                          <td className="p-1.5 font-mono">{it.hsn}</td>
                          <td className="p-1.5 text-right font-mono">
                            {it.meter > 0
                              ? `${it.meter} mtr`
                              : `${it.qty} ${formatUnitLabel(it.unit)}`}
                          </td>
                          <td className="p-1.5 text-right font-mono">{formatNumber(it.rate)}</td>
                          <td className="p-1.5 text-right font-mono">{it.gstRate}%</td>
                          <td className="p-1.5 text-right font-mono font-medium">
                            {formatNumber(it.netAmount)}
                          </td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>

                <div className="flex items-end justify-between border-t pt-3 gap-4">
                  <div className="space-y-1 max-w-md">
                    {appPrefs.printShowBank && workspace?.bankName && (
                      <div className="text-[11px]">
                        <span className="font-semibold">Bank:</span> {workspace.bankName} · A/C{" "}
                        {workspace.bankAccountNo} · IFSC {workspace.bankIfsc}
                      </div>
                    )}
                    <div className="text-[10px] text-slate-600">
                      {workspace?.invoiceTerms || String(printVoucher.details["terms"] || "")}
                    </div>
                  </div>
                  <div className="flex items-end gap-4">
                    {appPrefs.printShowQr && qrUrl && (
                      <img src={qrUrl} alt="Invoice QR" className="h-20 w-20 border p-0.5" />
                    )}
                    <div className="text-right space-y-0.5 min-w-[180px]">
                      <div>
                        Taxable:{" "}
                        <span className="font-mono">
                          {formatINR(
                            Number(printVoucher.details["taxableValue"] ?? printVoucher.grandTotal),
                          )}
                        </span>
                      </div>
                      <div>
                        CGST:{" "}
                        <span className="font-mono">
                          {formatINR(Number(printVoucher.details["cgstTotal"] ?? 0))}
                        </span>
                      </div>
                      <div>
                        SGST:{" "}
                        <span className="font-mono">
                          {formatINR(Number(printVoucher.details["sgstTotal"] ?? 0))}
                        </span>
                      </div>
                      <div>
                        IGST:{" "}
                        <span className="font-mono">
                          {formatINR(Number(printVoucher.details["igstTotal"] ?? 0))}
                        </span>
                      </div>
                      <div className="text-sm font-bold border-t pt-1">
                        Grand Total:{" "}
                        <span className="font-mono">{formatINR(printVoucher.grandTotal)}</span>
                      </div>
                      <div className="pt-4 text-[10px] text-slate-500">Authorised Signatory</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Scan Beam / Yarn Carton Challan Modal (with GSTIN Party Dedup & Auto Beam Sync) */}
      <Dialog open={scanPurchaseModal} onOpenChange={setScanPurchaseModal}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm">
              <ScanLine className="h-4 w-4 text-primary" />
              Scan Beam / Yarn Carton Challan
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 text-xs">
            <div className="rounded-md border border-dashed p-4 flex flex-wrap items-center justify-between gap-3 bg-muted/20">
              <div>
                <div className="font-medium">
                  Upload or capture a Beam Challan or Yarn Carton Challan (Image or PDF)
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Extracts Party Name, Address, GST No, Contact No, Net Wt, Beam No &amp; Beam mtr.
                  Duplicate parties are checked strictly by GSTIN.
                </p>
              </div>
              <label className="inline-flex items-center gap-1.5 rounded-md bg-primary text-primary-foreground px-3 h-8 text-xs font-medium cursor-pointer hover:opacity-90">
                {scanningPurchase ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Camera className="h-3.5 w-3.5" />
                )}
                {scanningPurchase ? "Scanning..." : "Scan Photo / PDF"}
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  capture="environment"
                  disabled={scanningPurchase}
                  className="hidden"
                  onChange={(e) => void handleScanPurchaseFile(e)}
                />
              </label>
            </div>

            {purchaseScanDraft && (
              <div className="space-y-3">
                {(() => {
                  const matchedByGstin = findPartyByGSTIN(masters, purchaseScanDraft.gstNo);
                  return (
                    <div
                      className={`rounded-md border px-3 py-2 text-[11px] font-medium ${
                        matchedByGstin
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                      }`}
                    >
                      {matchedByGstin
                        ? `GSTIN Matched Existing Party: ${matchedByGstin.name} (${matchedByGstin.code}) — Data will link directly.`
                        : "GSTIN not found in Party Master — Supplier will be auto-created on Apply (no duplicate)."}
                    </div>
                  );
                })()}

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <Label className="text-[11px]">Doc Type</Label>
                    <select
                      value={purchaseScanDraft.docCategory}
                      onChange={(e) =>
                        setPurchaseScanDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                docCategory: e.target.value as "beam" | "yarn_carton",
                              }
                            : prev,
                        )
                      }
                      className="h-8 w-full rounded border bg-background px-2 text-xs"
                    >
                      <option value="beam">Beam Challan</option>
                      <option value="yarn_carton">Yarn Carton Challan</option>
                    </select>
                  </div>
                  <div>
                    <Label className="text-[11px]">Challan / Inv No</Label>
                    <Input
                      value={purchaseScanDraft.challanNo}
                      onChange={(e) =>
                        setPurchaseScanDraft((p) => (p ? { ...p, challanNo: e.target.value } : p))
                      }
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px]">Date</Label>
                    <Input
                      type="date"
                      value={purchaseScanDraft.challanDate}
                      onChange={(e) =>
                        setPurchaseScanDraft((p) => (p ? { ...p, challanDate: e.target.value } : p))
                      }
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div className="col-span-2">
                    <Label className="text-[11px]">Party Name</Label>
                    <Input
                      value={purchaseScanDraft.partyName}
                      onChange={(e) =>
                        setPurchaseScanDraft((p) => (p ? { ...p, partyName: e.target.value } : p))
                      }
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px]">GST No (Duplicate Check Key)</Label>
                    <Input
                      value={purchaseScanDraft.gstNo}
                      onChange={(e) =>
                        setPurchaseScanDraft((p) =>
                          p ? { ...p, gstNo: e.target.value.toUpperCase() } : p,
                        )
                      }
                      maxLength={15}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px]">Contact No</Label>
                    <Input
                      value={purchaseScanDraft.contactNo}
                      onChange={(e) =>
                        setPurchaseScanDraft((p) => (p ? { ...p, contactNo: e.target.value } : p))
                      }
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="col-span-2">
                    <Label className="text-[11px]">Party Address</Label>
                    <Input
                      value={purchaseScanDraft.partyAddress}
                      onChange={(e) =>
                        setPurchaseScanDraft((p) =>
                          p ? { ...p, partyAddress: e.target.value } : p,
                        )
                      }
                      className="h-8 text-xs"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/30 p-2 rounded border">
                  <div className="flex items-center gap-2">
                    <Label className="text-xs font-semibold">Uniform Rate (All Items):</Label>
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="Enter single rate"
                      className="h-7 text-xs w-28 font-mono bg-background"
                      onChange={(e) => {
                        const r = Number(e.target.value);
                        if (Number.isFinite(r)) {
                          setPurchaseScanDraft((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  items: prev.items.map((row) => ({ ...row, rate: r })),
                                }
                              : prev,
                          );
                        }
                      }}
                    />
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Category: <strong className="uppercase">{purchaseScanDraft.docCategory}</strong>
                  </div>
                </div>

                {/* Scan Totals Summary Bar */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-md bg-muted/50 p-2.5 font-mono text-xs border">
                  <div>
                    <span className="text-[10px] text-muted-foreground block">Total Count</span>
                    <strong className="text-foreground">
                      {purchaseScanDraft.items.length}{" "}
                      {purchaseScanDraft.docCategory === "yarn_carton" ? "Cartons" : "Beams"}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground block">
                      Total Weight (Wet)
                    </span>
                    <strong className="text-foreground">
                      {round2(purchaseScanDraft.items.reduce((s, i) => s + (i.netWeight || 0), 0))}{" "}
                      kg
                    </strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground block">
                      Total{" "}
                      {purchaseScanDraft.docCategory === "yarn_carton" ? "Pcs (Cheese)" : "mtr"}
                    </span>
                    <strong className="text-foreground">
                      {round2(
                        purchaseScanDraft.items.reduce(
                          (s, i) =>
                            s +
                            (purchaseScanDraft.docCategory === "yarn_carton"
                              ? i.cheese || 0
                              : i.beamMeter || 0),
                          0,
                        ),
                      )}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground block">Taxable Amount</span>
                    <strong className="text-foreground text-primary">
                      {formatINR(
                        round2(
                          purchaseScanDraft.items.reduce(
                            (s, i) => s + (i.netWeight || i.beamMeter || 0) * (i.rate || 0),
                            0,
                          ),
                        ),
                      )}
                    </strong>
                  </div>
                </div>

                <div className="rounded border overflow-x-auto">
                  <table className="w-full text-[11px]">
                    <thead className="bg-muted/40 border-b text-muted-foreground">
                      <tr>
                        <th className="p-2 text-left">Item / Quality</th>
                        <th className="p-2 text-left">
                          {purchaseScanDraft.docCategory === "yarn_carton"
                            ? "Carton No"
                            : "Beam No"}
                        </th>
                        <th className="p-2 text-right">
                          {purchaseScanDraft.docCategory === "yarn_carton"
                            ? "Cheese (Pcs)"
                            : "Beam mtr"}
                        </th>
                        <th className="p-2 text-right">Net Wt (kg)</th>
                        <th className="p-2 text-right">Rate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {purchaseScanDraft.items.map((it, idx) => (
                        <tr key={idx}>
                          <td className="p-1.5">
                            <Input
                              value={it.itemName}
                              onChange={(e) =>
                                setPurchaseScanDraft((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        items: prev.items.map((row, i) =>
                                          i === idx ? { ...row, itemName: e.target.value } : row,
                                        ),
                                      }
                                    : prev,
                                )
                              }
                              className="h-7 text-[11px]"
                            />
                          </td>
                          <td className="p-1.5">
                            <Input
                              value={
                                purchaseScanDraft.docCategory === "yarn_carton"
                                  ? it.cartonNo || ""
                                  : it.beamNo || ""
                              }
                              onChange={(e) =>
                                setPurchaseScanDraft((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        items: prev.items.map((row, i) =>
                                          i === idx
                                            ? prev.docCategory === "yarn_carton"
                                              ? { ...row, cartonNo: e.target.value }
                                              : { ...row, beamNo: e.target.value }
                                            : row,
                                        ),
                                      }
                                    : prev,
                                )
                              }
                              className="h-7 text-[11px] font-mono w-28"
                            />
                          </td>
                          <td className="p-1.5">
                            <Input
                              type="number"
                              step="0.01"
                              value={
                                purchaseScanDraft.docCategory === "yarn_carton"
                                  ? it.cheese
                                  : it.beamMeter
                              }
                              onChange={(e) =>
                                setPurchaseScanDraft((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        items: prev.items.map((row, i) =>
                                          i === idx
                                            ? prev.docCategory === "yarn_carton"
                                              ? { ...row, cheese: Number(e.target.value) }
                                              : { ...row, beamMeter: Number(e.target.value) }
                                            : row,
                                        ),
                                      }
                                    : prev,
                                )
                              }
                              className="h-7 text-[11px] font-mono text-right w-24"
                            />
                          </td>
                          <td className="p-1.5">
                            <Input
                              type="number"
                              step="0.01"
                              value={it.netWeight}
                              onChange={(e) =>
                                setPurchaseScanDraft((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        items: prev.items.map((row, i) =>
                                          i === idx
                                            ? { ...row, netWeight: Number(e.target.value) }
                                            : row,
                                        ),
                                      }
                                    : prev,
                                )
                              }
                              className="h-7 text-[11px] font-mono text-right w-24"
                            />
                          </td>
                          <td className="p-1.5">
                            <Input
                              type="number"
                              step="0.01"
                              value={it.rate}
                              onChange={(e) =>
                                setPurchaseScanDraft((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        items: prev.items.map((row, i) =>
                                          i === idx
                                            ? { ...row, rate: Number(e.target.value) }
                                            : row,
                                        ),
                                      }
                                    : prev,
                                )
                              }
                              className="h-7 text-[11px] font-mono text-right w-20"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end gap-2 border-t pt-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setScanPurchaseModal(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="button" size="sm" onClick={() => void handleApplyPurchaseScan()}>
                    Apply to Purchase Bill
                  </Button>
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Full Scanned Challan Details Modal (Opened via Challan button next to Agent) */}
      <Dialog
        open={viewChallanModal}
        onOpenChange={(open) => {
          setViewChallanModal(open);
          if (!open) setPreviewChallanData(null);
        }}
      >
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm">
              <FileText className="h-4 w-4 text-primary" />
              Scanned Challan Full Details
            </DialogTitle>
          </DialogHeader>
          {(() => {
            const challan = previewChallanData ?? attachedChallan;
            if (!challan) {
              return (
                <div className="py-6 text-center text-xs text-muted-foreground">
                  No challan attached to this purchase.
                </div>
              );
            }
            const isBeam = challan.docCategory === "beam";
            const totalCount = challan.items.length;
            const totalPcs = round2(
              challan.items.reduce((s, it) => s + ((it.cheese || 0) + (it.cones || 0)), 0),
            );
            const totalMeter = round2(challan.items.reduce((s, it) => s + (it.beamMeter || 0), 0));
            const totalWet = round2(challan.items.reduce((s, it) => s + (it.netWeight || 0), 0));
            const totalAmt = round2(
              challan.items.reduce(
                (s, it) =>
                  s +
                  (it.netWeight > 0 ? it.netWeight : it.beamMeter > 0 ? it.beamMeter : 1) *
                    (it.rate || 0),
                0,
              ),
            );
            return (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-md border bg-muted/20 p-3">
                  <div>
                    <span className="text-[10px] text-muted-foreground block">Party Name</span>
                    <strong className="text-foreground">{challan.partyName || "—"}</strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground block">GSTIN</span>
                    <strong className="font-mono text-foreground">{challan.gstNo || "—"}</strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground block">Challan No</span>
                    <strong className="font-mono text-foreground">
                      {challan.challanNo || "—"}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground block">Challan Date</span>
                    <strong className="font-mono text-foreground">
                      {challan.challanDate || "—"}
                    </strong>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-md bg-muted/40 p-2.5 font-mono border">
                  <div>
                    <span className="text-[10px] text-muted-foreground block">
                      {isBeam ? "Beam Count" : "Carton Count"}
                    </span>
                    <strong>{totalCount}</strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground block">
                      {isBeam ? "Total mtr" : "Total Pcs (Cheese)"}
                    </span>
                    <strong>{isBeam ? `${formatNumber(totalMeter)} mtr` : totalPcs}</strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground block">Total Wet (kg)</span>
                    <strong>{formatNumber(totalWet, 3)} kg</strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground block">Taxable Amount</span>
                    <strong className="text-primary">{formatINR(totalAmt)}</strong>
                  </div>
                </div>

                <div className="rounded border overflow-x-auto">
                  <table className="w-full text-[11px]">
                    <thead className="bg-muted/50 border-b text-muted-foreground">
                      <tr>
                        <th className="p-2 text-center w-8">#</th>
                        <th className="p-2 text-left">Item / Quality</th>
                        <th className="p-2 text-left">{isBeam ? "Beam No" : "Carton No"}</th>
                        <th className="p-2 text-right">{isBeam ? "Beam mtr" : "Cheese / Pcs"}</th>
                        <th className="p-2 text-right">Net Wt (kg)</th>
                        <th className="p-2 text-right">Rate</th>
                        <th className="p-2 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {challan.items.map((it, idx) => {
                        const rowBasis =
                          it.netWeight > 0 ? it.netWeight : it.beamMeter > 0 ? it.beamMeter : 1;
                        const rowAmt = round2(rowBasis * (it.rate || 0));
                        return (
                          <tr key={idx} className="hover:bg-muted/20">
                            <td className="p-2 text-center font-mono">{idx + 1}</td>
                            <td className="p-2">
                              <div className="font-medium">{it.itemName || it.quality || "—"}</div>
                              {it.yarnCount && (
                                <div className="text-[10px] text-muted-foreground">
                                  Count: {it.yarnCount}
                                </div>
                              )}
                            </td>
                            <td className="p-2 font-mono">
                              {isBeam ? it.beamNo || "—" : it.cartonNo || "—"}
                            </td>
                            <td className="p-2 text-right font-mono tabular-nums">
                              {isBeam
                                ? `${formatNumber(it.beamMeter || 0)} m`
                                : (it.cheese || 0) + (it.cones || 0)}
                            </td>
                            <td className="p-2 text-right font-mono tabular-nums">
                              {formatNumber(it.netWeight || 0, 3)}
                            </td>
                            <td className="p-2 text-right font-mono tabular-nums">
                              {formatNumber(it.rate || 0)}
                            </td>
                            <td className="p-2 text-right font-mono tabular-nums font-medium">
                              {formatNumber(rowAmt)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end gap-2 border-t pt-3">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setViewChallanModal(false);
                      setPreviewChallanData(null);
                    }}
                  >
                    Close
                  </Button>
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
};
