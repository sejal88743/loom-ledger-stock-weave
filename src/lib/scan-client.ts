import type {
  ScanDocumentResponse,
  ScanGeminiModel,
  ScanMode,
  ScannedPurchaseChallanResult,
  ScannedTakaResult,
  ScannedVisitingCardResult,
} from "@/types/erp";

export type {
  ScanDocumentResponse,
  ScanGeminiModel,
  ScanMode,
  ScannedPurchaseChallanResult,
  ScannedTakaResult,
  ScannedVisitingCardResult,
};

export interface ScanServiceStatus {
  configured: boolean;
  valid?: boolean | null;
  statusMessage?: string;
  defaultModel: ScanGeminiModel;
  allowedModels: ScanGeminiModel[];
}

export async function fetchScanServiceStatus(
  verify = false,
  geminiApiKey = "",
): Promise<ScanServiceStatus> {
  const q = new URLSearchParams();
  if (verify) q.set("verify", "true");
  if (geminiApiKey) q.set("apiKey", geminiApiKey.trim());
  const qs = q.toString();
  const url = qs ? `/api/scan-document?${qs}` : "/api/scan-document";
  const headers: Record<string, string> = {};
  if (geminiApiKey) headers["x-goog-api-key"] = geminiApiKey.trim();

  const res = await fetch(url, { method: "GET", headers });
  if (!res.ok) {
    throw new Error(`Unable to check scanner status (HTTP ${res.status})`);
  }
  return (await res.json()) as ScanServiceStatus;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === "string" ? reader.result : "";
      const base64 = res.includes(",") ? res.split(",").pop() || "" : res;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error("Failed to read file for scanning"));
    reader.readAsDataURL(file);
  });
}

export async function scanDocumentFile(
  file: File,
  mode: "taka_slip",
  model?: ScanGeminiModel,
  geminiApiKey?: string,
): Promise<ScannedTakaResult>;
export async function scanDocumentFile(
  file: File,
  mode: "purchase_challan",
  model?: ScanGeminiModel,
  geminiApiKey?: string,
): Promise<ScannedPurchaseChallanResult>;
export async function scanDocumentFile(
  file: File,
  mode: "visiting_card",
  model?: ScanGeminiModel,
  geminiApiKey?: string,
): Promise<ScannedVisitingCardResult>;
export async function scanDocumentFile(
  file: File,
  mode: ScanMode,
  model?: ScanGeminiModel,
  geminiApiKey?: string,
): Promise<ScanDocumentResponse> {
  const mimeType =
    file.type || (file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "image/jpeg");
  const data = await fileToBase64(file);

  const payload: Record<string, unknown> = { mode, mimeType, data };
  if (model) payload["model"] = model;
  if (geminiApiKey) payload["geminiApiKey"] = geminiApiKey.trim();

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (geminiApiKey) headers["x-goog-api-key"] = geminiApiKey.trim();

  const res = await fetch("/api/scan-document", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });

  const json = (await res.json()) as ScanDocumentResponse & { error?: string };
  if (!res.ok) {
    throw new Error(json.error || `Scan failed with HTTP ${res.status}`);
  }
  return json;
}
