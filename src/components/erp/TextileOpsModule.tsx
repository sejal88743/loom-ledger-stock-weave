import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Download,
  Edit3,
  FileDown,
  FileUp,
  Layers,
  Loader2,
  Plus,
  Printer,
  ScanLine,
  Scissors,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { todayISO, useERP } from "@/contexts/ERPContext";
import {
  calculateTakaAverageWet,
  calculateWeftYarnUsage,
  computeBeamProductionStats,
  computeBeamShortagePct,
  computeKarigarWeavingSalary,
  computeMeterPerKgAverage,
  findActiveBeamForMachine,
  formatINR,
  formatNumber,
  formatUnitLabel,
  getWeftYarnRecipeForItem,
  normalizeMachineKey,
  resolveItemForTaka,
  round2,
} from "@/lib/erp-math";
import { downloadCSV, downloadExcel, parseCSV, triggerPrint } from "@/lib/export-utils";
import { buildTableReportPdfFile, downloadPdfFile } from "@/lib/pdf-utils";
import { scanDocumentFile } from "@/lib/scan-client";
import {
  STOCK_CATEGORIES,
  type BeamRecord,
  type BeamStatus,
  type TakaRecord,
  type TakaStatus,
} from "@/types/erp";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type OpsMode = "beam" | "taka" | "stock" | "production" | "quality_control" | "dispatch";

const BEAM_STATUSES: BeamStatus[] = [
  "New",
  "Ready",
  "Issued",
  "Running",
  "Completed",
  "Returned",
  "Damaged",
  "Closed",
];

const TAKA_STATUSES: TakaStatus[] = [
  "Produced",
  "Quality Checking",
  "Approved",
  "Rejected",
  "In Stock",
  "Issued",
  "Delivered",
  "Sold",
  "Returned",
  "Damaged",
  "Cancelled",
];

