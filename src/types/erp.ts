export type MenuModuleId =
  | "dashboard"
  | "masters"
  | "purchase"
  | "purchase_return"
  | "sales"
  | "sales_return"
  | "challan"
  | "receipt"
  | "payment"
  | "accounts"
  | "gst"
  | "beam"
  | "taka"
  | "stock"
  | "store"
  | "production"
  | "quality_control"
  | "dispatch"
  | "reports"
  | "barcode"
  | "notifications"
  | "settings"
  | "backup";

export type MasterType =
  | "party"
  | "item"
  | "yarn"
  | "beam_template"
  | "machine"
  | "loom"
  | "godown"
  | "rack"
  | "worker"
  | "job_worker"
  | "broker"
  | "expense_head"
  | "income_head"
  | "bank"
  | "cash_account"
  | "gst_tax"
  | "unit"
  | "quality"
  | "design"
  | "colour"
  | "process"
  | "department"
  | "company";

export const TEXTILE_UNITS = [
  "mtr",
  "kg",
  "Piece",
  "Taka",
  "Beam",
  "Bundle",
  "Box",
  "Cone",
  "Bag",
  "Roll",
] as const;

export type TextileUnit = (typeof TEXTILE_UNITS)[number];

export const STOCK_CATEGORIES = [
  "Yarn Stock",
  "Raw Material Stock",
  "Grey Fabric Stock",
  "Taka Stock",
  "Beam Stock",
  "Cone Stock",
  "Packing Material",
  "Consumables",
  "Spare Parts",
  "Other Stock",
] as const;

export type StockCategory = (typeof STOCK_CATEGORIES)[number];

export type VoucherType =
  | "purchase_order"
  | "purchase"
  | "purchase_return"
  | "sales"
  | "sales_return"
  | "challan"
  | "receipt"
  | "payment"
  | "journal"
  | "contra"
  | "debit_note"
  | "credit_note"
  | "expense"
  | "income"
  | "opening_balance";

export type VoucherStatus =
  "draft" | "posted" | "partial" | "settled" | "converted" | "returned" | "cancelled";

export type BeamStatus =
  "New" | "Ready" | "Issued" | "Running" | "Completed" | "Returned" | "Damaged" | "Closed";

export type TakaStatus =
  | "Produced"
  | "Quality Checking"
  | "Approved"
  | "Rejected"
  | "In Stock"
  | "Issued"
  | "Delivered"
  | "Sold"
  | "Returned"
  | "Damaged"
  | "Cancelled";

export type StaffRole = "admin" | "manager" | "accountant" | "operator" | "viewer";

export type ScanGeminiModel = "gemini-3.5-flash-lite" | "gemini-2.5-flash" | "gemini-1.5-flash";

export interface AppPreferences {
  logoDataUrl: string;
  primaryColor: string;
  challanAccentColor: string;
  darkMode: boolean;
  compactMode: boolean;
  challanCopiesPerA4: 1 | 2;
  defaultInvoiceLayout: "A4" | "HalfA4" | "Thermal";
  printShowLogo: boolean;
  printShowQr: boolean;
  printShowBank: boolean;
  printShowAgentLot: boolean;
  defaultChallanNote: string;
  enableAiScan: boolean;
  geminiModel: ScanGeminiModel;
  strictHsn5407ForSalesChallan: boolean;
  requireChallanForSales: boolean;
  autoBeamFromPurchase: boolean;
  autoDeductBeamOnTaka: boolean;
  autoDeductWeftYarnOnTaka: boolean;
  autoMarkTakaDeliveredOnChallan: boolean;
  autoRoundOff: boolean;
  enabledModules: {
    beam: boolean;
    taka: boolean;
    stock: boolean;
    production: boolean;
    quality_control: boolean;
    gst: boolean;
    accounts: boolean;
    barcode: boolean;
    notifications: boolean;
  };
}

