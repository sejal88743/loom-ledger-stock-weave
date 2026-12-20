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
import { calculateTakaAverageWet, formatINR, formatNumber, round2 } from "@/lib/erp-math";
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

type OpsMode =
  "beam" | "taka" | "stock" | "production" | "job_work" | "quality_control" | "dispatch";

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
  const [scanDefaultBeam, setScanDefaultBeam] = useState("");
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
  const [quickScanBeam, setQuickScanBeam] = useState("");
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
  const [bulkQuality, setBulkQuality] = useState("60x60 Cotton Cambric");

  // Stock filter
  const [stockCategory, setStockCategory] = useState("all");
  const [stockTab, setStockTab] = useState<"summary" | "ledger" | "alerts">("summary");

  // Production / Job Work / QC / Dispatch form
  const [opModal, setOpModal] = useState(false);
  const [opForm, setOpForm] = useState<Record<string, unknown>>({});

  const itemsMaster = useMemo(
    () => masters.filter((m) => m.masterType === "item" && m.active),
    [masters],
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
                    "Initial Mtr",
                    "Balance Mtr",
                    "Net Wt",
                    "Godown",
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
                    b.godown || "",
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
                    "Initial Mtr",
                    "Balance Mtr",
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

        <div className="rounded-lg border bg-card overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted/40 border-b text-muted-foreground">
              <tr>
                <th className="p-2.5 text-left">Beam No</th>
                <th className="p-2.5 text-left">Date</th>
                <th className="p-2.5 text-left">Quality / Purchase Ref</th>
                <th className="p-2.5 text-left">Machine</th>
                <th className="p-2.5 text-right">Initial Mtr</th>
                <th className="p-2.5 text-right">Remaining Mtr</th>
                <th className="p-2.5 text-right">Net Wt (Kg)</th>
                <th className="p-2.5 text-left">Godown</th>
                <th className="p-2.5 text-left">Status</th>
                <th className="p-2.5 text-right no-print">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredBeams.length === 0 ? (
                <tr>
                  <td colSpan={10} className="p-8 text-center text-muted-foreground">
                    No beam records found. Beams auto-add when saved from Purchase challan/bill.
                  </td>
                </tr>
              ) : (
                filteredBeams.map((b) => (
                  <tr key={b.id}>
                    <td className="p-2.5 font-mono font-medium">{b.beamNumber}</td>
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
                    <td className="p-2.5 text-right font-mono font-semibold">
                      {formatNumber(b.currentMeter)}
                    </td>
                    <td className="p-2.5 text-right font-mono">{formatNumber(b.netWeight)}</td>
                    <td className="p-2.5">{b.godown || "Main Godown"}</td>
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
                        onClick={() => void deleteBeam(b.id)}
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
                  onChange={(e) => setBeamForm((p) => ({ ...p, machineNumber: e.target.value }))}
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
                <Label className="text-xs">Initial Meter</Label>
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
                <Label className="text-xs">Current Meter</Label>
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
                <Label className="text-xs">Net Weight (Kg)</Label>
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
                <Label className="text-xs">Godown</Label>
                <Input
                  value={String(beamForm["godown"] || "Main Godown")}
                  onChange={(e) => setBeamForm((p) => ({ ...p, godown: e.target.value }))}
                  className="h-8 text-xs"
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
      setEditTaka(null);
      setTakaForm({
        takaNumber: `TK-${String(takas.length + 1).padStart(4, "0")}`,
        takaDate: todayISO(),
        status: "In Stock",
        meter: 120,
        grossWeight: 12.2,
        tareWeight: 0.3,
        netWeight: 11.9,
        machineNumber: looms[0]?.code || "LM-01",
        beamNumber: beams[0]?.beamNumber || "",
        quality: "60x60 Cotton Cambric",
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
        toast.success("Taka saved");
        setTakaModal(false);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to save Taka");
      }
    };

    const handleBulkGenerate = async (e: React.FormEvent) => {
      e.preventDefault();
      const startNum = takas.length + 1;
      const batchItems = Array.from({ length: Math.min(50, Math.max(1, bulkCount)) }, (_, i) => ({
        takaNumber: `TK-${String(startNum + i).padStart(4, "0")}`,
        takaDate: todayISO(),
        status: "In Stock" as TakaStatus,
        meter: bulkMeter,
        netWeight: bulkWeight,
        averageWet: calculateTakaAverageWet(bulkWeight, bulkMeter),
        machineNumber: looms[0]?.code || "LM-01",
        quality: bulkQuality,
        godown: godowns[0]?.name || "Main Godown",
        details: { design: "Plain", colour: "Grey", grade: "A", grossWeight: bulkWeight },
      }));
      try {
        const savedCount = await bulkSaveTakas(batchItems);
        toast.success(`Bulk created ${savedCount} Takas`);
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
      const cnt = await bulkSaveTakas(items);
      toast.success(`Imported ${cnt} Takas from CSV`);
      e.target.value = "";
    };

    const handleSplitTaka = async (e: React.FormEvent) => {
      e.preventDefault();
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
              {filteredTakas.length} Takas · {formatNumber(totalMtr)} m · {formatNumber(totalWt)} kg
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
                    "Meter",
                    "Net Wt",
                    "Avg Wet",
                    "Godown",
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
                    t.godown || "",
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
                    "Meter",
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
              onClick={() => setBulkTakaModal(true)}
            >
              <Layers className="h-3.5 w-3.5 mr-1" /> Bulk Entry
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="h-8 text-xs gap-1"
              onClick={() => {
                const defaultBm = beams.find((b) => b.currentMeter > 0)?.beamNumber || "";
                setScanDefaultBeam(defaultBm);
                setScanDefaultQuality("");
                setScanRows([]);
                setQuickScanSerial(`TK-${String(takas.length + 1).padStart(4, "0")}`);
                setQuickScanMachine(looms[0]?.code || "LM-01");
                setQuickScanMeter("");
                setQuickScanBeam(defaultBm);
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
                <th className="p-2.5 text-right">Meter</th>
                <th className="p-2.5 text-right">Net Wt (Kg)</th>
                <th className="p-2.5 text-right">Avg Wet (g/m)</th>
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
                          onClick={() => void deleteTaka(t.id)}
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
                <Label className="text-xs">Quality</Label>
                <Input
                  value={String(takaForm["quality"] || "")}
                  onChange={(e) => setTakaForm((p) => ({ ...p, quality: e.target.value }))}
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Meter *</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={Number(takaForm["meter"] ?? 0)}
                  onChange={(e) => setTakaForm((p) => ({ ...p, meter: Number(e.target.value) }))}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">Net Weight (Kg) *</Label>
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
                <Label className="text-xs">Gross Weight (Kg)</Label>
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
                  value={`${previewAvgWet} g/m`}
                  readOnly
                  className="h-8 text-xs font-mono bg-muted"
                />
              </div>
              <div>
                <Label className="text-xs">Machine / Loom</Label>
                <Input
                  value={String(takaForm["machineNumber"] || "")}
                  onChange={(e) => setTakaForm((p) => ({ ...p, machineNumber: e.target.value }))}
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
                <Label className="text-xs">Beam No (Auto-less Meter)</Label>
                <select
                  value={String(takaForm["beamNumber"] || "")}
                  onChange={(e) => setTakaForm((p) => ({ ...p, beamNumber: e.target.value }))}
                  className="h-8 w-full rounded border bg-background px-2 text-xs font-mono"
                >
                  <option value="">-- No Beam --</option>
                  {beams.map((b) => (
                    <option key={b.id} value={b.beamNumber}>
                      {b.beamNumber} ({formatNumber(b.currentMeter)} m rem)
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
                <Label className="text-xs">Godown</Label>
                <Input
                  value={String(takaForm["godown"] || "Main Godown")}
                  onChange={(e) => setTakaForm((p) => ({ ...p, godown: e.target.value }))}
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
                <Label className="text-xs">Cost Rate / Mtr</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={Number(takaForm["costRate"] ?? 0)}
                  onChange={(e) => setTakaForm((p) => ({ ...p, costRate: Number(e.target.value) }))}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">Sale Rate / Mtr</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={Number(takaForm["saleRate"] ?? 0)}
                  onChange={(e) => setTakaForm((p) => ({ ...p, saleRate: Number(e.target.value) }))}
                  className="h-8 text-xs font-mono"
                />
              </div>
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
                <Label className="text-xs">Quality</Label>
                <Input
                  value={bulkQuality}
                  onChange={(e) => setBulkQuality(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs">Meter Each</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={bulkMeter}
                    onChange={(e) => setBulkMeter(Number(e.target.value))}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs">Net Wt Each (Kg)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={bulkWeight}
                    onChange={(e) => setBulkWeight(Number(e.target.value))}
                    className="h-8 text-xs font-mono"
                  />
                </div>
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
                  Original: {splitTaka.meter} m · {splitTaka.netWeight} kg
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs">Child Taka Meter</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={splitMeter}
                      onChange={(e) => setSplitMeter(Number(e.target.value))}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Child Taka Weight (Kg)</Label>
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
                Scan to Add Takas (Serial No, Machine No, Meter &rarr; Beam Less)
              </DialogTitle>
            </DialogHeader>
            {(() => {
              const findBestBeamForMachine = (machineNo: string) => {
                const mKey = machineNo.trim().toLowerCase();
                if (mKey) {
                  const matched = beams.find(
                    (b) =>
                      (b.machineNumber || "").trim().toLowerCase() === mKey && b.currentMeter > 0,
                  );
                  if (matched) return matched.beamNumber;
                }
                return scanDefaultBeam;
              };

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
                  const mapped = result.rows.map((r) => ({
                    serialNo: r.serialNo,
                    machineNo: r.machineNo || quickScanMachine || looms[0]?.code || "",
                    meter: r.meter,
                    netWeight: r.netWeight,
                    beamNo: r.beamNo || findBestBeamForMachine(r.machineNo),
                    quality: r.quality || scanDefaultQuality,
                  }));
                  setScanRows((prev) => [...prev, ...mapped]);
                  toast.success(`Scanned ${mapped.length} Taka entries`);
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
                    const mNo = parts[1]!;
                    const mtr = round2(Number(parts[2]));
                    const bNo = parts[3] || findBestBeamForMachine(mNo);
                    if (Number.isFinite(mtr) && mtr > 0) {
                      setScanRows((prev) => [
                        ...prev,
                        {
                          serialNo: sNo,
                          machineNo: mNo,
                          meter: mtr,
                          netWeight: 0,
                          beamNo: bNo,
                          quality: scanDefaultQuality,
                        },
                      ]);
                      setQuickBarcodeLine("");
                      return;
                    }
                  }
                }
                const sNo = quickScanSerial.trim();
                const mNo = quickScanMachine.trim();
                const mtr = round2(Number(quickScanMeter));
                if (!sNo || !Number.isFinite(mtr) || mtr <= 0) {
                  toast.error("Enter valid Serial No and Meter");
                  return;
                }
                setScanRows((prev) => [
                  ...prev,
                  {
                    serialNo: sNo,
                    machineNo: mNo,
                    meter: mtr,
                    netWeight: 0,
                    beamNo: quickScanBeam || findBestBeamForMachine(mNo),
                    quality: scanDefaultQuality,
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
                  { beamNo: string; current: number; less: number; after: number }
                >();
                for (const row of scanRows) {
                  const bNo = row.beamNo.trim();
                  if (!bNo || row.meter <= 0) continue;
                  const bm = beams.find(
                    (b) => b.beamNumber.trim().toLowerCase() === bNo.toLowerCase(),
                  );
                  if (!bm) continue;
                  const prev = map.get(bm.id) ?? {
                    beamNo: bm.beamNumber,
                    current: bm.currentMeter,
                    less: 0,
                    after: bm.currentMeter,
                  };
                  prev.less = round2(prev.less + row.meter);
                  prev.after = Math.max(0, round2(prev.current - prev.less));
                  map.set(bm.id, prev);
                }
                return [...map.values()];
              })();

              const handleConfirmScannedTakas = async () => {
                const valid = scanRows.filter((r) => r.serialNo.trim() && r.meter > 0);
                if (valid.length === 0) {
                  toast.error("Add or scan at least one valid Taka row");
                  return;
                }
                try {
                  const saved = await bulkSaveTakas(
                    valid.map((r) => ({
                      takaNumber: r.serialNo.trim(),
                      takaDate: todayISO(),
                      status: "In Stock" as TakaStatus,
                      meter: round2(r.meter),
                      netWeight: round2(r.netWeight),
                      averageWet: calculateTakaAverageWet(r.netWeight, r.meter),
                      ...(r.machineNo.trim() ? { machineNumber: r.machineNo.trim() } : {}),
                      ...(r.beamNo.trim() ? { beamNumber: r.beamNo.trim() } : {}),
                      ...(r.quality.trim() ? { quality: r.quality.trim() } : {}),
                      godown: godowns[0]?.name || "Main Godown",
                      details: { source: "scan", grossWeight: round2(r.netWeight) },
                    })),
                  );
                  toast.success(`Saved ${saved} Taka(s) and deducted meters from linked Beam(s)`);
                  setScanTakaModal(false);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Failed to save scanned Takas");
                }
              };

              return (
                <div className="space-y-4 text-xs">
                  {/* Document/Camera Scan + Default Beam Controls */}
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
                      <Label className="text-[11px]">Default Beam No (For Less Meter)</Label>
                      <select
                        value={scanDefaultBeam}
                        onChange={(e) => {
                          const nextB = e.target.value;
                          setScanDefaultBeam(nextB);
                          setQuickScanBeam(nextB);
                          if (nextB) {
                            setScanRows((prev) =>
                              prev.map((row) => (row.beamNo ? row : { ...row, beamNo: nextB })),
                            );
                          }
                        }}
                        className="mt-1 h-9 w-full rounded border bg-background px-2 text-xs font-mono"
                      >
                        <option value="">-- Auto by Machine / Select --</option>
                        {beams.map((b) => (
                          <option key={b.id} value={b.beamNumber}>
                            {b.beamNumber} · {formatNumber(b.currentMeter)} m rem (
                            {b.machineNumber || "No Loom"})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <Label className="text-[11px]">Default Quality (Optional)</Label>
                      <Input
                        value={scanDefaultQuality}
                        onChange={(e) => setScanDefaultQuality(e.target.value)}
                        placeholder="e.g. 60x60 Cambric"
                        className="mt-1 h-9 text-xs"
                      />
                    </div>
                  </div>

                  {/* Handheld Barcode / Fast Manual Scan Row */}
                  <div className="rounded-lg border p-3 space-y-2">
                    <div className="text-[11px] font-medium text-muted-foreground">
                      Barcode / Rapid Scan Input (Serial No + Machine No + Meter)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                      <div className="col-span-2 sm:col-span-2">
                        <Label className="text-[11px]">Barcode String (Serial Machine Meter)</Label>
                        <Input
                          value={quickBarcodeLine}
                          onChange={(e) => setQuickBarcodeLine(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleQuickScanAdd();
                            }
                          }}
                          placeholder="e.g. TK-0101 LM-01 118.50"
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
                        <Label className="text-[11px]">Machine No</Label>
                        <Input
                          value={quickScanMachine}
                          onChange={(e) => setQuickScanMachine(e.target.value)}
                          list="ll_scan_looms"
                          className="h-8 text-xs font-mono"
                        />
                        <datalist id="ll_scan_looms">
                          {looms.map((l) => (
                            <option key={l.id} value={l.code} />
                          ))}
                        </datalist>
                      </div>
                      <div>
                        <Label className="text-[11px]">Meter *</Label>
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
                          <th className="p-2 text-left">Serial / Taka No *</th>
                          <th className="p-2 text-left">Machine No</th>
                          <th className="p-2 text-right">Meter *</th>
                          <th className="p-2 text-right">Net Wt (Kg)</th>
                          <th className="p-2 text-left">Beam No (Meter Less)</th>
                          <th className="p-2 text-left">Quality</th>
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
                              <td className="p-1.5">
                                <Input
                                  value={row.serialNo}
                                  onChange={(e) =>
                                    setScanRows((p) =>
                                      p.map((x, i) =>
                                        i === idx ? { ...x, serialNo: e.target.value } : x,
                                      ),
                                    )
                                  }
                                  className="h-7 text-xs font-mono"
                                />
                              </td>
                              <td className="p-1.5">
                                <Input
                                  value={row.machineNo}
                                  onChange={(e) =>
                                    setScanRows((p) =>
                                      p.map((x, i) =>
                                        i === idx
                                          ? {
                                              ...x,
                                              machineNo: e.target.value,
                                              beamNo:
                                                x.beamNo || findBestBeamForMachine(e.target.value),
                                            }
                                          : x,
                                      ),
                                    )
                                  }
                                  className="h-7 text-xs font-mono"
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
                                      {b.beamNumber} ({formatNumber(b.currentMeter)} m)
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="p-1.5">
                                <Input
                                  value={row.quality}
                                  onChange={(e) =>
                                    setScanRows((p) =>
                                      p.map((x, i) =>
                                        i === idx ? { ...x, quality: e.target.value } : x,
                                      ),
                                    )
                                  }
                                  className="h-7 text-xs"
                                />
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

                  {/* Beam Meter Deduction Preview */}
                  {beamDeductionSummary.length > 0 && (
                    <div className="rounded-md border bg-muted/20 p-3 space-y-1.5">
                      <div className="text-[11px] font-semibold text-foreground">
                        Beam Meter Auto-Less Preview
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {beamDeductionSummary.map((b) => (
                          <div
                            key={b.beamNo}
                            className="flex items-center justify-between rounded border bg-background px-2.5 py-1.5 font-mono text-[11px]"
                          >
                            <span className="font-semibold">{b.beamNo}</span>
                            <span>
                              {formatNumber(b.current)} m &minus; {formatNumber(b.less)} m ={" "}
                              <strong className="text-primary">{formatNumber(b.after)} m</strong>
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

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
                      disabled={scanRows.length === 0}
                      onClick={() => void handleConfirmScannedTakas()}
                    >
                      Save {scanRows.length} Takas &amp; Less Beam Meter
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
        return {
          item: it,
          category: String(it.details["category"] || "Grey Fabric Stock"),
          unit: String(it.details["unit"] || "Meter"),
          opening,
          totalIn,
          totalOut,
          closing,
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
              <option value="all">All 11 Stock Categories</option>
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
                    <td className="p-2.5 text-right font-mono">{formatNumber(s.minStock)}</td>
                    <td className="p-2.5 text-right font-mono">{formatINR(s.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {stockTab === "ledger" && (
          <div className="rounded-lg border bg-card overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/40 border-b text-muted-foreground">
                <tr>
                  <th className="p-2.5 text-left">Date</th>
                  <th className="p-2.5 text-left">Voucher Type</th>
                  <th className="p-2.5 text-left">Voucher No</th>
                  <th className="p-2.5 text-left">Item</th>
                  <th className="p-2.5 text-left">Taka / Beam</th>
                  <th className="p-2.5 text-left">Godown</th>
                  <th className="p-2.5 text-right">In</th>
                  <th className="p-2.5 text-right">Out</th>
                  <th className="p-2.5 text-right">Value</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {sortedLedger.map((sl) => (
                  <tr key={sl.id}>
                    <td className="p-2.5 font-mono">{sl.entryDate}</td>
                    <td className="p-2.5 uppercase">{sl.voucherType}</td>
                    <td className="p-2.5 font-mono">{sl.voucherNumber}</td>
                    <td className="p-2.5 font-medium">{sl.itemName}</td>
                    <td className="p-2.5 font-mono">
                      {[sl.details["takaNumber"], sl.details["beamNumber"]]
                        .filter(Boolean)
                        .join(" / ") || "—"}
                    </td>
                    <td className="p-2.5">{sl.godown}</td>
                    <td className="p-2.5 text-right font-mono text-emerald-600">
                      {sl.stockIn > 0 ? formatNumber(sl.stockIn) : "—"}
                    </td>
                    <td className="p-2.5 text-right font-mono text-amber-600">
                      {sl.stockOut > 0 ? formatNumber(sl.stockOut) : "—"}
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
    const num = `${mode.slice(0, 3).toUpperCase()}-${String(opList.length + 1).padStart(4, "0")}`;
    setOpForm({
      refNumber: num,
      opDate: todayISO(),
      status:
        mode === "quality_control" ? "Approved" : mode === "dispatch" ? "Dispatched" : "Recorded",
      machine: looms[0]?.code || "LM-01",
      beamNumber: beams[0]?.beamNumber || "",
      operator: "",
      shift: "Day",
      meterProduced: 120,
      weightKg: 12,
      targetMeter: 140,
      wastagePct: 1.5,
      autoCreateTaka: true,
      quality: "60x60 Cotton Cambric",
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
          details: { shift: opForm["shift"] || "Day", worker: opForm["operator"] || "" },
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
              {formatNumber(totalLoggedProdMeters)} m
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
              {formatNumber(round2(deliveredTakasList.reduce((s, t) => s + t.meter, 0)))} m)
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
                  `${String(o.details["machine"] || o.details["jobWorker"] || "")} ${o.details["meterProduced"] ? `${o.details["meterProduced"]} m` : ""}`,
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
                        `Loom ${String(o.details["machine"] || "")} · Beam ${String(o.details["beamNumber"] || "")} · ${Number(o.details["meterProduced"] ?? 0)} m (${Number(o.details["efficiencyPct"] ?? 0)}% eff)${
                          linkedTaka ? ` · Taka ${linkedTaka.takaNumber}` : ""
                        }`}
                      {mode === "job_work" &&
                        `${String(o.details["jobWorker"] || "")} · ${String(o.details["process"] || "")} · Issued ${Number(o.details["issuedMeter"] ?? 0)} m / Recd ${Number(o.details["receivedMeter"] ?? 0)} m`}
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
                        onClick={() => void deleteOperation(o.id)}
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
                <th className="p-2 text-right">Meters</th>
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
                    onChange={(e) => setOpForm((p) => ({ ...p, machine: e.target.value }))}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs">Beam No</Label>
                  <Input
                    value={String(opForm["beamNumber"] || "")}
                    onChange={(e) => setOpForm((p) => ({ ...p, beamNumber: e.target.value }))}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs">Produced Meter</Label>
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
                  <Label className="text-xs">Target Meter (Shift)</Label>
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
                  <Label className="text-xs">Weight (Kg)</Label>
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
                <div className="col-span-2">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(opForm["autoCreateTaka"])}
                      onChange={(e) =>
                        setOpForm((p) => ({ ...p, autoCreateTaka: e.target.checked }))
                      }
                    />
                    Auto-create Taka & deduct Beam balance meter
                  </label>
                </div>
              </>
            )}

            {mode === "job_work" && (
              <>
                <div>
                  <Label className="text-xs">Job Worker</Label>
                  <Input
                    value={String(opForm["jobWorker"] || "")}
                    onChange={(e) => setOpForm((p) => ({ ...p, jobWorker: e.target.value }))}
                    className="h-8 text-xs"
                  />
                </div>
                <div>
                  <Label className="text-xs">Process</Label>
                  <Input
                    value={String(opForm["process"] || "")}
                    onChange={(e) => setOpForm((p) => ({ ...p, process: e.target.value }))}
                    className="h-8 text-xs"
                  />
                </div>
                <div>
                  <Label className="text-xs">Issued Meter</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={Number(opForm["issuedMeter"] ?? 0)}
                    onChange={(e) =>
                      setOpForm((p) => ({ ...p, issuedMeter: Number(e.target.value) }))
                    }
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs">Received Meter</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={Number(opForm["receivedMeter"] ?? 0)}
                    onChange={(e) =>
                      setOpForm((p) => ({ ...p, receivedMeter: Number(e.target.value) }))
                    }
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs">Status</Label>
                  <select
                    value={String(opForm["status"] || "Issued")}
                    onChange={(e) => setOpForm((p) => ({ ...p, status: e.target.value }))}
                    className="h-8 w-full rounded border bg-background px-2 text-xs"
                  >
                    <option value="Issued">Issued</option>
                    <option value="In Process">In Process</option>
                    <option value="Received">Received</option>
                    <option value="Billed">Billed</option>
                  </select>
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
                        {t.takaNumber} ({t.meter}m)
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
