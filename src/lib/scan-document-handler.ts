import { GoogleGenAI } from "@google/genai";

import type {
  ScanDocumentResponse,
  ScanGeminiModel,
  ScannedPurchaseItem,
  ScannedTakaRow,
  ScannedVisitingCardResult,
} from "@/types/erp";

export const ALLOWED_SCAN_MODELS: readonly ScanGeminiModel[] = [
  "gemini-helium",
  "gemini-4-hydrogen",
  "gemini-3.5-flash-lite",
] as const;

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
]);

const TAKA_SLIP_SCHEMA = {
  type: "object",
  properties: {
    rows: {
      type: "array",
      items: {
        type: "object",
        properties: {
          serialNo: { type: "string" },
          machineNo: { type: "string" },
          meter: { type: "number" },
          netWeight: { type: "number" },
          beamNo: { type: "string" },
          quality: { type: "string" },
        },
        required: ["serialNo", "meter"],
      },
    },
  },
  required: ["rows"],
};

const PURCHASE_CHALLAN_SCHEMA = {
  type: "object",
  properties: {
    docCategory: { type: "string", enum: ["beam", "yarn_carton"] },
    challanNo: { type: "string" },
    challanDate: { type: "string" },
    partyName: { type: "string" },
    partyAddress: { type: "string" },
    gstNo: { type: "string" },
    contactNo: { type: "string" },
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          itemName: { type: "string" },
          quality: { type: "string" },
          beamNo: { type: "string" },
          beamMeter: { type: "number" },
          netWeight: { type: "number" },
          cartons: { type: "number" },
          cones: { type: "number" },
          yarnCount: { type: "string" },
          rate: { type: "number" },
          gstRate: { type: "number" },
          hsn: { type: "string" },
        },
        required: ["itemName", "netWeight"],
      },
    },
  },
  required: ["docCategory", "partyName", "gstNo", "items"],
};

const VISITING_CARD_SCHEMA = {
  type: "object",
  properties: {
    partyName: { type: "string" },
    contactPerson: { type: "string" },
    contactNo: { type: "string" },
    whatsapp: { type: "string" },
    email: { type: "string" },
    gstNo: { type: "string" },
    partyAddress: { type: "string" },
    city: { type: "string" },
    state: { type: "string" },
    stateCode: { type: "string" },
    pinCode: { type: "string" },
    partyType: { type: "string", enum: ["Customer", "Supplier", "Both", "Job Worker"] },
  },
  required: ["partyName"],
};