export interface CompanyProfile {
  id: string;
  companyName: string;
  shortName?: string;
  gstin?: string;
  state?: string;
  stateCode?: string;
  address?: string;
  phone?: string;
  email?: string;
  financialYear?: string;
  bankName?: string;
  bankAccountNo?: string;
  bankIfsc?: string;
  invoiceTerms?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Workspace {
  id: string;
  ownerId: string;
  companyName: string;
  gstin?: string;
  state?: string;
  stateCode?: string;
  address?: string;
  phone?: string;
  email?: string;
  financialYear?: string;
  takaAvgWeightBasis: "net" | "gross";
  stockValuationMethod: "FIFO" | "WEIGHTED_AVERAGE" | "SPECIFIC";
  allowNegativeStock: boolean;
  bankName?: string;
  bankAccountNo?: string;
  bankIfsc?: string;
  invoiceTerms?: string;
  appPreferences?: Partial<AppPreferences>;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StaffMember {
  uid: string;
  workspaceId: string;
  email: string;
  displayName: string;
  role: StaffRole;
  active: boolean;
  department?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MasterRecord {
  id: string;
  workspaceId: string;
  ownerId: string;
  masterType: MasterType;
  code: string;
  name: string;
  active: boolean;
  subType?: string;
  details: Record<string, unknown>;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VoucherLineItem {
  srNo: number;
  itemId: string;
  itemCode: string;
  itemName: string;
  category?: string;
  quality: string;
  design: string;
  colour: string;
  hsn: string;
  takaNumber?: string;
  takaId?: string;
  beamNumber?: string;
  beamId?: string;
  unit: string;
  qty: number;
  meter: number;
  weight: number;
  rate: number;
  discountPct: number;
  discountAmt: number;
  taxableAmount: number;
  gstRate: number;
  cgst: number;
  sgst: number;
  igst: number;
  otherCharges: number;
  netAmount: number;
  remarks?: string;
}

export interface ChallanMeterEntry {
  srl: number;
  meter: number;
  takaId?: string;
  takaNumber?: string;
}

export interface VoucherRecord {
  id: string;
  workspaceId: string;
  ownerId: string;
  companyId?: string;
  voucherType: VoucherType;
  voucherNumber: string;
  voucherDate: string;
  partyId?: string;
  partyName?: string;
  status: VoucherStatus;
  grandTotal: number;
  paidAmount: number;
  balanceAmount: number;
  details: Record<string, unknown>;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BeamRecord {
  id: string;
  workspaceId: string;
  ownerId: string;
  beamNumber: string;
  beamDate: string;
  status: BeamStatus;
  initialMeter: number;
  currentMeter: number;
  netWeight: number;
  machineNumber?: string;
  godown?: string;
  details: Record<string, unknown>;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TakaRecord {
  id: string;
  workspaceId: string;
  ownerId: string;
  takaNumber: string;
  takaDate: string;
  status: TakaStatus;
  meter: number;
  netWeight: number;
  averageWet: number;
  machineNumber?: string;
  beamNumber?: string;
  quality?: string;
  godown?: string;
  details: Record<string, unknown>;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StockLedgerEntry {
  id: string;
  workspaceId: string;
  ownerId: string;
  entryDate: string;
  voucherType: string;
  voucherNumber: string;
  voucherId: string;
  itemId: string;
  itemName: string;
  category: string;
  godown: string;
  stockIn: number;
  stockOut: number;
  rate: number;
  value: number;
  details: Record<string, unknown>;
  createdAt?: unknown;
}

export interface LedgerEntry {
  id: string;
  workspaceId: string;
  ownerId: string;
  companyId?: string;
  entryDate: string;
  voucherType: string;
  voucherNumber: string;
  voucherId: string;
  accountCode: string;
  accountName: string;
  accountGroup: string;
  partyId?: string;
  debit: number;
  credit: number;
  reconciled: boolean;
  narration?: string;
  createdAt?: unknown;
}

export type OperationTypeKind =
  | "production"
  | "job_work"
  | "quality_control"
  | "dispatch"
  | "gst_portal_record"
  | "document"
  | "notification"
  | "audit_log";

export interface OperationRecord {
  id: string;
  workspaceId: string;
  ownerId: string;
  opType: OperationTypeKind;
  refNumber: string;
  opDate: string;
  status: string;
  details: Record<string, unknown>;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CounterRecord {
  id: string;
  workspaceId: string;
  ownerId: string;
  prefix: string;
  nextSeq: number;
  updatedAt?: unknown;
}

export type ScanMode = "taka_slip" | "purchase_challan" | "visiting_card";

export interface ScannedTakaRow {
  serialNo: string;
  machineNo: string;
  meter: number;
  netWeight: number;
  beamNo: string;
  quality: string;
}

export interface ScannedTakaResult {
  mode: "taka_slip";
  rows: ScannedTakaRow[];
}

export interface ScannedPurchaseItem {
  itemName: string;
  quality: string;
  beamNo: string;
  beamMeter: number;
  cartonNo: string;
  cheese: number;
  netWeight: number;
  cartons: number;
  cones: number;
  yarnCount: string;
  rate: number;
  gstRate: number;
  hsn: string;
}

export interface ScannedPurchaseChallanResult {
  mode: "purchase_challan";
  docCategory: "beam" | "yarn_carton";
  challanNo: string;
  challanDate: string;
  partyName: string;
  partyAddress: string;
  gstNo: string;
  contactNo: string;
  items: ScannedPurchaseItem[];
}

export interface ScannedVisitingCardResult {
  mode: "visiting_card";
  partyName: string;
  contactPerson: string;
  contactNo: string;
  whatsapp: string;
  email: string;
  gstNo: string;
  partyAddress: string;
  city: string;
  state: string;
  stateCode: string;
  pinCode: string;
  partyType: "Customer" | "Supplier" | "Both" | "Job Worker";
}

export type ScanDocumentResponse =
  ScannedTakaResult | ScannedPurchaseChallanResult | ScannedVisitingCardResult;
