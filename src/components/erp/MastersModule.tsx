import React, { useMemo, useState } from "react";
import {
  BookOpen,
  Camera,
  Download,
  Edit3,
  FileDown,
  FileUp,
  Loader2,
  MessageSquare,
  Plus,
  Printer,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { useERP } from "@/contexts/ERPContext";
import {
  calculateWeftYarnUsage,
  findPartyByGSTIN,
  formatINR,
  formatNumber,
  getSelectableWeftYarnItems,
  getWeftYarnRecipeForItem,
  normalizeGSTIN,
  resolvePartyWhatsAppNumber,
  formatUnitLabel,
  round2,
  validateGSTIN,
} from "@/lib/erp-math";
import {
  downloadCSV,
  downloadExcel,
  downloadJSON,
  parseCSV,
  triggerPrint,
} from "@/lib/export-utils";
import { buildTableReportPdfFile, downloadPdfFile, sendPdfViaWhatsApp } from "@/lib/pdf-utils";
import { scanDocumentFile } from "@/lib/scan-client";
import { STOCK_CATEGORIES, TEXTILE_UNITS, type MasterRecord, type MasterType } from "@/types/erp";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface MasterDef {
  type: MasterType;
  label: string;
  prefix: string;
  fields: Array<{ key: string; label: string; type?: "text" | "number" }>;
}

const OTHER_MASTERS: MasterDef[] = [
  {
    type: "yarn",
    label: "Yarn Master",
    prefix: "YRN",
    fields: [
      { key: "yarnType", label: "Yarn Type (Cotton/Poly/Viscose)" },
      { key: "count", label: "Count / Denier" },
      { key: "ply", label: "Ply / Twist" },
      { key: "hsn", label: "HSN Code" },
      { key: "gstRate", label: "GST %", type: "number" },
      { key: "rate", label: "Std Rate / kg", type: "number" },
    ],
  },
  {
    type: "beam_template",
    label: "Beam Master",
    prefix: "BMT",
    fields: [
      { key: "quality", label: "Beam Quality" },
      { key: "totalEnds", label: "Total Ends", type: "number" },
      { key: "stdLength", label: "Standard mtr", type: "number" },
      { key: "yarnCount", label: "Warp Yarn Count" },
    ],
  },
  {
    type: "machine",
    label: "Machine Master",
    prefix: "MCH",
    fields: [
      { key: "machineType", label: "Machine Type" },
      { key: "department", label: "Department / Shed" },
      { key: "capacity", label: "Capacity / Speed" },
      { key: "make", label: "Make / Model" },
    ],
  },
  {
    type: "loom",
    label: "Loom Master",
    prefix: "LM",
    fields: [
      { key: "loomType", label: "Loom Type (Rapier/Airjet/Waterjet)" },
      { key: "rpm", label: "RPM", type: "number" },
      { key: "width", label: "Reed Space / Width" },
      { key: "shed", label: "Shed / Floor" },
    ],
  },
  {
    type: "rack",
    label: "Rack / Location",
    prefix: "RCK",
    fields: [
      { key: "aisle", label: "Aisle / Row" },
      { key: "capacity", label: "Max Takas / Units", type: "number" },
    ],
  },
  {
    type: "worker",
    label: "Worker / Operator",
    prefix: "WRK",
    fields: [
      { key: "mobile", label: "Mobile Number" },
      { key: "department", label: "Department" },
      { key: "shift", label: "Shift (Day/Night)" },
      { key: "wageRate", label: "Daily / Piece Rate", type: "number" },
    ],
  },
  {
    type: "job_worker",
    label: "Job Worker Master",
    prefix: "JWR",
    fields: [
      { key: "processType", label: "Process (Dyeing/Printing/Warping)" },
      { key: "gstin", label: "GSTIN" },
      { key: "mobile", label: "Mobile" },
      { key: "city", label: "City" },
      { key: "ratePerMeter", label: "Default Job Rate", type: "number" },
    ],
  },
  {
    type: "broker",
    label: "Agent / Broker Master",
    prefix: "BRK",
    fields: [
      { key: "mobile", label: "Mobile" },
      { key: "commissionPct", label: "Commission %", type: "number" },
      { key: "city", label: "City" },
    ],
  },
  {
    type: "expense_head",
    label: "Expense Head Master",
    prefix: "EXP",
    fields: [
      { key: "group", label: "Account Group (Direct/Indirect)" },
      { key: "gstApplicable", label: "GST Applicable (Yes/No)" },
      { key: "tdsSection", label: "Default TDS Section" },
    ],
  },
  {
    type: "income_head",
    label: "Income Head Master",
    prefix: "INC",
    fields: [
      { key: "group", label: "Account Group" },
      { key: "sac", label: "HSN / SAC Code" },
    ],
  },
  {
    type: "bank",
    label: "Bank Account Master",
    prefix: "BNK",
    fields: [
      { key: "accountNo", label: "Account Number" },
      { key: "ifsc", label: "IFSC Code" },
      { key: "branch", label: "Branch Name" },
      { key: "openingBalance", label: "Opening Balance", type: "number" },
    ],
  },
  {
    type: "cash_account",
    label: "Cash Account Master",
    prefix: "CSH",
    fields: [
      { key: "custodian", label: "Cashier / Custodian" },
      { key: "openingBalance", label: "Opening Balance", type: "number" },
    ],
  },
  {
    type: "gst_tax",
    label: "GST & Tax Master",
    prefix: "TAX",
    fields: [
      { key: "rate", label: "Total GST %", type: "number" },
      { key: "cgst", label: "CGST %", type: "number" },
      { key: "sgst", label: "SGST %", type: "number" },
      { key: "igst", label: "IGST %", type: "number" },
    ],
  },
  {
    type: "unit",
    label: "Unit Master",
    prefix: "UNT",
    fields: [
      { key: "symbol", label: "UQC / Symbol (mtr/kg/PCS)" },
      { key: "decimals", label: "Decimal Places", type: "number" },
    ],
  },
  {
    type: "quality",
    label: "Fabric Quality Master",
    prefix: "QLT",
    fields: [
      { key: "reedPick", label: "Reed x Pick" },
      { key: "gsm", label: "Target GSM", type: "number" },
      { key: "stdRate", label: "Std Rate / mtr", type: "number" },
    ],
  },
  {
    type: "design",
    label: "Design Master",
    prefix: "DSN",
    fields: [
      { key: "weave", label: "Weave / Pattern" },
      { key: "repeatSize", label: "Repeat Size" },
    ],
  },
  {
    type: "colour",
    label: "Colour / Shade Master",
    prefix: "CLR",
    fields: [
      { key: "shadeNo", label: "Shade Number" },
      { key: "dyeClass", label: "Dye Class" },
    ],
  },
  {
    type: "process",
    label: "Process Master",
    prefix: "PRC",
    fields: [
      { key: "sequence", label: "Stage Sequence", type: "number" },
      { key: "stdLossPct", label: "Std Shrinkage/Loss %", type: "number" },
    ],
  },
  {
    type: "department",
    label: "Department Master",
    prefix: "DPT",
    fields: [
      { key: "head", label: "Department Head" },
      { key: "costCentre", label: "Cost Centre Code" },
    ],
  },
  {
    type: "company",
    label: "Company / Branch",
    prefix: "CMP",
    fields: [
      { key: "gstin", label: "GSTIN" },
      { key: "stateCode", label: "State Code" },
      { key: "address", label: "Branch Address" },
      { key: "phone", label: "Phone" },
    ],
  },
];

export const MastersModule: React.FC = () => {
  const {
    workspace,
    masters,
    vouchers,
    ledgerEntries,
    itemStockMap,
    appPrefs,
    saveMaster,
    deleteMaster,
  } = useERP();

  const [selectedType, setSelectedType] = useState<MasterType>("party");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [editing, setEditing] = useState<MasterRecord | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [ledgerParty, setLedgerParty] = useState<MasterRecord | null>(null);

  // Form states
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [active, setActive] = useState(true);
  const [details, setDetails] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);
  const [scanningCard, setScanningCard] = useState(false);

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return masters
      .filter((m) => m.id !== "app_config_master" && m.masterType === selectedType)
      .filter((m) => {
        if (statusFilter === "active" && !m.active) return false;
        if (statusFilter === "inactive" && m.active) return false;
        if (!q) return true;
        return (
          m.name.toLowerCase().includes(q) ||
          m.code.toLowerCase().includes(q) ||
          JSON.stringify(m.details).toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.code.localeCompare(b.code));
  }, [masters, search, selectedType, statusFilter]);

  const currentDef = OTHER_MASTERS.find((o) => o.type === selectedType);
  const activeBrokers = useMemo(
    () => masters.filter((m) => m.masterType === "broker" && m.active),
    [masters],
  );
  const selectableWeftYarns = useMemo(() => getSelectableWeftYarnItems(masters), [masters]);

  const openNew = () => {
    const count = masters.filter((m) => m.masterType === selectedType).length + 1;
    const prefix =
      selectedType === "party"
        ? "PTY"
        : selectedType === "item"
          ? "ITM"
          : currentDef?.prefix || "MST";
    setEditing(null);
    setCode(`${prefix}-${String(count).padStart(3, "0")}`);
    setName("");
    setActive(true);
    if (selectedType === "party") {
      setDetails({
        partyType: "Customer",
        state: "Gujarat",
        stateCode: "24",
        openingBalance: 0,
        openingBalanceType: "Debit",
        creditLimit: 0,
        creditDays: 30,
      });
    } else if (selectedType === "item") {
      setDetails({
        category: "Grey Fabric Stock",
        unit: "mtr",
        gstRate: 5,
        purchaseRate: 0,
        salesRate: 0,
        minStock: 0,
        maxStock: 0,
        openingStock: 0,
        openingStockValue: 0,
      });
    } else {
      setDetails({});
    }
    setModalOpen(true);
  };

  const openEdit = (rec: MasterRecord) => {
    setEditing(rec);
    setCode(rec.code);
    setName(rec.name);
    setActive(rec.active);
    setDetails({ ...(rec.details ?? {}) });
    setModalOpen(true);
  };

  const setDet = (key: string, val: unknown) => {
    setDetails((prev) => ({ ...prev, [key]: val }));
  };

  const handleScanVisitingCard = async (
    e: React.ChangeEvent<HTMLInputElement>,
    openNewIfClosed: boolean,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setScanningCard(true);
    try {
      const res = await scanDocumentFile(file, "visiting_card", appPrefs.geminiModel);
      const normGstin = normalizeGSTIN(res.gstNo);
      const existingByGstin = normGstin
        ? findPartyByGSTIN(
            masters.filter((m) => (editing ? m.id !== editing.id : true)),
            normGstin,
          )
        : undefined;

      if (existingByGstin) {
        toast.info(
          `GSTIN ${normGstin} already matches "${existingByGstin.name}". Opened existing party.`,
        );
        setEditing(existingByGstin);
        setCode(existingByGstin.code);
        setName(existingByGstin.name);
        setActive(existingByGstin.active);
        setDetails({ ...(existingByGstin.details ?? {}) });
        setModalOpen(true);
        return;
      }

      if (openNewIfClosed && !modalOpen) {
        const count = masters.filter((m) => m.masterType === "party").length + 1;
        setEditing(null);
        setCode(`PTY-${String(count).padStart(3, "0")}`);
        setActive(true);
      }

      if (res.partyName) setName(res.partyName);
      setDetails((prev) => ({
        ...prev,
        partyType: res.partyType || prev["partyType"] || "Customer",
        gstin: normGstin || String(prev["gstin"] ?? ""),
        pan: normGstin.length >= 12 ? normGstin.slice(2, 12) : String(prev["pan"] ?? ""),
        stateCode:
          res.stateCode ||
          (normGstin.length >= 2 ? normGstin.slice(0, 2) : String(prev["stateCode"] ?? "24")),
        mobile: res.contactNo || String(prev["mobile"] ?? ""),
        whatsapp: res.whatsapp || res.contactNo || String(prev["whatsapp"] ?? ""),
        email: res.email || String(prev["email"] ?? ""),
        address: res.partyAddress || String(prev["address"] ?? ""),
        city: res.city || String(prev["city"] ?? ""),
        state: res.state || String(prev["state"] ?? "Gujarat"),
        pinCode: res.pinCode || String(prev["pinCode"] ?? ""),
        contactPerson: res.contactPerson || String(prev["contactPerson"] ?? ""),
        openingBalance: Number(prev["openingBalance"] ?? 0),
        openingBalanceType: String(prev["openingBalanceType"] ?? "Debit"),
        creditDays: Number(prev["creditDays"] ?? 30),
      }));
      setModalOpen(true);
      toast.success(
        `Scanned Visiting Card${res.partyName ? ` for ${res.partyName}` : ""}. Review & Save.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to scan visiting card");
    } finally {
      setScanningCard(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !name.trim()) {
      toast.error("Code and Name are required");
      return;
    }
    if (selectedType === "party") {
      const gstin = String(details["gstin"] ?? "");
      if (gstin && !validateGSTIN(gstin)) {
        toast.error("Invalid GSTIN format (expected 15-character GSTIN)");
        return;
      }
    }
    setSaving(true);
    try {
      const computedSubType =
        selectedType === "party"
          ? String(details["partyType"] ?? "Customer")
          : selectedType === "item"
            ? String(details["category"] ?? "Grey Fabric Stock")
            : undefined;
      await saveMaster({
        ...(editing ? { id: editing.id } : {}),
        masterType: selectedType,
        code: code.trim(),
        name: name.trim(),
        active,
        ...(computedSubType ? { subType: computedSubType } : {}),
        details,
      });
      toast.success(`${editing ? "Updated" : "Saved"} ${name.trim()}`);
      setModalOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save master");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (rec: MasterRecord) => {
    try {
      await deleteMaster(rec.id);
      toast.success(`Deleted ${rec.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete");
    }
  };

  const handleCSVImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const { rows } = parseCSV(text);
    let imported = 0;
    for (const row of rows) {
      const rCode = row["Code"] || row["code"] || "";
      const rName = row["Name"] || row["name"] || "";
      if (!rCode || !rName) continue;
      try {
        await saveMaster({
          masterType: selectedType,
          code: rCode,
          name: rName,
          active: true,
          details: row,
        });
        imported++;
      } catch {
        // skip duplicate codes
      }
    }
    toast.success(`Imported ${imported} records into ${selectedType}`);
    e.target.value = "";
  };

  const exportMasterData = (fmt: "csv" | "excel" | "json") => {
    const headers =
      selectedType === "party"
        ? [
            "Code",
            "Name",
            "Type",
            "GSTIN",
            "Mobile",
            "City",
            "State",
            "Opening",
            "Credit Limit",
            "Active",
          ]
        : selectedType === "item"
          ? [
              "Code",
              "Name",
              "Category",
              "Quality",
              "Design",
              "HSN",
              "Unit",
              "GST%",
              "Pur Rate",
              "Sale Rate",
              "Current Stock",
            ]
          : ["Code", "Name", "Details", "Active"];

    const rows = filteredList.map((m) => {
      if (selectedType === "party") {
        return [
          m.code,
          m.name,
          String(m.details["partyType"] ?? ""),
          String(m.details["gstin"] ?? ""),
          String(m.details["mobile"] ?? ""),
          String(m.details["city"] ?? ""),
          String(m.details["state"] ?? ""),
          Number(m.details["openingBalance"] ?? 0),
          Number(m.details["creditLimit"] ?? 0),
          m.active ? "Yes" : "No",
        ];
      }
      if (selectedType === "item") {
        return [
          m.code,
          m.name,
          String(m.details["category"] ?? ""),
          String(m.details["quality"] ?? ""),
          String(m.details["design"] ?? ""),
          String(m.details["hsn"] ?? ""),
          formatUnitLabel(m.details["unit"] ?? "mtr"),
          Number(m.details["gstRate"] ?? 0),
          Number(m.details["purchaseRate"] ?? 0),
          Number(m.details["salesRate"] ?? 0),
          itemStockMap.get(m.id) ?? 0,
        ];
      }
      return [m.code, m.name, JSON.stringify(m.details), m.active ? "Yes" : "No"];
    });

    if (fmt === "csv") downloadCSV(`masters_${selectedType}`, headers, rows);
    else if (fmt === "excel") downloadExcel(`masters_${selectedType}`, selectedType, headers, rows);
    else downloadJSON(`masters_${selectedType}`, filteredList);
  };

  // Party Ledger & Ageing calculation when viewing a Party
  const partyLedgerData = useMemo(() => {
    if (!ledgerParty) return null;
    const openBal = Number(ledgerParty.details["openingBalance"] ?? 0);
    const openDir = String(ledgerParty.details["openingBalanceType"] ?? "Debit");
    const signedOpening = openDir === "Debit" ? openBal : -openBal;

    const entries = ledgerEntries
      .filter((le) => le.partyId === ledgerParty.id)
      .sort((a, b) => a.entryDate.localeCompare(b.entryDate));

    let running = signedOpening;
    const timeline = entries.map((e) => {
      running = round2(running + e.debit - e.credit);
      return { ...e, running };
    });

    const partyVouchers = vouchers.filter(
      (v) => v.partyId === ledgerParty.id && v.status !== "cancelled" && v.status !== "draft",
    );
    const outstandingBills = partyVouchers.filter((v) => v.balanceAmount > 0.01);

    const nowMs = Date.now();
    const ageing = { b0_30: 0, b31_60: 0, b61_90: 0, b90Plus: 0 };
    for (const b of outstandingBills) {
      const days = Math.floor((nowMs - new Date(b.voucherDate).getTime()) / 86400000);
      if (days <= 30) ageing.b0_30 = round2(ageing.b0_30 + b.balanceAmount);
      else if (days <= 60) ageing.b31_60 = round2(ageing.b31_60 + b.balanceAmount);
      else if (days <= 90) ageing.b61_90 = round2(ageing.b61_90 + b.balanceAmount);
      else ageing.b90Plus = round2(ageing.b90Plus + b.balanceAmount);
    }

    return {
      signedOpening,
      closingBalance: running,
      timeline,
      outstandingBills,
      partyVouchers,
      ageing,
    };
  }, [ledgerEntries, ledgerParty, vouchers]);

  return (
    <div className="space-y-5">
      {/* Category Selector */}
      <div className="rounded-lg border bg-card p-1 space-y-1 no-print">
        <div className="grid grid-cols-4 sm:flex sm:flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setSelectedType("party")}
            className={`px-1 py-1 rounded-md text-[11px] font-medium whitespace-nowrap truncate ${
              selectedType === "party"
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:text-foreground"
            }`}
          >
            Party ({masters.filter((m) => m.masterType === "party").length})
          </button>
          <button
            type="button"
            onClick={() => setSelectedType("item")}
            className={`px-1 py-1 rounded-md text-[11px] font-medium whitespace-nowrap truncate ${
              selectedType === "item"
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:text-foreground"
            }`}
          >
            Item ({masters.filter((m) => m.masterType === "item").length})
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1">
          <div className="flex flex-wrap items-center gap-1">
            <div className="relative">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search..."
                className="h-7 w-44 sm:w-64 pl-8 text-xs"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="h-7 rounded-md border bg-background px-1 text-[11px]"
            >
              <option value="all">All</option>
              <option value="active">Active</option>
              <option value="inactive">Off</option>
            </select>
          </div>

          <div className="grid grid-cols-4 sm:flex sm:flex-wrap items-center gap-1 w-full sm:w-auto">
            <label className="inline-flex items-center justify-center gap-0.5 rounded-md border px-1 h-7 text-[11px] font-medium cursor-pointer hover:bg-muted">
              <FileUp className="h-3 w-3 shrink-0" />
              Imp
              <input type="file" accept=".csv" className="hidden" onChange={handleCSVImport} />
            </label>
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-[11px] gap-0.5 px-1"
              onClick={() => exportMasterData("excel")}
            >
              <Download className="h-3 w-3 shrink-0" /> XLS
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-[11px] gap-0.5 px-1"
              onClick={() => exportMasterData("csv")}
            >
              CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1"
              onClick={() => {
                const file = buildTableReportPdfFile({
                  title: `${selectedType.toUpperCase()} MASTER LIST`,
                  companyName: workspace?.companyName,
                  accentHex: appPrefs.primaryColor,
                  headers:
                    selectedType === "party"
                      ? ["Code", "Party Name", "Type", "GSTIN", "Mobile", "City"]
                      : selectedType === "item"
                        ? ["Code", "Item Name", "Category", "Quality", "HSN", "Stock"]
                        : ["Code", "Name", "Status"],
                  rows:
                    selectedType === "party"
                      ? filteredList.map((m) => [
                          m.code,
                          m.name,
                          String(m.details["partyType"] || ""),
                          String(m.details["gstin"] || ""),
                          String(m.details["whatsapp"] || m.details["mobile"] || ""),
                          String(m.details["city"] || ""),
                        ])
                      : selectedType === "item"
                        ? filteredList.map((m) => [
                            m.code,
                            m.name,
                            String(m.details["category"] || ""),
                            String(m.details["quality"] || ""),
                            String(m.details["hsn"] || ""),
                            itemStockMap.get(m.id) ?? 0,
                          ])
                        : filteredList.map((m) => [
                            m.code,
                            m.name,
                            m.active ? "Active" : "Inactive",
                          ]),
                  filename: `masters_${selectedType}`,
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
            {selectedType === "party" && appPrefs.enableAiScan && (
              <label className="inline-flex items-center gap-1.5 rounded-md border border-primary/40 bg-primary/5 text-primary px-2.5 h-8 text-xs font-medium cursor-pointer hover:bg-primary/10">
                {scanningCard ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Camera className="h-3.5 w-3.5" />
                )}
                {scanningCard ? "Scanning Card..." : "Scan Visiting Card"}
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  capture="environment"
                  disabled={scanningCard}
                  className="hidden"
                  onChange={(e) => void handleScanVisitingCard(e, true)}
                />
              </label>
            )}
            <Button size="sm" className="h-8 text-xs gap-1.5" onClick={openNew}>
              <Plus className="h-3.5 w-3.5" /> Add{" "}
              {selectedType === "party"
                ? "Party"
                : selectedType === "item"
                  ? "Item / Fabric"
                  : currentDef?.label.replace(" Master", "")}
            </Button>
          </div>
        </div>
      </div>

      {/* Master List Table */}
      <div className="rounded-lg border bg-card overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="border-b bg-muted/40 text-muted-foreground">
            {selectedType === "party" ? (
              <tr>
                <th className="p-2.5 text-left font-medium">Code</th>
                <th className="p-2.5 text-left font-medium">Party Name</th>
                <th className="p-2.5 text-left font-medium">Type</th>
                <th className="p-2.5 text-left font-medium">GSTIN / PAN</th>
                <th className="p-2.5 text-left font-medium">City / State</th>
                <th className="p-2.5 text-left font-medium">Contact</th>
                <th className="p-2.5 text-right font-medium">Opening Bal</th>
                <th className="p-2.5 text-right font-medium">Credit Limit</th>
                <th className="p-2.5 text-left font-medium">Status</th>
                <th className="p-2.5 text-right font-medium no-print">Actions</th>
              </tr>
            ) : selectedType === "item" ? (
              <tr>
                <th className="p-2.5 text-left font-medium">Code</th>
                <th className="p-2.5 text-left font-medium">Item / Fabric Name</th>
                <th className="p-2.5 text-left font-medium">Category</th>
                <th className="p-2.5 text-left font-medium">Quality / Design / Shade</th>
                <th className="p-2.5 text-left font-medium">HSN / GST</th>
                <th className="p-2.5 text-right font-medium">Pur Rate</th>
                <th className="p-2.5 text-right font-medium">Sale Rate</th>
                <th className="p-2.5 text-right font-medium">Stock</th>
                <th className="p-2.5 text-left font-medium">Status</th>
                <th className="p-2.5 text-right font-medium no-print">Actions</th>
              </tr>
            ) : (
              <tr>
                <th className="p-2.5 text-left font-medium">Code</th>
                <th className="p-2.5 text-left font-medium">Name</th>
                <th className="p-2.5 text-left font-medium">Specifications</th>
                <th className="p-2.5 text-left font-medium">Status</th>
                <th className="p-2.5 text-right font-medium no-print">Actions</th>
              </tr>
            )}
          </thead>
          <tbody className="divide-y">
            {filteredList.length === 0 ? (
              <tr>
                <td colSpan={10} className="p-8 text-center text-muted-foreground">
                  No records found in {selectedType}. Click Add to create one.
                </td>
              </tr>
            ) : (
              filteredList.map((m) => (
                <tr key={m.id} className="hover:bg-muted/20">
                  <td className="p-2.5 font-mono whitespace-nowrap">{m.code}</td>
                  <td className="p-2.5 font-medium">{m.name}</td>
                  {selectedType === "party" && (
                    <>
                      <td className="p-2.5 whitespace-nowrap">
                        {String(m.details["partyType"] ?? "Customer")}
                      </td>
                      <td className="p-2.5 font-mono">
                        <div>{String(m.details["gstin"] || "—")}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {String(m.details["pan"] || "")}
                        </div>
                      </td>
                      <td className="p-2.5">
                        {String(m.details["city"] || "—")} · {String(m.details["state"] || "")}
                      </td>
                      <td className="p-2.5">
                        <div>{String(m.details["mobile"] || "—")}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {[
                            String(m.details["contactPerson"] || ""),
                            m.details["broker"] ? `Agent: ${String(m.details["broker"])}` : "",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      </td>
                      <td className="p-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatINR(Number(m.details["openingBalance"] ?? 0))}{" "}
                        <span className="text-[10px] text-muted-foreground">
                          {String(m.details["openingBalanceType"] ?? "Dr").slice(0, 2)}
                        </span>
                      </td>
                      <td className="p-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatINR(Number(m.details["creditLimit"] ?? 0))}
                      </td>
                    </>
                  )}
                  {selectedType === "item" && (
                    <>
                      <td className="p-2.5 whitespace-nowrap">
                        {String(m.details["category"] ?? "Grey Fabric Stock")}
                      </td>
                      <td className="p-2.5">
                        <div>
                          {[m.details["quality"], m.details["design"], m.details["colour"]]
                            .filter(Boolean)
                            .join(" · ") || "—"}
                        </div>
                        {(() => {
                          const r = getWeftYarnRecipeForItem(m, masters);
                          if (!r) return null;
                          return (
                            <div className="text-[10px] font-mono text-indigo-700 dark:text-indigo-300 mt-0.5">
                              Weft: {r.yarnItemName} · {r.perMeterValue} {r.perMeterUnit}/mtr
                              {r.wastagePct > 0 ? ` (+${r.wastagePct}%)` : ""}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="p-2.5 font-mono tabular-nums whitespace-nowrap">
                        {String(m.details["hsn"] || "—")} · {Number(m.details["gstRate"] ?? 0)}%
                      </td>
                      <td className="p-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatINR(Number(m.details["purchaseRate"] ?? 0))}
                      </td>
                      <td className="p-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatINR(Number(m.details["salesRate"] ?? 0))}
                      </td>
                      <td className="p-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatNumber(itemStockMap.get(m.id) ?? 0)}{" "}
                        {formatUnitLabel(m.details["unit"] ?? "mtr")}
                      </td>
                    </>
                  )}
                  {selectedType !== "party" && selectedType !== "item" && (
                    <td className="p-2.5 text-muted-foreground">
                      {Object.entries(m.details)
                        .filter(([, v]) => v !== "" && v !== undefined)
                        .map(([k, v]) => `${k}: ${String(v)}`)
                        .join(" · ") || "—"}
                    </td>
                  )}
                  <td className="p-2.5 whitespace-nowrap">
                    <span
                      className={
                        m.active
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-muted-foreground"
                      }
                    >
                      {m.active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="p-2.5 text-right whitespace-nowrap no-print">
                    <div className="inline-flex items-center gap-1">
                      {selectedType === "party" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs gap-1"
                          onClick={() => setLedgerParty(m)}
                          title="Party Ledger, Outstanding & Ageing"
                        >
                          <BookOpen className="h-3.5 w-3.5" /> Ledger
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() => openEdit(m)}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-destructive"
                        onClick={() => void handleDelete(m)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Master Dialog */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
              <DialogTitle>
                {editing ? "Edit" : "Create"}{" "}
                {selectedType === "party"
                  ? "Party Master"
                  : selectedType === "item"
                    ? "Item / Fabric Master"
                    : currentDef?.label}
              </DialogTitle>
              {selectedType === "party" && appPrefs.enableAiScan && (
                <label className="inline-flex items-center gap-1.5 rounded-md border border-primary/40 bg-primary/5 text-primary px-2.5 h-7 text-xs font-medium cursor-pointer hover:bg-primary/10">
                  {scanningCard ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Camera className="h-3.5 w-3.5" />
                  )}
                  {scanningCard ? "Scanning..." : "Scan Visiting Card"}
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    capture="environment"
                    disabled={scanningCard}
                    className="hidden"
                    onChange={(e) => void handleScanVisitingCard(e, false)}
                  />
                </label>
              )}
            </div>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs">Code / ID *</Label>
                <Input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  required
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <Label className="text-xs">Name *</Label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  className="h-8 text-xs"
                />
              </div>
            </div>

            {selectedType === "party" && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <Label className="text-xs">Party Type</Label>
                    <select
                      value={String(details["partyType"] ?? "Customer")}
                      onChange={(e) => setDet("partyType", e.target.value)}
                      className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                    >
                      <option value="Customer">Customer</option>
                      <option value="Supplier">Supplier</option>
                      <option value="Both">Both (Customer & Supplier)</option>
                      <option value="Job Worker">Job Worker</option>
                    </select>
                  </div>
                  <div>
                    <Label className="text-xs">GSTIN (Duplicate Check)</Label>
                    <Input
                      value={String(details["gstin"] ?? "")}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        setDet("gstin", val);
                        if (val.length >= 2) setDet("stateCode", val.slice(0, 2));
                        if (val.length >= 12) setDet("pan", val.slice(2, 12));
                      }}
                      maxLength={15}
                      placeholder="24AABCM1234F1Z5"
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Mobile / Contact No</Label>
                    <Input
                      value={String(details["mobile"] ?? "")}
                      onChange={(e) => setDet("mobile", e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Contact Person</Label>
                    <Input
                      value={String(details["contactPerson"] ?? "")}
                      onChange={(e) => setDet("contactPerson", e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Label className="text-xs">Address</Label>
                    <Input
                      value={String(details["address"] ?? "")}
                      onChange={(e) => setDet("address", e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">City</Label>
                    <Input
                      value={String(details["city"] ?? "")}
                      onChange={(e) => setDet("city", e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">State</Label>
                    <Input
                      value={String(details["state"] ?? "")}
                      onChange={(e) => setDet("state", e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">State Code</Label>
                    <Input
                      value={String(details["stateCode"] ?? "")}
                      onChange={(e) => setDet("stateCode", e.target.value)}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Label className="text-xs">Agent / Broker (Auto-selects in Bills)</Label>
                    <Input
                      value={String(details["broker"] ?? "")}
                      onChange={(e) => setDet("broker", e.target.value)}
                      list="ll_party_brokers"
                      placeholder="Select from Agent Master or type manually..."
                      className="h-8 text-xs"
                    />
                    <datalist id="ll_party_brokers">
                      {activeBrokers.map((b) => (
                        <option key={b.id} value={b.name} />
                      ))}
                    </datalist>
                  </div>
                </div>

                <details className="rounded-md border bg-muted/20 p-2.5">
                  <summary className="cursor-pointer font-medium text-muted-foreground select-none">
                    Optional: Opening Balance, Credit Terms &amp; Bank Details
                  </summary>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3">
                    <div>
                      <Label className="text-xs">WhatsApp Number</Label>
                      <Input
                        value={String(details["whatsapp"] ?? "")}
                        onChange={(e) => setDet("whatsapp", e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Email</Label>
                      <Input
                        type="email"
                        value={String(details["email"] ?? "")}
                        onChange={(e) => setDet("email", e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-xs">PAN</Label>
                      <Input
                        value={String(details["pan"] ?? "")}
                        onChange={(e) => setDet("pan", e.target.value.toUpperCase())}
                        maxLength={10}
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <Label className="text-xs">PIN Code</Label>
                      <Input
                        value={String(details["pinCode"] ?? "")}
                        onChange={(e) => setDet("pinCode", e.target.value)}
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Opening Balance</Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={Number(details["openingBalance"] ?? 0)}
                        onChange={(e) => setDet("openingBalance", Number(e.target.value))}
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Opening Balance Type</Label>
                      <select
                        value={String(details["openingBalanceType"] ?? "Debit")}
                        onChange={(e) => setDet("openingBalanceType", e.target.value)}
                        className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                      >
                        <option value="Debit">Debit (Receivable)</option>
                        <option value="Credit">Credit (Payable)</option>
                      </select>
                    </div>
                    <div>
                      <Label className="text-xs">Credit Limit</Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={Number(details["creditLimit"] ?? 0)}
                        onChange={(e) => setDet("creditLimit", Number(e.target.value))}
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Credit Days</Label>
                      <Input
                        type="number"
                        value={Number(details["creditDays"] ?? 30)}
                        onChange={(e) => setDet("creditDays", Number(e.target.value))}
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Bank Details</Label>
                      <Input
                        value={String(details["bankDetails"] ?? "")}
                        onChange={(e) => setDet("bankDetails", e.target.value)}
                        placeholder="Bank · A/C · IFSC"
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                </details>
              </div>
            )}

            {selectedType === "item" && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="col-span-2">
                    <Label className="text-xs">Item Category</Label>
                    <select
                      value={String(details["category"] ?? "Grey Fabric Stock")}
                      onChange={(e) => setDet("category", e.target.value)}
                      className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                    >
                      {STOCK_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Label className="text-xs">Quality</Label>
                    <Input
                      value={String(details["quality"] ?? "")}
                      onChange={(e) => setDet("quality", e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Unit</Label>
                    <select
                      value={formatUnitLabel(details["unit"] ?? "mtr")}
                      onChange={(e) => setDet("unit", e.target.value)}
                      className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                    >
                      {TEXTILE_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Label className="text-xs">HSN Code</Label>
                    <Input
                      value={String(details["hsn"] ?? "")}
                      onChange={(e) => setDet("hsn", e.target.value)}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">GST Rate %</Label>
                    <Input
                      type="number"
                      step="0.5"
                      value={Number(details["gstRate"] ?? 5)}
                      onChange={(e) => setDet("gstRate", Number(e.target.value))}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Purchase Rate</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={Number(details["purchaseRate"] ?? 0)}
                      onChange={(e) => setDet("purchaseRate", Number(e.target.value))}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Sales Rate</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={Number(details["salesRate"] ?? 0)}
                      onChange={(e) => setDet("salesRate", Number(e.target.value))}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Opening Stock</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={Number(details["openingStock"] ?? 0)}
                      onChange={(e) => setDet("openingStock", Number(e.target.value))}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Min Stock Alert</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={Number(details["minStock"] ?? 0)}
                      onChange={(e) => setDet("minStock", Number(e.target.value))}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  {(() => {
                    const catLow = String(details["category"] ?? "").toLowerCase();
                    const isYarnLike =
                      catLow.includes("yarn") || catLow.includes("cone") || catLow.includes("raw");
                    if (!isYarnLike) return null;
                    return (
                      <div>
                        <Label className="text-xs">Kg / Carton (for Auto Weft)</Label>
                        <Input
                          type="number"
                          step="0.01"
                          value={Number(details["kgPerCarton"] ?? 0)}
                          onChange={(e) => setDet("kgPerCarton", Number(e.target.value))}
                          placeholder="e.g. 25"
                          className="h-8 text-xs font-mono"
                        />
                      </div>
                    );
                  })()}
                </div>

                {/* Item-Wise Weft Yarn Auto-Deduction Configuration */}
                <div className="rounded-md border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/40 dark:bg-indigo-950/20 p-2.5 space-y-2">
                  <div className="text-[11px] font-semibold text-indigo-900 dark:text-indigo-200">
                    Weft Yarn Auto-Deduction Recipe (Production Meter-wise Stock Less)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <div className="sm:col-span-2">
                      <Label className="text-[11px]">Weft Yarn Item (Store Room / Stock)</Label>
                      <select
                        value={String(details["weftYarnItemId"] ?? "")}
                        onChange={(e) => {
                          const yId = e.target.value;
                          const yarnRec = masters.find((m) => m.id === yId);
                          setDetails((prev) => ({
                            ...prev,
                            weftYarnItemId: yId,
                            weftYarnItemName: yarnRec?.name || "",
                            weftYarnSource: yarnRec?.subType === "store" ? "store" : "stock",
                            weftYarnUnit: yarnRec ? String(yarnRec.details?.["unit"] || "kg") : "",
                            weftKgPerCarton: yarnRec
                              ? Number(yarnRec.details?.["kgPerCarton"] ?? 0)
                              : 0,
                          }));
                        }}
                        className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                      >
                        <option value="">-- No Auto Weft Yarn --</option>
                        {selectableWeftYarns.storeYarns.length > 0 && (
                          <optgroup label="Store Room (Auto-Less from Store)">
                            {selectableWeftYarns.storeYarns.map((y) => {
                              const kpc = Number(y.details?.["kgPerCarton"] ?? 0);
                              return (
                                <option key={y.id} value={y.id}>
                                  {y.name} ({String(y.details?.["unit"] || "Carton")}
                                  {kpc > 0 ? ` · ${kpc} kg/ctn` : ""})
                                </option>
                              );
                            })}
                          </optgroup>
                        )}
                        {selectableWeftYarns.stockYarns.length > 0 && (
                          <optgroup label="Main Inventory / Purchase Stock">
                            {selectableWeftYarns.stockYarns.map((y) => {
                              const kpc = Number(y.details?.["kgPerCarton"] ?? 0);
                              return (
                                <option key={y.id} value={y.id}>
                                  {y.name} ({formatUnitLabel(y.details?.["unit"] || "kg")}
                                  {kpc > 0 ? ` · ${kpc} kg/ctn` : ""})
                                </option>
                              );
                            })}
                          </optgroup>
                        )}
                      </select>
                    </div>
                    <div>
                      <Label className="text-[11px]">Weft Use / Meter</Label>
                      <div className="flex gap-1">
                        <Input
                          type="number"
                          step="0.001"
                          value={String(details["weftYarnPerMeter"] ?? "")}
                          onChange={(e) => setDet("weftYarnPerMeter", Number(e.target.value) || 0)}
                          placeholder="e.g. 85"
                          className="h-8 text-xs font-mono"
                        />
                        <select
                          value={String(details["weftYarnPerMeterUnit"] || "g")}
                          onChange={(e) => setDet("weftYarnPerMeterUnit", e.target.value)}
                          className="h-8 w-20 rounded-md border bg-background px-1 text-[11px]"
                        >
                          <option value="g">g/mtr</option>
                          <option value="kg">kg/mtr</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <Label className="text-[11px]">Wastage %</Label>
                      <Input
                        type="number"
                        step="0.1"
                        value={Number(details["weftWastagePct"] ?? 0)}
                        onChange={(e) => setDet("weftWastagePct", Number(e.target.value) || 0)}
                        placeholder="0"
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                  </div>
                  {(() => {
                    const previewRecipe = getWeftYarnRecipeForItem(
                      {
                        id: editing?.id || "tmp",
                        workspaceId: "",
                        ownerId: "",
                        masterType: "item",
                        code,
                        name,
                        active,
                        details,
                      },
                      masters,
                    );
                    const previewUsage = calculateWeftYarnUsage(1000, previewRecipe);
                    if (!previewUsage) return null;
                    return (
                      <div className="text-[11px] font-mono text-indigo-800 dark:text-indigo-200 bg-background/80 rounded border px-2 py-1">
                        Preview (1,000 mtr):{" "}
                        <strong>{formatNumber(previewUsage.totalKg, 3)} kg</strong>
                        {previewUsage.isCartonConverted ? (
                          <>
                            {" "}
                            ÷ {previewUsage.kgPerCarton} kg/ctn ={" "}
                            <strong>
                              {formatNumber(previewUsage.cartonsUsed, 3)} {previewUsage.deductUnit}
                            </strong>{" "}
                            auto-less from{" "}
                            {previewUsage.source === "store" ? "Store Room" : "Stock Ledger"}
                          </>
                        ) : previewUsage.needsKgPerCarton ? (
                          <span className="text-amber-700 dark:text-amber-400">
                            {" "}
                            (Set &ldquo;Kg / Carton&rdquo; on {previewUsage.yarnItemName} to convert
                            into cartons)
                          </span>
                        ) : (
                          <>
                            {" "}
                            auto-less from{" "}
                            {previewUsage.source === "store" ? "Store Room" : "Stock Ledger"}
                          </>
                        )}
                      </div>
                    );
                  })()}
                </div>

                <details className="rounded-md border bg-muted/20 p-2.5">
                  <summary className="cursor-pointer font-medium text-muted-foreground select-none">
                    Optional: Textile Specs (Count, Reed/Pick, GSM, Design, Barcode)
                  </summary>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3">
                    <div>
                      <Label className="text-xs">Fabric Type</Label>
                      <Input
                        value={String(details["fabricType"] ?? "")}
                        onChange={(e) => setDet("fabricType", e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Design</Label>
                      <Input
                        value={String(details["design"] ?? "")}
                        onChange={(e) => setDet("design", e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Colour</Label>
                      <Input
                        value={String(details["colour"] ?? "")}
                        onChange={(e) => setDet("colour", e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Width</Label>
                      <Input
                        value={String(details["width"] ?? "")}
                        onChange={(e) => setDet("width", e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Count / Denier</Label>
                      <Input
                        value={String(details["count"] ?? "")}
                        onChange={(e) => setDet("count", e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-xs">GSM</Label>
                      <Input
                        type="number"
                        value={Number(details["gsm"] ?? 0)}
                        onChange={(e) => setDet("gsm", Number(e.target.value))}
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Reed / Pick</Label>
                      <Input
                        value={`${Number(details["reed"] ?? 0) || ""}${details["pick"] ? `x${Number(details["pick"])}` : ""}`}
                        onChange={(e) => {
                          const [r, p] = e.target.value.split(/[xX*]/);
                          setDet("reed", Number(r || 0));
                          setDet("pick", Number(p || 0));
                        }}
                        placeholder="92x88"
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Barcode</Label>
                      <Input
                        value={String(details["barcode"] ?? "")}
                        onChange={(e) => setDet("barcode", e.target.value)}
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                  </div>
                </details>
              </div>
            )}

            {selectedType !== "party" && selectedType !== "item" && currentDef && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {currentDef.fields.map((f) => (
                  <div key={f.key}>
                    <Label className="text-xs">{f.label}</Label>
                    <Input
                      type={f.type ?? "text"}
                      step="0.01"
                      value={String(details[f.key] ?? "")}
                      onChange={(e) =>
                        setDet(f.key, f.type === "number" ? Number(e.target.value) : e.target.value)
                      }
                      className="h-8 text-xs"
                    />
                  </div>
                ))}
                <div className="sm:col-span-2">
                  <Label className="text-xs">Remarks / Notes</Label>
                  <Input
                    value={String(details["notes"] ?? "")}
                    onChange={(e) => setDet("notes", e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-between border-t pt-3">
              <label className="inline-flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                />
                Active Record
              </label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={saving}>
                  {saving ? "Saving..." : "Save Record"}
                </Button>
              </div>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Party Ledger, Bill-wise Outstanding & Ageing Dialog */}
      <Dialog open={!!ledgerParty} onOpenChange={(open) => !open && setLedgerParty(null)}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Party Statement & Ageing — {ledgerParty?.name} ({ledgerParty?.code})
            </DialogTitle>
          </DialogHeader>
          {ledgerParty && partyLedgerData && (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                <div className="text-muted-foreground">
                  GSTIN: {String(ledgerParty.details["gstin"] || "N/A")} · Mobile:{" "}
                  {String(ledgerParty.details["mobile"] || "N/A")} · Credit Days:{" "}
                  {Number(ledgerParty.details["creditDays"] ?? 30)}
                </div>
                <div className="flex flex-wrap gap-1.5 no-print">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs gap-1 border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                    onClick={() => {
                      const wa = resolvePartyWhatsAppNumber(
                        masters,
                        ledgerParty.id,
                        ledgerParty.name,
                      );
                      const file = buildTableReportPdfFile({
                        title: `PARTY LEDGER STATEMENT — ${ledgerParty.name}`,
                        subtitle: `GSTIN: ${String(ledgerParty.details["gstin"] || "N/A")} | Closing Balance: ${formatINR(partyLedgerData.closingBalance)}`,
                        companyName: workspace?.companyName,
                        accentHex: appPrefs.primaryColor,
                        headers: [
                          "Date",
                          "Voucher",
                          "Type",
                          "Narration",
                          "Debit",
                          "Credit",
                          "Balance",
                        ],
                        rows: partyLedgerData.timeline.map((t) => [
                          t.entryDate,
                          t.voucherNumber,
                          t.voucherType,
                          t.narration ?? "",
                          t.debit,
                          t.credit,
                          t.running,
                        ]),
                        filename: `Ledger_${ledgerParty.code}_${ledgerParty.name}`,
                        summaryText: `Opening: ${formatINR(partyLedgerData.signedOpening)} | Closing Balance: ${formatINR(partyLedgerData.closingBalance)}`,
                      });
                      void sendPdfViaWhatsApp({ pdfFile: file, waDigits: wa.waDigits })
                        .then((res) => {
                          toast.success(
                            res.method === "native_share"
                              ? `Sharing ${file.name}`
                              : `PDF downloaded! Opening WhatsApp ${wa.display || ""} — attach ${file.name}`,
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
                    className="h-7 text-xs"
                    onClick={() =>
                      downloadExcel(
                        `ledger_${ledgerParty.code}`,
                        "PartyLedger",
                        ["Date", "Voucher", "Type", "Narration", "Debit", "Credit", "Balance"],
                        partyLedgerData.timeline.map((t) => [
                          t.entryDate,
                          t.voucherNumber,
                          t.voucherType,
                          t.narration ?? "",
                          t.debit,
                          t.credit,
                          t.running,
                        ]),
                      )
                    }
                  >
                    Excel Export
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs gap-1"
                    onClick={() => {
                      const file = buildTableReportPdfFile({
                        title: `PARTY LEDGER STATEMENT — ${ledgerParty.name}`,
                        subtitle: `GSTIN: ${String(ledgerParty.details["gstin"] || "N/A")} | Closing Balance: ${formatINR(partyLedgerData.closingBalance)}`,
                        companyName: workspace?.companyName,
                        accentHex: appPrefs.primaryColor,
                        headers: [
                          "Date",
                          "Voucher",
                          "Type",
                          "Narration",
                          "Debit",
                          "Credit",
                          "Balance",
                        ],
                        rows: partyLedgerData.timeline.map((t) => [
                          t.entryDate,
                          t.voucherNumber,
                          t.voucherType,
                          t.narration ?? "",
                          t.debit,
                          t.credit,
                          t.running,
                        ]),
                        filename: `Ledger_${ledgerParty.code}_${ledgerParty.name}`,
                        summaryText: `Opening: ${formatINR(partyLedgerData.signedOpening)} | Closing Balance: ${formatINR(partyLedgerData.closingBalance)}`,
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
                    className="h-7 text-xs"
                    onClick={() => triggerPrint()}
                  >
                    Print Ledger
                  </Button>
                </div>
              </div>

              {/* Ageing & Outstanding */}
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                <div className="rounded border p-2">
                  <div className="text-muted-foreground">Opening</div>
                  <div className="font-mono font-semibold">
                    {formatINR(partyLedgerData.signedOpening)}
                  </div>
                </div>
                <div className="rounded border p-2">
                  <div className="text-muted-foreground">Closing Bal</div>
                  <div className="font-mono font-semibold">
                    {formatINR(partyLedgerData.closingBalance)}
                  </div>
                </div>
                <div className="rounded border p-2">
                  <div className="text-muted-foreground">0-30 Days</div>
                  <div className="font-mono">{formatINR(partyLedgerData.ageing.b0_30)}</div>
                </div>
                <div className="rounded border p-2">
                  <div className="text-muted-foreground">31-60 Days</div>
                  <div className="font-mono">{formatINR(partyLedgerData.ageing.b31_60)}</div>
                </div>
                <div className="rounded border p-2">
                  <div className="text-muted-foreground">61-90 Days</div>
                  <div className="font-mono">{formatINR(partyLedgerData.ageing.b61_90)}</div>
                </div>
                <div className="rounded border p-2">
                  <div className="text-muted-foreground">90+ Days</div>
                  <div className="font-mono text-destructive">
                    {formatINR(partyLedgerData.ageing.b90Plus)}
                  </div>
                </div>
              </div>

              {/* Bill-wise Outstanding */}
              <div>
                <h4 className="font-semibold mb-1.5">
                  Bill-wise Outstanding ({partyLedgerData.outstandingBills.length})
                </h4>
                <div className="rounded border overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/40 border-b">
                      <tr>
                        <th className="p-2 text-left">Date</th>
                        <th className="p-2 text-left">Type</th>
                        <th className="p-2 text-left">Bill No</th>
                        <th className="p-2 text-right">Bill Total</th>
                        <th className="p-2 text-right">Paid</th>
                        <th className="p-2 text-right">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {partyLedgerData.outstandingBills.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="p-3 text-center text-muted-foreground">
                            No pending bills
                          </td>
                        </tr>
                      ) : (
                        partyLedgerData.outstandingBills.map((b) => (
                          <tr key={b.id}>
                            <td className="p-2 font-mono">{b.voucherDate}</td>
                            <td className="p-2 uppercase">{b.voucherType}</td>
                            <td className="p-2 font-mono">{b.voucherNumber}</td>
                            <td className="p-2 text-right font-mono">{formatINR(b.grandTotal)}</td>
                            <td className="p-2 text-right font-mono">{formatINR(b.paidAmount)}</td>
                            <td className="p-2 text-right font-mono font-semibold">
                              {formatINR(b.balanceAmount)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Chronological Ledger */}
              <div>
                <h4 className="font-semibold mb-1.5">Party Ledger Entries</h4>
                <div className="rounded border overflow-x-auto max-h-64 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/40 border-b">
                      <tr>
                        <th className="p-2 text-left">Date</th>
                        <th className="p-2 text-left">Voucher</th>
                        <th className="p-2 text-left">Narration</th>
                        <th className="p-2 text-right">Debit</th>
                        <th className="p-2 text-right">Credit</th>
                        <th className="p-2 text-right">Running Bal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {partyLedgerData.timeline.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="p-3 text-center text-muted-foreground">
                            No ledger postings yet
                          </td>
                        </tr>
                      ) : (
                        partyLedgerData.timeline.map((t) => (
                          <tr key={t.id}>
                            <td className="p-2 font-mono">{t.entryDate}</td>
                            <td className="p-2 font-mono">{t.voucherNumber}</td>
                            <td className="p-2">{t.narration}</td>
                            <td className="p-2 text-right font-mono">
                              {t.debit > 0 ? formatINR(t.debit) : "—"}
                            </td>
                            <td className="p-2 text-right font-mono">
                              {t.credit > 0 ? formatINR(t.credit) : "—"}
                            </td>
                            <td className="p-2 text-right font-mono font-medium">
                              {formatINR(t.running)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};
