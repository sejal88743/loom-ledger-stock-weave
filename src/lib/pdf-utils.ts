import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

import { formatINR, formatNumber, round2 } from "@/lib/erp-math";
import type {
  AppPreferences,
  ChallanMeterEntry,
  MasterRecord,
  VoucherLineItem,
  VoucherRecord,
  Workspace,
} from "@/types/erp";

function hexToRgb(
  hex: string,
  fallback: [number, number, number] = [29, 78, 216],
): [number, number, number] {
  const m = /^#?([a-fA-F0-9]{2})([a-fA-F0-9]{2})([a-fA-F0-9]{2})$/.exec((hex || "").trim());
  if (!m) return fallback;
  return [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)];
}

function safeFileName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned || "document";
}

function formatDisplayDate(iso: string): string {
  if (!iso) return "";
  const parts = iso.split("-");
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return iso;
}

function docToFile(doc: jsPDF, filename: string): File {
  const finalName = filename.toLowerCase().endsWith(".pdf") ? filename : `${filename}.pdf`;
  const blob = doc.output("blob");
  return new File([blob], finalName, { type: "application/pdf" });
}

export function downloadPdfFile(file: File): void {
  if (typeof window === "undefined") return;
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export interface WhatsAppSendResult {
  method: "native_share" | "download_and_chat";
  waDigits: string;
}

/**
 * Sends a real PDF document via WhatsApp (NOT text messages).
 * - On mobile / Web Share Level 2 devices, attaches the actual PDF File in the share sheet.
 * - On desktop browsers, downloads the PDF File and opens WhatsApp directly to the party's
 *   auto-selected phone number (`https://wa.me/<digits>`) with no text message body.
 */
export async function sendPdfViaWhatsApp(params: {
  pdfFile: File;
  waDigits: string;
}): Promise<WhatsAppSendResult> {
  const { pdfFile, waDigits } = params;
  const cleanDigits = waDigits.replace(/\D/g, "");

  if (
    typeof navigator !== "undefined" &&
    typeof navigator.canShare === "function" &&
    typeof navigator.share === "function"
  ) {
    try {
      if (navigator.canShare({ files: [pdfFile] })) {
        await navigator.share({
          files: [pdfFile],
          title: pdfFile.name,
        });
        return { method: "native_share", waDigits: cleanDigits };
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw err;
      }
      // Fall through to download + direct WhatsApp party chat
    }
  }

  downloadPdfFile(pdfFile);

  if (typeof document !== "undefined") {
    const waHref = cleanDigits ? `https://wa.me/${cleanDigits}` : "https://wa.me/";
    const a = document.createElement("a");
    a.href = waHref;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  return { method: "download_and_chat", waDigits: cleanDigits };
}

export function buildChallanPdfFile(
  voucher: VoucherRecord,
  workspace: Workspace | null,
  appPrefs: AppPreferences,
  party?: MasterRecord | undefined,
): File {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const accentRgb = hexToRgb(appPrefs.challanAccentColor, [29, 78, 216]);
  const crimsonRgb: [number, number, number] = [185, 28, 28];
  const tealRgb: [number, number, number] = [15, 118, 110];
  const darkInk: [number, number, number] = [15, 23, 42];

  const rawEntries = (voucher.details["challanEntries"] as ChallanMeterEntry[] | undefined) ?? [];
  const lineItems = (voucher.details["items"] as VoucherLineItem[] | undefined) ?? [];
  const entries: ChallanMeterEntry[] =
    rawEntries.length > 0
      ? rawEntries
      : lineItems
          .filter((it) => Number(it.meter || it.qty) > 0)
          .map((it, idx) => ({
            srl: idx + 1,
            meter: Number(it.meter || it.qty || 0),
            ...(it.takaId ? { takaId: it.takaId } : {}),
            ...(it.takaNumber ? { takaNumber: it.takaNumber } : {}),
          }));
  const hasAnyTakaNo = entries.some((e) => Boolean((e.takaNumber || "").trim()));
  const allHaveTakaNo =
    entries.length > 0 && entries.every((e) => Boolean((e.takaNumber || "").trim()));
  const idColHeader = allHaveTakaNo ? "Taka No" : hasAnyTakaNo ? "Tk/Srl" : "Srl";
  const quality = String(voucher.details["quality"] || lineItems[0]?.quality || "");
  const agent = String(voucher.details["agent"] || voucher.details["salesperson"] || "");
  const lotNo = String(voucher.details["lotNo"] || "");
  const note = String(voucher.details["note"] || appPrefs.defaultChallanNote || "");
  const totalTaka = Number(voucher.details["totalTaka"] ?? entries.length);
  const totalMtrs = Number(
    voucher.details["totalMeters"] ?? round2(entries.reduce((s, e) => s + e.meter, 0)),
  );
  const partyAddress = String(voucher.details["partyAddress"] || party?.details["address"] || "");
  const partyCity = String(party?.details["city"] || "");
  const partyGstin = String(voucher.details["partyGstin"] || party?.details["gstin"] || "");

  const cols: ChallanMeterEntry[][] = Array.from({ length: 6 }, () => []);
  entries.forEach((entry, idx) => {
    const colIdx = Math.floor(idx / 12);
    if (colIdx < 6) {
      cols[colIdx]!.push(entry);
    } else {
      cols[5]!.push(entry);
    }
  });
  const colTotals = cols.map((col) => round2(col.reduce((s, r) => s + r.meter, 0)));
  const maxRowsInCols = Math.max(0, ...cols.map((c) => c.length));
  const rowCount = Math.max(maxRowsInCols, 12);

  const copiesCount = appPrefs.challanCopiesPerA4 === 1 ? 1 : 2;

  const drawHalfCopy = (copyLabel: string, startY: number) => {
    const left = 7;
    const width = 196;
    const boxHeight = 135;

    // Outer rounded box
    doc.setDrawColor(...accentRgb);
    doc.setLineWidth(0.5);
    doc.roundedRect(left, startY, width, boxHeight, 2, 2);

    // Header
    let textLeft = left + 3;
    if (appPrefs.printShowLogo && appPrefs.logoDataUrl) {
      try {
        doc.addImage(appPrefs.logoDataUrl, left + 2.5, startY + 2, 16, 13);
        textLeft = left + 21;
      } catch {
        // ignore invalid image
      }
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(13.5);
    doc.setTextColor(...accentRgb);
    doc.text(
      (workspace?.companyName || "LOOMLEDGER TEXTILE MILLS").toUpperCase(),
      width + left - 3,
      startY + 6.5,
      {
        align: "right",
      },
    );

    doc.setFontSize(7.5);
    doc.setTextColor(...darkInk);
    if (workspace?.address) {
      doc.text(workspace.address.toUpperCase(), width + left - 3, startY + 10.5, {
        align: "right",
        maxWidth: width - (textLeft - left) - 6,
      });
    }
    doc.text(`Phone: ${workspace?.phone || "—"}`, width + left - 3, startY + 14.2, {
      align: "right",
    });

    doc.setFontSize(8);
    doc.setTextColor(...crimsonRgb);
    doc.text(`GST NO : ${workspace?.gstin || "UNREGISTERED"}`, width + left - 3, startY + 18, {
      align: "right",
    });

    // Title Banner Row
    const titleY = startY + 19.5;
    doc.setDrawColor(...accentRgb);
    doc.setLineWidth(0.35);
    doc.line(left, titleY, left + width, titleY);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.8);
    doc.setTextColor(71, 85, 105);
    doc.text(copyLabel, left + 3, titleY + 3.8);

    // Center pill DELIVERY CHALLAN
    const pillW = 42;
    const pillX = left + width / 2 - pillW / 2;
    doc.setDrawColor(...accentRgb);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(pillX, titleY + 0.6, pillW, 4.4, 1, 1, "FD");
    doc.setFontSize(8);
    doc.setTextColor(...accentRgb);
    doc.text("DELIVERY CHALLAN", left + width / 2, titleY + 3.7, { align: "center" });

    doc.setFontSize(7.8);
    doc.setTextColor(...darkInk);
    doc.text(workspace?.phone || "", left + width - 3, titleY + 3.8, { align: "right" });

    // Party & Challan Meta Box
    const metaY = titleY + 5.5;
    const metaH = 17.5;
    doc.setDrawColor(...accentRgb);
    doc.line(left, metaY, left + width, metaY);
    const splitX = left + width * 0.63;
    doc.line(splitX, metaY, splitX, metaY + metaH);

    // Left: Party
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...accentRgb);
    doc.text(`Party : ${(voucher.partyName || "CASH").toUpperCase()}`, left + 2.5, metaY + 4.3, {
      maxWidth: splitX - left - 4,
    });
    doc.setFontSize(7.2);
    doc.setTextColor(...darkInk);
    const addrText = [partyAddress, partyCity].filter(Boolean).join(", ");
    if (addrText) {
      doc.text(addrText.toUpperCase(), left + 2.5, metaY + 8.5, {
        maxWidth: splitX - left - 5,
      });
    }
    doc.setFontSize(7.5);
    doc.setTextColor(...crimsonRgb);
    doc.text(`GST NO : ${partyGstin || "—"}`, left + 2.5, metaY + 15.2);

    // Right: Challan No, Date, Agent
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...darkInk);
    doc.text("Challan No. :", splitX + 2.5, metaY + 4.5);
    doc.setFontSize(9.5);
    doc.setTextColor(...crimsonRgb);
    doc.text(voucher.voucherNumber, splitX + 28, metaY + 4.5);

    doc.setFontSize(8);
    doc.setTextColor(...darkInk);
    doc.text("Date :", splitX + 2.5, metaY + 9.8);
    doc.setTextColor(...accentRgb);
    doc.text(formatDisplayDate(voucher.voucherDate), splitX + 28, metaY + 9.8);

    if (appPrefs.printShowAgentLot) {
      doc.setFontSize(7.5);
      doc.setTextColor(...crimsonRgb);
      doc.text(`Agent :- ${(agent || "—").toUpperCase()}`, splitX + 2.5, metaY + 15.2, {
        maxWidth: left + width - splitX - 4,
      });
    }

    // Quality Bar
    const qualY = metaY + metaH;
    const qualH = 5.5;
    doc.setDrawColor(...accentRgb);
    doc.line(left, qualY, left + width, qualY);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(...accentRgb);
    doc.text(`Quality : ${(quality || "—").toUpperCase()}`, left + 2.5, qualY + 4);

    // 6-Column Taka Meter Grid (Headers Bold & Coloured, Meters Regular Normal Dark Ink)
    const gridY = qualY + qualH;
    const pairW = width / 6;
    const srlW = hasAnyTakaNo ? pairW * 0.48 : pairW * 0.34;
    const hdrH = 4.6;
    const rowH = Math.min(4.6, 56 / rowCount);
    const totalRowH = 4.8;
    const gridH = hdrH + rowCount * rowH + totalRowH;

    doc.setFillColor(239, 246, 255);
    doc.rect(left, gridY, width, hdrH, "F");
    doc.setDrawColor(...accentRgb);
    doc.line(left, gridY, left + width, gridY);
    doc.line(left, gridY + hdrH, left + width, gridY + hdrH);

    // Vertical column borders
    for (let c = 0; c < 6; c++) {
      const cx = left + c * pairW;
      if (c > 0) {
        doc.setDrawColor(...accentRgb);
        doc.setLineWidth(0.35);
        doc.line(cx, gridY, cx, gridY + gridH);
      }
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.18);
      doc.line(cx + srlW, gridY, cx + srlW, gridY + gridH);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(hasAnyTakaNo ? 6.4 : 7.2);
      doc.setTextColor(...accentRgb);
      doc.text(idColHeader, cx + srlW / 2, gridY + 3.3, { align: "center" });
      doc.setFontSize(7.2);
      doc.text("mtr", cx + srlW + (pairW - srlW) - 1.5, gridY + 3.3, { align: "right" });
    }

    // Meter rows: strictly NORMAL regular weight and dark ink (never bold/coloured)
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(...darkInk);
    for (let rIdx = 0; rIdx < rowCount; rIdx++) {
      const ry = gridY + hdrH + (rIdx + 1) * rowH;
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.1);
      doc.line(left, ry, left + width, ry);

      for (let c = 0; c < 6; c++) {
        const entry = cols[c]?.[rIdx];
        if (!entry) continue;
        const cx = left + c * pairW;
        const idText = (entry.takaNumber || "").trim() || String(entry.srl);
        doc.setFontSize(idText.length > 7 ? 5.8 : idText.length > 5 ? 6.4 : 7.2);
        doc.text(idText, cx + srlW / 2, ry - 1, { align: "center", maxWidth: srlW - 1 });
        doc.setFontSize(7.2);
        doc.text(entry.meter.toFixed(2), cx + pairW - 1.5, ry - 1, { align: "right" });
      }
    }

    // Column Totals Row
    const colTotY = gridY + hdrH + rowCount * rowH;
    doc.setFillColor(248, 250, 252);
    doc.rect(left, colTotY, width, totalRowH, "F");
    doc.setDrawColor(...accentRgb);
    doc.setLineWidth(0.3);
    doc.line(left, colTotY, left + width, colTotY);
    doc.line(left, colTotY + totalRowH, left + width, colTotY + totalRowH);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(...accentRgb);
    for (let c = 0; c < 6; c++) {
      const cx = left + c * pairW;
      doc.text(formatNumber(colTotals[c] ?? 0), cx + pairW - 1.5, colTotY + 3.4, {
        align: "right",
      });
    }

    // Grand Totals Bar
    const sumY = gridY + gridH;
    const sumH = 5.5;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...accentRgb);
    doc.text("Total Taka :", left + 2.5, sumY + 3.9);
    doc.setTextColor(...crimsonRgb);
    doc.text(String(totalTaka), left + 24, sumY + 3.9);

    doc.setTextColor(...accentRgb);
    doc.text("Total mtr :", left + 52, sumY + 3.9);
    doc.setTextColor(...tealRgb);
    doc.text(formatNumber(totalMtrs), left + 74, sumY + 3.9);

    doc.setDrawColor(...accentRgb);
    doc.line(left, sumY + sumH, left + width, sumY + sumH);

    // Sign & Lot Row
    const sigY = sumY + sumH;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(...crimsonRgb);
    doc.text(
      `For, ${(workspace?.companyName || "LOOMLEDGER").toUpperCase()}`,
      left + 2.5,
      sigY + 4,
    );

    if (appPrefs.printShowAgentLot && lotNo) {
      doc.setFontSize(9.5);
      doc.text(`LOT NO=${lotNo}`, left + width * 0.48, sigY + 6.5, { align: "center" });
    }

    doc.setFontSize(7.5);
    doc.setTextColor(...darkInk);
    doc.text("Receiver Sign ____________________", left + width - 3, sigY + 8, {
      align: "right",
    });

    // Footer Note
    if (note) {
      const noteY = startY + boxHeight - 4.5;
      doc.setDrawColor(...accentRgb);
      doc.setLineWidth(0.25);
      doc.line(left, noteY, left + width, noteY);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.8);
      doc.setTextColor(...crimsonRgb);
      doc.text(note.toUpperCase(), left + width / 2, noteY + 3.2, {
        align: "center",
        maxWidth: width - 6,
      });
    }
  };

  drawHalfCopy("ORIGINAL / PARTY COPY", 6);
  if (copiesCount === 2) {
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.3);
    doc.setLineDashPattern([2, 2], 0);
    doc.line(7, 146.5, 203, 146.5);
    doc.setLineDashPattern([], 0);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text("CUT ALONG LINE", 105, 147.8, { align: "center" });
    drawHalfCopy("DUPLICATE / OFFICE COPY", 151);
  }

  return docToFile(doc, `${safeFileName(voucher.voucherNumber)}_Challan`);
}