export const TextileOpsModule: React.FC<{ mode: OpsMode }> = ({ mode }) => {
  const {
    workspace,
    masters,
    beams,
    takas,
    stockLedger,
    operations,
    itemStockMap,
    appPrefs,
    saveBeam,
    deleteBeam,
    saveTaka,
    bulkSaveTakas,
    deleteTaka,
    saveOperation,
    deleteOperation,
  } = useERP();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // Beam modal state
  const [beamModal, setBeamModal] = useState(false);
  const [editBeam, setEditBeam] = useState<BeamRecord | null>(null);
  const [beamForm, setBeamForm] = useState<Record<string, unknown>>({});

  // Taka modal, scan modal & bulk/split state
  const [takaModal, setTakaModal] = useState(false);
  const [scanTakaModal, setScanTakaModal] = useState(false);
  const [scanningTaka, setScanningTaka] = useState(false);
  const [scanSelectedItemId, setScanSelectedItemId] = useState("");
  const [scanDefaultQuality, setScanDefaultQuality] = useState("");
  const [scanRows, setScanRows] = useState<
    Array<{
      serialNo: string;
      machineNo: string;
      meter: number;
      netWeight: number;
      beamNo: string;
      quality: string;
    }>
  >([]);
  const [quickScanSerial, setQuickScanSerial] = useState("");
  const [quickScanMachine, setQuickScanMachine] = useState("");
  const [quickScanMeter, setQuickScanMeter] = useState("");
  const [quickBarcodeLine, setQuickBarcodeLine] = useState("");

  const [bulkTakaModal, setBulkTakaModal] = useState(false);
  const [splitTaka, setSplitTaka] = useState<TakaRecord | null>(null);
  const [splitMeter, setSplitMeter] = useState(0);
  const [splitWeight, setSplitWeight] = useState(0);
  const [editTaka, setEditTaka] = useState<TakaRecord | null>(null);
  const [takaForm, setTakaForm] = useState<Record<string, unknown>>({});
  const [bulkCount, setBulkCount] = useState(5);
  const [bulkMeter, setBulkMeter] = useState(120);
  const [bulkWeight, setBulkWeight] = useState(12);
  const [bulkItemId, setBulkItemId] = useState("");
  const [bulkQuality, setBulkQuality] = useState("60x60 Cotton Cambric");
  const [bulkMachine, setBulkMachine] = useState("");

  // Stock filter
  const [stockCategory, setStockCategory] = useState("all");
  const [stockTab, setStockTab] = useState<"summary" | "ledger" | "alerts">("summary");

  // Production / Job Work / QC / Dispatch form
  const [opModal, setOpModal] = useState(false);
  const [opForm, setOpForm] = useState<Record<string, unknown>>({});
  const [karigarRatePerMtr, setKarigarRatePerMtr] = useState(2.5);
  const [patiaMonth, setPatiaMonth] = useState(todayISO().slice(0, 7));

  const itemsMaster = useMemo(
    () => masters.filter((m) => m.masterType === "item" && m.active),
    [masters],
  );
  const fabricItemsMaster = useMemo(
    () =>
      itemsMaster.filter((m) => {
        if (m.subType === "store") return false;
        const cat = String(m.details?.["category"] || "").toLowerCase();
        return !cat.includes("yarn") && !cat.includes("cone") && !cat.includes("packing");
      }),
    [itemsMaster],
  );
  const looms = useMemo(
    () =>
      masters.filter((m) => (m.masterType === "loom" || m.masterType === "machine") && m.active),
    [masters],
  );
  const godowns = useMemo(
    () => masters.filter((m) => m.masterType === "godown" && m.active),
    [masters],
  );

  // =========================================================================
  // BEAM MANAGEMENT
  // =========================================================================
  if (mode === "beam") {
    const beamStats = computeBeamProductionStats(beams, takas);
    const machineKeys = Array.from(
      new Set([
        ...looms.map((l) => l.code),
        ...beams.map((b) => (b.machineNumber || "").trim()).filter(Boolean),
      ]),
    );
    const seenMachineKeys = new Set<string>();
    const machineLoadedList: Array<{
      machineLabel: string;
      machineKey: string;
      beam: BeamRecord | undefined;
    }> = [];
    for (const label of machineKeys) {
      const mKey = normalizeMachineKey(label);
      if (!mKey || seenMachineKeys.has(mKey)) continue;
      seenMachineKeys.add(mKey);
      machineLoadedList.push({
        machineLabel: label,
        machineKey: mKey,
        beam: findActiveBeamForMachine(beams, label),
      });
    }
    machineLoadedList.sort((a, b) =>
      a.machineKey.localeCompare(b.machineKey, undefined, { numeric: true }),
    );

    const filteredBeams = beams
      .filter((b) => (statusFilter === "all" ? true : b.status === statusFilter))
      .filter((b) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          b.beamNumber.toLowerCase().includes(q) ||
          (b.machineNumber || "").toLowerCase().includes(q) ||
          String(b.details["beamQuality"] || "")
            .toLowerCase()
            .includes(q)
        );
      })
      .sort((a, b) => b.beamDate.localeCompare(a.beamDate));

    const openNewBeam = () => {
      setEditBeam(null);
      setBeamForm({
        beamNumber: `BM-${String(beams.length + 1001)}`,
        beamDate: todayISO(),
        status: "New",
        initialMeter: 3500,
        currentMeter: 3500,
        netWeight: 420,
        machineNumber: "",
        godown: godowns[0]?.name || "Main Godown",
        beamQuality: "",
        yarnType: "",
        yarnCount: "",
        totalEnds: 4048,
        reed: 92,
        width: "44 inch",
        grossWeight: 445,
        tareWeight: 25,
        warpingMill: "",
        operator: "",
        setNo: "",
        lotNo: "",
        beamType: "Weaver Beam",
        remarks: "",
      });
      setBeamModal(true);
    };

    const handleSaveBeam = async (e: React.FormEvent) => {
      e.preventDefault();
      try {
        await saveBeam({
          ...(editBeam ? { id: editBeam.id } : {}),
          beamNumber: String(beamForm["beamNumber"] || ""),
          beamDate: String(beamForm["beamDate"] || todayISO()),
          status: (beamForm["status"] as BeamStatus) || "New",
          initialMeter: Number(beamForm["initialMeter"] ?? 0),
          currentMeter: Number(beamForm["currentMeter"] ?? 0),
          netWeight: Number(beamForm["netWeight"] ?? 0),
          ...(beamForm["machineNumber"]
            ? { machineNumber: String(beamForm["machineNumber"]) }
            : {}),
          ...(beamForm["godown"] ? { godown: String(beamForm["godown"]) } : {}),
          details: {
            beamQuality: beamForm["beamQuality"] || "",
            yarnType: beamForm["yarnType"] || "",
            yarnCount: beamForm["yarnCount"] || "",
            totalEnds: Number(beamForm["totalEnds"] ?? 0),
            reed: Number(beamForm["reed"] ?? 0),
            width: beamForm["width"] || "",
            grossWeight: Number(beamForm["grossWeight"] ?? 0),
            tareWeight: Number(beamForm["tareWeight"] ?? 0),
            warpingMill: beamForm["warpingMill"] || "",
            operator: beamForm["operator"] || "",
            setNo: beamForm["setNo"] || "",
            lotNo: beamForm["lotNo"] || "",
            beamType: beamForm["beamType"] || "",
            remarks: beamForm["remarks"] || "",
          },
        });
        toast.success("Beam saved");
        setBeamModal(false);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to save beam");
      }
    };

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3 no-print">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search beam no, machine, quality..."
              className="h-8 w-60 text-xs"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-8 rounded border bg-background px-2 text-xs"
            >
              <option value="all">All Status ({beams.length})</option>
              {BEAM_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1"
              onClick={() =>
                downloadExcel(
                  "beam_register",
                  "Beams",
                  [
                    "Beam No",
                    "Date",
                    "Status",
                    "Quality",
                    "Machine",
                    "Initial mtr",
                    "Balance mtr",
                    "Net Wt",
                  ],
                  filteredBeams.map((b) => [
                    b.beamNumber,
                    b.beamDate,
                    b.status,
                    String(b.details["beamQuality"] || ""),
                    b.machineNumber || "",
                    b.initialMeter,
                    b.currentMeter,
                    b.netWeight,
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
                  title: "BEAM MANAGEMENT REGISTER",
                  companyName: workspace?.companyName,
                  accentHex: appPrefs.primaryColor,
                  headers: [
                    "Beam No",
                    "Date",
                    "Status",
                    "Quality",
                    "Machine",
                    "Initial mtr",
                    "Balance mtr",
                    "Net Wt",
                  ],
                  rows: filteredBeams.map((b) => [
                    b.beamNumber,
                    b.beamDate,
                    b.status,
                    String(b.details["beamQuality"] || ""),
                    b.machineNumber || "",
                    b.initialMeter,
                    b.currentMeter,
                    b.netWeight,
                  ]),
                  filename: `beams_${todayISO()}`,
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
            <Button size="sm" className="h-8 text-xs gap-1" onClick={openNewBeam}>
              <Plus className="h-3.5 w-3.5" /> New Beam
            </Button>
          </div>
        </div>

        {machineLoadedList.length > 0 && (
          <div className="rounded-lg border bg-card p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <div className="text-[11px] font-semibold">
                Machine-wise Active Loaded Beams (Production Auto-Counted Here)
              </div>
              <div className="text-[10px] text-muted-foreground">
                Jab tak beam machine me loaded rahega, us machine ka har taka production isi beam me
                count hoga
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
              {machineLoadedList.map((entry) => {
                const stat = entry.beam ? beamStats.get(entry.beam.id) : undefined;
                return (
                  <div
                    key={entry.machineKey}
                    className={`rounded-md border px-2.5 py-2 text-[11px] ${
                      entry.beam
                        ? "bg-emerald-50/60 border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-800/60"
                        : "bg-muted/30 border-dashed"
                    }`}
                  >
                    <div className="font-mono font-bold text-foreground">
                      M{entry.machineKey}{" "}
                      <span className="font-normal text-muted-foreground">
                        ({entry.machineLabel})
                      </span>
                    </div>
                    {entry.beam ? (
                      <div className="mt-0.5 space-y-0.5 font-mono">
                        <div className="font-semibold text-emerald-800 dark:text-emerald-300 truncate">
                          {entry.beam.beamNumber}
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          Rem: {formatNumber(entry.beam.currentMeter)} mtr
                        </div>
                        <div className="text-[10px] text-foreground">
                          Prod: {formatNumber(stat?.producedMeter ?? 0)} mtr ({stat?.takaCount ?? 0}{" "}
                          taka)
                        </div>
                      </div>
                    ) : (
                      <div className="mt-1 text-[10px] text-amber-700 dark:text-amber-400">
                        No beam loaded
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="rounded-lg border bg-card overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted/40 border-b text-muted-foreground">
              <tr>
                <th className="p-2.5 text-left">Beam No</th>
                <th className="p-2.5 text-left">Date</th>
                <th className="p-2.5 text-left">Quality / Purchase Ref</th>
                <th className="p-2.5 text-left">Machine</th>
                <th className="p-2.5 text-right">Initial mtr</th>
                <th className="p-2.5 text-right">Produced / Takas</th>
                <th className="p-2.5 text-right">Remaining mtr</th>
                <th className="p-2.5 text-right">Shortage %</th>
                <th className="p-2.5 text-right">Net Wt (kg)</th>
                <th className="p-2.5 text-left">Status</th>
                <th className="p-2.5 text-right no-print">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredBeams.length === 0 ? (
                <tr>
                  <td colSpan={11} className="p-8 text-center text-muted-foreground">
                    No beam records found. Beams auto-add when saved from Purchase challan/bill.
                  </td>
                </tr>
              ) : (
                filteredBeams.map((b) => {
                  const stat = beamStats.get(b.id) ?? {
                    takaCount: 0,
                    producedMeter: 0,
                    producedWeight: 0,
                  };
                  const isActiveLoaded =
                    Boolean(b.machineNumber) &&
                    findActiveBeamForMachine(beams, b.machineNumber)?.id === b.id;
                  return (
                    <tr key={b.id}>
                      <td className="p-2.5 font-mono font-medium">
                        {b.beamNumber}
                        {isActiveLoaded && (
                          <div className="text-[10px] font-sans font-semibold text-emerald-700 dark:text-emerald-400">
                            Loaded on M{normalizeMachineKey(b.machineNumber)}
                          </div>
                        )}
                      </td>
                      <td className="p-2.5 font-mono">{b.beamDate}</td>
                      <td className="p-2.5">
                        <div>{String(b.details["beamQuality"] || "—")}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {b.details["purchaseVoucherNo"]
                            ? `Pur: ${String(b.details["purchaseVoucherNo"])}${b.details["supplierName"] ? ` · ${String(b.details["supplierName"])}` : ""}`
                            : `${String(b.details["yarnCount"] || "")} · ${Number(b.details["totalEnds"] ?? 0)} ends`}
                        </div>
                      </td>
                      <td className="p-2.5 font-mono">{b.machineNumber || "Unallocated"}</td>
                      <td className="p-2.5 text-right font-mono">{formatNumber(b.initialMeter)}</td>
                      <td className="p-2.5 text-right font-mono">
                        <div className="font-semibold text-cyan-700 dark:text-cyan-300">
                          {formatNumber(stat.producedMeter)} mtr
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          {stat.takaCount} taka
                        </div>
                      </td>
                      <td className="p-2.5 text-right font-mono font-semibold">
                        {formatNumber(b.currentMeter)}
                      </td>
                      <td className="p-2.5 text-right font-mono">
                        {(() => {
                          const shPct = computeBeamShortagePct(b.initialMeter, stat.producedMeter);
                          return (
                            <span
                              className={
                                b.status === "Completed" && shPct > 2
                                  ? "text-destructive font-semibold"
                                  : "text-muted-foreground"
                              }
                            >
                              {formatNumber(shPct)}%
                            </span>
                          );
                        })()}
                      </td>
                      <td className="p-2.5 text-right font-mono">{formatNumber(b.netWeight)}</td>
                      <td className="p-2.5">{b.status}</td>
                      <td className="p-2.5 text-right no-print whitespace-nowrap">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => {
                            setEditBeam(b);
                            setBeamForm({ ...b, ...b.details });
                            setBeamModal(true);
                          }}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive"
                          onClick={() =>
                            void deleteBeam(b.id).catch((err) =>
                              toast.error(err instanceof Error ? err.message : "Delete failed"),
                            )
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <Dialog open={beamModal} onOpenChange={setBeamModal}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {editBeam ? `Edit Beam ${editBeam.beamNumber}` : "Create Beam"}
              </DialogTitle>
            </DialogHeader>
            <form
              onSubmit={handleSaveBeam}
              className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs"
            >
              <div>
                <Label className="text-xs">Beam No *</Label>
                <Input
                  value={String(beamForm["beamNumber"] || "")}
                  onChange={(e) => setBeamForm((p) => ({ ...p, beamNumber: e.target.value }))}
                  required
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">Date *</Label>
                <Input
                  type="date"
                  value={String(beamForm["beamDate"] || todayISO())}
                  onChange={(e) => setBeamForm((p) => ({ ...p, beamDate: e.target.value }))}
                  required
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">Status</Label>
                <select
                  value={String(beamForm["status"] || "New")}
                  onChange={(e) => setBeamForm((p) => ({ ...p, status: e.target.value }))}
                  className="h-8 w-full rounded border bg-background px-2 text-xs"
                >
                  {BEAM_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label className="text-xs">Machine / Loom</Label>
                <Input
                  value={String(beamForm["machineNumber"] || "")}
                  onChange={(e) => {
                    const nextM = e.target.value;
                    setBeamForm((p) => {
                      const prevStatus = String(p["status"] || "New");
                      const shouldRun =
                        Boolean(nextM.trim()) && (prevStatus === "New" || prevStatus === "Ready");
                      return {
                        ...p,
                        machineNumber: nextM,
                        ...(shouldRun ? { status: "Running" } : {}),
                      };
                    });
                  }}
                  list="ll_looms"
                  className="h-8 text-xs font-mono"
                />
                <datalist id="ll_looms">
                  {looms.map((l) => (
                    <option key={l.id} value={l.code}>
                      {l.name}
                    </option>
                  ))}
                </datalist>
                {(() => {
                  const mVal = String(beamForm["machineNumber"] || "").trim();
                  if (!mVal) return null;
                  const existingOnM = findActiveBeamForMachine(
                    beams.filter((b) => b.id !== editBeam?.id),
                    mVal,
                  );
                  if (!existingOnM) return null;
                  return (
                    <div className="mt-0.5 text-[10px] text-amber-700 dark:text-amber-400">
                      M{normalizeMachineKey(mVal)} me already {existingOnM.beamNumber} loaded hai —
                      unload hone par use Completed/Returned karein.
                    </div>
                  );
                })()}
              </div>
              <div className="col-span-2">
                <Label className="text-xs">Beam Quality</Label>
                <Input
                  value={String(beamForm["beamQuality"] || "")}
                  onChange={(e) => setBeamForm((p) => ({ ...p, beamQuality: e.target.value }))}
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Yarn Type</Label>
                <Input
                  value={String(beamForm["yarnType"] || "")}
                  onChange={(e) => setBeamForm((p) => ({ ...p, yarnType: e.target.value }))}
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Yarn Count</Label>
                <Input
                  value={String(beamForm["yarnCount"] || "")}
                  onChange={(e) => setBeamForm((p) => ({ ...p, yarnCount: e.target.value }))}
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Initial mtr</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={Number(beamForm["initialMeter"] ?? 0)}
                  onChange={(e) =>
                    setBeamForm((p) => ({ ...p, initialMeter: Number(e.target.value) }))
                  }
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">Current mtr</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={Number(beamForm["currentMeter"] ?? 0)}
                  onChange={(e) =>
                    setBeamForm((p) => ({ ...p, currentMeter: Number(e.target.value) }))
                  }
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">Net Weight (kg)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={Number(beamForm["netWeight"] ?? 0)}
                  onChange={(e) =>
                    setBeamForm((p) => ({ ...p, netWeight: Number(e.target.value) }))
                  }
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">Total Ends</Label>
                <Input
                  type="number"
                  value={Number(beamForm["totalEnds"] ?? 0)}
                  onChange={(e) =>
                    setBeamForm((p) => ({ ...p, totalEnds: Number(e.target.value) }))
                  }
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">Set No / Lot No</Label>
                <Input
                  value={String(beamForm["setNo"] || "")}
                  onChange={(e) => setBeamForm((p) => ({ ...p, setNo: e.target.value }))}
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Warping Mill</Label>
                <Input
                  value={String(beamForm["warpingMill"] || "")}
                  onChange={(e) => setBeamForm((p) => ({ ...p, warpingMill: e.target.value }))}
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Operator</Label>
                <Input
                  value={String(beamForm["operator"] || "")}
                  onChange={(e) => setBeamForm((p) => ({ ...p, operator: e.target.value }))}
                  className="h-8 text-xs"
                />
              </div>
              <div className="col-span-2 sm:col-span-4 flex justify-end gap-2 border-t pt-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setBeamModal(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  Save Beam
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  // =========================================================================
  // TAKA MANAGEMENT
  // =========================================================================
  if (mode === "taka") {
    const filteredTakas = takas
      .filter((t) => (statusFilter === "all" ? true : t.status === statusFilter))
      .filter((t) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          t.takaNumber.toLowerCase().includes(q) ||
          (t.quality || "").toLowerCase().includes(q) ||
          (t.beamNumber || "").toLowerCase().includes(q) ||
          (t.machineNumber || "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.takaDate.localeCompare(a.takaDate));

    const openNewTaka = () => {
      const defaultMachine = looms[0]?.code || "LM-01";
      const loadedBeam = findActiveBeamForMachine(beams, defaultMachine);
      const firstFabric = fabricItemsMaster[0];
      setEditTaka(null);
      setTakaForm({
        takaNumber: `TK-${String(takas.length + 1).padStart(4, "0")}`,
        takaDate: todayISO(),
        status: "In Stock",
        meter: 120,
        grossWeight: 12.2,
        tareWeight: 0.3,
        netWeight: 11.9,
        machineNumber: defaultMachine,
        beamNumber: loadedBeam?.beamNumber || "",
        itemId: firstFabric?.id || "",
        itemName: firstFabric?.name || "",
        quality: firstFabric?.name || "60x60 Cotton Cambric",
        design: "Plain",
        colour: "Grey",
        godown: godowns[0]?.name || "Main Godown",
        rack: "",
        grade: "A",
        costRate: 52,
        saleRate: 68,
        worker: "",
        shift: "Day",
        remarks: "",
      });
      setTakaModal(true);
    };

    const previewAvgWet = calculateTakaAverageWet(
      workspace?.takaAvgWeightBasis === "gross"
        ? Number(takaForm["grossWeight"] ?? takaForm["netWeight"] ?? 0)
        : Number(takaForm["netWeight"] ?? 0),
      Number(takaForm["meter"] ?? 0),
    );

    const handleSaveTaka = async (e: React.FormEvent) => {
      e.preventDefault();
      if (editTaka && editTaka.status === "Sold") {
        toast.error(`Taka "${editTaka.takaNumber}" Sold hai — ise edit nahi kar sakte.`);
        return;
      }
      try {
        await saveTaka({
          ...(editTaka ? { id: editTaka.id } : {}),
          takaNumber: String(takaForm["takaNumber"] || ""),
          takaDate: String(takaForm["takaDate"] || todayISO()),
          status: (takaForm["status"] as TakaStatus) || "In Stock",
          meter: Number(takaForm["meter"] ?? 0),
          netWeight: Number(takaForm["netWeight"] ?? 0),
          averageWet: previewAvgWet,
          ...(takaForm["machineNumber"]
            ? { machineNumber: String(takaForm["machineNumber"]) }
            : {}),
          ...(takaForm["beamNumber"] ? { beamNumber: String(takaForm["beamNumber"]) } : {}),
          ...(takaForm["quality"] ? { quality: String(takaForm["quality"]) } : {}),
          ...(takaForm["godown"] ? { godown: String(takaForm["godown"]) } : {}),
          details: {
            ...(takaForm["itemId"] ? { itemId: String(takaForm["itemId"]) } : {}),
            ...(takaForm["itemName"] ? { itemName: String(takaForm["itemName"]) } : {}),
            design: takaForm["design"] || "",
            colour: takaForm["colour"] || "",
            grossWeight: Number(takaForm["grossWeight"] ?? 0),
            tareWeight: Number(takaForm["tareWeight"] ?? 0),
            rack: takaForm["rack"] || "",
            grade: takaForm["grade"] || "A",
            costRate: Number(takaForm["costRate"] ?? 0),
            saleRate: Number(takaForm["saleRate"] ?? 0),
            worker: takaForm["worker"] || "",
            shift: takaForm["shift"] || "Day",
            remarks: takaForm["remarks"] || "",
          },
        });
        const matchedItem = resolveItemForTaka(masters, {
          quality: String(takaForm["quality"] || ""),
          details: { itemId: takaForm["itemId"], itemName: takaForm["itemName"] },
        });
        const weftPreview = appPrefs.autoDeductWeftYarnOnTaka
          ? calculateWeftYarnUsage(
              Number(takaForm["meter"] ?? 0),
              getWeftYarnRecipeForItem(matchedItem, masters),
            )
          : null;
        toast.success(
          weftPreview
            ? `Taka saved · Weft auto-less: -${formatNumber(weftPreview.deductQty, 3)} ${weftPreview.deductUnit} (${weftPreview.yarnItemName})`
            : "Taka saved",
        );
        setTakaModal(false);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to save Taka");
      }
    };

    const handleBulkGenerate = async (e: React.FormEvent) => {
      e.preventDefault();
      const targetMachine = bulkMachine.trim() || looms[0]?.code || "LM-01";
      const loadedBeam = findActiveBeamForMachine(beams, targetMachine);
      const selectedBulkItem = fabricItemsMaster.find((m) => m.id === bulkItemId);
      const effectiveQuality = selectedBulkItem?.name || bulkQuality;
      const startNum = takas.length + 1;
      const batchItems = Array.from({ length: Math.min(50, Math.max(1, bulkCount)) }, (_, i) => ({
        takaNumber: `TK-${String(startNum + i).padStart(4, "0")}`,
        takaDate: todayISO(),
        status: "In Stock" as TakaStatus,
        meter: bulkMeter,
        netWeight: bulkWeight,
        averageWet: calculateTakaAverageWet(bulkWeight, bulkMeter),
        machineNumber: targetMachine,
        ...(loadedBeam ? { beamNumber: loadedBeam.beamNumber } : {}),
        quality: effectiveQuality,
        godown: godowns[0]?.name || "Main Godown",
        details: {
          ...(selectedBulkItem
            ? { itemId: selectedBulkItem.id, itemName: selectedBulkItem.name }
            : {}),
          design: "Plain",
          colour: "Grey",
          grade: "A",
          grossWeight: bulkWeight,
        },
      }));
      try {
        const savedCount = await bulkSaveTakas(batchItems);
        const totalMtr = round2(savedCount * bulkMeter);
        const weftPreview = appPrefs.autoDeductWeftYarnOnTaka
          ? calculateWeftYarnUsage(totalMtr, getWeftYarnRecipeForItem(selectedBulkItem, masters))
          : null;
        toast.success(
          `Bulk created ${savedCount} Takas on ${targetMachine}${loadedBeam ? ` (Beam ${loadedBeam.beamNumber})` : ""}${weftPreview ? ` · Weft -${formatNumber(weftPreview.deductQty, 3)} ${weftPreview.deductUnit}` : ""}`,
        );
        setBulkTakaModal(false);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Bulk Taka save failed");
      }
    };

    const handleTakaCSV = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      const { rows } = parseCSV(text);
      const items = rows
        .filter((r) => r["Taka No"] || r["takaNumber"])
        .map((r) => {
          const mtr = Number(r["Meter"] || r["meter"] || 0);
          const wt = Number(r["Weight"] || r["netWeight"] || 0);
          return {
            takaNumber: r["Taka No"] || r["takaNumber"] || "",
            takaDate: r["Date"] || todayISO(),
            status: "In Stock" as TakaStatus,
            meter: mtr,
            netWeight: wt,
            averageWet: calculateTakaAverageWet(wt, mtr),
            quality: r["Quality"] || "",
            machineNumber: r["Machine"] || "",
            beamNumber: r["Beam"] || "",
            godown: r["Godown"] || "Main Godown",
            details: { design: r["Design"] || "", colour: r["Colour"] || "" },
          };
        });
      try {
        const cnt = await bulkSaveTakas(items);
        toast.success(`Imported ${cnt} Takas from CSV`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "CSV Taka import failed");
      } finally {
        e.target.value = "";
      }
    };

    const handleSplitTaka = async (e: React.FormEvent) => {
      e.preventDefault();
      if (splitTaka && splitTaka.status === "Sold") {
        toast.error(`Taka "${splitTaka.takaNumber}" Sold hai — ise split nahi kar sakte.`);
        return;
      }
      if (!splitTaka || splitMeter <= 0 || splitMeter >= splitTaka.meter) {
        toast.error("Split meter must be > 0 and less than original Taka meter");
        return;
      }
      const remMeter = round2(splitTaka.meter - splitMeter);
      const remWt = round2(Math.max(0, splitTaka.netWeight - splitWeight));
      try {
        await saveTaka({
          id: splitTaka.id,
          takaNumber: splitTaka.takaNumber,
          takaDate: splitTaka.takaDate,
          status: splitTaka.status,
          meter: remMeter,
          netWeight: remWt,
          averageWet: calculateTakaAverageWet(remWt, remMeter),
          ...(splitTaka.machineNumber ? { machineNumber: splitTaka.machineNumber } : {}),
          ...(splitTaka.beamNumber ? { beamNumber: splitTaka.beamNumber } : {}),
          ...(splitTaka.quality ? { quality: splitTaka.quality } : {}),
          ...(splitTaka.godown ? { godown: splitTaka.godown } : {}),
          details: { ...splitTaka.details, lastSplitDate: todayISO() },
        });
        await saveTaka({
          takaNumber: `${splitTaka.takaNumber}-S1`,
          takaDate: todayISO(),
          status: "In Stock",
          meter: splitMeter,
          netWeight: splitWeight,
          averageWet: calculateTakaAverageWet(splitWeight, splitMeter),
          ...(splitTaka.machineNumber ? { machineNumber: splitTaka.machineNumber } : {}),
          ...(splitTaka.beamNumber ? { beamNumber: splitTaka.beamNumber } : {}),
          ...(splitTaka.quality ? { quality: splitTaka.quality } : {}),
          ...(splitTaka.godown ? { godown: splitTaka.godown } : {}),
          details: { ...splitTaka.details, parentTaka: splitTaka.takaNumber },
        });
        toast.success(
          `Split ${splitTaka.takaNumber} into ${splitTaka.takaNumber} (${remMeter}m) & ${splitTaka.takaNumber}-S1 (${splitMeter}m)`,
        );
        setSplitTaka(null);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Split failed");
      }
    };

    const totalMtr = round2(filteredTakas.reduce((s, t) => s + t.meter, 0));
    const totalWt = round2(filteredTakas.reduce((s, t) => s + t.netWeight, 0));

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3 no-print">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Taka no, quality, beam, machine..."
              className="h-8 w-60 text-xs"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-8 rounded border bg-background px-2 text-xs"
            >
              <option value="all">All ({takas.length})</option>
              {TAKA_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <span className="text-xs text-muted-foreground font-mono">
              {filteredTakas.length} Takas · {formatNumber(totalMtr)} mtr · {formatNumber(totalWt)}{" "}
              kg
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <label className="inline-flex items-center gap-1 rounded border px-2.5 h-8 text-xs cursor-pointer hover:bg-muted">
              <FileUp className="h-3.5 w-3.5" /> CSV Import
              <input type="file" accept=".csv" className="hidden" onChange={handleTakaCSV} />
            </label>
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1"
              onClick={() =>
                downloadExcel(
                  "taka_register",
                  "Takas",
                  [
                    "Taka No",
                    "Date",
                    "Quality",
                    "Beam",
                    "Machine",
                    "mtr",
                    "Net Wt",
                    "Avg Wet",
                    "Status",
                  ],
                  filteredTakas.map((t) => [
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
                  title: "TAKA MANAGEMENT REGISTER",
                  companyName: workspace?.companyName,
                  accentHex: appPrefs.primaryColor,
                  headers: [
                    "Taka No",
                    "Date",
                    "Quality",
                    "Beam",
                    "Loom",
                    "mtr",
                    "Net Wt",
                    "Status",
                  ],
                  rows: filteredTakas.map((t) => [
                    t.takaNumber,
                    t.takaDate,
                    t.quality || "",
                    t.beamNumber || "",
                    t.machineNumber || "",
                    t.meter,
                    t.netWeight,
                    t.status,
                  ]),
                  filename: `takas_${todayISO()}`,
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
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() => {
                setBulkMachine(looms[0]?.code || "LM-01");
                setBulkTakaModal(true);
              }}
            >
              <Layers className="h-3.5 w-3.5 mr-1" /> Bulk Entry
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="h-8 text-xs gap-1"
              onClick={() => {
                const firstMDigits = normalizeMachineKey(looms[0]?.code || "");
                setScanSelectedItemId("");
                setScanDefaultQuality("");
                setScanRows([]);
                setQuickScanSerial(`TK-${String(takas.length + 1).padStart(4, "0")}`);
                setQuickScanMachine(firstMDigits);
                setQuickScanMeter("");
                setQuickBarcodeLine("");
                setScanTakaModal(true);
              }}
            >
              <ScanLine className="h-3.5 w-3.5" /> Scan to Add
            </Button>
            <Button size="sm" className="h-8 text-xs gap-1" onClick={openNewTaka}>
              <Plus className="h-3.5 w-3.5" /> New Taka
            </Button>
          </div>
        </div>

        <div className="rounded-lg border bg-card overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted/40 border-b text-muted-foreground">
              <tr>
                <th className="p-2.5 text-left">Taka No</th>
                <th className="p-2.5 text-left">Date</th>
                <th className="p-2.5 text-left">Quality / Design / Shade</th>
                <th className="p-2.5 text-left">Loom / Beam</th>
                <th className="p-2.5 text-right">mtr</th>
                <th className="p-2.5 text-right">Net Wt (kg)</th>
                <th className="p-2.5 text-right">Avg Wet (g/mtr)</th>
                <th className="p-2.5 text-right">Est. Profit</th>
                <th className="p-2.5 text-left">Status</th>
                <th className="p-2.5 text-right no-print">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredTakas.length === 0 ? (
                <tr>
                  <td colSpan={10} className="p-8 text-center text-muted-foreground">
                    No Taka records found.
                  </td>
                </tr>
              ) : (
                filteredTakas.map((t) => {
                  const costRate = Number(t.details["costRate"] ?? 0);
                  const saleRate = Number(t.details["saleRate"] ?? 0);
                  const estProfit = saleRate > 0 ? round2((saleRate - costRate) * t.meter) : 0;
                  return (
                    <tr key={t.id}>
                      <td className="p-2.5 font-mono font-medium">{t.takaNumber}</td>
                      <td className="p-2.5 font-mono">{t.takaDate}</td>
                      <td className="p-2.5">
                        <div>{t.quality || "—"}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {String(t.details["design"] || "")} · {String(t.details["colour"] || "")}
                        </div>
                      </td>
                      <td className="p-2.5 font-mono">
                        {t.machineNumber || "—"} / {t.beamNumber || "—"}
                      </td>
                      <td className="p-2.5 text-right font-mono">{formatNumber(t.meter)}</td>
                      <td className="p-2.5 text-right font-mono">{formatNumber(t.netWeight)}</td>
                      <td className="p-2.5 text-right font-mono">{formatNumber(t.averageWet)}</td>
                      <td className="p-2.5 text-right font-mono">
                        {estProfit !== 0 ? formatINR(estProfit) : "—"}
                      </td>
                      <td className="p-2.5">
                        <span
                          className={`inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold ${
                            t.status === "Delivered"
                              ? "bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                              : t.status === "Sold"
                                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                                : t.status === "Rejected" || t.status === "Damaged"
                                  ? "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300"
                                  : "bg-muted text-foreground"
                          }`}
                        >
                          {t.status}
                        </span>
                        {t.status === "Delivered" && Boolean(t.details["challanNumber"]) && (
                          <div className="text-[10px] text-muted-foreground mt-0.5">
                            {String(t.details["challanNumber"])}
                            {t.details["deliveredParty"]
                              ? ` · ${String(t.details["deliveredParty"])}`
                              : ""}
                          </div>
                        )}
                      </td>
                      <td className="p-2.5 text-right no-print whitespace-nowrap">
                        {t.status === "Sold" ? (
                          <span
                            className="inline-flex items-center rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                            title="Sold taka cannot be split, edited, or deleted"
                          >
                            Locked (Sold)
                          </span>
                        ) : (
                          <>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              title="Split Taka"
                              onClick={() => {
                                setSplitTaka(t);
                                setSplitMeter(round2(t.meter / 2));
                                setSplitWeight(round2(t.netWeight / 2));
                              }}
                            >
                              <Scissors className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              title="Edit Taka"
                              onClick={() => {
                                setEditTaka(t);
                                setTakaForm({ ...t, ...t.details });
                                setTakaModal(true);
                              }}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-destructive"
                              title="Delete Taka"
                              onClick={() =>
                                void deleteTaka(t.id).catch((err) =>
                                  toast.error(err instanceof Error ? err.message : "Delete failed"),
                                )
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Single Taka Dialog */}
        <Dialog open={takaModal} onOpenChange={setTakaModal}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {editTaka ? `Edit Taka ${editTaka.takaNumber}` : "Create Taka"}
              </DialogTitle>
            </DialogHeader>
            <form
              onSubmit={handleSaveTaka}
              className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs"
            >
              <div>
                <Label className="text-xs">Taka No *</Label>
                <Input
                  value={String(takaForm["takaNumber"] || "")}
                  onChange={(e) => setTakaForm((p) => ({ ...p, takaNumber: e.target.value }))}
                  required
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">Date *</Label>
                <Input
                  type="date"
                  value={String(takaForm["takaDate"] || todayISO())}
                  onChange={(e) => setTakaForm((p) => ({ ...p, takaDate: e.target.value }))}
                  required
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">Status</Label>
                <select
                  value={String(takaForm["status"] || "In Stock")}
                  onChange={(e) => setTakaForm((p) => ({ ...p, status: e.target.value }))}
                  className="h-8 w-full rounded border bg-background px-2 text-xs"
                >
                  {TAKA_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label className="text-xs">Item / Quality</Label>
                <select
                  value={String(takaForm["itemId"] || "")}
                  onChange={(e) => {
                    const it = fabricItemsMaster.find((m) => m.id === e.target.value);
                    setTakaForm((p) => ({
                      ...p,
                      itemId: it?.id || "",
                      itemName: it?.name || "",
                      ...(it ? { quality: it.name } : {}),
                    }));
                  }}
                  className="h-8 w-full rounded border bg-background px-2 text-xs"
                >
                  <option value="">-- Custom / Quality --</option>
                  {fabricItemsMaster.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label className="text-xs">Quality Label</Label>
                <Input
                  value={String(takaForm["quality"] || "")}
                  onChange={(e) => setTakaForm((p) => ({ ...p, quality: e.target.value }))}
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">mtr *</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={Number(takaForm["meter"] ?? 0)}
                  onChange={(e) => setTakaForm((p) => ({ ...p, meter: Number(e.target.value) }))}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">Net Weight (kg) *</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={Number(takaForm["netWeight"] ?? 0)}
                  onChange={(e) =>
                    setTakaForm((p) => ({ ...p, netWeight: Number(e.target.value) }))
                  }
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">Gross Weight (kg)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={Number(takaForm["grossWeight"] ?? 0)}
                  onChange={(e) =>
                    setTakaForm((p) => ({ ...p, grossWeight: Number(e.target.value) }))
                  }
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">
                  Auto Avg Wet ({workspace?.takaAvgWeightBasis || "net"})
                </Label>
                <Input
                  value={`${previewAvgWet} g/mtr`}
                  readOnly
                  className="h-8 text-xs font-mono bg-muted"
                />
              </div>
              <div>
                <Label className="text-xs">Machine / Loom</Label>
                <Input
                  value={String(takaForm["machineNumber"] || "")}
                  onChange={(e) => {
                    const nextM = e.target.value;
                    const matched = findActiveBeamForMachine(beams, nextM);
                    setTakaForm((p) => ({
                      ...p,
                      machineNumber: nextM,
                      beamNumber: matched?.beamNumber || "",
                    }));
                  }}
                  list="ll_taka_looms"
                  className="h-8 text-xs font-mono"
                />
                <datalist id="ll_taka_looms">
                  {looms.map((l) => (
                    <option key={l.id} value={l.code}>
                      {l.name}
                    </option>
                  ))}
                </datalist>
              </div>
              <div>
                <Label className="text-xs">Beam No (Auto-less mtr)</Label>
                <select
                  value={String(takaForm["beamNumber"] || "")}
                  onChange={(e) => setTakaForm((p) => ({ ...p, beamNumber: e.target.value }))}
                  className="h-8 w-full rounded border bg-background px-2 text-xs font-mono"
                >
                  <option value="">-- No Beam --</option>
                  {beams.map((b) => (
                    <option key={b.id} value={b.beamNumber}>
                      {b.beamNumber} ({formatNumber(b.currentMeter)} mtr rem)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label className="text-xs">Design</Label>
                <Input
                  value={String(takaForm["design"] || "")}
                  onChange={(e) => setTakaForm((p) => ({ ...p, design: e.target.value }))}
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Colour</Label>
                <Input
                  value={String(takaForm["colour"] || "")}
                  onChange={(e) => setTakaForm((p) => ({ ...p, colour: e.target.value }))}
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Grade</Label>
                <Input
                  value={String(takaForm["grade"] || "A")}
                  onChange={(e) => setTakaForm((p) => ({ ...p, grade: e.target.value }))}
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Cost Rate / mtr</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={Number(takaForm["costRate"] ?? 0)}
                  onChange={(e) => setTakaForm((p) => ({ ...p, costRate: Number(e.target.value) }))}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">Sale Rate / mtr</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={Number(takaForm["saleRate"] ?? 0)}
                  onChange={(e) => setTakaForm((p) => ({ ...p, saleRate: Number(e.target.value) }))}
                  className="h-8 text-xs font-mono"
                />
              </div>
              {(() => {
                const matchedItem = resolveItemForTaka(masters, {
                  quality: String(takaForm["quality"] || ""),
                  details: { itemId: takaForm["itemId"], itemName: takaForm["itemName"] },
                });
                const recipe = getWeftYarnRecipeForItem(matchedItem, masters);
                const previewWeft = calculateWeftYarnUsage(Number(takaForm["meter"] ?? 0), recipe);
                const matchedBeam = beams.find(
                  (b) =>
                    b.beamNumber.trim().toLowerCase() ===
                    String(takaForm["beamNumber"] || "")
                      .trim()
                      .toLowerCase(),
                );
                if (!previewWeft && !matchedBeam) return null;
                return (
                  <div className="col-span-2 sm:col-span-4 rounded border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/40 dark:bg-indigo-950/20 px-2.5 py-1.5 text-[11px] font-mono space-y-0.5">
                    {matchedBeam && (
                      <div>
                        Beam ({matchedBeam.beamNumber}): {formatNumber(matchedBeam.currentMeter)} −{" "}
                        {formatNumber(Number(takaForm["meter"] ?? 0))} ={" "}
                        <strong>
                          {formatNumber(
                            Math.max(0, matchedBeam.currentMeter - Number(takaForm["meter"] ?? 0)),
                          )}{" "}
                          mtr
                        </strong>
                      </div>
                    )}
                    {previewWeft && appPrefs.autoDeductWeftYarnOnTaka ? (
                      <div className="text-indigo-800 dark:text-indigo-200">
                        Weft Auto-Less ({previewWeft.yarnItemName}):{" "}
                        <strong>{formatNumber(previewWeft.totalKg, 3)} kg</strong>
                        {previewWeft.isCartonConverted ? (
                          <>
                            {" "}
                            ={" "}
                            <strong>
                              {formatNumber(previewWeft.cartonsUsed, 3)} {previewWeft.deductUnit}
                            </strong>
                          </>
                        ) : null}{" "}
                        from {previewWeft.source === "store" ? "Store Room" : "Stock Ledger"}
                      </div>
                    ) : null}
                  </div>
                );
              })()}
              <div className="col-span-2 sm:col-span-4 flex justify-end gap-2 border-t pt-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setTakaModal(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  Save Taka
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>

        {/* Bulk Taka Dialog */}
        <Dialog open={bulkTakaModal} onOpenChange={setBulkTakaModal}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Bulk Taka Generator</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleBulkGenerate} className="space-y-3 text-xs">
              <div>
                <Label className="text-xs">Number of Takas (max 50)</Label>
                <Input
                  type="number"
                  min={1}
                  max={50}
                  value={bulkCount}
                  onChange={(e) => setBulkCount(Number(e.target.value))}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">Fabric Item (for Weft Auto-Less)</Label>
                <select
                  value={bulkItemId}
                  onChange={(e) => {
                    const it = fabricItemsMaster.find((m) => m.id === e.target.value);
                    setBulkItemId(e.target.value);
                    if (it) setBulkQuality(it.name);
                  }}
                  className="h-8 w-full rounded border bg-background px-2 text-xs"
                >
                  <option value="">-- Select Item (Optional) --</option>
                  {fabricItemsMaster.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label className="text-xs">Quality</Label>
                <Input
                  value={bulkQuality}
                  onChange={(e) => setBulkQuality(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs">mtr Each</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={bulkMeter}
                    onChange={(e) => setBulkMeter(Number(e.target.value))}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs">Net Wt Each (kg)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={bulkWeight}
                    onChange={(e) => setBulkWeight(Number(e.target.value))}
                    className="h-8 text-xs font-mono"
                  />
                </div>
              </div>
              <div>
                <Label className="text-xs">Machine / Loom (Auto-links Loaded Beam)</Label>
                <Input
                  value={bulkMachine}
                  onChange={(e) => setBulkMachine(e.target.value)}
                  list="ll_bulk_looms"
                  placeholder="LM-01"
                  className="h-8 text-xs font-mono"
                />
                <datalist id="ll_bulk_looms">
                  {looms.map((l) => (
                    <option key={l.id} value={l.code}>
                      {l.name}
                    </option>
                  ))}
                </datalist>
                {(() => {
                  const matched = findActiveBeamForMachine(beams, bulkMachine);
                  const totalBulkMtr = round2(Math.min(50, Math.max(1, bulkCount)) * bulkMeter);
                  const selItem = fabricItemsMaster.find((m) => m.id === bulkItemId);
                  const weftPrev = appPrefs.autoDeductWeftYarnOnTaka
                    ? calculateWeftYarnUsage(
                        totalBulkMtr,
                        getWeftYarnRecipeForItem(selItem, masters),
                      )
                    : null;
                  return (
                    <div className="mt-1 space-y-0.5 text-[11px] font-mono">
                      <div
                        className={
                          matched
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-amber-700 dark:text-amber-400"
                        }
                      >
                        {matched
                          ? `Linked Beam: ${matched.beamNumber} (${formatNumber(matched.currentMeter)} − ${formatNumber(totalBulkMtr)} = ${formatNumber(Math.max(0, matched.currentMeter - totalBulkMtr))} mtr)`
                          : "Is machine par koi active beam loaded nahi hai"}
                      </div>
                      {weftPrev && (
                        <div className="text-indigo-700 dark:text-indigo-300">
                          Weft Auto-Less ({weftPrev.yarnItemName}):{" "}
                          {formatNumber(weftPrev.totalKg, 3)} kg
                          {weftPrev.isCartonConverted
                            ? ` (${formatNumber(weftPrev.cartonsUsed, 3)} ${weftPrev.deductUnit})`
                            : ""}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setBulkTakaModal(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  Generate {bulkCount} Takas
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>

        {/* Split Taka Dialog */}
        <Dialog open={!!splitTaka} onOpenChange={(o) => !o && setSplitTaka(null)}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Split Taka {splitTaka?.takaNumber}</DialogTitle>
            </DialogHeader>
            {splitTaka && (
              <form onSubmit={handleSplitTaka} className="space-y-3 text-xs">
                <div className="text-muted-foreground">
                  Original: {splitTaka.meter} mtr · {splitTaka.netWeight} kg
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs">Child Taka mtr</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={splitMeter}
                      onChange={(e) => setSplitMeter(Number(e.target.value))}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Child Taka Weight (kg)</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={splitWeight}
                      onChange={(e) => setSplitWeight(Number(e.target.value))}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setSplitTaka(null)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="sm">
                    Confirm Split
                  </Button>
                </div>
              </form>
            )}
          </DialogContent>
        </Dialog>

        {/* Scan to Add Taka Dialog (Serial No, Machine No, Meter -> Auto Less from Beam Meter) */}
        <Dialog open={scanTakaModal} onOpenChange={setScanTakaModal}>
          <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <ScanLine className="h-4 w-4 text-primary" />
                Scan to Add Takas (Serial No, Machine No, mtr &rarr; Beam Less)
              </DialogTitle>
            </DialogHeader>
            {(() => {
              const normalizeMachineDigits = (raw?: string): string => normalizeMachineKey(raw);

              const scanItemOptions = itemsMaster.filter((m) => m.subType !== "store");
              const selectedScanItem =
                scanItemOptions.find((m) => m.id === scanSelectedItemId) ?? null;
              const selectedScanItemName = selectedScanItem ? selectedScanItem.name : "";
              const loomDigitOptions = Array.from(
                new Set(
                  [
                    ...looms.map((l) => normalizeMachineDigits(l.code)),
                    ...beams.map((b) => normalizeMachineDigits(b.machineNumber)),
                  ].filter(Boolean),
                ),
              ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

              const findBestBeamForMachine = (machineNo: string): string =>
                findActiveBeamForMachine(beams, machineNo)?.beamNumber || "";

              const activeMachineBeamPairs = loomDigitOptions
                .map((mKey) => ({
                  machineKey: mKey,
                  beam: findActiveBeamForMachine(beams, mKey),
                }))
                .filter((p) => Boolean(p.beam));

              const handleScanSlipFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setScanningTaka(true);
                try {
                  const result = await scanDocumentFile(file, "taka_slip", appPrefs.geminiModel);
                  if (result.rows.length === 0) {
                    toast.error("No Taka rows detected in the document. Try a clearer image.");
                    return;
                  }
                  const mapped = result.rows.map((r) => {
                    const cleanM = normalizeMachineDigits(r.machineNo || quickScanMachine);
                    const machineBeam = findBestBeamForMachine(cleanM);
                    return {
                      serialNo: r.serialNo,
                      machineNo: cleanM,
                      meter: r.meter,
                      netWeight: r.netWeight,
                      // Strictly count under the beam loaded on this machine!
                      beamNo: machineBeam || r.beamNo || "",
                      quality: selectedScanItemName || scanDefaultQuality,
                    };
                  });
                  setScanRows((prev) => [...prev, ...mapped]);
                  toast.success(
                    `Scanned ${mapped.length} Taka entries (auto-linked machine-wise to loaded beams)`,
                  );
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Failed to scan Taka slip");
                } finally {
                  setScanningTaka(false);
                  e.target.value = "";
                }
              };

              const handleQuickScanAdd = () => {
                const rawBarcode = quickBarcodeLine.trim();
                if (rawBarcode) {
                  const parts = rawBarcode.split(/[\s,|;]+/).filter(Boolean);
                  if (parts.length >= 3) {
                    const sNo = parts[0]!;
                    const mNo = normalizeMachineDigits(parts[1]!);
                    const mtr = round2(Number(parts[2]));
                    const bNo = findBestBeamForMachine(mNo) || parts[3] || "";
                    if (Number.isFinite(mtr) && mtr > 0) {
                      setScanRows((prev) => [
                        ...prev,
                        {
                          serialNo: sNo,
                          machineNo: mNo,
                          meter: mtr,
                          netWeight: 0,
                          beamNo: bNo,
                          quality: selectedScanItemName || scanDefaultQuality,
                        },
                      ]);
                      setQuickBarcodeLine("");
                      return;
                    }
                  }
                }
                const sNo = quickScanSerial.trim();
                const mNo = normalizeMachineDigits(quickScanMachine);
                const mtr = round2(Number(quickScanMeter));
                if (!sNo || !Number.isFinite(mtr) || mtr <= 0) {
                  toast.error("Enter valid Serial No and mtr");
                  return;
                }
                setScanRows((prev) => [
                  ...prev,
                  {
                    serialNo: sNo,
                    machineNo: mNo,
                    meter: mtr,
                    netWeight: 0,
                    beamNo: findBestBeamForMachine(mNo),
                    quality: selectedScanItemName || scanDefaultQuality,
                  },
                ]);
                const numMatch = sNo.match(/^(.*?)(\d+)$/);
                if (numMatch) {
                  const nextNum = String(Number(numMatch[2]) + 1).padStart(
                    numMatch[2]!.length,
                    "0",
                  );
                  setQuickScanSerial(`${numMatch[1]}${nextNum}`);
                }
                setQuickScanMeter("");
              };

              const beamDeductionSummary = (() => {
                const map = new Map<
                  string,
                  {
                    beamNo: string;
                    machines: string[];
                    takaCount: number;
                    current: number;
                    less: number;
                    after: number;
                  }
                >();
                for (const row of scanRows) {
                  const resolvedBeamNo = row.beamNo.trim() || findBestBeamForMachine(row.machineNo);
                  if (!resolvedBeamNo || row.meter <= 0) continue;
                  const bm = beams.find(
                    (b) => b.beamNumber.trim().toLowerCase() === resolvedBeamNo.toLowerCase(),
                  );
                  if (!bm) continue;
                  const mLabel = normalizeMachineDigits(row.machineNo || bm.machineNumber);
                  const prev = map.get(bm.id) ?? {
                    beamNo: bm.beamNumber,
                    machines: [],
                    takaCount: 0,
                    current: bm.currentMeter,
                    less: 0,
                    after: bm.currentMeter,
                  };
                  if (mLabel && !prev.machines.includes(mLabel)) prev.machines.push(mLabel);
                  prev.takaCount += 1;
                  prev.less = round2(prev.less + row.meter);
                  prev.after = Math.max(0, round2(prev.current - prev.less));
                  map.set(bm.id, prev);
                }
                return [...map.values()].sort((a, b) =>
                  (a.machines[0] || a.beamNo).localeCompare(b.machines[0] || b.beamNo, undefined, {
                    numeric: true,
                  }),
                );
              })();

              const unlinkedScanRows = scanRows.filter(
                (r) =>
                  r.serialNo.trim() &&
                  r.meter > 0 &&
                  !(r.beamNo.trim() || findBestBeamForMachine(r.machineNo)),
              );

              const handleConfirmScannedTakas = async () => {
                if (!selectedScanItem) {
                  toast.error("Select an Item first before saving Takas");
                  return;
                }
                const valid = scanRows.filter((r) => r.serialNo.trim() && r.meter > 0);
                if (valid.length === 0) {
                  toast.error("Add or scan at least one valid Taka row");
                  return;
                }
                const commonQuality = selectedScanItem.name;
                const linkedBeamsSet = new Set<string>();
                try {
                  const saved = await bulkSaveTakas(
                    valid.map((r) => {
                      const cleanMachine = normalizeMachineDigits(r.machineNo);
                      const resolvedBeam = r.beamNo.trim() || findBestBeamForMachine(cleanMachine);
                      if (resolvedBeam) linkedBeamsSet.add(resolvedBeam.toLowerCase());
                      return {
                        takaNumber: r.serialNo.trim(),
                        takaDate: todayISO(),
                        status: "In Stock" as TakaStatus,
                        meter: round2(r.meter),
                        netWeight: round2(r.netWeight),
                        averageWet: calculateTakaAverageWet(r.netWeight, r.meter),
                        ...(cleanMachine ? { machineNumber: cleanMachine } : {}),
                        ...(resolvedBeam ? { beamNumber: resolvedBeam } : {}),
                        quality: commonQuality,
                        godown: godowns[0]?.name || "Main Godown",
                        details: {
                          source: "scan",
                          itemId: selectedScanItem.id,
                          itemName: selectedScanItem.name,
                          grossWeight: round2(r.netWeight),
                        },
                      };
                    }),
                  );
                  const totalScanMtr = round2(valid.reduce((s, r) => s + Number(r.meter || 0), 0));
                  const scanWeftPreview = appPrefs.autoDeductWeftYarnOnTaka
                    ? calculateWeftYarnUsage(
                        totalScanMtr,
                        getWeftYarnRecipeForItem(selectedScanItem, masters),
                      )
                    : null;
                  toast.success(
                    `Saved ${saved} Taka(s) as "${commonQuality}" — ${linkedBeamsSet.size} Beam(s) updated${scanWeftPreview ? ` · Weft -${formatNumber(scanWeftPreview.deductQty, 3)} ${scanWeftPreview.deductUnit} (${scanWeftPreview.yarnItemName})` : ""}`,
                  );
                  if (unlinkedScanRows.length > 0) {
                    toast.warning(
                      `${unlinkedScanRows.length} taka(s) saved without beam because no active beam was loaded on their machine.`,
                    );
                  }
                  setScanTakaModal(false);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Failed to save scanned Takas");
                }
              };

              return (
                <div className="space-y-4 text-xs">
                  {/* Document/Camera Scan + Machine-wise Active Beam Map + Item Selector */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg border bg-muted/30 p-3">
                    <div>
                      <Label className="text-[11px]">Camera / Slip Photo / PDF Scan</Label>
                      {appPrefs.enableAiScan ? (
                        <label className="mt-1 flex h-9 cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-primary/50 bg-background px-3 text-xs font-medium text-primary hover:bg-primary/5">
                          {scanningTaka ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Scanning Slip...
                            </>
                          ) : (
                            <>
                              <Camera className="h-3.5 w-3.5" /> Scan Taka Slip / Photo / PDF
                            </>
                          )}
                          <input
                            type="file"
                            accept="image/*,.pdf"
                            capture="environment"
                            className="hidden"
                            disabled={scanningTaka}
                            onChange={(e) => void handleScanSlipFile(e)}
                          />
                        </label>
                      ) : (
                        <div className="mt-1 flex h-9 items-center justify-center rounded-md border bg-background px-3 text-[11px] text-muted-foreground">
                          AI Photo Scan off in Settings — use quick entry below
                        </div>
                      )}
                    </div>
                    <div>
                      <Label className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        Beam Linking Mode (Machine-wise Auto)
                      </Label>
                      <div className="mt-1 min-h-[36px] rounded border bg-background px-2 py-1 text-[10px] font-mono leading-relaxed">
                        {activeMachineBeamPairs.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {activeMachineBeamPairs.map((pair) => (
                              <span
                                key={pair.machineKey}
                                className="rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-1.5 py-0.5 text-emerald-800 dark:text-emerald-300"
                              >
                                M{pair.machineKey}&rarr;{pair.beam!.beamNumber}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-amber-700 dark:text-amber-400">
                            Kisi machine par active beam loaded nahi hai — Beam tab se machine set
                            karein.
                          </span>
                        )}
                      </div>
                    </div>
                    <div>
                      <Label className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                        Select Item * (All Takas same)
                      </Label>
                      <select
                        value={scanSelectedItemId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setScanSelectedItemId(nextId);
                          const found = scanItemOptions.find((m) => m.id === nextId);
                          const nextName = found ? found.name : "";
                          setScanDefaultQuality(nextName);
                          setScanRows((prev) => prev.map((row) => ({ ...row, quality: nextName })));
                        }}
                        className={`mt-1 h-9 w-full rounded border bg-background px-2 text-xs font-medium ${
                          !scanSelectedItemId ? "border-rose-500 ring-1 ring-rose-300" : ""
                        }`}
                      >
                        <option value="">-- Select Item (Required) --</option>
                        {scanItemOptions.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name} ({item.code})
                          </option>
                        ))}
                      </select>
                      {!scanSelectedItemId && (
                        <div className="mt-0.5 text-[10px] text-rose-600 font-medium">
                          Item select karne ke baad hi Taka save honge.
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Handheld Barcode / Fast Manual Scan Row */}
                  <div className="rounded-lg border p-3 space-y-2">
                    <div className="text-[11px] font-medium text-muted-foreground">
                      Barcode / Rapid Scan Input (Serial No + Machine No + mtr)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                      <div className="col-span-2 sm:col-span-2">
                        <Label className="text-[11px]">Barcode String (Serial Machine mtr)</Label>
                        <Input
                          value={quickBarcodeLine}
                          onChange={(e) => setQuickBarcodeLine(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleQuickScanAdd();
                            }
                          }}
                          placeholder="e.g. TK-0101 1 118.50"
                          className="h-8 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <Label className="text-[11px]">Serial No</Label>
                        <Input
                          value={quickScanSerial}
                          onChange={(e) => setQuickScanSerial(e.target.value)}
                          className="h-8 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <Label className="text-[11px]">Machine No (Only #)</Label>
                        <Input
                          value={quickScanMachine}
                          onChange={(e) =>
                            setQuickScanMachine(normalizeMachineDigits(e.target.value))
                          }
                          inputMode="numeric"
                          placeholder="1, 3, 21..."
                          list="ll_scan_looms"
                          className="h-8 text-xs font-mono"
                        />
                        <datalist id="ll_scan_looms">
                          {loomDigitOptions.map((num) => (
                            <option key={num} value={num} />
                          ))}
                        </datalist>
                      </div>
                      <div>
                        <Label className="text-[11px]">mtr *</Label>
                        <Input
                          type="number"
                          step="0.01"
                          value={quickScanMeter}
                          onChange={(e) => setQuickScanMeter(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleQuickScanAdd();
                            }
                          }}
                          placeholder="120.5"
                          className="h-8 text-xs font-mono"
                        />
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 text-xs"
                        onClick={handleQuickScanAdd}
                      >
                        <Plus className="h-3.5 w-3.5 mr-1" /> Add Row
                      </Button>
                    </div>
                  </div>

                  {/* Scanned Taka Preview & Edit Table */}
                  <div className="rounded border overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/40 border-b text-muted-foreground">
                        <tr>
                          <th className="p-2 text-left min-w-[165px] w-[180px]">Taka No *</th>
                          <th className="p-2 text-left w-[72px]">Mach #</th>
                          <th className="p-2 text-right w-[88px]">mtr *</th>
                          <th className="p-2 text-right w-[80px]">Wt (kg)</th>
                          <th className="p-2 text-left min-w-[130px]">Beam No</th>
                          <th className="p-2 text-left min-w-[120px]">Item (Same)</th>
                          <th className="p-2 w-8"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {scanRows.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="p-6 text-center text-muted-foreground">
                              Upload/capture a Taka slip or scan a barcode above to queue Takas.
                            </td>
                          </tr>
                        ) : (
                          scanRows.map((row, idx) => (
                            <tr key={idx}>
                              <td className="p-1.5 min-w-[165px]">
                                <Input
                                  value={row.serialNo}
                                  onChange={(e) =>
                                    setScanRows((p) =>
                                      p.map((x, i) =>
                                        i === idx ? { ...x, serialNo: e.target.value } : x,
                                      ),
                                    )
                                  }
                                  className="h-8 min-w-[155px] w-full text-xs font-mono font-semibold"
                                />
                              </td>
                              <td className="p-1.5 w-[72px]">
                                <Input
                                  value={row.machineNo}
                                  inputMode="numeric"
                                  placeholder="1"
                                  onChange={(e) => {
                                    const cleanM = normalizeMachineDigits(e.target.value);
                                    const machineBeam = findBestBeamForMachine(cleanM);
                                    setScanRows((p) =>
                                      p.map((x, i) =>
                                        i === idx
                                          ? {
                                              ...x,
                                              machineNo: cleanM,
                                              beamNo: machineBeam,
                                            }
                                          : x,
                                      ),
                                    );
                                  }}
                                  className="h-8 w-full text-xs font-mono text-center"
                                />
                              </td>
                              <td className="p-1.5">
                                <Input
                                  type="number"
                                  step="0.01"
                                  value={row.meter}
                                  onChange={(e) =>
                                    setScanRows((p) =>
                                      p.map((x, i) =>
                                        i === idx ? { ...x, meter: Number(e.target.value) } : x,
                                      ),
                                    )
                                  }
                                  className="h-7 text-xs font-mono text-right"
                                />
                              </td>
                              <td className="p-1.5">
                                <Input
                                  type="number"
                                  step="0.01"
                                  value={row.netWeight}
                                  onChange={(e) =>
                                    setScanRows((p) =>
                                      p.map((x, i) =>
                                        i === idx ? { ...x, netWeight: Number(e.target.value) } : x,
                                      ),
                                    )
                                  }
                                  className="h-7 text-xs font-mono text-right"
                                />
                              </td>
                              <td className="p-1.5">
                                <select
                                  value={row.beamNo}
                                  onChange={(e) =>
                                    setScanRows((p) =>
                                      p.map((x, i) =>
                                        i === idx ? { ...x, beamNo: e.target.value } : x,
                                      ),
                                    )
                                  }
                                  className="h-7 w-full rounded border bg-background px-1.5 text-xs font-mono"
                                >
                                  <option value="">-- Select Beam --</option>
                                  {beams.map((b) => (
                                    <option key={b.id} value={b.beamNumber}>
                                      {b.beamNumber} ({formatNumber(b.currentMeter)} mtr)
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="p-1.5">
                                <div className="h-8 flex items-center rounded border bg-muted/40 px-2 text-[11px] font-medium truncate">
                                  {selectedScanItemName || (
                                    <span className="text-rose-600">Select Item *</span>
                                  )}
                                </div>
                              </td>
                              <td className="p-1.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => setScanRows((p) => p.filter((_, i) => i !== idx))}
                                  className="text-destructive hover:opacity-80"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Machine-wise Beam Meter Deduction Preview */}
                  {(beamDeductionSummary.length > 0 || unlinkedScanRows.length > 0) && (
                    <div className="rounded-md border bg-muted/20 p-3 space-y-2">
                      <div className="text-[11px] font-semibold text-foreground">
                        Machine-wise Beam Production &amp; mtr Auto-Less Preview
                      </div>
                      {beamDeductionSummary.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {beamDeductionSummary.map((b) => (
                            <div
                              key={b.beamNo}
                              className="flex flex-wrap items-center justify-between gap-1 rounded border bg-background px-2.5 py-1.5 font-mono text-[11px]"
                            >
                              <span className="font-semibold">
                                {b.machines.length > 0 ? `M${b.machines.join(",M")} → ` : ""}
                                {b.beamNo}{" "}
                                <span className="font-normal text-muted-foreground">
                                  ({b.takaCount} taka)
                                </span>
                              </span>
                              <span>
                                {formatNumber(b.current)} &minus; {formatNumber(b.less)} ={" "}
                                <strong className="text-primary">
                                  {formatNumber(b.after)} mtr
                                </strong>
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                      {unlinkedScanRows.length > 0 && (
                        <div className="rounded border border-amber-300 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-800 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">
                          {unlinkedScanRows.length} row(s) par koi active beam nahi mila (machine:{" "}
                          {Array.from(
                            new Set(
                              unlinkedScanRows.map((r) =>
                                r.machineNo ? `M${r.machineNo}` : "Blank",
                              ),
                            ),
                          ).join(", ")}
                          ). Beam tab me us machine par beam load karein ya row me manually select
                          karein.
                        </div>
                      )}
                    </div>
                  )}

                  {/* Total Meter-wise Weft Yarn Store Room Auto-Deduction Preview */}
                  {(() => {
                    const totalM = round2(
                      scanRows
                        .filter((r) => r.serialNo.trim() && r.meter > 0)
                        .reduce((s, r) => s + Number(r.meter || 0), 0),
                    );
                    if (totalM <= 0 || !selectedScanItem) return null;
                    const recipe = getWeftYarnRecipeForItem(selectedScanItem, masters);
                    const weftPrev = calculateWeftYarnUsage(totalM, recipe);
                    if (!weftPrev) {
                      return (
                        <div className="rounded-md border border-dashed bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground">
                          Item &ldquo;{selectedScanItem.name}&rdquo; ({formatNumber(totalM)} mtr) ke
                          liye weft yarn recipe set nahi hai. Store Room &rarr; Weft Setup ya Item
                          Master me set karein.
                        </div>
                      );
                    }
                    return (
                      <div className="rounded-md border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/40 dark:bg-indigo-950/20 px-3 py-2 text-[11px] font-mono space-y-0.5">
                        <div className="font-sans font-semibold text-indigo-900 dark:text-indigo-200">
                          Total Meter-wise Weft Yarn Auto-Less Preview (
                          {weftPrev.source === "store" ? "Store Room" : "Stock Ledger"})
                        </div>
                        <div>
                          {formatNumber(totalM)} mtr ({selectedScanItem.name}) &rarr;{" "}
                          <strong>{formatNumber(weftPrev.totalKg, 3)} kg</strong>{" "}
                          {weftPrev.yarnItemName}
                          {weftPrev.isCartonConverted ? (
                            <>
                              {" "}
                              &divide; {weftPrev.kgPerCarton} kg/ctn ={" "}
                              <strong className="text-indigo-700 dark:text-indigo-300">
                                {formatNumber(weftPrev.cartonsUsed, 3)} {weftPrev.deductUnit}
                              </strong>
                            </>
                          ) : null}
                        </div>
                      </div>
                    );
                  })()}

                  <div className="flex justify-end gap-2 border-t pt-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setScanTakaModal(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={scanRows.length === 0 || !selectedScanItem}
                      onClick={() => void handleConfirmScannedTakas()}
                    >
                      Save {scanRows.length} Takas, Less Beam &amp; Weft
                    </Button>
                  </div>
                </div>
              );
            })()}
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  // =========================================================================
  // STOCK & INVENTORY
  // =========================================================================
  if (mode === "stock") {
    const inStockTakas = takas.filter((t) =>
      ["In Stock", "Approved", "Produced", "Quality Checking"].includes(t.status),
    );
    const totalTakaStockCount = inStockTakas.length;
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
    const takaQualitySummary = [...takaQualityMap.values()].sort((a, b) => b.meters - a.meters);

    const itemSummaries = itemsMaster
      .filter((it) =>
        stockCategory === "all"
          ? true
          : String(it.details["category"] || "Grey Fabric Stock") === stockCategory,
      )
      .filter((it) =>
        !search.trim()
          ? true
          : it.name.toLowerCase().includes(search.toLowerCase()) ||
            it.code.toLowerCase().includes(search.toLowerCase()),
      )
      .map((it) => {
        const opening = Number(it.details["openingStock"] ?? 0);
        const movements = stockLedger.filter((s) => s.itemId === it.id);
        const totalIn = round2(movements.reduce((s, m) => s + m.stockIn, 0));
        const totalOut = round2(movements.reduce((s, m) => s + m.stockOut, 0));
        const closing = itemStockMap.get(it.id) ?? opening;
        const rate = Number(it.details["purchaseRate"] ?? 0);
        const minStock = Number(it.details["minStock"] ?? 0);
        const maxStock = Number(it.details["maxStock"] ?? 0);
        const itemNameKey = it.name.trim().toLowerCase();
        const itemQualKey = String(it.details["quality"] || "")
          .trim()
          .toLowerCase();
        const matchedTakas = inStockTakas.filter((t) => {
          const tQual = (t.quality || "").trim().toLowerCase();
          if (!tQual) return false;
          return tQual === itemNameKey || (itemQualKey !== "" && tQual === itemQualKey);
        });
        const takaCount = matchedTakas.length;
        const takaMeters = round2(matchedTakas.reduce((s, t) => s + Number(t.meter || 0), 0));
        return {
          item: it,
          category: String(it.details["category"] || "Grey Fabric Stock"),
          unit: formatUnitLabel(it.details["unit"] || "mtr"),
          opening,
          totalIn,
          totalOut,
          closing,
          takaCount,
          takaMeters,
          rate,
          value: round2(closing * rate),
          minStock,
          maxStock,
          isLow: minStock > 0 && closing > 0 && closing <= minStock,
          isOut: closing <= 0,
        };
      });

    const sortedLedger = [...stockLedger].sort((a, b) => b.entryDate.localeCompare(a.entryDate));
    const alerts = itemSummaries.filter((s) => s.isLow || s.isOut);

    return (
      <div className="space-y-4">
        {/* Shared Taka Production Stock KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded-lg border bg-cyan-50/70 dark:bg-cyan-950/30 border-cyan-200 dark:border-cyan-800/60 p-2.5">
            <div className="text-[11px] font-medium text-cyan-800 dark:text-cyan-200">
              Taka Stock (Total mtr)
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-cyan-900 dark:text-cyan-100">
              {formatNumber(totalTakaStockMeters)} mtr
            </div>
          </div>
          <div className="rounded-lg border bg-teal-50/70 dark:bg-teal-950/30 border-teal-200 dark:border-teal-800/60 p-2.5">
            <div className="text-[11px] font-medium text-teal-800 dark:text-teal-200">
              Taka Stock Count
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-teal-900 dark:text-teal-100">
              {totalTakaStockCount} taka
            </div>
          </div>
          <div className="rounded-lg border bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800/60 p-2.5">
            <div className="text-[11px] font-medium text-indigo-800 dark:text-indigo-200">
              Taka Stock Net Wt
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-indigo-900 dark:text-indigo-100">
              {formatNumber(totalTakaStockWeight)} kg
            </div>
          </div>
          <div className="rounded-lg border bg-card p-2.5">
            <div className="text-[11px] font-medium text-muted-foreground">Total Stock Items</div>
            <div className="text-lg font-bold font-mono tabular-nums">{itemSummaries.length}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3 no-print">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={stockTab === "summary" ? "default" : "outline"}
              size="sm"
              className="h-8 text-xs"
              onClick={() => setStockTab("summary")}
            >
              Stock Summary ({itemSummaries.length})
            </Button>
            <Button
              variant={stockTab === "ledger" ? "default" : "outline"}
              size="sm"
              className="h-8 text-xs"
              onClick={() => setStockTab("ledger")}
            >
              Inventory Ledger ({sortedLedger.length})
            </Button>
            <Button
              variant={stockTab === "alerts" ? "destructive" : "outline"}
              size="sm"
              className="h-8 text-xs gap-1"
              onClick={() => setStockTab("alerts")}
            >
              <AlertTriangle className="h-3.5 w-3.5" /> Reorder / Out Alerts ({alerts.length})
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={stockCategory}
              onChange={(e) => setStockCategory(e.target.value)}
              className="h-8 rounded border bg-background px-2 text-xs"
            >
              <option value="all">All Stock Categories</option>
              {STOCK_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <span className="text-xs text-muted-foreground">
              Valuation: {workspace?.stockValuationMethod || "WEIGHTED_AVERAGE"}
            </span>
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1"
              onClick={() =>
                downloadExcel(
                  "stock_valuation",
                  "Stock",
                  [
                    "Code",
                    "Item",
                    "Category",
                    "Opening",
                    "In",
                    "Out",
                    "Closing",
                    "Unit",
                    "Taka Count",
                    "Taka mtr",
                    "Rate",
                    "Value",
                  ],
                  itemSummaries.map((s) => [
                    s.item.code,
                    s.item.name,
                    s.category,
                    s.opening,
                    s.totalIn,
                    s.totalOut,
                    s.closing,
                    s.unit,
                    s.takaCount,
                    s.takaMeters,
                    s.rate,
                    s.value,
                  ]),
                )
              }
            >
              <Download className="h-3.5 w-3.5" /> Excel
            </Button>
          </div>
        </div>

        {(stockTab === "summary" || stockTab === "alerts") && (
          <div className="space-y-4">
            {/* Taka Production Stock Quality-wise Table */}
            <div className="rounded-lg border border-cyan-200 dark:border-cyan-800/60 bg-card overflow-x-auto">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b bg-cyan-50/60 dark:bg-cyan-950/30">
                <div className="text-xs font-bold text-cyan-900 dark:text-cyan-200">
                  Taka Production Stock (Quality-wise) — Shared Across All Companies
                </div>
                <div className="text-xs font-mono font-semibold text-cyan-800 dark:text-cyan-200">
                  {totalTakaStockCount} Taka · {formatNumber(totalTakaStockMeters)} mtr ·{" "}
                  {formatNumber(totalTakaStockWeight)} kg
                </div>
              </div>
              <table className="w-full text-xs">
                <thead className="bg-muted/40 border-b text-muted-foreground">
                  <tr>
                    <th className="p-2.5 text-left">Quality</th>
                    <th className="p-2.5 text-right">Taka Count</th>
                    <th className="p-2.5 text-right">Total mtr</th>
                    <th className="p-2.5 text-right">Net Wt (kg)</th>
                    <th className="p-2.5 text-right">Avg Wet</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {takaQualitySummary.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-3 text-center text-muted-foreground">
                        No in-stock takas found.
                      </td>
                    </tr>
                  ) : (
                    takaQualitySummary.map((row) => (
                      <tr key={row.quality}>
                        <td className="p-2.5 font-medium">{row.quality}</td>
                        <td className="p-2.5 text-right font-mono font-semibold">{row.count}</td>
                        <td className="p-2.5 text-right font-mono font-semibold text-cyan-700 dark:text-cyan-300">
                          {formatNumber(row.meters)} mtr
                        </td>
                        <td className="p-2.5 text-right font-mono">
                          {formatNumber(row.weight)} kg
                        </td>
                        <td className="p-2.5 text-right font-mono">
                          {formatNumber(calculateTakaAverageWet(row.weight, row.meters))}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {takaQualitySummary.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 font-bold bg-cyan-50/70 dark:bg-cyan-950/30">
                      <td className="p-2.5">Total</td>
                      <td className="p-2.5 text-right font-mono">{totalTakaStockCount}</td>
                      <td className="p-2.5 text-right font-mono">
                        {formatNumber(totalTakaStockMeters)} mtr
                      </td>
                      <td className="p-2.5 text-right font-mono">
                        {formatNumber(totalTakaStockWeight)} kg
                      </td>
                      <td className="p-2.5 text-right font-mono">
                        {formatNumber(
                          calculateTakaAverageWet(totalTakaStockWeight, totalTakaStockMeters),
                        )}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

            <div className="rounded-lg border bg-card overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted/40 border-b text-muted-foreground">
                  <tr>
                    <th className="p-2.5 text-left">Code</th>
                    <th className="p-2.5 text-left">Item / Fabric</th>
                    <th className="p-2.5 text-left">Category</th>
                    <th className="p-2.5 text-right">Opening</th>
                    <th className="p-2.5 text-right">Inward</th>
                    <th className="p-2.5 text-right">Outward</th>
                    <th className="p-2.5 text-right">Closing Stock</th>
                    <th className="p-2.5 text-right">Taka Cnt</th>
                    <th className="p-2.5 text-right">Taka mtr</th>
                    <th className="p-2.5 text-right">Min Level</th>
                    <th className="p-2.5 text-right">Stock Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(stockTab === "alerts" ? alerts : itemSummaries).map((s) => (
                    <tr key={s.item.id}>
                      <td className="p-2.5 font-mono">{s.item.code}</td>
                      <td className="p-2.5 font-medium">{s.item.name}</td>
                      <td className="p-2.5">{s.category}</td>
                      <td className="p-2.5 text-right font-mono">{formatNumber(s.opening)}</td>
                      <td className="p-2.5 text-right font-mono text-emerald-600">
                        {formatNumber(s.totalIn)}
                      </td>
                      <td className="p-2.5 text-right font-mono text-amber-600">
                        {formatNumber(s.totalOut)}
                      </td>
                      <td
                        className={`p-2.5 text-right font-mono font-semibold ${s.isOut ? "text-destructive" : ""}`}
                      >
                        {formatNumber(s.closing)} {s.unit}
                      </td>
                      <td className="p-2.5 text-right font-mono font-semibold">
                        {s.takaCount > 0 ? s.takaCount : "—"}
                      </td>
                      <td className="p-2.5 text-right font-mono font-semibold text-cyan-700 dark:text-cyan-300">
                        {s.takaMeters > 0 ? `${formatNumber(s.takaMeters)} mtr` : "—"}
                      </td>
                      <td className="p-2.5 text-right font-mono">{formatNumber(s.minStock)}</td>
                      <td className="p-2.5 text-right font-mono">{formatINR(s.value)}</td>
                    </tr>
                  ))}
                </tbody>
                {(stockTab === "alerts" ? alerts : itemSummaries).length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 font-bold bg-muted/30">
                      <td colSpan={7} className="p-2.5 text-right">
                        Total Taka Production Stock (All In-Stock Takas):
                      </td>
                      <td className="p-2.5 text-right font-mono">{totalTakaStockCount}</td>
                      <td className="p-2.5 text-right font-mono text-cyan-700 dark:text-cyan-300">
                        {formatNumber(totalTakaStockMeters)} mtr
                      </td>
                      <td colSpan={2} className="p-2.5 text-right font-mono">
                        {formatINR(
                          round2(
                            (stockTab === "alerts" ? alerts : itemSummaries).reduce(
                              (sum, s) => sum + s.value,
                              0,
                            ),
                          ),
                        )}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        )}

        {stockTab === "ledger" && (
          <div className="rounded-lg border bg-card overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/40 border-b text-muted-foreground">
                <tr>
                  <th className="p-2.5 text-left">Date</th>
                  <th className="p-2.5 text-left">Company</th>
                  <th className="p-2.5 text-left">Voucher Type</th>
                  <th className="p-2.5 text-left">Voucher No</th>
                  <th className="p-2.5 text-left">Item</th>
                  <th className="p-2.5 text-left">Taka / Beam</th>
                  <th className="p-2.5 text-right">In</th>
                  <th className="p-2.5 text-right">Out</th>
                  <th className="p-2.5 text-right">Value</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {sortedLedger.map((sl) => (
                  <tr key={sl.id}>
                    <td className="p-2.5 font-mono">{sl.entryDate}</td>
                    <td className="p-2.5 text-muted-foreground">
                      {String(sl.details["companyName"] || "—")}
                    </td>
                    <td className="p-2.5 uppercase">{sl.voucherType}</td>
                    <td className="p-2.5 font-mono">{sl.voucherNumber}</td>
                    <td className="p-2.5 font-medium">{sl.itemName}</td>
                    <td className="p-2.5 font-mono">
                      {[sl.details["takaNumber"], sl.details["beamNumber"]]
                        .filter(Boolean)
                        .join(" / ") || "—"}
                    </td>
                    <td className="p-2.5 text-right font-mono text-emerald-600">
                      {sl.stockIn > 0
                        ? `${formatNumber(sl.stockIn)} ${formatUnitLabel(sl.details["unit"])}`
                        : "—"}
                    </td>
                    <td className="p-2.5 text-right font-mono text-amber-600">
                      {sl.stockOut > 0
                        ? `${formatNumber(sl.stockOut)} ${formatUnitLabel(sl.details["unit"])}`
                        : "—"}
                    </td>
                    <td className="p-2.5 text-right font-mono">{formatINR(sl.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // PRODUCTION, JOB WORK, QUALITY CONTROL, DISPATCH
  // =========================================================================
  const opList = operations
    .filter((o) => o.opType === mode)
    .filter((o) =>
      !search.trim()
        ? true
        : o.refNumber.toLowerCase().includes(search.toLowerCase()) ||
          JSON.stringify(o.details).toLowerCase().includes(search.toLowerCase()),
    )
    .sort((a, b) => b.opDate.localeCompare(a.opDate));

  const openNewOp = () => {
    const defaultMachine = looms[0]?.code || "LM-01";
    const loadedBeam = findActiveBeamForMachine(beams, defaultMachine);
    const num = `${mode.slice(0, 3).toUpperCase()}-${String(opList.length + 1).padStart(4, "0")}`;
    setOpForm({
      refNumber: num,
      opDate: todayISO(),
      status:
        mode === "quality_control" ? "Approved" : mode === "dispatch" ? "Dispatched" : "Recorded",
      machine: defaultMachine,
      beamNumber: loadedBeam?.beamNumber || "",
      operator: "",
      shift: "Day",
      meterProduced: 120,
      weightKg: 12,
      targetMeter: 140,
      wastagePct: 1.5,
      autoCreateTaka: true,
      itemId: fabricItemsMaster[0]?.id || "",
      itemName: fabricItemsMaster[0]?.name || "",
      quality: fabricItemsMaster[0]?.name || "60x60 Cotton Cambric",
      jobWorker: "",
      process: "Dyeing",
      issuedMeter: 500,
      receivedMeter: 0,
      ratePerMeter: 12,
      takaId: "",
      takaNumber: "",
      grade: "A",
      defects: "None",
      lrNumber: "",
      vehicleNo: "",
      transporter: "",
      ewayBill: "",
      destination: "",
    });
    setOpModal(true);
  };

  const handleSaveOp = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const mtr = Number(opForm["meterProduced"] ?? 0);
      const tgt = Number(opForm["targetMeter"] ?? 1);
      const efficiencyPct = tgt > 0 ? round2((mtr / tgt) * 100) : 100;

      let linkedTakaId = String(opForm["takaId"] || "");
      let linkedTakaNumber = String(opForm["takaNumber"] || "");

      // Production auto-create Taka first so operation tracks exact takaId & takaNumber
      if (mode === "production" && opForm["autoCreateTaka"] && mtr > 0) {
        const wt = Number(opForm["weightKg"] ?? 0);
        linkedTakaNumber = `TK-${String(takas.length + 1).padStart(4, "0")}`;
        linkedTakaId = await saveTaka({
          takaNumber: linkedTakaNumber,
          takaDate: String(opForm["opDate"] || todayISO()),
          status: "Produced",
          meter: mtr,
          netWeight: wt,
          averageWet: calculateTakaAverageWet(wt, mtr),
          machineNumber: String(opForm["machine"] || ""),
          beamNumber: String(opForm["beamNumber"] || ""),
          quality: String(opForm["quality"] || ""),
          godown: godowns[0]?.name || "Main Godown",
          details: {
            ...(opForm["itemId"] ? { itemId: String(opForm["itemId"]) } : {}),
            ...(opForm["itemName"] ? { itemName: String(opForm["itemName"]) } : {}),
            shift: opForm["shift"] || "Day",
            worker: opForm["operator"] || "",
          },
        });
      }

      await saveOperation({
        opType: mode,
        refNumber: String(opForm["refNumber"] || ""),
        opDate: String(opForm["opDate"] || todayISO()),
        status: String(opForm["status"] || "Recorded"),
        details: {
          ...opForm,
          ...(linkedTakaId ? { takaId: linkedTakaId } : {}),
          ...(linkedTakaNumber ? { takaNumber: linkedTakaNumber } : {}),
          efficiencyPct,
        },
      });

      // Quality Control auto-updates Taka status
      if (mode === "quality_control" && opForm["takaId"]) {
        const tk = takas.find((t) => t.id === opForm["takaId"]);
        if (tk) {
          const st = String(opForm["status"]) === "Rejected" ? "Rejected" : "Approved";
          await saveTaka({
            id: tk.id,
            takaNumber: tk.takaNumber,
            takaDate: tk.takaDate,
            status: st,
            meter: tk.meter,
            netWeight: tk.netWeight,
            averageWet: tk.averageWet,
            ...(tk.machineNumber ? { machineNumber: tk.machineNumber } : {}),
            ...(tk.beamNumber ? { beamNumber: tk.beamNumber } : {}),
            ...(tk.quality ? { quality: tk.quality } : {}),
            ...(tk.godown ? { godown: tk.godown } : {}),
            details: {
              ...tk.details,
              grade: opForm["grade"] || "A",
              defects: opForm["defects"] || "",
            },
          });
        }
      }

      toast.success("Operation saved");
      setOpModal(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save");
    }
  };

  const deliveredTakasList =
    mode === "production" ? takas.filter((t) => t.status === "Delivered") : [];
  const inStockTakasCount =
    mode === "production"
      ? takas.filter(
          (t) => t.status === "In Stock" || t.status === "Produced" || t.status === "Approved",
        ).length
      : 0;
  const totalLoggedProdMeters =
    mode === "production"
      ? round2(opList.reduce((s, o) => s + Number(o.details["meterProduced"] ?? 0), 0))
      : 0;

  return (
    <div className="space-y-4">
      {mode === "production" && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-lg border bg-card p-3">
            <div className="text-[11px] text-muted-foreground">Logged Shift Production</div>
            <div className="text-lg font-bold font-mono tabular-nums">
              {formatNumber(totalLoggedProdMeters)} mtr
            </div>
          </div>
          <div className="rounded-lg border bg-card p-3">
            <div className="text-[11px] text-muted-foreground">Total Takas Produced</div>
            <div className="text-lg font-bold font-mono tabular-nums">{takas.length}</div>
          </div>
          <div className="rounded-lg border bg-card p-3">
            <div className="text-[11px] text-muted-foreground">Delivered Takas (Challan)</div>
            <div className="text-lg font-bold font-mono tabular-nums text-indigo-700 dark:text-indigo-400">
              {deliveredTakasList.length} (
              {formatNumber(round2(deliveredTakasList.reduce((s, t) => s + t.meter, 0)))} mtr)
            </div>
          </div>
          <div className="rounded-lg border bg-card p-3">
            <div className="text-[11px] text-muted-foreground">Available Takas in Mill</div>
            <div className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {inStockTakasCount}
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3 no-print">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={`Search ${mode.replace("_", " ")} logs...`}
          className="h-8 w-64 text-xs"
        />
        <div className="flex gap-1.5">
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1"
            onClick={() =>
              downloadCSV(
                `${mode}_log`,
                ["Ref No", "Date", "Status", "Details"],
                opList.map((o) => [o.refNumber, o.opDate, o.status, JSON.stringify(o.details)]),
              )
            }
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1"
            onClick={() => {
              const file = buildTableReportPdfFile({
                title: `${mode.replace("_", " ").toUpperCase()} REPORT`,
                companyName: workspace?.companyName,
                accentHex: appPrefs.primaryColor,
                headers: ["Ref No", "Date", "Status", "Details"],
                rows: opList.map((o) => [
                  o.refNumber,
                  o.opDate,
                  o.status,
                  `${String(o.details["machine"] || o.details["jobWorker"] || "")} ${o.details["meterProduced"] ? `${o.details["meterProduced"]} mtr` : ""}`,
                ]),
                filename: `${mode}_${todayISO()}`,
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
          <Button size="sm" className="h-8 text-xs gap-1" onClick={openNewOp}>
            <Plus className="h-3.5 w-3.5" /> New Entry
          </Button>
        </div>
      </div>

      <div className="rounded-lg border bg-card overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-muted/40 border-b text-muted-foreground">
            <tr>
              <th className="p-2.5 text-left">Ref No</th>
              <th className="p-2.5 text-left">Date</th>
              <th className="p-2.5 text-left">Summary / Details</th>
              <th className="p-2.5 text-left">Status</th>
              <th className="p-2.5 text-right no-print">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {opList.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-8 text-center text-muted-foreground">
                  No {mode.replace("_", " ")} records yet.
                </td>
              </tr>
            ) : (
              opList.map((o) => {
                const linkedTaka =
                  mode === "production"
                    ? takas.find(
                        (t) =>
                          (o.details["takaId"] && t.id === o.details["takaId"]) ||
                          (o.details["takaNumber"] && t.takaNumber === o.details["takaNumber"]),
                      )
                    : undefined;
                return (
                  <tr key={o.id}>
                    <td className="p-2.5 font-mono font-medium">{o.refNumber}</td>
                    <td className="p-2.5 font-mono">{o.opDate}</td>
                    <td className="p-2.5">
                      {mode === "production" &&
                        `Loom ${String(o.details["machine"] || "")} · Beam ${String(o.details["beamNumber"] || "")} · ${Number(o.details["meterProduced"] ?? 0)} mtr (${Number(o.details["efficiencyPct"] ?? 0)}% eff)${
                          linkedTaka ? ` · Taka ${linkedTaka.takaNumber}` : ""
                        }`}
                      {mode === "quality_control" &&
                        `Taka ${String(o.details["takaNumber"] || "")} · Grade ${String(o.details["grade"] || "A")} · Defects: ${String(o.details["defects"] || "None")}`}
                      {mode === "dispatch" &&
                        `LR ${String(o.details["lrNumber"] || "")} · Vehicle ${String(o.details["vehicleNo"] || "")} · ${String(o.details["transporter"] || "")} · ${String(o.details["destination"] || "")}`}
                    </td>
                    <td className="p-2.5">
                      {linkedTaka ? (
                        <div className="space-y-0.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold ${
                              linkedTaka.status === "Delivered"
                                ? "bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                                : linkedTaka.status === "Sold"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-muted text-foreground"
                            }`}
                          >
                            {linkedTaka.status === "Delivered"
                              ? `Delivered · ${String(linkedTaka.details["challanNumber"] || "")}`
                              : linkedTaka.status}
                          </span>
                          {linkedTaka.status === "Delivered" &&
                            Boolean(linkedTaka.details["deliveredParty"]) && (
                              <div className="text-[10px] text-muted-foreground">
                                {String(linkedTaka.details["deliveredParty"])}
                              </div>
                            )}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          {o.status}
                        </span>
                      )}
                    </td>
                    <td className="p-2.5 text-right no-print">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-destructive"
                        onClick={() =>
                          void deleteOperation(o.id).catch((err) =>
                            toast.error(err instanceof Error ? err.message : "Delete failed"),
                          )
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {mode === "production" && (
        <div className="rounded-lg border bg-card overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-xs">
            <div>
              <span className="font-semibold">
                Patia Weaving Register &amp; Karigar Salary Summary
              </span>
              <span className="ml-2 text-[11px] text-muted-foreground">
                Formula: Salary = SUM(Taka mtr) × Beam Rate · Avg mtr/kg = SUM(mtr) / SUM(wt)
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1">
                <Label className="text-[10px]">Month</Label>
                <Input
                  type="month"
                  value={patiaMonth}
                  onChange={(e) => setPatiaMonth(e.target.value)}
                  className="h-7 w-32 text-[11px] font-mono"
                />
              </div>
              <div className="flex items-center gap-1">
                <Label className="text-[10px]">Rate/mtr (₹)</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={karigarRatePerMtr}
                  onChange={(e) => setKarigarRatePerMtr(Number(e.target.value))}
                  className="h-7 w-20 text-[11px] font-mono text-right"
                />
              </div>
            </div>
          </div>
          {(() => {
            const byMachine = new Map<
              string,
              { machine: string; takas: number; mtr: number; weight: number; beamNos: Set<string> }
            >();
            for (const tk of takas) {
              if (tk.status === "Cancelled") continue;
              if (patiaMonth && !tk.takaDate.startsWith(patiaMonth)) continue;
              const mKey = tk.machineNumber || "Unassigned";
              const prev = byMachine.get(mKey) ?? {
                machine: mKey,
                takas: 0,
                mtr: 0,
                weight: 0,
                beamNos: new Set<string>(),
              };
              prev.takas += 1;
              prev.mtr = round2(prev.mtr + Number(tk.meter || 0));
              prev.weight = round2(prev.weight + Number(tk.netWeight || 0));
              if (tk.beamNumber) prev.beamNos.add(tk.beamNumber);
              byMachine.set(mKey, prev);
            }
            const rows = Array.from(byMachine.values()).sort((a, b) =>
              a.machine.localeCompare(b.machine),
            );
            const totMtr = round2(rows.reduce((s, r) => s + r.mtr, 0));
            const totWt = round2(rows.reduce((s, r) => s + r.weight, 0));
            const totSalary = computeKarigarWeavingSalary(totMtr, karigarRatePerMtr);
            return (
              <table className="w-full text-xs">
                <thead className="bg-muted/40 border-b text-muted-foreground">
                  <tr>
                    <th className="p-2 text-left">Loom / Machine</th>
                    <th className="p-2 text-left">Beam(s)</th>
                    <th className="p-2 text-right">Takas</th>
                    <th className="p-2 text-right">Total Meters</th>
                    <th className="p-2 text-right">Total Wt (kg)</th>
                    <th className="p-2 text-right">Avg mtr/kg</th>
                    <th className="p-2 text-right">Weaving Salary</th>
                  </tr>
                </thead>
                <tbody className="divide-y font-mono">
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-4 text-center font-sans text-muted-foreground">
                        No non-cancelled Taka entries in {patiaMonth || "selected period"}.
                      </td>
                    </tr>
                  ) : (
                    <>
                      {rows.map((r) => (
                        <tr key={r.machine}>
                          <td className="p-2 font-semibold">{r.machine}</td>
                          <td className="p-2 font-sans text-[11px]">
                            {[...r.beamNos].join(", ") || "—"}
                          </td>
                          <td className="p-2 text-right">{r.takas}</td>
                          <td className="p-2 text-right">{formatNumber(r.mtr)}</td>
                          <td className="p-2 text-right">{formatNumber(r.weight)}</td>
                          <td className="p-2 text-right">
                            {formatNumber(computeMeterPerKgAverage(r.mtr, r.weight))}
                          </td>
                          <td className="p-2 text-right font-semibold text-emerald-700 dark:text-emerald-300">
                            {formatINR(computeKarigarWeavingSalary(r.mtr, karigarRatePerMtr))}
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-muted/30 font-semibold">
                        <td colSpan={2} className="p-2 font-sans">
                          Total ({patiaMonth || "All"})
                        </td>
                        <td className="p-2 text-right">{rows.reduce((s, r) => s + r.takas, 0)}</td>
                        <td className="p-2 text-right">{formatNumber(totMtr)}</td>
                        <td className="p-2 text-right">{formatNumber(totWt)}</td>
                        <td className="p-2 text-right">
                          {formatNumber(computeMeterPerKgAverage(totMtr, totWt))}
                        </td>
                        <td className="p-2 text-right text-emerald-700 dark:text-emerald-300">
                          {formatINR(totSalary)}
                        </td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            );
          })()}
        </div>
      )}

      {mode === "production" && deliveredTakasList.length > 0 && (
        <div className="rounded-lg border bg-card overflow-x-auto">
          <div className="border-b px-3 py-2 text-xs font-semibold flex items-center justify-between">
            <span>Delivered Takas Dispatch Log ({deliveredTakasList.length})</span>
            <span className="text-[11px] font-normal text-muted-foreground">
              Automatically marked Delivered when selected in Challan
            </span>
          </div>
          <table className="w-full text-xs">
            <thead className="bg-muted/40 border-b text-muted-foreground">
              <tr>
                <th className="p-2 text-left">Taka No</th>
                <th className="p-2 text-left">Quality</th>
                <th className="p-2 text-left">Loom / Beam</th>
                <th className="p-2 text-right">mtr</th>
                <th className="p-2 text-left">Challan No</th>
                <th className="p-2 text-left">Delivered Party</th>
                <th className="p-2 text-left">Delivery Date</th>
                <th className="p-2 text-left">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {deliveredTakasList.map((t) => (
                <tr key={t.id}>
                  <td className="p-2 font-mono font-semibold">{t.takaNumber}</td>
                  <td className="p-2">{t.quality || "—"}</td>
                  <td className="p-2 font-mono">
                    {t.machineNumber || "—"} / {t.beamNumber || "—"}
                  </td>
                  <td className="p-2 text-right font-mono">{formatNumber(t.meter)}</td>
                  <td className="p-2 font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                    {String(t.details["challanNumber"] || "—")}
                  </td>
                  <td className="p-2">{String(t.details["deliveredParty"] || "—")}</td>
                  <td className="p-2 font-mono">{String(t.details["deliveredDate"] || "—")}</td>
                  <td className="p-2">
                    <span className="rounded bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                      Delivered
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={opModal} onOpenChange={setOpModal}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>New {mode.replace("_", " ").toUpperCase()} Entry</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveOp} className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <Label className="text-xs">Ref No</Label>
              <Input
                value={String(opForm["refNumber"] || "")}
                onChange={(e) => setOpForm((p) => ({ ...p, refNumber: e.target.value }))}
                required
                className="h-8 text-xs font-mono"
              />
            </div>
            <div>
              <Label className="text-xs">Date</Label>
              <Input
                type="date"
                value={String(opForm["opDate"] || todayISO())}
                onChange={(e) => setOpForm((p) => ({ ...p, opDate: e.target.value }))}
                required
                className="h-8 text-xs font-mono"
              />
            </div>

            {mode === "production" && (
              <>
                <div>
                  <Label className="text-xs">Loom / Machine</Label>
                  <Input
                    value={String(opForm["machine"] || "")}
                    onChange={(e) => {
                      const nextM = e.target.value;
                      const matched = findActiveBeamForMachine(beams, nextM);
                      setOpForm((p) => ({
                        ...p,
                        machine: nextM,
                        beamNumber: matched?.beamNumber || "",
                      }));
                    }}
                    list="ll_prod_looms"
                    className="h-8 text-xs font-mono"
                  />
                  <datalist id="ll_prod_looms">
                    {looms.map((l) => (
                      <option key={l.id} value={l.code}>
                        {l.name}
                      </option>
                    ))}
                  </datalist>
                </div>
                <div>
                  <Label className="text-xs">Beam No (Auto by Machine)</Label>
                  <select
                    value={String(opForm["beamNumber"] || "")}
                    onChange={(e) => setOpForm((p) => ({ ...p, beamNumber: e.target.value }))}
                    className="h-8 w-full rounded border bg-background px-2 text-xs font-mono"
                  >
                    <option value="">-- No Beam --</option>
                    {beams.map((b) => (
                      <option key={b.id} value={b.beamNumber}>
                        {b.beamNumber} ({formatNumber(b.currentMeter)} mtr rem)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label className="text-xs">Produced mtr</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={Number(opForm["meterProduced"] ?? 0)}
                    onChange={(e) =>
                      setOpForm((p) => ({ ...p, meterProduced: Number(e.target.value) }))
                    }
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs">Target mtr (Shift)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={Number(opForm["targetMeter"] ?? 140)}
                    onChange={(e) =>
                      setOpForm((p) => ({ ...p, targetMeter: Number(e.target.value) }))
                    }
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs">Weight (kg)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={Number(opForm["weightKg"] ?? 0)}
                    onChange={(e) => setOpForm((p) => ({ ...p, weightKg: Number(e.target.value) }))}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs">Wastage %</Label>
                  <Input
                    type="number"
                    step="0.1"
                    value={Number(opForm["wastagePct"] ?? 1.5)}
                    onChange={(e) =>
                      setOpForm((p) => ({ ...p, wastagePct: Number(e.target.value) }))
                    }
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs">Fabric Item (for Weft Auto-Less)</Label>
                  <select
                    value={String(opForm["itemId"] || "")}
                    onChange={(e) => {
                      const it = fabricItemsMaster.find((m) => m.id === e.target.value);
                      setOpForm((p) => ({
                        ...p,
                        itemId: it?.id || "",
                        itemName: it?.name || "",
                        ...(it ? { quality: it.name } : {}),
                      }));
                    }}
                    className="h-8 w-full rounded border bg-background px-2 text-xs"
                  >
                    <option value="">-- Select Item --</option>
                    {fabricItemsMaster.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(opForm["autoCreateTaka"])}
                      onChange={(e) =>
                        setOpForm((p) => ({ ...p, autoCreateTaka: e.target.checked }))
                      }
                    />
                    Auto-create Taka, deduct Beam balance mtr &amp; auto-less Weft Yarn
                  </label>
                  {Boolean(opForm["autoCreateTaka"]) &&
                    (() => {
                      const mtr = Number(opForm["meterProduced"] ?? 0);
                      const matchedItem = resolveItemForTaka(masters, {
                        quality: String(opForm["quality"] || ""),
                        details: { itemId: opForm["itemId"], itemName: opForm["itemName"] },
                      });
                      const weftPrev = appPrefs.autoDeductWeftYarnOnTaka
                        ? calculateWeftYarnUsage(
                            mtr,
                            getWeftYarnRecipeForItem(matchedItem, masters),
                          )
                        : null;
                      if (!weftPrev) return null;
                      return (
                        <div className="mt-1 rounded border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/40 dark:bg-indigo-950/20 px-2 py-1 text-[11px] font-mono text-indigo-800 dark:text-indigo-200">
                          Weft Auto-Less ({weftPrev.yarnItemName}):{" "}
                          <strong>{formatNumber(weftPrev.totalKg, 3)} kg</strong>
                          {weftPrev.isCartonConverted
                            ? ` (${formatNumber(weftPrev.cartonsUsed, 3)} ${weftPrev.deductUnit})`
                            : ""}{" "}
                          from {weftPrev.source === "store" ? "Store Room" : "Stock Ledger"}
                        </div>
                      );
                    })()}
                </div>
              </>
            )}

            {mode === "quality_control" && (
              <>
                <div>
                  <Label className="text-xs">Select Taka</Label>
                  <select
                    value={String(opForm["takaId"] || "")}
                    onChange={(e) => {
                      const tk = takas.find((t) => t.id === e.target.value);
                      setOpForm((p) => ({
                        ...p,
                        takaId: e.target.value,
                        takaNumber: tk?.takaNumber || "",
                      }));
                    }}
                    className="h-8 w-full rounded border bg-background px-2 text-xs"
                  >
                    <option value="">-- Select Taka --</option>
                    {takas.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.takaNumber} ({t.meter} mtr)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label className="text-xs">Grade</Label>
                  <select
                    value={String(opForm["grade"] || "A")}
                    onChange={(e) => setOpForm((p) => ({ ...p, grade: e.target.value }))}
                    className="h-8 w-full rounded border bg-background px-2 text-xs"
                  >
                    <option value="A">Grade A (Fresh)</option>
                    <option value="B">Grade B (Second)</option>
                    <option value="Reject">Reject / Damage</option>
                  </select>
                </div>
                <div>
                  <Label className="text-xs">Decision Status</Label>
                  <select
                    value={String(opForm["status"] || "Approved")}
                    onChange={(e) => setOpForm((p) => ({ ...p, status: e.target.value }))}
                    className="h-8 w-full rounded border bg-background px-2 text-xs"
                  >
                    <option value="Approved">Approved</option>
                    <option value="Rejected">Rejected</option>
                  </select>
                </div>
                <div>
                  <Label className="text-xs">Defects Noted</Label>
                  <Input
                    value={String(opForm["defects"] || "")}
                    onChange={(e) => setOpForm((p) => ({ ...p, defects: e.target.value }))}
                    className="h-8 text-xs"
                  />
                </div>
              </>
            )}

            {mode === "dispatch" && (
              <>
                <div>
                  <Label className="text-xs">LR / Bilty No</Label>
                  <Input
                    value={String(opForm["lrNumber"] || "")}
                    onChange={(e) => setOpForm((p) => ({ ...p, lrNumber: e.target.value }))}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs">Vehicle No</Label>
                  <Input
                    value={String(opForm["vehicleNo"] || "")}
                    onChange={(e) => setOpForm((p) => ({ ...p, vehicleNo: e.target.value }))}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs">Transporter</Label>
                  <Input
                    value={String(opForm["transporter"] || "")}
                    onChange={(e) => setOpForm((p) => ({ ...p, transporter: e.target.value }))}
                    className="h-8 text-xs"
                  />
                </div>
                <div>
                  <Label className="text-xs">Destination City</Label>
                  <Input
                    value={String(opForm["destination"] || "")}
                    onChange={(e) => setOpForm((p) => ({ ...p, destination: e.target.value }))}
                    className="h-8 text-xs"
                  />
                </div>
                <div>
                  <Label className="text-xs">Status</Label>
                  <select
                    value={String(opForm["status"] || "Dispatched")}
                    onChange={(e) => setOpForm((p) => ({ ...p, status: e.target.value }))}
                    className="h-8 w-full rounded border bg-background px-2 text-xs"
                  >
                    <option value="Dispatched">Dispatched</option>
                    <option value="In Transit">In Transit</option>
                    <option value="Delivered">Delivered</option>
                  </select>
                </div>
              </>
            )}

            <div className="col-span-2 flex justify-end gap-2 border-t pt-3">
              <Button type="button" variant="outline" size="sm" onClick={() => setOpModal(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm">
                Save
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