function normalizeDateIso(raw: unknown): string {
  const s = String(raw || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const d = dmy[1]!.padStart(2, "0");
    const m = dmy[2]!.padStart(2, "0");
    const y = dmy[3]!;
    return `${y}-${m}-${d}`;
  }
  return new Date().toISOString().slice(0, 10);
}

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export async function handleScanDocumentRequest(request: Request): Promise<Response> {
  if (request.method === "GET") {
    return Response.json({
      configured: Boolean(process.env["GEMINI_API_KEY"]?.trim()),
      defaultModel: "gemini-helium" satisfies ScanGeminiModel,
      allowedModels: [...ALLOWED_SCAN_MODELS],
    });
  }

  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  const apiKey = process.env["GEMINI_API_KEY"]?.trim();
  if (!apiKey) {
    return Response.json(
      {
        error:
          "Document scanner AI service is not configured on the server (missing GEMINI_API_KEY).",
      },
      { status: 503 },
    );
  }

  let body: { mode?: unknown; mimeType?: unknown; data?: unknown; model?: unknown };
  try {
    body = (await request.json()) as {
      mode?: unknown;
      mimeType?: unknown;
      data?: unknown;
      model?: unknown;
    };
  } catch {
    return Response.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const rawModel = String(body.model ?? "gemini-helium").trim();
  const selectedModel: ScanGeminiModel = (ALLOWED_SCAN_MODELS as readonly string[]).includes(
    rawModel,
  )
    ? (rawModel as ScanGeminiModel)
    : "gemini-helium";

  const mode =
    body.mode === "taka_slip" || body.mode === "purchase_challan" || body.mode === "visiting_card"
      ? body.mode
      : null;
  if (!mode) {
    return Response.json(
      { error: "Invalid scan mode. Expected 'taka_slip', 'purchase_challan', or 'visiting_card'." },
      { status: 400 },
    );
  }

  const rawMime = String(body.mimeType || "")
    .trim()
    .toLowerCase();
  const mimeType = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return Response.json(
      { error: `Unsupported file type "${rawMime}". Upload an image or PDF.` },
      { status: 400 },
    );
  }

  const rawData = String(body.data || "").trim();
  const base64Data = rawData.includes(",") ? rawData.split(",").pop()!.trim() : rawData;
  if (!base64Data || base64Data.length > 16 * 1024 * 1024) {
    return Response.json(
      { error: "Missing document payload or file exceeds 12 MB limit." },
      { status: 400 },
    );
  }

  const prompt =
    mode === "taka_slip"
      ? [
          "Extract all textile Taka / Loom production roll rows or Srl/Meters rows from this slip, register, barcode tag, or PDF.",
          "For every row return: serialNo (taka serial/taka no/srl as string), machineNo (loom/machine number if printed else empty string), meter (numeric meters), netWeight (kg if present else 0), beamNo (beam number if printed else empty string), quality (fabric quality if printed else empty string).",
          "Return strict JSON matching the schema. Do not invent numbers that are not visible.",
        ].join(" ")
      : mode === "purchase_challan"
        ? [
            "Extract supplier and line item details from this textile Beam challan or Yarn Carton challan/bill (image or PDF).",
            "Set docCategory to 'beam' if it lists weaver/sizing beams (beam no, beam meter, net weight) or 'yarn_carton' if it lists yarn cartons/cones/boxes.",
            "Extract partyName (supplier company name, NOT the buyer), partyAddress, gstNo (15-character supplier GSTIN uppercase without spaces), contactNo (supplier mobile/phone), challanNo, challanDate (YYYY-MM-DD).",
            "For each item extract: itemName (beam quality or yarn name), quality, beamNo (if beam), beamMeter (numeric meters for beam else 0), netWeight (numeric kg net weight), cartons (number of cartons/boxes if yarn else 0), cones (if printed else 0), yarnCount (e.g. 60s, 80D), rate (unit rate if printed else 0), gstRate (GST % if printed else 5), hsn (HSN code if printed).",
            "Return strict JSON matching the schema.",
          ].join(" ")
        : [
            "Extract business contact and GST details from this business visiting card (image or PDF).",
            "Extract: partyName (company/firm/mill name), contactPerson (owner/representative name), contactNo (primary mobile/phone digits), whatsapp (WhatsApp number if separate else same primary mobile), email, gstNo (15-character GSTIN uppercase without spaces if printed else empty string), partyAddress (full shop/plot/street address), city, state, stateCode (first 2 digits of GSTIN or Indian state code e.g. 24 for Gujarat), pinCode (6-digit postal pin if printed), partyType ('Customer', 'Supplier', 'Both', or 'Job Worker' inferred from textile role, default 'Customer').",
            "Return strict JSON matching the schema.",
          ].join(" ");

  const schema =
    mode === "taka_slip"
      ? TAKA_SLIP_SCHEMA
      : mode === "purchase_challan"
        ? PURCHASE_CHALLAN_SCHEMA
        : VISITING_CARD_SCHEMA;

  const mediaBlock =
    mimeType === "application/pdf"
      ? { type: "document" as const, data: base64Data, mime_type: "application/pdf" }
      : { type: "image" as const, data: base64Data, mime_type: mimeType };

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });

    const interaction = await ai.interactions.create({
      model: selectedModel,
      input: [{ type: "text", text: prompt }, mediaBlock],
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema,
      },
      store: false,
    });

    const textOut = interaction.output_text?.trim();
    if (!textOut) {
      return Response.json(
        { error: "Scanner returned an empty response. Try a clearer photo or PDF." },
        { status: 502 },
      );
    }

    const parsed = JSON.parse(textOut) as Record<string, unknown>;

    if (mode === "taka_slip") {
      const rawRows = Array.isArray(parsed["rows"])
        ? (parsed["rows"] as Array<Record<string, unknown>>)
        : [];
      const rows: ScannedTakaRow[] = rawRows
        .map((r, idx) => ({
          serialNo: String(r["serialNo"] ?? idx + 1).trim(),
          machineNo: String(r["machineNo"] ?? "").trim(),
          meter: round2(Number(r["meter"] ?? 0)),
          netWeight: round2(Number(r["netWeight"] ?? 0)),
          beamNo: String(r["beamNo"] ?? "").trim(),
          quality: String(r["quality"] ?? "").trim(),
        }))
        .filter((r) => r.serialNo !== "" || r.meter > 0);

      const payload: ScanDocumentResponse = { mode: "taka_slip", rows };
      return Response.json(payload);
    }

    if (mode === "visiting_card") {
      const gstNo = String(parsed["gstNo"] ?? "")
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");
      const rawType = String(parsed["partyType"] ?? "Customer");
      const partyType: ScannedVisitingCardResult["partyType"] =
        rawType === "Supplier" || rawType === "Both" || rawType === "Job Worker"
          ? rawType
          : "Customer";
      const stateCodeRaw = String(parsed["stateCode"] ?? "").trim();
      const stateCode = stateCodeRaw || (gstNo.length >= 2 ? gstNo.slice(0, 2) : "24");

      const payload: ScanDocumentResponse = {
        mode: "visiting_card",
        partyName: String(parsed["partyName"] ?? "").trim(),
        contactPerson: String(parsed["contactPerson"] ?? "").trim(),
        contactNo: String(parsed["contactNo"] ?? "").trim(),
        whatsapp: String(parsed["whatsapp"] ?? parsed["contactNo"] ?? "").trim(),
        email: String(parsed["email"] ?? "").trim(),
        gstNo,
        partyAddress: String(parsed["partyAddress"] ?? "").trim(),
        city: String(parsed["city"] ?? "").trim(),
        state: String(parsed["state"] ?? "Gujarat").trim(),
        stateCode,
        pinCode: String(parsed["pinCode"] ?? "").trim(),
        partyType,
      };
      return Response.json(payload);
    }

    const rawItems = Array.isArray(parsed["items"])
      ? (parsed["items"] as Array<Record<string, unknown>>)
      : [];
    const docCategory: "beam" | "yarn_carton" =
      parsed["docCategory"] === "yarn_carton" ? "yarn_carton" : "beam";
    const items: ScannedPurchaseItem[] = rawItems.map((it) => ({
      itemName: String(
        it["itemName"] ?? it["quality"] ?? (docCategory === "beam" ? "Weaver Beam" : "Yarn Carton"),
      ).trim(),
      quality: String(it["quality"] ?? it["itemName"] ?? "").trim(),
      beamNo: String(it["beamNo"] ?? "").trim(),
      beamMeter: round2(Number(it["beamMeter"] ?? 0)),
      netWeight: round2(Number(it["netWeight"] ?? 0)),
      cartons: round2(Number(it["cartons"] ?? 0)),
      cones: round2(Number(it["cones"] ?? 0)),
      yarnCount: String(it["yarnCount"] ?? "").trim(),
      rate: round2(Number(it["rate"] ?? 0)),
      gstRate: Number.isFinite(Number(it["gstRate"])) ? Number(it["gstRate"]) : 5,
      hsn: String(it["hsn"] ?? "").trim(),
    }));

    const payload: ScanDocumentResponse = {
      mode: "purchase_challan",
      docCategory,
      challanNo: String(parsed["challanNo"] ?? "").trim(),
      challanDate: normalizeDateIso(parsed["challanDate"]),
      partyName: String(parsed["partyName"] ?? "").trim(),
      partyAddress: String(parsed["partyAddress"] ?? "").trim(),
      gstNo: String(parsed["gstNo"] ?? "")
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, ""),
      contactNo: String(parsed["contactNo"] ?? "").trim(),
      items,
    };
    return Response.json(payload);
  } catch (err) {
    console.error("scan-document error:", err);
    return Response.json(
      {
        error:
          err instanceof Error
            ? `Document scan failed: ${err.message}`
            : "Document scan failed. Please retry with a clearer image.",
      },
      { status: 500 },
    );
  }
}