export function buildVoucherPdfFile(
  voucher: VoucherRecord,
  workspace: Workspace | null,
  appPrefs: AppPreferences,
  party?: MasterRecord | undefined,
  qrDataUrl?: string | undefined,
): File {
  if (voucher.voucherType === "challan") {
    return buildChallanPdfFile(voucher, workspace, appPrefs, party);
  }

  const format = appPrefs.defaultInvoiceLayout === "Thermal" ? [80, 200] : "a4";
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: format as "a4" | [number, number],
  });
  const isThermal = appPrefs.defaultInvoiceLayout === "Thermal";
  const pageW = doc.internal.pageSize.getWidth();
  const margin = isThermal ? 4 : 10;
  const accentRgb = hexToRgb(appPrefs.primaryColor, [29, 78, 216]);

  let y = isThermal ? 8 : 12;

  if (appPrefs.printShowLogo && appPrefs.logoDataUrl && !isThermal) {
    try {
      doc.addImage(appPrefs.logoDataUrl, margin, y, 16, 16);
    } catch {
      // ignore invalid logo
    }
  }

  const headerX =
    appPrefs.printShowLogo && appPrefs.logoDataUrl && !isThermal ? margin + 19 : margin;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(isThermal ? 10 : 14);
  doc.setTextColor(...accentRgb);
  doc.text((workspace?.companyName || "LOOMLEDGER TEXTILE MILLS").toUpperCase(), headerX, y + 5, {
    maxWidth: pageW - headerX - (isThermal ? margin : 55),
  });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(isThermal ? 7 : 8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(workspace?.address || "Textile Industrial Estate", headerX, y + 10, {
    maxWidth: pageW - headerX - (isThermal ? margin : 55),
  });
  doc.text(
    `GSTIN: ${workspace?.gstin || "UNREGISTERED"} | State: ${workspace?.state || "Gujarat"} (${workspace?.stateCode || "24"})`,
    headerX,
    y + 14.5,
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(isThermal ? 8.5 : 11);
  doc.setTextColor(15, 23, 42);
  if (!isThermal) {
    doc.text(voucher.voucherType.replace("_", " ").toUpperCase(), pageW - margin, y + 5, {
      align: "right",
    });
    doc.setFontSize(9);
    doc.text(`No: ${voucher.voucherNumber}`, pageW - margin, y + 10.5, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.text(`Date: ${formatDisplayDate(voucher.voucherDate)}`, pageW - margin, y + 15, {
      align: "right",
    });
    y += 22;
  } else {
    y += 20;
    doc.text(
      `${voucher.voucherType.toUpperCase()} #${voucher.voucherNumber} (${formatDisplayDate(voucher.voucherDate)})`,
      margin,
      y,
    );
    y += 5;
  }

  doc.setDrawColor(203, 213, 225);
  doc.line(margin, y, pageW - margin, y);
  y += 5;

  // Party Info
  const partyGstin = String(voucher.details["partyGstin"] || party?.details["gstin"] || "—");
  const partyPhone = String(party?.details["whatsapp"] || party?.details["mobile"] || "");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(isThermal ? 7.5 : 9.5);
  doc.text(`Party: ${voucher.partyName || "Cash"}`, margin, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(isThermal ? 7 : 8.5);
  y += 4.5;
  doc.text(`GSTIN: ${partyGstin}${partyPhone ? ` | Mobile: ${partyPhone}` : ""}`, margin, y);
  y += 5;

  const lineItems = (voucher.details["items"] as VoucherLineItem[] | undefined) ?? [];
  if (lineItems.length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: "grid",
      styles: { fontSize: isThermal ? 6.5 : 8, cellPadding: isThermal ? 1 : 2 },
      headStyles: { fillColor: accentRgb, textColor: [255, 255, 255], fontStyle: "bold" },
      head: isThermal
        ? [["Item", "Qty/mtr", "Rate", "Amt"]]
        : [["#", "Description", "HSN", "Qty / mtr", "Rate", "GST%", "Amount"]],
      body: lineItems.map((it) =>
        isThermal
          ? [
              it.itemName,
              it.meter > 0 ? `${it.meter} mtr` : `${it.qty}`,
              formatNumber(it.rate),
              formatNumber(it.netAmount),
            ]
          : [
              it.srNo,
              [it.itemName, it.quality, it.takaNumber ? `Taka ${it.takaNumber}` : ""]
                .filter(Boolean)
                .join(" · "),
              it.hsn || "—",
              it.meter > 0 ? `${formatNumber(it.meter)} mtr` : `${formatNumber(it.qty)} ${it.unit}`,
              formatNumber(it.rate),
              `${it.gstRate}%`,
              formatNumber(it.netAmount),
            ],
      ),
    });
    const lastTable = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
    y = (lastTable?.finalY ?? y + 20) + 6;
  } else {
    // Receipt / Payment / Journal summary box
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    const modeLabel = String(
      voucher.details["instrumentMode"] || voucher.details["paymentMode"] || "",
    );
    const utr = String(voucher.details["utrChequeNo"] || "");
    const narration = String(voucher.details["narration"] || voucher.details["remarks"] || "");
    if (modeLabel) {
      doc.text(`Mode: ${modeLabel}${utr ? ` | Ref/UTR: ${utr}` : ""}`, margin, y);
      y += 5;
    }
    if (narration) {
      doc.text(`Narration: ${narration}`, margin, y, { maxWidth: pageW - margin * 2 });
      y += 7;
    }
  }

  // Totals & Bank & QR
  const taxable = Number(voucher.details["taxableValue"] ?? voucher.grandTotal);
  const cgst = Number(voucher.details["cgstTotal"] ?? 0);
  const sgst = Number(voucher.details["sgstTotal"] ?? 0);
  const igst = Number(voucher.details["igstTotal"] ?? 0);

  if (appPrefs.printShowQr && qrDataUrl && !isThermal) {
    try {
      doc.addImage(qrDataUrl, pageW - margin - 24, y, 22, 22);
    } catch {
      // ignore QR error
    }
  }

  const totX = isThermal
    ? pageW - margin
    : pageW - margin - (appPrefs.printShowQr && qrDataUrl ? 28 : 0);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(isThermal ? 7.5 : 9);
  if (lineItems.length > 0) {
    doc.text(`Taxable: ${formatINR(taxable)}`, totX, y + 4, { align: "right" });
    doc.text(`CGST: ${formatINR(cgst)} | SGST: ${formatINR(sgst)}`, totX, y + 8.5, {
      align: "right",
    });
    if (igst > 0) {
      doc.text(`IGST: ${formatINR(igst)}`, totX, y + 13, { align: "right" });
    }
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(isThermal ? 9 : 11.5);
  doc.setTextColor(...accentRgb);
  doc.text(
    `Grand Total: ${formatINR(voucher.grandTotal)}`,
    totX,
    y + (lineItems.length > 0 ? 18 : 6),
    {
      align: "right",
    },
  );

  if (!isThermal && appPrefs.printShowBank && workspace?.bankName) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Bank: ${workspace.bankName} | A/C: ${workspace.bankAccountNo || ""} | IFSC: ${workspace.bankIfsc || ""}`,
      margin,
      y + 10,
      { maxWidth: pageW * 0.55 },
    );
  }

  return docToFile(doc, `${safeFileName(voucher.voucherNumber)}_${voucher.voucherType}`);
}

export function buildTableReportPdfFile(params: {
  title: string;
  subtitle?: string | undefined;
  companyName?: string | undefined;
  headers: string[];
  rows: unknown[][];
  filename: string;
  summaryText?: string | undefined;
  accentHex?: string | undefined;
}): File {
  const orientation = params.headers.length > 6 ? "landscape" : "portrait";
  const doc = new jsPDF({ orientation, unit: "mm", format: "a4" });
  const accentRgb = hexToRgb(params.accentHex || "#1d4ed8", [29, 78, 216]);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(...accentRgb);
  doc.text((params.companyName || "LOOMLEDGER TEXTILE ERP").toUpperCase(), 12, 13);

  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(params.title, 12, 20);

  if (params.subtitle) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(params.subtitle, 12, 25);
  }

  const formattedRows = params.rows.map((r) =>
    r.map((cell) => (typeof cell === "number" ? formatNumber(cell) : String(cell ?? ""))),
  );

  autoTable(doc, {
    startY: params.subtitle ? 29 : 24,
    margin: { left: 10, right: 10 },
    theme: "grid",
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: accentRgb, textColor: [255, 255, 255], fontStyle: "bold" },
    head: [params.headers],
    body: formattedRows.length > 0 ? formattedRows : [["No records matching filter"]],
  });

  if (params.summaryText) {
    const lastTable = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
    const endY = (lastTable?.finalY ?? 40) + 7;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...accentRgb);
    doc.text(params.summaryText, 12, endY);
  }

  return docToFile(doc, safeFileName(params.filename));
}

export function buildBarcodeLabelsPdfFile(params: {
  companyName: string;
  title: string;
  code: string;
  sub: string;
  copies: number;
  qrImg?: string | undefined;
}): File {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const cols = 3;
  const labelW = 60;
  const labelH = 34;
  const startX = 10;
  const startY = 12;
  const gapX = 5;
  const gapY = 5;

  for (let i = 0; i < params.copies; i++) {
    const slot = i % 21;
    if (i > 0 && slot === 0) {
      doc.addPage();
    }
    const r = Math.floor(slot / cols);
    const c = slot % cols;
    const x = startX + c * (labelW + gapX);
    const y = startY + r * (labelH + gapY);

    doc.setDrawColor(148, 163, 184);
    doc.roundedRect(x, y, labelW, labelH, 1.5, 1.5);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(params.companyName.toUpperCase(), x + 3, y + 5, { maxWidth: labelW - 20 });

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(params.title, x + 3, y + 10.5, { maxWidth: labelW - 20 });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);
    doc.text(params.sub, x + 3, y + 15.5, { maxWidth: labelW - 20 });

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(params.code, x + 3, y + 29);

    if (params.qrImg) {
      try {
        doc.addImage(params.qrImg, x + labelW - 18, y + 8, 15, 15);
      } catch {
        // ignore QR image error
      }
    }
  }

  return docToFile(doc, `Labels_${safeFileName(params.code)}`);
}
